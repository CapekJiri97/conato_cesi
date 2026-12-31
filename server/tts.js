'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

let MsEdgeTTS = null;
let OUTPUT_FORMAT = null;
try {
  ({ MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts'));
} catch {
  // msedge-tts optional; offline Piper fallback remains available
}

const DEFAULT_PIPER_BIN = path.join(__dirname, '..', 'tts', 'piper', 'piper.exe');
const DEFAULT_MODEL_PATH = path.join(__dirname, '..', 'tts', 'models', 'cs_CZ-jirka-medium.onnx');
const DEFAULT_DISK_CACHE_DIR = path.join(__dirname, '..', 'tts', 'cache');
const MAX_TEXT_LENGTH = 500;
const SYNTH_TIMEOUT_MS = 15000;
const DEFAULT_CACHE_SIZE = 120;

const EDGE_VOICE = 'cs-CZ-AntoninNeural';
const EDGE_PROFILES = [
  { id: 'paci_dry', rate: '+10%', pitch: '-8Hz' },
  { id: 'paci_deep_calm', rate: '+12%', pitch: '-10Hz' },
  { id: 'paci_snappy_deep', rate: '+16%', pitch: '-8Hz' },
];

const TTS_PRESETS = {
  tomi: {
    id: 'tomi',
    label: 'Tomi Paci',
    lengthScale: 0.94,
    noiseScale: 0.62,
    noiseW: 0.72,
    sentenceSilence: 0.28,
  },
};

function cleanForSpeech(raw) {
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

function phraseHash(raw) {
  const cleaned = cleanForSpeech(raw);
  return crypto.createHash('sha1').update(cleaned, 'utf8').digest('hex').slice(0, 16);
}

function pcmToWavBuffer(pcmBuffer, sampleRate = 22050, numChannels = 1, bitsPerSample = 16) {
  const data = Buffer.isBuffer(pcmBuffer) ? pcmBuffer : Buffer.from(pcmBuffer || []);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);

  return Buffer.concat([header, data]);
}

function readSampleRate(modelPath) {
  try {
    const cfgPath = `${modelPath}.json`;
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      const sr = Number(cfg?.audio?.sample_rate);
      if (Number.isFinite(sr) && sr >= 8000 && sr <= 96000) return sr;
    }
  } catch {
    // ignore malformed config and fall back to default
  }
  return 22050;
}

class PiperTTS {
  constructor(options = {}) {
    this.piperBin = options.piperBin || process.env.PIPER_BIN || DEFAULT_PIPER_BIN;
    this.modelPath = options.modelPath || process.env.PIPER_MODEL_PATH || DEFAULT_MODEL_PATH;
    this.cacheDir = options.cacheDir || process.env.TTS_CACHE_DIR || DEFAULT_DISK_CACHE_DIR;
    this.sampleRate = readSampleRate(this.modelPath);
    this.maxCacheEntries = options.maxCacheEntries || DEFAULT_CACHE_SIZE;
    this.enableEdge =
      options.enableEdge !== undefined
        ? Boolean(options.enableEdge)
        : Boolean(MsEdgeTTS && process.env.DISABLE_EDGE_TTS !== '1');
    this.edgeVoice = options.edgeVoice || EDGE_VOICE;
    this.edgeProfiles =
      Array.isArray(options.edgeProfiles) && options.edgeProfiles.length > 0
        ? options.edgeProfiles
        : EDGE_PROFILES;
    this.edgeProfileIdx = 0;
    this.edgeSynthesizer = options.edgeSynthesizer || null;
    this.cache = new Map();
    this.inFlight = new Map();
    this.queue = Promise.resolve();
  }

  hasEdge() {
    return Boolean(this.enableEdge && (this.edgeSynthesizer || MsEdgeTTS));
  }

  nextEdgeProfile() {
    const profile = this.edgeProfiles[this.edgeProfileIdx % this.edgeProfiles.length];
    this.edgeProfileIdx += 1;
    return profile;
  }

  async synthesizeWithEdge(cleanText, profile) {
    const spokenText = cleanText.replace(/!/g, '.').replace(/\.\.+/g, '.');
    if (typeof this.edgeSynthesizer === 'function') {
      return this.edgeSynthesizer(spokenText, profile);
    }
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 6000, synthesisTimeoutMs: 10000 });
    try {
      await tts.setMetadata(this.edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(spokenText, {
        rate: profile.rate,
        pitch: profile.pitch,
      });
      const chunks = [];
      await new Promise((resolve, reject) => {
        audioStream.on('data', (c) => chunks.push(c));
        audioStream.on('error', reject);
        audioStream.on('end', resolve);
      });
      return Buffer.concat(chunks);
    } finally {
      try {
        tts.close();
      } catch {
        // ignore close error
      }
    }
  }

  isAvailable() {
    try {
      return this.hasPiper() || this.hasEdge() || this.countDiskCacheFiles() > 0;
    } catch {
      return false;
    }
  }

  hasPiper() {
    try {
      return fs.existsSync(this.piperBin) && fs.existsSync(this.modelPath);
    } catch {
      return false;
    }
  }

  countDiskCacheFiles() {
    try {
      if (!this.cacheDir || !fs.existsSync(this.cacheDir)) return 0;
      return fs
        .readdirSync(this.cacheDir)
        .filter((f) => /\.(mp3|wav)$/i.test(f)).length;
    } catch {
      return 0;
    }
  }

  getDiskCacheEntry(cleanText) {
    if (!this.cacheDir || !fs.existsSync(this.cacheDir)) return null;
    const hash = phraseHash(cleanText);
    const candidates = [
      { file: `${hash}.mp3`, contentType: 'audio/mpeg' },
      { file: `${hash}.wav`, contentType: 'audio/wav' },
    ];
    for (const c of candidates) {
      const fullPath = path.join(this.cacheDir, c.file);
      if (fs.existsSync(fullPath)) {
        try {
          const audio = fs.readFileSync(fullPath);
          if (audio.length > 0) {
            return { audio, contentType: c.contentType, file: c.file, hash };
          }
        } catch {
          // ignore unreadable cache file
        }
      }
    }
    return null;
  }

  getStatus() {
    const piperReady = this.hasPiper();
    const edgeReady = this.hasEdge();
    const diskCacheCount = this.countDiskCacheFiles();
    const available = piperReady || edgeReady || diskCacheCount > 0;
    if (piperReady && !this.sampleRate) {
      this.sampleRate = readSampleRate(this.modelPath);
    }
    let engine = 'none';
    if (edgeReady && piperReady) engine = 'edge+piper';
    else if (edgeReady) engine = 'edge';
    else if (piperReady) engine = 'piper';
    else if (diskCacheCount > 0) engine = 'disk-cache';

    return {
      available,
      engine,
      model: path.basename(this.modelPath),
      sampleRate: this.sampleRate,
      diskCacheCount,
      edgeAvailable: edgeReady,
      edgeVoice: edgeReady ? this.edgeVoice : null,
      edgeProfiles: this.edgeProfiles.map((p) => p.id),
      presets: Object.values(TTS_PRESETS),
    };
  }

  getFromCache(key) {
    if (!this.cache.has(key)) return null;
    const val = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, val);
    return val;
  }

  setCache(key, buffer) {
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, buffer);
    if (this.cache.size > this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
  }

  async synthesize(rawText, { preset = 'tomi' } = {}) {
    const cleanText = cleanForSpeech(rawText).slice(0, MAX_TEXT_LENGTH);

    if (!cleanText) {
      throw new Error('Chybí text pro syntézu.');
    }

    // 1. Check pre-generated cloned voice cache (tts/cache/<hash>.mp3 or .wav)
    const diskHit = this.getDiskCacheEntry(cleanText);
    if (diskHit) {
      return {
        audio: diskHit.audio,
        wav: diskHit.audio,
        contentType: diskHit.contentType,
        cached: true,
        source: 'disk',
        elapsedMs: 0,
        preset: 'tomi',
      };
    }

    const presetObj = Object.prototype.hasOwnProperty.call(TTS_PRESETS, preset)
      ? TTS_PRESETS[preset]
      : TTS_PRESETS.tomi;
    const cacheKey = `${presetObj.id}:${cleanText}`;

    // 2. Check in-memory LRU cache (Edge MP3 or Piper WAV)
    const cachedEntry = this.getFromCache(cacheKey);
    if (cachedEntry) {
      return {
        audio: cachedEntry.audio,
        wav: cachedEntry.audio,
        contentType: cachedEntry.contentType,
        cached: true,
        source: 'memory',
        elapsedMs: 0,
        preset: presetObj.id,
      };
    }

    // 3. Online Microsoft Edge Neural TTS (cs-CZ-AntoninNeural rotating 3 Paci profiles)
    if (this.hasEdge()) {
      if (this.inFlight.has(cacheKey)) {
        try {
          const shared = await this.inFlight.get(cacheKey);
          if (shared) return { ...shared, cached: true };
        } catch {
          // Fall through to local Piper fallback below
        }
      } else {
        const profile = this.nextEdgeProfile();
        const startedAt = Date.now();
        const edgePromise = (async () => {
          const mp3 = await this.synthesizeWithEdge(cleanText, profile);
          if (Buffer.isBuffer(mp3) && mp3.length > 0) {
            this.setCache(cacheKey, { audio: mp3, contentType: 'audio/mpeg', origin: 'edge' });
            return {
              audio: mp3,
              wav: mp3,
              contentType: 'audio/mpeg',
              cached: false,
              source: 'edge',
              profile: profile.id,
              elapsedMs: Date.now() - startedAt,
              preset: presetObj.id,
            };
          }
          return null;
        })();
        this.inFlight.set(cacheKey, edgePromise);
        try {
          const edgeRes = await edgePromise;
          if (edgeRes) return edgeRes;
        } catch {
          // Offline / timeout -> fall through cleanly to local Piper fallback
        } finally {
          if (this.inFlight.get(cacheKey) === edgePromise) {
            this.inFlight.delete(cacheKey);
          }
        }
      }
    }

    // 4. Offline local Piper Jirka fallback
    if (!this.hasPiper()) {
      throw new Error('Lokální Piper TTS ani Edge TTS nejsou dostupné.');
    }

    const job = () =>
      new Promise((resolve, reject) => {
        const doubleCheck = this.getFromCache(cacheKey);
        if (doubleCheck) {
          resolve({
            audio: doubleCheck.audio,
            wav: doubleCheck.audio,
            contentType: doubleCheck.contentType,
            cached: true,
            source: 'memory',
            elapsedMs: 0,
            preset: presetObj.id,
          });
          return;
        }

        const startedAt = Date.now();
        const piperDir = path.dirname(this.piperBin);
        const relModel = path.relative(piperDir, this.modelPath);
        const modelArg =
          relModel && !/[^\x00-\x7F]/.test(relModel) ? relModel : this.modelPath;
        const args = ['--model', modelArg];
        if (fs.existsSync(path.join(piperDir, 'espeak-ng-data'))) {
          args.push('--espeak_data', 'espeak-ng-data');
        }
        args.push(
          '--output_raw',
          '--length_scale',
          String(presetObj.lengthScale),
          '--noise_scale',
          String(presetObj.noiseScale),
          '--noise_w',
          String(presetObj.noiseW),
          '--sentence_silence',
          String(presetObj.sentenceSilence)
        );

        const child = spawn(this.piperBin, args, {
          cwd: piperDir,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        const stdoutChunks = [];
        const stderrChunks = [];
        let settled = false;

        const finishErr = (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try {
            if (!child.killed) child.kill();
          } catch {
            // ignore
          }
          reject(err);
        };

        const timer = setTimeout(() => {
          finishErr(new Error('Syntéza Piper TTS vypršela (timeout).'));
        }, SYNTH_TIMEOUT_MS);

        child.stdin.on('error', () => {});
        child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
        child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
        child.on('error', (err) => finishErr(err));
        child.on('close', (code) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);

          const pcm = Buffer.concat(stdoutChunks);
          if (code !== 0 || pcm.length === 0) {
            const stderrText = Buffer.concat(stderrChunks).toString('utf8').trim();
            reject(
              new Error(
                `Piper TTS selhal (kód ${code})${stderrText ? `: ${stderrText.slice(0, 200)}` : ''}`
              )
            );
            return;
          }

          const wav = pcmToWavBuffer(pcm, readSampleRate(this.modelPath));
          this.setCache(cacheKey, { audio: wav, contentType: 'audio/wav', origin: 'piper' });
          resolve({
            audio: wav,
            wav,
            contentType: 'audio/wav',
            cached: false,
            source: 'piper',
            elapsedMs: Date.now() - startedAt,
            preset: presetObj.id,
          });
        });

        try {
          // Tone down excited exclamation intonation only for Piper stdin (keeps phraseHash & disk cache intact)
          const piperText = cleanText.replace(/!/g, '.').replace(/\.\.+/g, '.');
          child.stdin.write(Buffer.from(`${piperText}\n`, 'utf8'));
          child.stdin.end();
        } catch (err) {
          finishErr(err);
        }
      });

    const resultPromise = this.queue.then(job, job);
    this.queue = resultPromise.catch(() => {});
    return resultPromise;
  }
}

function createDefaultTts() {
  return new PiperTTS();
}

module.exports = {
  PiperTTS,
  TTS_PRESETS,
  EDGE_VOICE,
  EDGE_PROFILES,
  DEFAULT_DISK_CACHE_DIR,
  cleanForSpeech,
  phraseHash,
  pcmToWavBuffer,
  createDefaultTts,
};
