const MUTE_KEY = 'cntc_muted';
const MUSIC_BASE_VOLUME = 0.28;
const MUSIC_DUCK_FACTOR = 0.2;

export const MUSIC_CUES = {
  game_start: { file: 'Quiz Time!.mp3', maxDurationMs: 16000, fadeOutMs: 1400, priority: 'high', volume: 0.28 },
  faceoff: { file: 'Hokejový pochod.mp3', maxDurationMs: 24000, fadeOutMs: 1600, priority: 'high', volume: 0.28 },
  final_round: { file: 'Hokejový pochod.mp3', maxDurationMs: 22000, fadeOutMs: 1600, priority: 'high', volume: 0.28 },
  last_chance: { file: 'Bare Pulse.mp3', maxDurationMs: 15000, fadeOutMs: 1400, priority: 'normal', volume: 0.24 },
  steal_attempt: { file: 'One-Handed Motif.mp3', maxDurationMs: 18000, fadeOutMs: 1400, priority: 'high', volume: 0.28 },
  big_streak: { file: 'One-Handed Motif.mp3', maxDurationMs: 12000, fadeOutMs: 1200, priority: 'normal', volume: 0.25 },
  lead_change: { file: 'Modest Victory.mp3', maxDurationMs: 11000, fadeOutMs: 1200, priority: 'normal', volume: 0.26 },
  board_cleared: { file: 'Game Over!.mp3', maxDurationMs: 16000, fadeOutMs: 1400, priority: 'high', volume: 0.28 },
  all_missed: { file: 'Game Over.mp3', maxDurationMs: 13000, fadeOutMs: 1200, priority: 'high', volume: 0.28, allowOverlap: true },
  three_strikes: { file: 'Game Over.mp3', maxDurationMs: 12000, fadeOutMs: 1200, priority: 'high', volume: 0.28 },
  banter: { file: 'Game Over (1).mp3', maxDurationMs: 26000, fadeOutMs: 1800, priority: 'high', volume: 0.25 },
  standings: { file: 'Level Complete.mp3', maxDurationMs: 18000, fadeOutMs: 1600, priority: 'normal', volume: 0.24 },
  game_over: { file: 'Soft 8-Baby.mp3', maxDurationMs: 28000, fadeOutMs: 2600, priority: 'high', volume: 0.26 },
};

