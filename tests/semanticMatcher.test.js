'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { io: ioClient } = require('socket.io-client');
const { matchAnswerDetailed } = require('../server/matcher');
const { SemanticMatcher } = require('../server/semanticMatcher');
const { createAppServer } = require('../server/index');

const sampleQuestion = {
  id: 901,
  question: 'Co dělají rodiče, když chtějí mít volný večer?',
  tags: ['rodina', 'zivot'],
  answers: [
    { text: 'Dají děti na hlídání babičce', points: 45, aliases: ['hlidani u babicky', 'odvezou k babicce'] },
    { text: 'Koukají na televizi', points: 25, aliases: ['divaji se na tv', 'sleduji film'] },
    { text: 'Otevřou si láhev vína', points: 18, aliases: ['piji vino', 'vino'] },
    { text: 'Jdou spát', points: 12, aliases: ['spi', 'spanek'] },
  ],
};

function makeUnitVec(arr) {
  const norm = Math.sqrt(arr.reduce((s, x) => s + x * x, 0)) || 1;
  return arr.map((x) => x / norm);
}

test('Layer 1: unambiguous single-word shorthand matches as borderline and flags over-eager contains for verification', () => {
  // "Babička" -> "Dají děti na hlídání babičce" (unambiguous single-word shorthand!)
  const res = matchAnswerDetailed('Babička', sampleQuestion.answers, {
    questionText: sampleQuestion.question,
  });
  assert.ok(res.match, 'Expected "Babička" to match shorthand');
  assert.equal(res.match.answerIndex, 0);
  assert.equal(res.match.matchType, 'shorthand');
  assert.equal(res.confidence, 'borderline');
  assert.equal(res.needsVerification, true);

  // Ambiguous shorthand when TWO board answers share the stem must NOT auto-match
  const ambigAnswers = [
    { text: 'Dají děti k babičce', points: 60, aliases: [] },
    { text: 'Jedou na oběd k babičce', points: 40, aliases: [] },
  ];
  const ambigRes = matchAnswerDetailed('Babička', ambigAnswers, {
    questionText: 'Co dělají o víkendu?',
  });
  assert.equal(ambigRes.match, null);

  // Exact match is certain (skips Layers 2 & 3!)
  const exactRes = matchAnswerDetailed('Jdou spát', sampleQuestion.answers, {
    questionText: sampleQuestion.question,
  });
  assert.equal(exactRes.match?.answerIndex, 3);
  assert.equal(exactRes.confidence, 'certain');
  assert.equal(exactRes.needsVerification, false);

  // Negated contains ("nesnáším víno vůbec") is immediately blocked by Layer 1 negation guard (sent to Layer 3 as null)
  const negRes = matchAnswerDetailed('nesnáším víno vůbec', sampleQuestion.answers, {
    questionText: sampleQuestion.question,
  });
  assert.equal(negRes.match, null);
  assert.equal(negRes.negationSuspected, true);
  assert.equal(negRes.needsVerification, true);

  // Over-eager non-negated contains ("červené sladké víno z moravy") is flagged as borderline so Layer 2/3 can verify it
  const containsRes = matchAnswerDetailed('červené sladké víno z moravy', sampleQuestion.answers, {
    questionText: sampleQuestion.question,
  });
  assert.equal(containsRes.match?.answerIndex, 2);
  assert.equal(containsRes.match?.matchType, 'contains');
  assert.equal(containsRes.confidence, 'borderline');
  assert.equal(containsRes.needsVerification, true);

  // Tightened Layer 1: phonetic / phonetic_stem / token_fuzzy must be verified by Layer 2/3
  const phoneticRes = matchAnswerDetailed('jdou spát', [{ text: 'Jdou spát', aliases: [] }]);
  assert.equal(phoneticRes.confidence, 'certain');

  const filmAnswers = [{ text: 'Pelíšky', aliases: [] }];
  const phonFilm = matchAnswerDetailed('pelysky', filmAnswers);
  assert.equal(phonFilm.match?.matchType, 'phonetic');
  assert.equal(phonFilm.confidence, 'borderline');
  assert.equal(phonFilm.needsVerification, true);

  const tokenFuzzyAnswers = [{ text: 'Teplé oblečení', aliases: [] }];
  const tfRes = matchAnswerDetailed('teple oblecni', tokenFuzzyAnswers);
  assert.equal(tfRes.match?.matchType, 'token_fuzzy');
  assert.equal(tfRes.confidence, 'borderline');
  assert.equal(tfRes.needsVerification, true);
});

