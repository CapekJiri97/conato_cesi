'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  pcmToWavBuffer,
  PiperTTS,
  TTS_PRESETS,
  EDGE_VOICE,
  EDGE_PROFILES,
  phraseHash,
  cleanForSpeech,
} = require('../server/tts');
const { createAppServer } = require('../server/index');

test('pcmToWavBuffer produces a valid 44-byte RIFF/WAVE header', () => {
  const pcm = Buffer.alloc(4410, 0x11);
  const wav = pcmToWavBuffer(pcm, 22050, 1, 16);
  assert.equal(wav.length, 44 + pcm.length);
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 22050);
  assert.equal(wav.readUInt32LE(40), pcm.length);
});

test('phraseHash matches cleaned text deterministically', () => {
  const a = phraseHash('„Tady Tomi Paci!“ 🎙️');
  const b = phraseHash('Tady Tomi Paci!');
  assert.equal(a, b);
  assert.equal(a.length, 16);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(cleanForSpeech('2× body'), '2× body');
  assert.equal(cleanForSpeech('×2'), 'krát dva');
});

test('PiperTTS prefers pre-generated tts/cache/<hash>.mp3 disk cache with zero synthesis', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cntc-tts-cache-'));
  try {
    const sampleText = 'Tady Tomi Paci, test cache!';
    const fakeMp3 = Buffer.from('ID3-FAKE-MP3-PAYLOAD-BYTES');
    const mp3Path = path.join(tmpDir, `${phraseHash(sampleText)}.mp3`);
    fs.writeFileSync(mp3Path, fakeMp3);

    const tts = new PiperTTS({
      piperBin: path.join(tmpDir, 'nonexistent.exe'),
      modelPath: path.join(tmpDir, 'nonexistent.onnx'),
      cacheDir: tmpDir,
      enableEdge: false,
    });

    assert.equal(tts.isAvailable(), true);
    const status = tts.getStatus();
    assert.equal(status.diskCacheCount, 1);
    assert.equal(status.engine, 'disk-cache');

    const res = await tts.synthesize(sampleText);
    assert.equal(res.source, 'disk');
    assert.equal(res.cached, true);
    assert.equal(res.contentType, 'audio/mpeg');
    assert.deepEqual(res.audio, fakeMp3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Local PiperTTS synthesizes valid Czech WAV for Tomi Paci preset and caches repeat calls', async () => {
  const tts = new PiperTTS({ enableEdge: false });
  assert.equal(tts.isAvailable(), true, 'Piper binary and cs_CZ-jirka-medium model must be installed');
  const status = tts.getStatus();
  assert.equal(status.engine, 'piper');
  assert.ok(TTS_PRESETS.tomi);

  const first = await tts.synthesize('Ahoj, tady Tomi Paci! Žluťoučký kůň úpěl.', { preset: 'tomi' });
  assert.equal(first.cached, false);
  assert.equal(first.source, 'piper');
  assert.equal(first.wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(first.wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.ok(first.wav.length > 10000, `Expected WAV > 10 KB, got ${first.wav.length}`);

  const second = await tts.synthesize('Ahoj, tady Tomi Paci! Žluťoučký kůň úpěl.', { preset: 'tomi' });
  assert.equal(second.cached, true);
  assert.equal(second.source, 'memory');
  assert.equal(second.wav.length, first.wav.length);
});

test('Express /api/tts/status and /api/tts endpoints work end-to-end (including disk cache headers)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cntc-tts-srv-'));
  const cachedText = 'Ahoj z disku!';
  const fakeMp3 = Buffer.from('ID3-DISK-TEST');
  fs.writeFileSync(path.join(tmpDir, `${phraseHash(cachedText)}.mp3`), fakeMp3);

  const srv = createAppServer({
    port: 0,
    readOnlyQuestions: true,
    tts: new PiperTTS({ cacheDir: tmpDir, enableEdge: false }),
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const statusRes = await fetch(`${baseUrl}/api/tts/status`);
    assert.equal(statusRes.status, 200);
    const status = await statusRes.json();
    assert.equal(status.available, true);
    assert.equal(status.diskCacheCount, 1);

    const badRes = await fetch(`${baseUrl}/api/tts`);
    assert.equal(badRes.status, 400);

    // Disk cache hit -> audio/mpeg + X-TTS-Source: disk
    const diskRes = await fetch(`${baseUrl}/api/tts?text=${encodeURIComponent(cachedText)}`);
    assert.equal(diskRes.status, 200);
    assert.ok((diskRes.headers.get('content-type') || '').includes('audio/mpeg'));
    assert.equal(diskRes.headers.get('x-tts-source'), 'disk');
    assert.deepEqual(Buffer.from(await diskRes.arrayBuffer()), fakeMp3);

    // Uncached text -> Piper WAV
    const wavRes = await fetch(`${baseUrl}/api/tts?text=Ahoj&preset=tomi`);
    assert.equal(wavRes.status, 200);
    assert.ok((wavRes.headers.get('content-type') || '').includes('audio/wav'));
    assert.equal(wavRes.headers.get('x-tts-source'), 'piper');
    const buf = Buffer.from(await wavRes.arrayBuffer());
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.ok(buf.length > 5000);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Edge TTS rotates across 3 Paci profiles and caches MP3 responses in memory', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cntc-edge-test-'));
  const seenProfiles = [];
  const seenTexts = [];
  try {
    const tts = new PiperTTS({
      cacheDir: tmpDir,
      enableEdge: true,
      edgeSynthesizer: async (text, profile) => {
        seenTexts.push(text);
        seenProfiles.push(profile.id);
        return Buffer.from(`MP3-${profile.id}-${text}`);
      },
    });
    assert.equal(tts.edgeVoice, EDGE_VOICE);
    assert.equal(EDGE_PROFILES.length, 3);
    assert.equal(tts.getStatus().edgeAvailable, true);
    assert.equal(tts.getStatus().engine, 'edge+piper');

    const r1 = await tts.synthesize('První věta!');
    const r2 = await tts.synthesize('Druhá věta.');
    const r3 = await tts.synthesize('Třetí věta.');
    const r4 = await tts.synthesize('Čtvrtá věta.');
    const r1Cached = await tts.synthesize('První věta!');

    assert.equal(r1.source, 'edge');
    assert.equal(r1.contentType, 'audio/mpeg');
    assert.deepEqual(seenProfiles, ['paci_dry', 'paci_deep_calm', 'paci_snappy_deep', 'paci_dry']);
    assert.equal(seenTexts[0], 'První věta.');
    assert.equal(r1Cached.source, 'memory');
    assert.equal(r1Cached.cached, true);
    assert.equal(r1Cached.contentType, 'audio/mpeg');
    assert.deepEqual(r1Cached.audio, r1.audio);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Edge TTS uses faster positive rates and deduplicates concurrent requests', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cntc-edge-dedup-'));
  let synthCalls = 0;
  try {
    for (const p of EDGE_PROFILES) {
      assert.match(p.rate, /^\+\d+%$/, `Expected positive speedup rate for ${p.id}, got ${p.rate}`);
    }
    const tts = new PiperTTS({
      cacheDir: tmpDir,
      enableEdge: true,
      edgeSynthesizer: async (text, profile) => {
        synthCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 40));
        return Buffer.from(`MP3-${profile.id}-${text}`);
      },
    });
    const [a, b] = await Promise.all([
      tts.synthesize('Stejný text najednou.'),
      tts.synthesize('Stejný text najednou.'),
    ]);
    assert.equal(synthCalls, 1, 'Expected concurrent synthesize calls to deduplicate');
    assert.equal(a.source, 'edge');
    assert.equal(b.source, 'edge');
    assert.equal(b.cached, true);
    assert.deepEqual(a.audio, b.audio);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Edge TTS failure gracefully falls back to offline Piper Jirka WAV', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cntc-edge-fb-'));
  try {
    const tts = new PiperTTS({
      cacheDir: tmpDir,
      enableEdge: true,
      edgeSynthesizer: async () => {
        throw new Error('offline');
      },
    });
    const res = await tts.synthesize('Test záložního hlasu.', { preset: 'tomi' });
    assert.equal(res.source, 'piper');
    assert.equal(res.contentType, 'audio/wav');
    assert.equal(res.wav.subarray(0, 4).toString('ascii'), 'RIFF');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
