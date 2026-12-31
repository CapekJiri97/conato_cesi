'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  COMEBACK_PACK,
  MODERATOR_BANTER,
  createQuipHistory,
  getMentionCount,
  recordMention,
  pickFairestActor,
  hasDirectBanterMatch,
  pickBanterQuestion,
  pickUnique,
  getOffBoardQuip,
  getModeratorQuip,
  getMatonohaQuip,
} = require('../server/matonoha');
const { GameEngine, PHASES } = require('../server/gameEngine');
const { matchAnswerDetailed } = require('../server/matcher');
const questions = require('../data/questions.json');

function run(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
    return true;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    return false;
  }
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  if (run(name, fn)) passed += 1;
  else failed += 1;
}

check('comeback pack has hybrid moderator entries with static punchlines', () => {
  const mods = COMEBACK_PACK.moderator || {};
  assert(Object.keys(mods).length >= 16, 'Expected >=16 moderator categories');
  for (const [cat, entries] of Object.entries(mods)) {
    assert(entries.length >= 10, `${cat} should have >=10 entries`);
    for (const e of entries) {
      assert.strictEqual(typeof e, 'object', `${cat} entry must be hybrid object`);
      assert(e.lead && e.punchline, `${cat} entry missing lead/punchline`);
      assert(!/[{}]/.test(e.punchline), `${cat} punchline must have no placeholders: ${e.punchline}`);
    }
  }
});

check('getModeratorQuip returns hybrid speechParts [lead, punchline] with cooldown', () => {
  const history = createQuipHistory();
  const stats = {
    coldPlayer: { id: 'p1', name: 'Honza', coldStreak: 3 },
    hotPlayer: { id: 'p2', name: 'Petra', streak: 3 },
    leader: { id: 'p2', name: 'Petra', score: 120 },
    runnerUp: { id: 'p1', name: 'Honza', score: 60 },
    lastPlace: { id: 'p1', name: 'Honza', score: 60 },
    gap: 60,
    gapToLeader: 60,
    bigLead: true,
    narrowGap: false,
    questionsLeft: 2,
  };
  const q1 = getModeratorQuip({ stats, phase: 'STANDINGS', history });
  assert(q1 && Array.isArray(q1.speechParts) && q1.speechParts.length === 2, 'Expected 2 hybrid speechParts');
  assert(!/[{}]/.test(q1.text), 'All placeholders should be resolved');
  assert(q1.text.startsWith(q1.speechParts[0]), 'speechParts[0] should be full formatted lead');
  assert(q1.speechParts[0].length > 10, `Expected full lead sentence, got: ${q1.speechParts[0]}`);
  assert(q1.text.endsWith(q1.speechParts[1]), 'speechParts[1] should be static punchline');
  const q2 = getModeratorQuip({ stats, phase: 'STANDINGS', history });
  assert(q2 && q2.category !== q1.category, `Expected category cooldown (${q1.category} != ${q2.category})`);
});

check('createQuipHistory prevents back-to-back repeats across shuffle-bag reset', () => {
  const history = createQuipHistory();
  const pool = ['A', 'B', 'C'];
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const next = pickUnique(pool, history);
    assert(next !== prev, `Repeated back-to-back at step ${i}: ${next}`);
    prev = next;
  }
});

check('getOffBoardQuip hits question-specific and theme fallbacks with zero board collisions', () => {
  const history = createQuipHistory();
  const q1Roast = getOffBoardQuip({ questionId: 1, guessText: 'nadávka', history });
  assert(q1Roast && q1Roast.source === 'question_offboard', 'Expected Q1 question_offboard roast');
  const themeRoast = getOffBoardQuip({ questionId: 1, guessText: 'Bruntál', history });
  assert(themeRoast && themeRoast.source === 'theme_offboard', 'Expected theme_offboard roast for Bruntál');
  assert.strictEqual(
    getOffBoardQuip({ questionId: 1, guessText: 'nadávka', familyOnly: true, history }),
    null
  );

  let collisions = 0;
  for (const q of questions) {
    for (const e of COMEBACK_PACK.questionOffBoard[String(q.id)] || []) {
      for (const a of e.aliases || []) {
        const res = matchAnswerDetailed(a, q.answers);
        if (res && res.matched) collisions += 1;
      }
    }
  }
  assert.strictEqual(collisions, 0, `Expected 0 off-board alias collisions, found ${collisions}`);
});