test('Layer 2 (ONNX offline): confirms shorthand, rejects over-eager contains, rescues high-margin paraphrase', async () => {
  const vecMap = {
    'passage: Dají děti na hlídání babičce': makeUnitVec([1, 0, 0, 0]),
    'passage: Koukají na televizi': makeUnitVec([0, 1, 0, 0]),
    'passage: Otevřou si láhev vína': makeUnitVec([0, 0, 1, 0]),
    'passage: Jdou spát': makeUnitVec([0, 0, 0, 1]),
    // Shorthand "Babička" -> sim ~0.85 with answer 0 -> confirmed
    'query: Babička': makeUnitVec([0.85, 0.2, 0.1, 0.1]),
    // Over-eager contains "nesnáším víno vůbec" -> true unit cosine sim ~0.55 -> rejected!
    'query: nesnáším víno vůbec': makeUnitVec([0.48, 0.48, 0.55, 0.48]),
    // Strong paraphrase "čumí na bednu" -> sim ~0.94 with answer 1, clear margin -> rescued!
    'query: čumí na bednu': makeUnitVec([0.1, 0.94, 0.1, 0.1]),
    // Sibling / ambiguous guess -> high sim on TWO answers (small margin) -> NOT falsely accepted!
    'query: pivo u telky': makeUnitVec([0.1, 0.72, 0.70, 0.1]),
  };

  const sm = new SemanticMatcher({
    enableGemini: false,
    enableOnnx: true,
    persistCache: false,
    loadEnv: false,
    onnxEmbedder: async (texts) => texts.map((t) => vecMap[t] || makeUnitVec([0.25, 0.25, 0.25, 0.25])),
  });

  const entries = [
    {
      actorId: 'p1',
      rawText: 'Babička',
      autoMatch: { answerIndex: 0, score: 0.80, matchType: 'shorthand', confidence: 'borderline' },
      autoConfidence: 'borderline',
      needsVerification: true,
    },
    {
      actorId: 'p2',
      rawText: 'nesnáším víno vůbec',
      autoMatch: { answerIndex: 2, score: 0.85, matchType: 'contains', confidence: 'borderline' },
      autoConfidence: 'borderline',
      needsVerification: true,
    },
    {
      actorId: 'p3',
      rawText: 'čumí na bednu',
      autoMatch: null,
      autoConfidence: 'none',
      needsVerification: true,
    },
    {
      actorId: 'p4',
      rawText: 'pivo u telky',
      autoMatch: null,
      autoConfidence: 'none',
      needsVerification: true,
    },
  ];

  const updates = await sm.resolveEntries(sampleQuestion, entries);
  assert.equal(updates.get('p1')?.match?.answerIndex, 0);
  assert.equal(updates.get('p1')?.match?.matchType, 'shorthand+onnx');
  assert.equal(updates.get('p2')?.match, null, 'Over-eager Layer 1 contains should be rejected by ONNX');
  assert.equal(updates.get('p3')?.match?.answerIndex, 1);
  assert.equal(updates.get('p3')?.match?.matchType, 'onnx');
  assert.equal(updates.get('p4')?.match ?? null, null, 'Low-margin sibling guess must stay rejected');
});