class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(MUTE_KEY) === '1';
    this.manifest = {};
    this.musicFiles = {};
    this.manifestLoaded = false;
    this.musicEnabled = true;
    this.currentMusicVol = MUSIC_BASE_VOLUME;
    this.musicAudio = null;
    this.activeMusicAudios = new Set();
    this.audioFadeTimers = new WeakMap();
    this.audioStopTimers = new WeakMap();
    this.musicDucking = false;
    this.musicStopTimer = null;
    this.lastCueStartedAt = 0;
    this.activeSfx = new Set();
    this.loadManifest();
    this.installUnlockListener();
  }

  installUnlockListener() {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      if (!this.muted) {
        this.ensureContext();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  async loadManifest() {
    if (typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/audio-manifest', {
        headers: { 'ngrok-skip-browser-warning': '1' },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data === 'object') {
        if (data.files && typeof data.files === 'object') this.manifest = data.files;
        if (data.music && typeof data.music === 'object') this.musicFiles = data.music;
        this.manifestLoaded = true;
      }
    } catch {
      this.manifestLoaded = true;
    }
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(value) {
    this.muted = Boolean(value);
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    if (this.muted) {
      this.stopAllSfx();
      this.stopMusic({ fadeMs: 120 });
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  resolveTrackUrl(names) {
    const list = Array.isArray(names) ? names : [names];
    for (const name of list) {
      if (name && this.manifest[name]) return this.manifest[name];
    }
    return null;
  }

  stopAllSfx() {
    for (const a of this.activeSfx) {
      try {
        a.pause();
        a.currentTime = 0;
      } catch {
        // ignore
      }
    }
    this.activeSfx.clear();
  }

  playSfx(names, fallbackFn, { volume = 0.85 } = {}) {
    if (this.muted) return false;
    const url = this.resolveTrackUrl(names);
    if (url && typeof Audio !== 'undefined') {
      try {
        const audio = new Audio(url);
        audio.volume = Math.max(0, Math.min(1, volume));
        this.activeSfx.add(audio);
        const cleanup = () => this.activeSfx.delete(audio);
        audio.addEventListener('ended', cleanup, { once: true });
        audio.addEventListener('error', () => {
          cleanup();
          if (typeof fallbackFn === 'function') fallbackFn();
        }, { once: true });
        audio.play().catch(() => {
          cleanup();
          if (typeof fallbackFn === 'function') fallbackFn();
        });
        return true;
      } catch {
        // fall through to synthesized tone
      }
    }
    if (typeof fallbackFn === 'function') fallbackFn();
    return false;
  }

  getTargetMusicVolume() {
    if (this.muted || !this.musicEnabled) return 0;
    const base = this.currentMusicVol || MUSIC_BASE_VOLUME;
    return this.musicDucking ? base * MUSIC_DUCK_FACTOR : base;
  }

  clearAudioTimers(audio) {
    if (!audio) return;
    const fadeId = this.audioFadeTimers.get(audio);
    if (fadeId) {
      clearInterval(fadeId);
      this.audioFadeTimers.delete(audio);
    }
    const stopId = this.audioStopTimers.get(audio);
    if (stopId) {
      clearTimeout(stopId);
      this.audioStopTimers.delete(audio);
    }
  }

  killAllMusicNow() {
    if (this.musicStopTimer) {
      clearTimeout(this.musicStopTimer);
      this.musicStopTimer = null;
    }
    for (const a of Array.from(this.activeMusicAudios)) {
      this.clearAudioTimers(a);
      try {
        a.pause();
        a.currentTime = 0;
      } catch {
        // ignore
      }
      this.activeMusicAudios.delete(a);
    }
    this.musicAudio = null;
  }

  fadeMusicTo(audio, targetVol, durationMs = 350, onDone = null) {
    if (!audio) {
      if (onDone) onDone();
      return;
    }
    const prevFade = this.audioFadeTimers.get(audio);
    if (prevFade) {
      clearInterval(prevFade);
      this.audioFadeTimers.delete(audio);
    }
    const startVol = audio.volume;
    const steps = Math.max(1, Math.round(durationMs / 35));
    let i = 0;
    const timer = setInterval(() => {
      i += 1;
      const t = Math.min(1, i / steps);
      try {
        audio.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * t));
      } catch {
        // ignore
      }
      if (t >= 1) {
        clearInterval(timer);
        if (this.audioFadeTimers.get(audio) === timer) {
          this.audioFadeTimers.delete(audio);
        }
        if (onDone) onDone();
      }
    }, 35);
    this.audioFadeTimers.set(audio, timer);
  }

  setMusicDucking(ducked) {
    const next = Boolean(ducked);
    if (this.musicDucking === next) return;
    this.musicDucking = next;
    if (!this.muted && this.musicEnabled) {
      for (const a of this.activeMusicAudios) {
        const base = typeof a._baseVol === 'number' ? a._baseVol : this.currentMusicVol;
        const target = next ? base * MUSIC_DUCK_FACTOR : base;
        this.fadeMusicTo(a, target, next ? 160 : 320);
      }
    }
  }

  stopMusic({ fadeMs = 320 } = {}) {
    if (this.musicStopTimer) {
      clearTimeout(this.musicStopTimer);
      this.musicStopTimer = null;
    }
    if (fadeMs <= 0) {
      this.killAllMusicNow();
      return;
    }
    const audios = Array.from(this.activeMusicAudios);
    this.musicAudio = null;
    for (const old of audios) {
      const stopId = this.audioStopTimers.get(old);
      if (stopId) {
        clearTimeout(stopId);
        this.audioStopTimers.delete(old);
      }
      this.fadeMusicTo(old, 0, fadeMs, () => {
        this.clearAudioTimers(old);
        this.activeMusicAudios.delete(old);
        try {
          old.pause();
          old.currentTime = 0;
        } catch {
          // ignore
        }
      });
    }
  }

  playMusicCue(
    filename,
    {
      maxDurationMs = 15000,
      fadeInMs = 250,
      fadeOutMs = 1400,
      volume = MUSIC_BASE_VOLUME,
      cooldownMs = 9000,
      priority = 'normal',
      allowOverlap = false,
    } = {}
  ) {
    if (!this.musicEnabled || this.muted || !filename || typeof Audio === 'undefined') return false;
    const url = this.musicFiles[filename];
    if (!url) return false;

    const now = Date.now();
    if (priority !== 'high' && now - this.lastCueStartedAt < cooldownMs) {
      return false;
    }

    if (!allowOverlap) {
      // Immediately kill every running music track so two songs never overlap
      this.killAllMusicNow();
    }
    this.currentMusicVol = volume;
    this.lastCueStartedAt = now;

    const audio = new Audio(url);
    audio.loop = false;
    audio.volume = 0;
    audio._baseVol = volume;
    this.activeMusicAudios.add(audio);
    if (!allowOverlap) {
      this.musicAudio = audio;
    }

    const clearOnEnd = () => {
      this.clearAudioTimers(audio);
      this.activeMusicAudios.delete(audio);
      if (this.musicAudio === audio) {
        this.musicAudio = null;
      }
    };
    audio.addEventListener('ended', clearOnEnd, { once: true });
    audio.addEventListener('error', clearOnEnd, { once: true });

    audio.play().then(() => {
      if (!this.activeMusicAudios.has(audio)) return;
      const targetVol = this.musicDucking ? volume * MUSIC_DUCK_FACTOR : volume;
      this.fadeMusicTo(audio, targetVol, fadeInMs);
      const fadeDelay = Math.max(400, maxDurationMs - fadeOutMs);
      const stopId = setTimeout(() => {
        if (!this.activeMusicAudios.has(audio)) return;
        this.fadeMusicTo(audio, 0, fadeOutMs, () => {
          clearOnEnd();
          try {
            audio.pause();
            audio.currentTime = 0;
          } catch {
            // ignore
          }
        });
      }, fadeDelay);
      this.audioStopTimers.set(audio, stopId);
      if (this.musicAudio === audio) {
        this.musicStopTimer = stopId;
      }
    }).catch(() => {
      clearOnEnd();
    });

    return true;
  }

  playEventMusic(eventName) {
    const cue = MUSIC_CUES[eventName];
    if (!cue) return false;
    return this.playMusicCue(cue.file, cue);
  }

  // Legacy helper kept as a no-op so nothing continuously loops BGM anymore
  setMusic() {
    this.stopMusic({ fadeMs: 260 });
  }

  tone(freq, duration, type = 'sine', volume = 0.12, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playIntro() {
    this.playSfx('intro', () => {
      [392, 523.25, 659.25, 783.99].forEach((n, i) => {
        this.tone(n, 0.22, 'triangle', 0.1, i * 0.08);
      });
    });
  }

  playRoundStart() {
    this.playSfx('round_start', () => {
      this.tone(523.25, 0.12, 'triangle', 0.09, 0);
      this.tone(783.99, 0.18, 'triangle', 0.1, 0.09);
    });
  }

  playJoin() {
    this.playSfx('join', () => {
      this.tone(523.25, 0.1, 'triangle', 0.08, 0);
      this.tone(659.25, 0.14, 'triangle', 0.08, 0.07);
    });
  }

  playBuzz() {
    this.playSfx('buzz', () => {
      this.tone(660, 0.12, 'square', 0.12, 0);
      this.tone(880, 0.24, 'sawtooth', 0.14, 0.08);
    });
  }

  playGo() {
    this.playSfx('go', () => {
      this.tone(880, 0.1, 'triangle', 0.14, 0);
      this.tone(1174.66, 0.22, 'triangle', 0.15, 0.07);
    });
  }

  playFlip() {
    this.playSfx('hit', () => {
      this.tone(587.33, 0.12, 'triangle', 0.12, 0);
      this.tone(880, 0.22, 'triangle', 0.12, 0.08);
    });
  }

  playTopAnswer() {
    this.playSfx(['top_answer', 'hit'], () => {
      [587.33, 739.99, 880, 1174.66].forEach((n, i) => {
        this.tone(n, 0.18, 'triangle', 0.12, i * 0.06);
      });
    });
  }

  playCollision() {
    this.playSfx('collision', () => {
      this.tone(440, 0.15, 'sawtooth', 0.09, 0);
      this.tone(330, 0.18, 'sawtooth', 0.09, 0.1);
      this.tone(523.25, 0.22, 'triangle', 0.1, 0.2);
    });
  }

  playMiss() {
    this.playSfx(['wrong', 'miss'], () => {
      this.tone(180, 0.28, 'sawtooth', 0.1, 0);
      this.tone(135, 0.32, 'sawtooth', 0.08, 0.12);
    });
  }

  playStrike() {
    this.playSfx(['strike', 'wrong'], () => {
      this.tone(130, 0.38, 'sawtooth', 0.14, 0);
      this.tone(98, 0.45, 'square', 0.09, 0.06);
    });
  }

  playStreak() {
    this.playSfx('streak', () => {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((n, i) => {
        this.tone(n, 0.18, 'triangle', 0.11, i * 0.065);
      });
    });
  }

  playLeadChange() {
    this.playSfx('lead_change', () => {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this.tone(n, 0.22, 'triangle', 0.13, i * 0.075);
      });
      this.tone(1567.98, 0.42, 'triangle', 0.1, 0.32);
    });
  }

  playStealSuccess() {
    this.playSfx(['steal_success', 'fanfare'], () => {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this.tone(n, 0.32, 'triangle', 0.12, i * 0.1);
      });
      this.tone(1046.5, 0.65, 'triangle', 0.12, 0.45);
    });
  }

  playStealFail() {
    this.playSfx(['steal_fail', 'wrong'], () => {
      this.tone(196, 0.25, 'sawtooth', 0.11, 0);
      this.tone(146.83, 0.35, 'sawtooth', 0.1, 0.14);
    });
  }

  playSkip() {
    this.playSfx('skip', () => {
      this.tone(440, 0.1, 'triangle', 0.08, 0);
      this.tone(330, 0.12, 'triangle', 0.08, 0.07);
    });
  }

  playTick() {
    this.playSfx('tick', () => {
      this.tone(920, 0.05, 'sine', 0.05, 0);
    }, { volume: 0.55 });
  }

  playFanfare() {
    this.playSfx('fanfare', () => {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this.tone(n, 0.32, 'triangle', 0.12, i * 0.1);
      });
      this.tone(1046.5, 0.65, 'triangle', 0.12, 0.45);
      this.tone(1318.5, 0.65, 'triangle', 0.08, 0.45);
      this.tone(783.99, 0.65, 'triangle', 0.08, 0.45);
    });
  }
}

export const sound = new SoundFX();
