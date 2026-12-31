const TTS_KEY = 'cntc_tts';
const TOMI_PRESET = 'tomi';

export function cleanForSpeech(raw) {
  return String(raw || '')
    .replace(/×\s*2/g, ' krát dva ')
    .replace(/÷\s*(\d+)/g, ' děleno $1 ')
    .replace(/\bn\s*[−-]\s*1\b/gi, 'n mínus jedna')
    .replace(/\bb\./g, 'bodů')
    .replace(/\bX\b/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu, ' ')
    .replace(/[▸★◆♦█░●○✓✕↺→←⏭⏸▶🔊🔇🗣️🎙️🎸📢🤖]/g, ' ')
    .replace(/[„“"']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

class CzechTTS {
  constructor() {
    this.enabled = localStorage.getItem(TTS_KEY) !== '0';
    this.preset = TOMI_PRESET;
    this.piperAvailable = false;
    this.voice = null;
    this.speaking = false;
    this.onSpeakingChange = null;
    this.fallbackTimer = null;
    this.audioCtx = null;
    this.activeSource = null;
    this.activeAbort = null;
    this.sequenceId = 0;
    this.prefetchedTexts = new Set();
    this.initVoices();
    this.statusPromise = this.checkPiperStatus();
  }

  async ensureStatusReady(timeoutMs = 800) {
    if (this.piperAvailable || !this.statusPromise) return;
    await Promise.race([
      this.statusPromise.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  isWebSpeechSupported() {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function'
    );
  }

  isSupported() {
    return this.piperAvailable || this.isWebSpeechSupported();
  }

  async checkPiperStatus() {
    if (typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/tts/status', {
        headers: { 'ngrok-skip-browser-warning': '1' },
      });
      if (!res.ok) return;
      const data = await res.json();
      this.piperAvailable = Boolean(data && data.available);
    } catch {
      this.piperAvailable = false;
    }
  }

  initVoices() {
    if (!this.isWebSpeechSupported()) return;
    const pick = () => {
      try {
        const voices = window.speechSynthesis.getVoices() || [];
        const csVoices = voices.filter(
          (v) => v.lang && v.lang.toLowerCase().startsWith('cs')
        );
        const preferredMale = csVoices.find((v) =>
          /jakub|antonin|antonín|marek|david|tomas|tomáš|male/i.test(v.name)
        );
        this.voice = preferredMale || csVoices[0] || null;
      } catch {
        this.voice = null;
      }
    };
    pick();
    try {
      window.speechSynthesis.addEventListener('voiceschanged', pick);
    } catch {
      // older browsers
    }
  }

  setEnabled(value) {
    this.enabled = Boolean(value);
    localStorage.setItem(TTS_KEY, this.enabled ? '1' : '0');
    if (!this.enabled) this.stop();
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  getAudioContext() {
    if (this.audioCtx) return this.audioCtx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    this.audioCtx = new AudioCtx();
    return this.audioCtx;
  }

  setSpeakingState(value) {
    const next = Boolean(value);
    if (this.speaking === next) return;
    this.speaking = next;
    if (typeof this.onSpeakingChange === 'function') {
      try {
        this.onSpeakingChange(next);
      } catch {
        // ignore callback errors
      }
    }
  }

  stop() {
    this.sequenceId += 1;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.activeAbort) {
      try {
        this.activeAbort.abort();
      } catch {
        // ignore
      }
      this.activeAbort = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
      } catch {
        // ignore already stopped
      }
      this.activeSource = null;
    }
    this.setSpeakingState(false);
    if (this.isWebSpeechSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  playAudioBuffer(arrayBuffer, { isDiskCache = false, onStart, onEnd, seqId } = {}) {
    return new Promise(async (resolve) => {
      const expectedSeq = typeof seqId === 'number' ? seqId : this.sequenceId;
      let finished = false;
      let src = null;

      const finish = () => {
        if (finished) return;
        finished = true;
        if (this.fallbackTimer) {
          clearTimeout(this.fallbackTimer);
          this.fallbackTimer = null;
        }
        if (src && this.activeSource === src) this.activeSource = null;
        this.setSpeakingState(false);
        if (typeof onEnd === 'function') onEnd();
        resolve();
      };

      try {
        const ctx = this.getAudioContext();
        if (!ctx) throw new Error('AudioContext not available');
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        if (expectedSeq !== this.sequenceId || !this.enabled) {
          resolve();
          return;
        }

        const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
        if (expectedSeq !== this.sequenceId || !this.enabled) {
          resolve();
          return;
        }
        src = ctx.createBufferSource();
        src.buffer = decoded;

        // Gentle broadcast compressor for both cloned voice and Piper
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -18;
        compressor.knee.value = 18;
        compressor.ratio.value = 3.5;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.14;
        compressor.connect(ctx.destination);

        let playbackRate = 1.0;
        if (isDiskCache) {
          // Pre-generated cloned voice (XTTS-v2) / Edge MP3: keep natural voice timbre & pitch untouched
          src.playbackRate.value = 1.0;
          src.connect(compressor);
        } else {
          // Piper fallback: warm broadcast baritone at natural speed
          playbackRate = 1.0;
          src.playbackRate.value = playbackRate;

          const lowShelf = ctx.createBiquadFilter();
          lowShelf.type = 'lowshelf';
          lowShelf.frequency.value = 180;
          lowShelf.gain.value = 2.5;

          const highShelf = ctx.createBiquadFilter();
          highShelf.type = 'highshelf';
          highShelf.frequency.value = 4500;
          highShelf.gain.value = -2.5;

          src.connect(lowShelf);
          lowShelf.connect(highShelf);
          highShelf.connect(compressor);
        }

        this.activeSource = src;
        src.onended = finish;

        this.setSpeakingState(true);
        if (typeof onStart === 'function') onStart();
        src.start(0);

        const estMs = Math.min(45000, Math.max(4000, (decoded.duration / playbackRate) * 1000 + 4000));
        this.fallbackTimer = setTimeout(finish, estMs);
      } catch {
        finish();
      }
    });
  }

  speakWebSpeech(text, { onStart, onEnd, seqId } = {}) {
    const expectedSeq = typeof seqId === 'number' ? seqId : this.sequenceId;
    if (!this.enabled || !this.isWebSpeechSupported()) {
      if (typeof onEnd === 'function') onEnd();
      return Promise.resolve(false);
    }

    return new Promise((resolve) => {
      let finished = false;
      let startWatchdog = null;

      const done = (ok = true) => {
        if (finished) return;
        finished = true;
        if (startWatchdog) {
          clearTimeout(startWatchdog);
          startWatchdog = null;
        }
        if (this.fallbackTimer) {
          clearTimeout(this.fallbackTimer);
          this.fallbackTimer = null;
        }
        this.setSpeakingState(false);
        if (expectedSeq === this.sequenceId && typeof onEnd === 'function') {
          onEnd();
        }
        resolve(ok);
      };

      try {
        const utter = new window.SpeechSynthesisUtterance(text);
        utter.lang = 'cs-CZ';
        if (this.voice) utter.voice = this.voice;
        utter.rate = 1.12;
        utter.pitch = 0.9;
        utter.volume = 1.0;

        utter.onstart = () => {
          if (expectedSeq !== this.sequenceId || !this.enabled) {
            done(false);
            return;
          }
          if (startWatchdog) {
            clearTimeout(startWatchdog);
            startWatchdog = null;
          }
          this.setSpeakingState(true);
          if (typeof onStart === 'function') onStart();
          const estMs = Math.min(40000, Math.max(6000, text.length * 160));
          this.fallbackTimer = setTimeout(() => done(true), estMs);
        };
        utter.onend = () => done(true);
        utter.onerror = () => done(false);

        startWatchdog = setTimeout(() => done(false), 4000);
        window.speechSynthesis.speak(utter);
      } catch {
        done(false);
      }
    });
  }

  async speakSingleAsync(text, { onStart, onEnd, seqId } = {}) {
    const expectedSeq = typeof seqId === 'number' ? seqId : this.sequenceId;
    if (!this.enabled || expectedSeq !== this.sequenceId) return false;

    await this.ensureStatusReady();
    if (!this.enabled || expectedSeq !== this.sequenceId) return false;

    if (this.piperAvailable && typeof fetch === 'function') {
      const controller = new AbortController();
      this.activeAbort = controller;
      const url = `/api/tts?text=${encodeURIComponent(text)}&preset=${TOMI_PRESET}`;

      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { 'ngrok-skip-browser-warning': '1' },
        });
        if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
        const source = res.headers.get('X-TTS-Source') || '';
        const contentType = res.headers.get('Content-Type') || '';
        const buf = await res.arrayBuffer();
        const isDiskCache =
          source === 'disk' ||
          source === 'edge' ||
          contentType.includes('audio/mpeg');
        if (controller.signal.aborted || expectedSeq !== this.sequenceId || !this.enabled) {
          return false;
        }
        await this.playAudioBuffer(buf, { isDiskCache, onStart, onEnd, seqId: expectedSeq });
        return true;
      } catch (err) {
        if (
          controller.signal.aborted ||
          err?.name === 'AbortError' ||
          expectedSeq !== this.sequenceId ||
          !this.enabled
        ) {
          return false;
        }
        return this.speakWebSpeech(text, { onStart, onEnd, seqId: expectedSeq });
      } finally {
        if (this.activeAbort === controller) this.activeAbort = null;
      }
    }

    return this.speakWebSpeech(text, { onStart, onEnd, seqId: expectedSeq });
  }

  speakSingleInternal(text, { onStart, onEnd } = {}) {
    if (!this.enabled) return false;
    this.speakSingleAsync(text, { onStart, onEnd, seqId: this.sequenceId });
    return true;
  }

  prefetch(rawParts) {
    if (!this.piperAvailable || typeof fetch !== 'function') return;
    const list = (Array.isArray(rawParts) ? rawParts : [rawParts])
      .map(cleanForSpeech)
      .filter(Boolean);
    let sent = 0;
    for (const text of list) {
      if (sent >= 4) break;
      if (this.prefetchedTexts.has(text)) continue;
      if (this.prefetchedTexts.size >= 150) {
        const oldest = this.prefetchedTexts.values().next().value;
        if (oldest !== undefined) this.prefetchedTexts.delete(oldest);
      }
      this.prefetchedTexts.add(text);
      sent += 1;
      const url = `/api/tts?text=${encodeURIComponent(text)}&preset=${TOMI_PRESET}`;
      fetch(url, { headers: { 'ngrok-skip-browser-warning': '1' } }).catch(() => {});
    }
  }

  speak(rawText, { isMuted = false, onStart, onEnd } = {}) {
    if (!this.enabled || isMuted) {
      if (typeof onEnd === 'function') onEnd();
      return false;
    }
    const text = cleanForSpeech(rawText);
    if (!text) {
      if (typeof onEnd === 'function') onEnd();
      return false;
    }

    this.stop();
    return this.speakSingleInternal(text, { onStart, onEnd });
  }

  speakSequence(rawParts, { isMuted = false, onStart, onPartStart, onEnd } = {}) {
    if (!this.enabled || isMuted) {
      if (typeof onEnd === 'function') onEnd();
      return false;
    }
    const parts = (Array.isArray(rawParts) ? rawParts : [])
      .map(cleanForSpeech)
      .filter(Boolean);
    if (parts.length === 0) {
      if (typeof onEnd === 'function') onEnd();
      return false;
    }
    if (parts.length === 1) {
      return this.speak(parts[0], {
        isMuted,
        onStart: () => {
          if (typeof onStart === 'function') onStart();
          if (typeof onPartStart === 'function') onPartStart(0, 1);
        },
        onEnd,
      });
    }

    this.stop();
    const mySeqId = this.sequenceId;
    let started = false;

    (async () => {
      for (let idx = 0; idx < parts.length; idx += 1) {
        if (mySeqId !== this.sequenceId || !this.enabled) return;
        // Warm-prefetch the next part while the current one plays (never plays early!)
        if (idx + 1 < parts.length) {
          this.prefetch([parts[idx + 1]]);
        }
        await this.speakSingleAsync(parts[idx], {
          seqId: mySeqId,
          onStart: () => {
            if (!started) {
              started = true;
              if (typeof onStart === 'function') onStart();
            }
            if (typeof onPartStart === 'function') onPartStart(idx, parts.length);
          },
        });
        if (mySeqId !== this.sequenceId || !this.enabled) return;
        if (idx + 1 < parts.length) {
          await new Promise((resolve) => setTimeout(resolve, 260));
        }
      }
      if (mySeqId === this.sequenceId && typeof onEnd === 'function') {
        onEnd();
      }
    })();

    return true;
  }
}

export const tts = new CzechTTS();