test('Layer 2 (ONNX alias safety guard): keeps safe alias vectors and drops colliding alias vectors', async () => {
  const q = {
    id: 902,
    question: 'Co si dáte k pití?',
    answers: [
      { text: 'Pivo', points: 60, aliases: ['plzen', 'hroznovy napoj'] }, // 'hroznovy napoj' drifts toward Víno!
      { text: 'Víno', points: 40, aliases: ['cervene vino'] },
    ],
  };
  const vecs = {
    'passage: Pivo': makeUnitVec([1, 0]),
    'passage: plzen': makeUnitVec([0.96, 0.28]), // close to Pivo -> KEEP
    'passage: hroznovy napoj': makeUnitVec([0.2, 0.98]), // closer to Víno -> DROP!
    'passage: Víno': makeUnitVec([0, 1]),
    'passage: cervene vino': makeUnitVec([0.1, 0.99]), // close to Víno -> KEEP
  };
  const sm = new SemanticMatcher({
    enableGemini: false,
    enableOnnx: true,
    persistCache: false,
    loadEnv: false,
    onnxEmbedder: async (texts) => texts.map((t) => vecs[t] || makeUnitVec([0.5, 0.5])),
  });
  const grouped = await sm.getBoardVectors(q);
  // Answer 0 (Pivo): 1 primary + 1 safe alias ('plzen') = 2 vectors ('hroznovy napoj' dropped!)
  assert.equal(grouped[0].vectors.length, 2);
  // Answer 1 (Víno): 1 primary + 1 safe alias ('cervene vino') = 2 vectors
  assert.equal(grouped[1].vectors.length, 2);
});