check('getMatonohaQuip heavily prefers Comeback pack over classic intros', () => {
  const cbSet = new Set(COMEBACK_PACK.generic.intro || []);
  let cbHits = 0;
  for (let i = 0; i < 40; i++) {
    const h = createQuipHistory();
    const res = getMatonohaQuip({ phase: 'ANSWERING', questionId: 9999, usedQuips: h });
    if (cbSet.has(res.text)) cbHits += 1;
  }
  assert(cbHits >= 20, `Expected strong Comeback preference, got ${cbHits}/40`);
});

check('exported comeback_phrases.json exists and has zero placeholders', () => {
  const outPath = path.join(__dirname, '..', 'tts', 'colab', 'comeback_phrases.json');
  const phrases = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  assert(phrases.length >= 1500, `Expected >=1500 exported Comeback phrases, got ${phrases.length}`);
  for (const p of phrases) {
    assert(!/[{}]/.test(p.text), `Placeholder leaked into TTS export: ${p.text}`);
  }
});

check('moderator_banter.json has 50 questions, 30 reaction keys (60 entries), and zero braces', () => {
  assert.strictEqual(MODERATOR_BANTER.questions.length, 50);
  const rKeys = Object.keys(MODERATOR_BANTER.reactions);
  assert.strictEqual(rKeys.length, 30);
  let totalR = 0;
  for (const k of rKeys) {
    const arr = MODERATOR_BANTER.reactions[k];
    assert(arr.length >= 2, `${k} should have >=2 reactions`);
    totalR += arr.length;
    for (const e of arr) {
      assert(!/[{}]/.test(e.punchline), `Brace in reaction punchline ${k}: ${e.punchline}`);
    }
  }
  assert.strictEqual(totalR, 60);
  for (const q of MODERATOR_BANTER.questions) {
    assert(!/[{}]/.test(q.prompt), `Brace in banter prompt ${q.id}`);
    assert.strictEqual(q.options.length, 4);
    for (const o of q.options) {
      assert(MODERATOR_BANTER.reactions[o.reactionId], `Missing reactionId ${o.reactionId}`);
    }
  }
});

check('pickFairestActor distributes mentions evenly across players', () => {
  const history = createQuipHistory();
  const actors = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  let prev = null;
  for (let i = 0; i < 12; i++) {
    const picked = pickFairestActor(actors, history);
    assert(picked && picked.id !== prev, `Repeated same player back-to-back at ${i}`);
    recordMention(history, picked.id);
    prev = picked.id;
  }
  const counts = actors.map((a) => getMentionCount(history, a.id));
  const spread = Math.max(...counts) - Math.min(...counts);
  assert(spread <= 1, `Expected even mention spread <= 1, got ${counts}`);
});