test('Layer 3 (Gemini batch judge): skips certain matches, caches judgments to disk, and falls back to ONNX on error', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cntc-sem-cache-'));
  const cachePath = path.join(tmpDir, 'semantic_cache.json');
  let geminiCalls = 0;

  try {
    const sm = new SemanticMatcher({
      enableOnnx: false,
      enableGemini: true,
      apiKey: 'fake-key',
      cachePath,
      persistCache: true,
      loadEnv: false,
      geminiJudge: async ({ items }) => {
        geminiCalls += 1;
        // Certain Layer 1 entries must NEVER be sent to Gemini!
        assert.equal(items.some((i) => i.actorId === 'p_certain'), false);
        const out = new Map();
        for (const it of items) {
          if (it.rawText === 'čumí na bednu') out.set(it.actorId, { answerIndex: 1, reason: 'slang' });
          else out.set(it.actorId, { answerIndex: null, reason: 'jiný význam' });
        }
        return out;
      },
    });

    const entries = [
      {
        actorId: 'p_certain',
        rawText: 'Jdou spát',
        autoMatch: { answerIndex: 3, score: 1.0, matchType: 'exact', confidence: 'certain' },
        autoConfidence: 'certain',
        needsVerification: false,
      },
      {
        actorId: 'p_slang',
        rawText: 'čumí na bednu',
        autoMatch: null,
        autoConfidence: 'none',
        needsVerification: true,
      },
      {
        actorId: 'p_false',
        rawText: 'nesnáším víno vůbec',
        autoMatch: { answerIndex: 2, score: 0.85, matchType: 'contains', confidence: 'borderline' },
        autoConfidence: 'borderline',
        needsVerification: true,
      },
    ];

    const first = await sm.resolveEntries(sampleQuestion, entries);
    assert.equal(geminiCalls, 1);
    assert.equal(first.has('p_certain'), false);
    assert.equal(first.get('p_slang')?.match?.answerIndex, 1);
    assert.equal(first.get('p_slang')?.match?.matchType, 'gemini');
    assert.equal(first.get('p_false')?.match, null);

    // Flush cache and reload fresh instance -> 0 Gemini calls!
    sm.saveDiskCacheSync();
    let secondCalls = 0;
    const sm2 = new SemanticMatcher({
      enableOnnx: false,
      enableGemini: true,
      apiKey: 'fake-key',
      cachePath,
      persistCache: true,
      loadEnv: false,
      geminiJudge: async () => {
        secondCalls += 1;
        return new Map();
      },
    });
    const cached = await sm2.resolveEntries(sampleQuestion, entries);
    assert.equal(secondCalls, 0, 'Expected disk cache hit with zero Gemini calls');
    assert.equal(cached.get('p_slang')?.match?.answerIndex, 1);
    assert.equal(cached.get('p_slang')?.match?.matchType, 'gemini_cache');
    assert.equal(cached.get('p_false')?.match, null);

    // Gemini failure gracefully falls back to Layer 2 (ONNX)
    const fallbackSm = new SemanticMatcher({
      enableOnnx: true,
      enableGemini: true,
      apiKey: 'fake-key',
      persistCache: false,
      loadEnv: false,
      onnxEmbedder: async (texts) =>
        texts.map((t) =>
          t.includes('televizi') || t.includes('bednu')
            ? makeUnitVec([0, 0.95, 0.05, 0.05])
            : makeUnitVec([0.9, 0.1, 0.1, 0.1])
        ),
      geminiJudge: async () => null, // simulates timeout / offline error
    });
    const fbUpdates = await fallbackSm.resolveEntries(sampleQuestion, [
      {
        actorId: 'p_fb',
        rawText: 'čumí na bednu',
        autoMatch: null,
        autoConfidence: 'none',
        needsVerification: true,
      },
    ]);
    assert.equal(fbUpdates.get('p_fb')?.match?.answerIndex, 1);
    assert.equal(fbUpdates.get('p_fb')?.match?.matchType, 'onnx');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('End-to-end server integrates async 3-layer semantic adjudication and /api/matcher/status', async () => {
  const sm = new SemanticMatcher({
    enableOnnx: false,
    enableGemini: true,
    apiKey: 'fake-key',
    persistCache: false,
    loadEnv: false,
    geminiJudge: async ({ items }) => {
      await new Promise((r) => setTimeout(r, 40));
      const out = new Map();
      for (const it of items) {
        if (it.rawText.includes('bedn')) out.set(it.actorId, { answerIndex: 1, reason: 'paraphrase' });
        else out.set(it.actorId, { answerIndex: null, reason: 'miss' });
      }
      return out;
    },
  });

  const srv = createAppServer({
    port: 0,
    readOnlyQuestions: true,
    questions: [sampleQuestion],
    engineOptions: { shuffle: false },
    semanticMatcher: sm,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const host = ioClient(baseUrl, { forceNew: true });
  const p1 = ioClient(baseUrl, { forceNew: true });
  const p2 = ioClient(baseUrl, { forceNew: true });

  const emitAck = (sock, ev, payload) =>
    new Promise((resolve) => (payload === undefined ? sock.emit(ev, resolve) : sock.emit(ev, payload, resolve)));

  try {
    const statusRes = await fetch(`${baseUrl}/api/matcher/status`);
    assert.equal(statusRes.status, 200);
    const status = await statusRes.json();
    assert.equal(status.gemini, 'ready');
    assert.ok(status.modeLabel.includes('Decision 2') || status.modeLabel.includes('Gemini'));

    await Promise.all([
      new Promise((r) => (host.connected ? r() : host.once('connect', r))),
      new Promise((r) => (p1.connected ? r() : p1.once('connect', r))),
      new Promise((r) => (p2.connected ? r() : p2.once('connect', r))),
    ]);

    await emitAck(host, 'host:join');
    await emitAck(host, 'host:updateSettings', { mode: 'solo', totalRounds: 1 });
    await emitAck(p1, 'player:join', { name: 'Honza' });
    await emitAck(p2, 'player:join', { name: 'Petra' });
    await emitAck(host, 'host:startGame');

    let sawEvaluatingBanner = false;
    const evalPromise = new Promise((resolve) => {
      const onState = (s) => {
        if (s.evaluatingSemantic) sawEvaluatingBanner = true;
        if (s.phase === 'EVALUATION') {
          host.off('host:state', onState);
          resolve(s);
        }
      };
      host.on('host:state', onState);
    });

    await emitAck(p1, 'player:submitAnswer', { text: 'čumí na bednu' });
    await emitAck(p2, 'player:submitAnswer', { text: 'nesnáším víno vůbec' });

    const evalState = await evalPromise;
    assert.equal(sawEvaluatingBanner, true, 'Expected evaluatingSemantic banner state before EVALUATION');
    assert.equal(evalState.evaluatingSemantic, false);
    const honza = evalState.evaluation.items.find((i) => i.label === 'Honza');
    const petra = evalState.evaluation.items.find((i) => i.label === 'Petra');
    assert.equal(honza.status, 'hit');
    assert.equal(honza.matchedIndex, 1);
    assert.equal(honza.matchSource, 'gemini');
    assert.equal(petra.status, 'miss', 'Over-eager Layer 1 contains must be rejected by Gemini');

    // Verify CSV diagnostic export contains logged evaluation rows with UTF-8 BOM
    const csvRes = await fetch(`${baseUrl}/api/export/matcher-log.csv`);
    assert.equal(csvRes.status, 200);
    assert.ok((csvRes.headers.get('content-type') || '').includes('text/csv'));
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    assert.equal(csvBuf[0], 0xef, 'Expected UTF-8 BOM byte 0');
    assert.equal(csvBuf[1], 0xbb, 'Expected UTF-8 BOM byte 1');
    assert.equal(csvBuf[2], 0xbf, 'Expected UTF-8 BOM byte 2');
    const csvText = csvBuf.slice(3).toString('utf8');
    assert.ok(csvText.includes('event_type,round,sub_round'));
    assert.ok(csvText.includes('čumí na bednu'));
    assert.ok(csvText.includes('nesnáším víno vůbec'));
  } finally {
    host.close();
    p1.close();
    p2.close();
    await srv.close();
  }
});

test('ONNX profile switching, spoiler-free semantic duplicate check, and multi-word spell repair', async () => {
  const { buildGlobalDictionary, suggestSpellings } = require('../server/matcher');
  const dict = buildGlobalDictionary([
    { answers: [{ text: 'Teplé oblečení' }, { text: 'Bramborák' }] },
  ]);
  const repaired = suggestSpellings('teple oblecni', dict, 3);
  assert.ok(
    repaired.some((s) => s.toLowerCase().includes('oblečení')),
    `Expected multi-word typo repair, got ${JSON.stringify(repaired)}`
  );

  // BGE-M3 profile omits E5 prefixes and detects semantic duplicates ONLY on revealed answers (zero spoilers)
  const seenInputs = [];
  const vecMap = {
    'Dají děti na hlídání babičce': makeUnitVec([1, 0, 0, 0]),
    'Koukají na televizi': makeUnitVec([0, 1, 0, 0]),
    'Otevřou si láhev vína': makeUnitVec([0, 0, 1, 0]),
    'Jdou spát': makeUnitVec([0, 0, 0, 1]),
    'sledujou film v telce': makeUnitVec([0.05, 0.96, 0.05, 0.05]),
    'hlídání od prababičky': makeUnitVec([0.96, 0.05, 0.05, 0.05]),
  };

  const sm = new SemanticMatcher({
    enableGemini: false,
    enableOnnx: true,
    onnxProfile: 'small',
    persistCache: false,
    loadEnv: false,
    onnxEmbedder: async (texts) => {
      seenInputs.push(...texts);
      return texts.map((t) => vecMap[t] || makeUnitVec([0.25, 0.25, 0.25, 0.25]));
    },
  });

  const sw = await sm.setOnnxProfile('bge-m3');
  assert.equal(sw.ok, true);
  assert.equal(sm.getStatus().onnxProfile, 'bge-m3');

  // Only answer #1 ("Koukají na televizi") is revealed; answer #0 ("Dají děti na hlídání babičce") is HIDDEN
  const revealed = new Set([1]);
  const dupHit = await sm.checkSemanticDuplicate(sampleQuestion, revealed, [], 'sledujou film v telce');
  assert.ok(dupHit, 'Expected semantic duplicate warning for revealed answer');
  assert.equal(dupHit.type, 'revealed');
  assert.equal(dupHit.source, 'onnx');
  assert.equal(dupHit.text, 'Koukají na televizi');

  // Must NOT spoil hidden answer #0!
  const hiddenCheck = await sm.checkSemanticDuplicate(sampleQuestion, revealed, [], 'hlídání od prababičky');
  assert.equal(hiddenCheck, null, 'Must never spoil hidden board answers');

  // Verify BGE-M3 did not prepend "query: " or "passage: "
  assert.equal(seenInputs.some((t) => t.startsWith('query: ') || t.startsWith('passage: ')), false);

  // Anti-shotgun Layer 1: multi-hit ("máslo šunka") and "nebo" separator must NOT auto-match
  const breakfastBoard = [
    { text: 'Máslo', points: 40, aliases: [] },
    { text: 'Šunka / salám', points: 35, aliases: ['sunka'] },
    { text: 'Vajíčka', points: 25, aliases: ['vejce'] },
  ];
  const shotgun1 = matchAnswerDetailed('máslo šunka', breakfastBoard);
  assert.equal(shotgun1.match, null);
  assert.equal(shotgun1.multiAnswerSuspected, true);

  const shotgun2 = matchAnswerDetailed('máslo nebo kaviár', breakfastBoard);
  assert.equal(shotgun2.match, null);
  assert.equal(shotgun2.multiAnswerSuspected, true);

  // Punctuation stripped from dictionary words
  const punctDict = buildGlobalDictionary([{ answers: [{ text: '„Jedu“ (soused)' }] }]);
  assert.equal(punctDict.some((d) => d.display.startsWith('„') || d.display.startsWith('(')), false);

  // Pure emoji submission is rejected cleanly by GameEngine
  const { GameEngine } = require('../server/gameEngine');
  const ge = new GameEngine([sampleQuestion], { shuffle: false });
  const joined = ge.joinPlayer({ name: 'Emo', socketId: 's-emo' });
  ge.startGame();
  const emoRes = ge.submitAnswer(joined.player.id, '🍺😴📺');
  assert.equal(emoRes.ok, false);
  assert.ok(emoRes.error.includes('emoji'));

  // Long rejected shotgun in triedMisses (> 4 words) must NOT trigger ONNX duplicate warning
  const shotgunMiss = [{ text: 'jdou spát pijou pivo koukaj na tv a večeři', key: 'x' }];
  const dupAgainstShotgun = await sm.checkSemanticDuplicate(
    sampleQuestion,
    new Set(),
    shotgunMiss,
    'sledujou film v telce'
  );
  assert.equal(dupAgainstShotgun, null);
});

test('Auto disk AI logs (.jsonl & .csv) and Gemini aiReason for both hits and misses', async () => {
  const tmpDir = path.join(os.tmpdir(), `cntc-ai-logs-${Date.now()}`);
  try {
    const sm = new SemanticMatcher({
      persistCache: false,
      persistLogs: true,
      logDir: tmpDir,
      enableOnnx: false,
      geminiJudge: async () =>
        new Map([
          [
            'hit-actor',
            {
              answerIndex: 0,
              usedModel: 'gemini-3.5-flash-lite',
              aiReason: 'Hovorové označení pro spánek / televizi',
              reason: 'Hovorové označení pro spánek / televizi',
            },
          ],
          [
            'miss-actor',
            {
              answerIndex: null,
              usedModel: 'gemini-3.5-flash-lite',
              aiReason: 'Příliš obecné — neuvedl konkrétní aktivitu',
              missReason: 'Příliš obecné — neuvedl konkrétní aktivitu',
              reason: 'Příliš obecné — neuvedl konkrétní aktivitu',
            },
          ],
        ]),
    });

    const updates = await sm.resolveEntries(sampleQuestion, [
      { actorId: 'hit-actor', label: 'A', rawText: 'válení u telky', autoMatch: null, autoConfidence: 'none' },
      { actorId: 'miss-actor', label: 'B', rawText: 'něco dělají', autoMatch: null, autoConfidence: 'none' },
    ]);

    assert.equal(updates.get('hit-actor').resolvedByGemini, true);
    assert.equal(updates.get('hit-actor').aiReason, 'Hovorové označení pro spánek / televizi');
    assert.equal(updates.get('miss-actor').resolvedByGemini, true);
    assert.equal(updates.get('miss-actor').aiReason, 'Příliš obecné — neuvedl konkrétní aktivitu');
    assert.equal(updates.get('miss-actor').match, null);

    const files = fs.readdirSync(tmpDir);
    const jsonlFile = files.find((f) => f.endsWith('.jsonl'));
    const csvFile = files.find((f) => f.endsWith('.csv'));
    assert.ok(jsonlFile, 'Expected auto-saved .jsonl log file');
    assert.ok(csvFile, 'Expected auto-saved .csv log file');

    const jsonlLines = fs.readFileSync(path.join(tmpDir, jsonlFile), 'utf8').trim().split('\n');
    assert.equal(jsonlLines.length, 2);
    const parsed0 = JSON.parse(jsonlLines[0]);
    assert.equal(parsed0.resolved_layer, 'gemini');
    assert.equal(parsed0.gemini_reason, 'Hovorové označení pro spánek / televizi');

    const csvText = fs.readFileSync(path.join(tmpDir, csvFile), 'utf8');
    assert.ok(csvText.includes('gemini_reason'));
    assert.ok(csvText.includes('Příliš obecné'));
  } finally {
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