check('GameEngine handles banter answer/skip flow cleanly', () => {
  const engine = new GameEngine(questions.slice(0, 12), { shuffle: false });
  engine.updateSettings({ mode: 'solo', totalRounds: 8, familyOnly: false });
  const p1 = engine.joinPlayer({ name: 'Honza', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Petra', socketId: 's2' }).player;
  engine.startGame();

  // Force banter directly on a STANDINGS phase to verify full flow
  engine.phase = PHASES.STANDINGS;
  const b = engine.startModeratorBanter(['hospoda', 'party']);
  assert(b && b.status === 'asking' && b.options.length === 4);
  const wrongPlayer = b.targetPlayerId === p1.id ? p2.id : p1.id;
  assert.strictEqual(engine.answerBanter(wrongPlayer, 'A').ok, false);
  const ans = engine.answerBanter(b.targetPlayerId, 'B');
  assert.strictEqual(ans.ok, true);
  assert.strictEqual(ans.banter.status, 'answered');
  assert(Array.isArray(ans.banter.reaction.speechParts) && ans.banter.reaction.speechParts.length === 2);
  assert(ans.banter.reaction.text.startsWith(ans.banter.reaction.speechParts[0]));
  assert.strictEqual(engine.getPublicBanter()._optionMap, undefined);

  engine.skipBanter();
  assert.strictEqual(engine.getPublicBanter().status, 'skipped');
});

check('moderator_banter.questionMap links >=350 questions, unmapped questions never trigger banter, mapped have 25% chance', () => {
  const validIds = new Set(MODERATOR_BANTER.questions.map((b) => b.id));
  const qMap = MODERATOR_BANTER.questionMap || {};
  const mappedKeys = Object.keys(qMap);
  assert(mappedKeys.length >= 350, `Expected >=350 mapped questions, got ${mappedKeys.length}`);
  for (const [qid, list] of Object.entries(qMap)) {
    assert(Array.isArray(list) && list.length > 0, `Empty banter list for Q${qid}`);
    for (const bid of list) {
      assert(validIds.has(bid), `Invalid banter id ${bid} for Q${qid}`);
    }
  }

  // Exact thematic matches
  assert.strictEqual(pickBanterQuestion({ questionId: 42 }).id, 'b42'); // Wi-Fi
  assert(['b02', 'b28'].includes(pickBanterQuestion({ questionId: 28 }).id)); // Kocovina
  assert(['b05', 'b11', 'b36'].includes(pickBanterQuestion({ questionId: 17 }).id)); // První rande
  assert.strictEqual(pickBanterQuestion({ questionId: 22 }).id, 'b29'); // Výpověď v práci
  assert(['b26', 'b46'].includes(pickBanterQuestion({ questionId: 53 }).id)); // Kolona na D1

  // Unmapped question returns null (never dynamically maps or falls back!)
  const unmappedQ = questions.find((q) => !hasDirectBanterMatch(q.id));
  assert(unmappedQ, 'Expected at least one unmapped question');
  assert.strictEqual(pickBanterQuestion({ questionId: unmappedQ.id, question: unmappedQ }), null);

  // GameEngine: unmapped question NEVER launches banter even with rng=0.01
  const wifiQ = questions.find((q) => q.id === 42);
  const runToStandings = (qFirst, rngVal) => {
    const eng = new GameEngine([qFirst, wifiQ], { shuffle: false, rng: () => rngVal });
    eng.updateSettings({ mode: 'solo', totalRounds: 2, familyOnly: false });
    const p1 = eng.joinPlayer({ name: 'Honza', socketId: 's1' }).player;
    eng.startGame();
    eng.submitAnswer(p1.id, qFirst.answers[0].text);
    eng.finishAnswering();
    eng.advanceFromEvaluation({ forceEndQuestion: true });
    if (eng.phase === PHASES.EVALUATION) eng.advanceFromEvaluation({ forceEndQuestion: true });
    assert.strictEqual(eng.phase, PHASES.STANDINGS);
    return eng.getPublicBanter();
  };

  assert.strictEqual(runToStandings(unmappedQ, 0.01), null, 'Unmapped question must never launch banter');
  const triggered = runToStandings(wifiQ, 0.24);
  assert(triggered && triggered.questionId === 'b42', 'Mapped question should trigger banter when rng < 0.25');
  assert.strictEqual(runToStandings(wifiQ, 0.26), null, 'Mapped question must skip banter when rng >= 0.25');
});

check('GameEngine balances intro/popup/off-board frequencies (Q1-300 specific 55% vs Q301-500 generic 85%)', () => {
  const sampleQ1 = [
    {
      id: 1,
      question: 'Ikony?',
      tags: ['rodina', 'jidlo'],
      answers: [
        { text: 'Bramborák', points: 60, aliases: ['bramborak'] },
        { text: 'Pivo', points: 40, aliases: ['pivo'] },
      ],
    },
  ];
  const sampleQ350 = [
    {
      id: 350,
      question: 'Nová otázka?',
      tags: ['rodina', 'zivot'],
      answers: [
        { text: 'Káva', points: 60, aliases: ['kava'] },
        { text: 'Čaj', points: 40, aliases: ['caj'] },
      ],
    },
  ];

  // Q1 (has custom pack): rng=0.50 -> speakIntro true (custom question quip), rng=0.70 -> speakIntro false, hit popup skipped (<0.64), off-board kept (<0.75)
  const eng50 = new GameEngine(sampleQ1, { shuffle: false, rng: () => 0.50 });
  eng50.joinPlayer({ name: 'A', socketId: 's1' });
  eng50.startGame();
  assert.strictEqual(eng50.getHostState().quip.speakIntro, true);
  assert.strictEqual(eng50.getHostState().quip.isCustomQuestionQuip, true);

  const eng70 = new GameEngine(sampleQ1, { shuffle: false, rng: () => 0.70 });
  const a1 = eng70.joinPlayer({ name: 'A', socketId: 's1' }).player;
  const a2 = eng70.joinPlayer({ name: 'B', socketId: 's2' }).player;
  eng70.startGame();
  assert.strictEqual(eng70.getHostState().quip.speakIntro, false);
  eng70.submitAnswer(a1.id, 'bramborák');
  eng70.submitAnswer(a2.id, 'nadávka');
  eng70.finishAnswering();
  const ev70 = eng70.getHostState().evaluation;
  assert.strictEqual(Object.keys(ev70.stepQuips).length, 0);
  const miss70 = ev70.items.find((i) => i.actorId === a2.id);
  assert(miss70 && miss70.popupQuip && miss70.popupQuip.source === 'question_offboard');

  // Q350 (new 301-500): rng=0.80 -> speakIntro STILL true (<0.85, generic Comeback intro), rng=0.90 -> false
  const engNew80 = new GameEngine(sampleQ350, { shuffle: false, rng: () => 0.80 });
  engNew80.joinPlayer({ name: 'A', socketId: 's1' });
  engNew80.startGame();
  assert.strictEqual(engNew80.getHostState().quip.speakIntro, true);
  assert.strictEqual(engNew80.getHostState().quip.isCustomQuestionQuip, false);

  const engNew90 = new GameEngine(sampleQ350, { shuffle: false, rng: () => 0.90 });
  engNew90.joinPlayer({ name: 'A', socketId: 's1' });
  engNew90.startGame();
  assert.strictEqual(engNew90.getHostState().quip.speakIntro, false);

  // rng=0.80 on Q1 skips off-board roast (< 0.75) as well
  const eng80 = new GameEngine(sampleQ1, { shuffle: false, rng: () => 0.80 });
  const b1 = eng80.joinPlayer({ name: 'A', socketId: 's1' }).player;
  const b2 = eng80.joinPlayer({ name: 'B', socketId: 's2' }).player;
  eng80.startGame();
  assert.strictEqual(eng80.getHostState().quip.speakIntro, false);
  eng80.submitAnswer(b1.id, 'bramborák');
  eng80.submitAnswer(b2.id, 'nadávka');
  eng80.finishAnswering();
  const ev80 = eng80.getHostState().evaluation;
  assert.strictEqual(Object.keys(ev80.stepQuips).length, 0);
  const miss80 = ev80.items.find((i) => i.actorId === b2.id);
  assert(!miss80.popupQuip);
});

check('QA regressions: kick auto-skip, continueVote guard, questionsLeft in STANDINGS', () => {
  // 1) voteContinue blocked during asking banter, allowed after answered/skipped
  const engine = new GameEngine(questions.slice(0, 10), { shuffle: false });
  engine.updateSettings({ mode: 'solo', totalRounds: 6, familyOnly: false });
  const p1 = engine.joinPlayer({ name: 'Honza', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Petra', socketId: 's2' }).player;
  engine.startGame();
  engine.phase = PHASES.STANDINGS;
  engine.currentQuestionIndex = 5; // about to start final (6th) question
  const stats = engine.buildModeratorStats();
  assert.strictEqual(stats.questionsLeft, 1, `Expected questionsLeft=1 in STANDINGS before finale, got ${stats.questionsLeft}`);

  const b = engine.startModeratorBanter(['hospoda']);
  assert.strictEqual(b.status, 'asking');
  assert.strictEqual(engine.getContinueVoteSummary(p1.id), null);
  assert.strictEqual(engine.voteContinue(p1.id, true).ok, false);

  // 3) kickPlayer on target player auto-skips active banter and re-enables continueVote
  const otherId = b.targetPlayerId === p1.id ? p2.id : p1.id;
  engine.kickPlayer(b.targetPlayerId);
  assert.strictEqual(engine.getPublicBanter().status, 'skipped');
  const cv = engine.getContinueVoteSummary(otherId);
  assert(cv && cv.active === true, 'continueVote should re-enable once banter is auto-skipped');
  assert.strictEqual(engine.voteContinue(otherId, true).ok, true);
});

check('modular 2-part MP3 combos and final_colab_batch.json integrity', () => {
  const { pickModularCombo } = require('../server/matonoha');
  const { phraseHash } = require('../server/tts');
  assert(COMEBACK_PACK.modular && COMEBACK_PACK.modular.openers && COMEBACK_PACK.modular.closers);
  const hist = createQuipHistory();
  for (const kind of ['intro', 'hit', 'miss', 'steal']) {
    const c = pickModularCombo(kind, hist, () => 0.2);
    assert(c && Array.isArray(c.speechParts) && c.speechParts.length === 2);
    assert(!c.text.includes('{') && !c.text.includes('}'));
  }

  const batchPath = path.join(__dirname, '..', 'tts', 'colab', 'final_colab_batch.json');
  assert(fs.existsSync(batchPath), 'final_colab_batch.json should exist');
  const batch = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
  assert(Array.isArray(batch) && batch.length > 0);
  const seen = new Set();
  for (const item of batch) {
    assert.strictEqual(phraseHash(item.text), item.id, `Hash mismatch for ${item.text}`);
    assert(!item.text.includes('{') && !item.text.includes('}'), `Placeholder in ${item.text}`);
    assert(!seen.has(item.id), `Duplicate id ${item.id}`);
    seen.add(item.id);
    assert(!fs.existsSync(path.join(__dirname, '..', 'tts', 'cache', item.file)), `Already cached: ${item.file}`);
  }
});

console.log(`\nComeback suite: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
