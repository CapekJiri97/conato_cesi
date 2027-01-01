'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  GameEngine,
  PHASES,
  MAX_SUB_ROUNDS,
  STREAK_BONUS_POINTS,
  getCollisionPoints,
} = require('../server/gameEngine');

const sampleQuestions = [
  {
    id: 1,
    question: 'Co je bílé?',
    respondents: 160,
    answers: [
      { text: 'Sníh', points: 52, aliases: ['snih'] },
      { text: 'Víno', points: 24, aliases: ['vino'] },
      { text: 'Mléko', points: 14, aliases: ['mleko'] },
      { text: 'Zeď', points: 10, aliases: ['zed'] },
    ],
  },
  {
    id: 2,
    question: 'Co vás napadne při slově Plzeň?',
    respondents: 160,
    answers: [
      { text: 'Pivo', points: 55, aliases: ['pivo'] },
      { text: 'Město', points: 45, aliases: ['mesto'] },
    ],
  },
];

test('Softened collision formula gives 75% / 60% / 50%', () => {
  assert.deepEqual(getCollisionPoints(40, 1), { points: 40, percent: 100 });
  assert.deepEqual(getCollisionPoints(40, 2), { points: 30, percent: 75 });
  assert.deepEqual(getCollisionPoints(40, 3), { points: 24, percent: 60 });
  assert.deepEqual(getCollisionPoints(40, 4), { points: 20, percent: 50 });
});

test('Solo mode: hit, softened 2/3-way collision, host override, scoreHistory, game over', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  engine.updateSettings({ mode: 'solo', totalRounds: 2, answerSeconds: 25, finalMultiplier: 1 });

  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Jan', socketId: 's2' }).player;
  const p3 = engine.joinPlayer({ name: 'Petr', socketId: 's3' }).player;

  // Distinct signature colors assigned
  assert.ok(p1.color && p2.color && p3.color);
  assert.equal(new Set([p1.color, p2.color, p3.color]).size, 3);

  assert.equal(engine.startGame().ok, true);
  assert.equal(engine.phase, PHASES.ANSWERING);
  assert.ok(engine.getHostState().quip?.text);

  // Sub-round 1: p1 & p2 collide on Sníh (52 * 0.75 = 39), p3 misses
  assert.equal(engine.submitAnswer(p1.id, 'sníh').allSubmitted, false);
  assert.equal(engine.submitAnswer(p2.id, 'snih').allSubmitted, false);
  assert.equal(engine.submitAnswer(p3.id, 'neznama blbost').allSubmitted, true);

  engine.finishAnswering();
  assert.equal(engine.phase, PHASES.EVALUATION);

  const eval1 = engine.getHostState().evaluation.items;
  assert.equal(eval1.find((x) => x.actorId === p1.id).status, 'collision');
  assert.equal(eval1.find((x) => x.actorId === p1.id).points, 39);
  assert.equal(eval1.find((x) => x.actorId === p1.id).collisionPercent, 75);
  assert.equal(eval1.find((x) => x.actorId === p3.id).status, 'miss');

  // Host overrides p3 to match Sníh -> 3-way collision (Math.round(52 * 0.6) = 31)
  assert.equal(engine.setHostOverride(p3.id, { type: 'match', answerIndex: 0 }).ok, true);
  assert.equal(engine.getHostState().evaluation.items.find((x) => x.actorId === p3.id).points, 31);
  assert.equal(engine.getHostState().evaluation.items.find((x) => x.actorId === p3.id).collisionPercent, 60);

  // Revert back to auto -> 2-way collision (39 each)
  engine.setHostOverride(p3.id, { type: 'auto' });
  assert.equal(engine.getHostState().evaluation.items.find((x) => x.actorId === p1.id).points, 39);

  // Sub-round 2: p1 hits Víno (24), p2 hits Mléko (14) -> still not finished (3/4 revealed, attempt 2/3)
  engine.advanceFromEvaluation();
  engine.submitAnswer(p1.id, 'víno');
  engine.submitAnswer(p2.id, 'mléko');
  engine.submitAnswer(p3.id, 'nic');
  engine.finishAnswering();
  assert.equal(engine.getHostState().evaluation.questionDone, false);

  // Sub-round 3: MAX_SUB_ROUNDS = 3 ends question!
  engine.advanceFromEvaluation();
  engine.submitAnswer(p1.id, 'zeď'); // 3rd hit in a row -> +5 streak bonus!
  engine.finishAnswering();
  const ev3 = engine.getHostState().evaluation;
  assert.equal(ev3.endedByMaxSubRounds, true);
  assert.equal(ev3.questionDone, true);
  assert.equal(ev3.items.find((x) => x.actorId === p1.id).streakBonus, STREAK_BONUS_POINTS);

  // Advance -> STANDINGS between Q1 and Q2
  const adv2 = engine.advanceFromEvaluation();
  assert.equal(adv2.phase, PHASES.STANDINGS);
  assert.equal(engine.getHostState().question, null);
  assert.equal(engine.startNextQuestion().phase, PHASES.ANSWERING);

  // Q2: finish immediately via endQuestion -> mandatory reveal remaining first -> GAME_OVER
  engine.submitAnswer(p1.id, 'pivo');
  engine.finishAnswering();
  const revealFirst = engine.advanceFromEvaluation({ forceEndQuestion: true });
  assert.equal(revealFirst.phase, PHASES.EVALUATION);
  assert.equal(revealFirst.revealedRemainingFirst, true);
  assert.equal(engine.getHostState().showingRemaining, true);
  assert.equal(engine.getHostState().board.every((s) => s.revealed), true);
  assert.equal(engine.getHostState().board[1].unclaimed, true);

  const adv3 = engine.advanceFromEvaluation();
  assert.equal(adv3.phase, PHASES.GAME_OVER);

  // Check scoreSeries has per-sub-round snapshots: Start, O1.1, O1.2, O1.3, O2.1
  const series = engine.getHostState().scoreSeries;
  assert.deepEqual(series.labels, ['Start', 'O1.1', 'O1.2', 'O1.3', 'O2.1']);
  const evaSeries = series.series.find((s) => s.id === p1.id);
  assert.equal(evaSeries.values[0], 0);
  assert.equal(evaSeries.values[3], 39 + 24 + 10 + STREAK_BONUS_POINTS);
  assert.equal(evaSeries.values[4], 39 + 24 + 10 + STREAK_BONUS_POINTS + 55 + STREAK_BONUS_POINTS);
});

test('Only MAX_SUB_ROUNDS = 3 limits attempts (2 empty rounds do NOT end question early)', () => {
  assert.equal(MAX_SUB_ROUNDS, 3);
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  engine.updateSettings({ mode: 'solo', totalRounds: 2 });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  engine.startGame();

  // Attempt 1 empty -> continue
  engine.submitAnswer(p1.id, 'uplne mimo');
  engine.finishAnswering();
  assert.equal(engine.getHostState().evaluation.endedByStrikes, false);
  assert.equal(engine.getHostState().evaluation.questionDone, false);

  // Attempt 2 empty -> STILL continue to 3rd attempt!
  engine.advanceFromEvaluation();
  engine.submitAnswer(p1.id, 'zase mimo');
  engine.finishAnswering();
  assert.equal(engine.getHostState().evaluation.endedByStrikes, false);
  assert.equal(engine.getHostState().evaluation.questionDone, false);

  // Attempt 3 -> ends by MAX_SUB_ROUNDS
  engine.advanceFromEvaluation();
  engine.submitAnswer(p1.id, 'sníh');
  engine.finishAnswering();
  assert.equal(engine.getHostState().evaluation.endedByMaxSubRounds, true);
  assert.equal(engine.getHostState().evaluation.questionDone, true);
});

test('King role: first player becomes King, disconnect promotes next, setKing transfers crown', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  const p1 = engine.joinPlayer({ name: 'Karel', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Eva', socketId: 's2' }).player;
  assert.equal(engine.kingPlayerId, p1.id);
  assert.equal(engine.getPlayerState(p1.id).player.isKing, true);
  assert.equal(engine.getPlayerState(p2.id).player.isKing, false);

  // Transfer crown
  assert.equal(engine.setKing(p2.id).ok, true);
  assert.equal(engine.kingPlayerId, p2.id);

  // Disconnect King -> auto-promotes Karel
  engine.disconnectSocket('s2');
  assert.equal(engine.kingPlayerId, p1.id);
});

test('Skip-question voting: majority pass reveals remaining, majority reject clears, anti-spam works', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  engine.updateSettings({ mode: 'solo', totalRounds: 2 });
  const p1 = engine.joinPlayer({ name: 'A', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'B', socketId: 's2' }).player;
  const p3 = engine.joinPlayer({ name: 'C', socketId: 's3' }).player;
  engine.startGame();

  assert.equal(engine.proposeSkip(p1.id).resolved, 'pending');
  assert.equal(engine.proposeSkip(p2.id).ok, false);

  assert.equal(engine.voteSkip(p2.id, false).resolved, 'pending');
  assert.equal(engine.voteSkip(p3.id, false).resolved, 'rejected');
  assert.equal(engine.getHostState().skipVote, null);
  assert.equal(engine.proposeSkip(p1.id).ok, false);

  assert.equal(engine.proposeSkip(p2.id).resolved, 'pending');
  assert.equal(engine.voteSkip(p3.id, true).resolved, 'passed');
  assert.equal(engine.phase, PHASES.EVALUATION);
  assert.equal(engine.getHostState().evaluation.skippedByVote, true);
  assert.equal(engine.getHostState().board.every((s) => s.revealed), true);
  assert.equal(engine.getPlayerState(p1.id).boardSlots.every((s) => s.revealed), true);
});

test('Team mode: skips voting when teams agree, votes when proposals differ, softened collision', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  engine.updateSettings({ mode: 'teams', teamCount: 2, totalRounds: 1, noRepeat: false, finalMultiplier: 1 });

  const a1 = engine.joinPlayer({ name: 'A1', socketId: 's1', teamId: 'team-blue' }).player;
  const a2 = engine.joinPlayer({ name: 'A2', socketId: 's2', teamId: 'team-blue' }).player;
  const b1 = engine.joinPlayer({ name: 'B1', socketId: 's3', teamId: 'team-red' }).player;
  const b2 = engine.joinPlayer({ name: 'B2', socketId: 's4', teamId: 'team-red' }).player;

  engine.startGame();
  engine.submitAnswer(a1.id, 'Sníh');
  engine.submitAnswer(a2.id, 'snih');
  engine.submitAnswer(b1.id, 'Víno');
  engine.submitAnswer(b2.id, 'vino');

  assert.equal(engine.finishAnswering().phase, PHASES.EVALUATION);
  let evalItems = engine.getHostState().evaluation.items;
  assert.equal(evalItems.find((x) => x.actorId === 'team-blue').points, 52);
  assert.equal(evalItems.find((x) => x.actorId === 'team-red').points, 24);

  engine.resetToLobby();
  engine.startGame();
  engine.submitAnswer(a1.id, 'Sníh');
  engine.submitAnswer(a2.id, 'Mléko');
  engine.submitAnswer(b1.id, 'Sníh');
  engine.disconnectSocket('s4');

  assert.equal(engine.finishAnswering().phase, PHASES.TEAM_VOTING);
  assert.equal(engine.submitTeamVote(a1.id, 0).allVoted, false);
  assert.equal(engine.submitTeamVote(a2.id, 0).allVoted, true);
  engine.finishTeamVoting();

  evalItems = engine.getHostState().evaluation.items;
  assert.equal(evalItems.find((x) => x.actorId === 'team-blue').status, 'collision');
  assert.equal(evalItems.find((x) => x.actorId === 'team-blue').points, 39);
  assert.equal(evalItems.find((x) => x.actorId === 'team-red').points, 39);
});

test('Joker ×2 doubles points and final round is normal (no doubleFinal)', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  engine.updateSettings({ mode: 'solo', totalRounds: 2, finalMultiplier: 1 });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Jan', socketId: 's2' }).player;
  engine.startGame();

  engine.submitAnswer(p1.id, 'sníh');
  engine.submitAnswer(p2.id, 'víno');
  engine.finishAnswering();
  const revStep = engine.advanceFromEvaluation({ forceEndQuestion: true });
  assert.equal(revStep.revealedRemainingFirst, true);
  assert.equal(engine.advanceFromEvaluation().phase, PHASES.STANDINGS);
  assert.equal(engine.startNextQuestion().phase, PHASES.ANSWERING);

  assert.equal(engine.isDoubleFinalActive(), false);
  assert.equal(engine.toggleJoker(p1.id).active, true);
  engine.submitAnswer(p1.id, 'pivo'); // 55 * 2 = 110
  engine.submitAnswer(p2.id, 'město'); // 45
  engine.finishAnswering();

  const items = engine.getHostState().evaluation.items;
  assert.equal(items.find((i) => i.actorId === p1.id).points, 110);
  assert.equal(items.find((i) => i.actorId === p1.id).finalMultiplier, 1);
  assert.equal(items.find((i) => i.actorId === p2.id).points, 45);
});

test('triedMisses & spoiler-free checkDuplicateGuess warn on repeats without leaking hidden answers', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  engine.startGame();

  // Before revealing, hidden answer "víno" must return null!
  assert.equal(engine.checkDuplicateGuess('víno'), null);

  engine.submitAnswer(p1.id, 'sníh');
  engine.finishAnswering();
  engine.advanceFromEvaluation();
  assert.deepEqual(engine.checkDuplicateGuess('snih'), { type: 'revealed', text: 'Sníh' });
  assert.equal(engine.checkDuplicateGuess('víno'), null);

  // Miss is recorded into triedMisses for next attempt
  engine.submitAnswer(p1.id, 'uplna blbost');
  engine.finishAnswering();
  engine.advanceFromEvaluation();
  assert.deepEqual(engine.getPlayerState(p1.id).triedMisses, ['uplna blbost']);
  assert.deepEqual(engine.checkDuplicateGuess('uplna blbost'), { type: 'miss', text: 'uplna blbost' });
});

test('Skipping with zero answers refunds question slot and replaces it with a new question', () => {
  const pool = [
    ...sampleQuestions,
    {
      id: 3,
      question: 'Náhradní?',
      respondents: 160,
      answers: [{ text: 'Ano', points: 60, aliases: ['ano'] }, { text: 'Ne', points: 40, aliases: ['ne'] }],
    },
  ];
  const engine = new GameEngine(pool, { shuffle: false, rng: () => 0 });
  engine.updateSettings({ mode: 'solo', totalRounds: 2 });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  engine.startGame();
  assert.equal(engine.getCurrentQuestion().id, 1);

  // Skip immediately with 0 answers -> skipRefunded === true!
  assert.equal(engine.proposeSkip(p1.id).resolved, 'passed');
  assert.equal(engine.getHostState().evaluation.skipRefunded, true);

  const adv = engine.advanceFromEvaluation();
  assert.equal(adv.phase, PHASES.ANSWERING);
  assert.equal(adv.refunded, true);
  assert.equal(engine.currentQuestionIndex, 0); // still Q1 of 2!
  assert.equal(engine.getCurrentQuestion().id, 3); // replaced with unused Q3!
  assert.equal(engine.scoreHistory.length, 1); // no extra score snapshot added!
});

test('No-repeat history, familyOnly/topic filter, pause/resume, and alias learning work', () => {
  const tagged = [
    { id: 10, question: 'Jídlo?', tags: ['rodina', 'jidlo'], answers: [{ text: 'Pizza', points: 100, aliases: ['pizza'] }] },
    { id: 20, question: 'Párty?', tags: ['party', 'jidlo'], answers: [{ text: 'Pivo', points: 100, aliases: ['pivo'] }] },
    { id: 30, question: 'Sport?', tags: ['rodina', 'zabava'], answers: [{ text: 'Hokej', points: 100, aliases: ['hokej'] }] },
  ];

  const engine = new GameEngine(tagged, { shuffle: false });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  engine.updateSettings({ familyOnly: true, totalRounds: 1, noRepeat: true });
  assert.equal(engine.getPoolStats().available, 2);

  engine.startGame();
  assert.equal(engine.getCurrentQuestion().id, 10);

  assert.equal(engine.togglePause().paused, true);
  assert.equal(engine.submitAnswer(p1.id, 'pizza').ok, false);
  assert.equal(engine.togglePause().paused, false);
  assert.equal(engine.submitAnswer(p1.id, 'pizza').ok, true);

  assert.equal(engine.addAliasToCurrentQuestion(0, 'pizzicka').added, true);
  assert.equal(engine.addAliasToCurrentQuestion(0, 'pizzicka').added, false);

  engine.finishAnswering();
  engine.advanceFromEvaluation();

  engine.resetToLobby();
  engine.startGame();
  assert.equal(engine.getCurrentQuestion().id, 30);

  engine.resetToLobby();
  engine.resetQuestionHistory();
  assert.equal(engine.getPoolStats().unplayed, 2);
});

test('Matonoha per-answer popup quips appear at most once per evaluation with ~60% probability', () => {
  const { getAnswerPopupQuip } = require('../server/matonoha');
  const qCustom = getAnswerPopupQuip({ answerText: 'Bramborák', rank: 1, points: 50 });
  assert.ok(qCustom && qCustom.text.length > 5);
  assert.equal(qCustom.priority, 'high');

  const manyPopups = [
    {
      id: 1,
      question: 'Ikony?',
      tags: ['rodina', 'jidlo'],
      answers: [
        { text: 'Bramborák', points: 40, aliases: ['bramborak'] },
        { text: 'Pivo', points: 35, aliases: ['pivo'] },
        { text: 'Svíčková', points: 25, aliases: ['svickova'] },
      ],
    },
  ];

  const engineHit = new GameEngine(manyPopups, { shuffle: false, rng: () => 0.1 });
  const a1 = engineHit.joinPlayer({ name: 'A', socketId: 's1' }).player;
  const a2 = engineHit.joinPlayer({ name: 'B', socketId: 's2' }).player;
  const a3 = engineHit.joinPlayer({ name: 'C', socketId: 's3' }).player;
  engineHit.startGame();
  engineHit.submitAnswer(a1.id, 'bramborák');
  engineHit.submitAnswer(a2.id, 'pivo');
  engineHit.submitAnswer(a3.id, 'svíčková');
  engineHit.finishAnswering();
  assert.equal(Object.keys(engineHit.getHostState().evaluation.stepQuips).length, 1);

  const engineSkip = new GameEngine(manyPopups, { shuffle: false, rng: () => 0.9 });
  engineSkip.updateSettings({ quipFrequency: 'normal' });
  const b1 = engineSkip.joinPlayer({ name: 'A', socketId: 's1' }).player;
  const b2 = engineSkip.joinPlayer({ name: 'B', socketId: 's2' }).player;
  const b3 = engineSkip.joinPlayer({ name: 'C', socketId: 's3' }).player;
  engineSkip.startGame();
  engineSkip.submitAnswer(b1.id, 'bramborák');
  engineSkip.submitAnswer(b2.id, 'pivo');
  engineSkip.submitAnswer(b3.id, 'svíčková');
  engineSkip.finishAnswering();
  assert.equal(Object.keys(engineSkip.getHostState().evaluation.stepQuips).length, 0);
});

test('Matonoha pickUnique never repeats quips until pool is exhausted', () => {
  const { pickUnique, EVENT_QUIPS } = require('../server/matonoha');
  const used = new Set();
  const pool = EVENT_QUIPS.standings;
  const firstPass = [];
  for (let i = 0; i < pool.length; i++) {
    firstPass.push(pickUnique(pool, used));
  }
  assert.equal(new Set(firstPass).size, pool.length);
  // After exhausting the entire pool, it wraps cleanly and returns a valid line
  const wrapped = pickUnique(pool, used);
  assert.ok(pool.includes(wrapped));
});

test('renamePlayer works in LOBBY, rejects empty name, and rejects once game starts', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  const p1 = engine.joinPlayer({ name: 'Stare', socketId: 's1' }).player;

  assert.equal(engine.renamePlayer(p1.id, '   ').ok, false);
  const okRes = engine.renamePlayer(p1.id, 'Nové Jméno');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.name, 'Nové Jméno');
  assert.equal(engine.getPlayerState(p1.id).player.name, 'Nové Jméno');

  engine.startGame();
  assert.equal(engine.renamePlayer(p1.id, 'Po Startu').ok, false);
});

test('jokerReminder triggers at most once per game and only on rounds 4-5; question.source and primarySource are exposed', () => {
  const manyQuestions = Array.from({ length: 8 }, (_, i) => ({
    id: i + 1,
    source: i < 3 ? 'db' : 'ai',
    primarySource: i < 3 ? '30 otazek.txt (Co na to Češi)' : 'AI redakce — český každodenní život',
    question: `Otázka ${i + 1}?`,
    tags: ['rodina', 'zivot'],
    answers: [{ text: 'Ano', points: 100, aliases: ['ano'] }],
  }));
  const engine = new GameEngine(manyQuestions, { shuffle: false, rng: () => 0.2 });
  engine.updateSettings({ mode: 'solo', totalRounds: 8 });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  engine.startGame();

  assert.equal(engine.getHostState().question.source, 'db');
  assert.equal(engine.getPlayerState(p1.id).question.source, 'db');
  assert.equal(engine.getHostState().question.primarySource, '30 otazek.txt (Co na to Češi)');
  assert.equal(engine.getPlayerState(p1.id).question.primarySource, '30 otazek.txt (Co na to Češi)');

  let reminderCount = 0;
  const reminderRounds = [];
  for (let round = 1; round <= 7; round++) {
    engine.submitAnswer(p1.id, 'ano');
    engine.finishAnswering();
    const adv = engine.advanceFromEvaluation();
    assert.equal(adv.phase, PHASES.STANDINGS);
    const st = engine.getHostState();
    if (st.quip && st.quip.isJokerReminder) {
      reminderCount += 1;
      reminderRounds.push(st.round.current);
    }
    engine.startNextQuestion();
  }

  assert.equal(reminderCount, 1);
  assert.ok(reminderRounds[0] === 4 || reminderRounds[0] === 5, `got round ${reminderRounds[0]}`);
  assert.equal(engine.getHostState().question.source, 'ai');
  assert.equal(engine.getPlayerState(p1.id).question.source, 'ai');
  assert.equal(engine.getHostState().question.primarySource, 'AI redakce — český každodenní život');
  assert.equal(engine.getPlayerState(p1.id).question.primarySource, 'AI redakce — český každodenní život');
});

test('Hint power-up reveals best unrevealed non-#1 answer privately and is 1x per game', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false, rng: () => 0 });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Jan', socketId: 's2' }).player;
  engine.startGame();

  // Q1 has Sníh(52, #1), Víno(24, #2), Mléko(14, #3), Zeď(10, #4) -> best non-#1 is Víno (rank 2, 24 pts)
  const hRes = engine.useHint(p1.id);
  assert.equal(hRes.ok, true);
  assert.equal(hRes.hint.rank, 2);
  assert.equal(hRes.hint.points, 24);
  assert.equal(hRes.hint.maskedText, 'Vín _');
  assert.ok(hRes.hint.maskedText.includes('_'));
  assert.equal(engine.getPlayerState(p1.id).player.hintAvailable, false);
  assert.equal(engine.getPlayerState(p1.id).player.myHint.maskedText, hRes.hint.maskedText);
  // Private: p2 does not see p1's hint
  assert.equal(engine.getPlayerState(p2.id).player.myHint, null);
  assert.equal(engine.getPlayerState(p2.id).player.hintAvailable, true);

  // Calling again during same question returns same hint; next question cannot reuse
  assert.equal(engine.useHint(p1.id).alreadyActive, true);
  engine.submitAnswer(p1.id, 'sníh');
  engine.submitAnswer(p2.id, 'víno');
  engine.finishAnswering();
  engine.advanceFromEvaluation({ forceEndQuestion: true }); // reveal remaining
  engine.advanceFromEvaluation(); // STANDINGS
  engine.startNextQuestion();
  assert.equal(engine.useHint(p1.id).ok, false);
});

test('Shield power-up protects 100% points on collision and preserves streak on miss; boardSlots do not spoil', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Jan', socketId: 's2' }).player;
  engine.startGame();

  // p1 activates Shield on collision on Sníh (52 pts): p1 gets 52 (100%), p2 gets 39 (75%)
  assert.equal(engine.toggleShield(p1.id).active, true);
  engine.submitAnswer(p1.id, 'sníh');
  engine.submitAnswer(p2.id, 'sníh');
  engine.finishAnswering();

  const ev1 = engine.getHostState().evaluation.items;
  const evP1 = ev1.find((x) => x.actorId === p1.id);
  const evP2 = ev1.find((x) => x.actorId === p2.id);
  assert.equal(evP1.status, 'collision');
  assert.equal(evP1.shieldSavedCollision, true);
  assert.equal(evP1.points, 52);
  assert.equal(evP2.points, 39);

  // Zero-spoiler check: player boardSlots MUST NOT reveal newly flipped Sníh during EVALUATION
  const pState = engine.getPlayerState(p1.id);
  assert.equal(pState.boardSlots[0].revealed, false);
  assert.equal(pState.boardSlots[0].text, null);
  assert.equal(pState.player.committedScore, 0);
  assert.equal(pState.quip, null);

  // After advancing, p1's shield is spent (1x/game)
  engine.advanceFromEvaluation();
  assert.equal(engine.getPlayerState(p1.id).player.shieldAvailable, false);
  assert.equal(engine.toggleShield(p1.id).ok, false);

  // p2 builds streak=1, then activates Shield on a miss -> streak preserved!
  assert.equal(engine.toggleShield(p2.id).active, true);
  engine.submitAnswer(p1.id, 'mléko');
  engine.submitAnswer(p2.id, 'uplne mimo');
  engine.finishAnswering();
  const ev2P2 = engine.getHostState().evaluation.items.find((x) => x.actorId === p2.id);
  assert.equal(ev2P2.shieldSavedStreak, true);
  assert.equal(ev2P2.streak, 1);
});

test('Universal vote-to-continue requires >51% majority, toggles, and resets on phase change', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  engine.updateSettings({ mode: 'solo', totalRounds: 2 });
  const p1 = engine.joinPlayer({ name: 'A', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'B', socketId: 's2' }).player;
  const p3 = engine.joinPlayer({ name: 'C', socketId: 's3' }).player;
  const p4 = engine.joinPlayer({ name: 'D', socketId: 's4' }).player;
  engine.startGame();

  // Not allowed during ANSWERING
  assert.equal(engine.voteContinue(p1.id).ok, false);

  engine.submitAnswer(p1.id, 'sníh');
  engine.submitAnswer(p2.id, 'víno');
  engine.submitAnswer(p3.id, 'mléko');
  engine.submitAnswer(p4.id, 'cukr');
  engine.finishAnswering();

  // 4 players -> needed > 51% => 3 of 4 (2/4 = 50% is NOT enough!)
  const r1 = engine.voteContinue(p1.id);
  assert.equal(r1.ok, true);
  assert.equal(r1.passed, false);
  assert.equal(r1.summary.count, 1);
  assert.equal(r1.summary.needed, 3);

  // Toggle off
  const r1Off = engine.voteContinue(p1.id);
  assert.equal(r1Off.summary.count, 0);

  // Toggle back on + p2 -> 2/4 (50%) still not enough!
  engine.voteContinue(p1.id);
  const r2 = engine.voteContinue(p2.id);
  assert.equal(r2.passed, false);
  assert.equal(r2.summary.count, 2);

  // p3 -> 3/4 (75%) passes!
  const r3 = engine.voteContinue(p3.id);
  assert.equal(r3.passed, true);
  assert.equal(r3.summary.count, 3);

  // Advancing clears continue votes
  engine.advanceFromEvaluation({ forceEndQuestion: true });
  assert.equal(engine.getHostState().continueVote.count, 0);
  engine.advanceFromEvaluation(); // STANDINGS
  assert.equal(engine.phase, PHASES.STANDINGS);
  // Active banter pauses vote-to-continue until answered or skipped
  if (engine.getPublicBanter()?.status === 'asking') {
    assert.equal(engine.getHostState().continueVote, null);
    assert.equal(engine.voteContinue(p1.id).ok, false);
    engine.skipBanter();
  }
  assert.equal(engine.getHostState().continueVote.needed, 3);
  assert.equal(engine.voteContinue(p1.id).passed, false);
  assert.equal(engine.voteContinue(p2.id).passed, false);
  assert.equal(engine.voteContinue(p3.id).passed, true);
  engine.startNextQuestion();
  assert.equal(engine.phase, PHASES.ANSWERING);
  assert.equal(engine.getHostState().continueVote, null);
});

test('Weighted probabilistic team voting draws proportionally to votes (e.g. 3:2:1 -> 50% / 33% / 17%)', () => {
  function runWithRoll(rollValue) {
    const engine = new GameEngine(sampleQuestions, { shuffle: false, rng: () => rollValue });
    engine.updateSettings({ mode: 'teams', teamCount: 2, totalRounds: 1, singlePowerUpPerTurn: false });
    const members = [];
    for (let i = 0; i < 6; i++) {
      members.push(
        engine.joinPlayer({ name: `P${i}`, socketId: `s${i}`, teamId: 'team-blue' }).player
      );
    }
    engine.startGame();
    engine.submitAnswer(members[0].id, 'Sníh');
    engine.submitAnswer(members[1].id, 'Sníh');
    engine.submitAnswer(members[2].id, 'Sníh');
    engine.submitAnswer(members[3].id, 'Mléko');
    engine.submitAnswer(members[4].id, 'Mléko');
    engine.submitAnswer(members[5].id, 'Víno');
    assert.equal(engine.finishAnswering().phase, PHASES.TEAM_VOTING);

    // 3 votes -> opt 0 (Sníh), 2 votes -> opt 1 (Mléko), 1 vote -> opt 2 (Víno)
    engine.submitTeamVote(members[0].id, 0);
    engine.submitTeamVote(members[1].id, 0);
    engine.submitTeamVote(members[2].id, 0);
    engine.submitTeamVote(members[3].id, 1);
    engine.submitTeamVote(members[4].id, 1);
    const live = engine.getPlayerState(members[0].id).voting;
    assert.equal(live.options[0].chancePercent, 60); // 3/5 before last vote
    assert.equal(live.options[2].chancePercent, 0); // 0 votes -> 0%

    engine.submitTeamVote(members[5].id, 2);
    const full = engine.getPlayerState(members[0].id).voting;
    assert.equal(full.options[0].chancePercent, 50); // 3/6
    assert.equal(full.options[1].chancePercent, 33); // 2/6
    assert.equal(full.options[2].chancePercent, 17); // 1/6

    engine.finishTeamVoting();
    return engine.getHostState().evaluation.items[0].rawText;
  }

  assert.equal(runWithRoll(0.1), 'Sníh');
  assert.equal(runWithRoll(0.6), 'Mléko');
  assert.equal(runWithRoll(0.95), 'Víno');
});

test('Team power-up voting requires Ano/Ne majority, preserves availability on reject, and holds joker/shield into TEAM_VOTING', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false, rng: () => 0 });
  engine.updateSettings({ mode: 'teams', teamCount: 2, totalRounds: 1, finalMultiplier: 1, singlePowerUpPerTurn: false });
  const a1 = engine.joinPlayer({ name: 'A1', socketId: 's1', teamId: 'team-blue' }).player;
  const a2 = engine.joinPlayer({ name: 'A2', socketId: 's2', teamId: 'team-blue' }).player;
  const a3 = engine.joinPlayer({ name: 'A3', socketId: 's3', teamId: 'team-blue' }).player;
  const soloRed = engine.joinPlayer({ name: 'R1', socketId: 's4', teamId: 'team-red' }).player;
  engine.startGame();

  // 1-person team activates immediately without voting
  assert.equal(engine.toggleJoker(soloRed.id).active, true);

  // 3-person team proposes Hint -> pending vote
  const hintProp = engine.useHint(a1.id);
  assert.equal(hintProp.ok, true);
  assert.equal(hintProp.pending, true);
  assert.equal(engine.getPlayerState(a2.id).teamPowerUpVotes.length, 1);

  // Two teammates reject -> rejected & hint still available!
  assert.equal(engine.voteTeamPowerUp(a2.id, 'hint', false).status, 'pending');
  assert.equal(engine.voteTeamPowerUp(a3.id, 'hint', false).status, 'rejected');
  assert.equal(engine.getPlayerState(a1.id).player.hintAvailable, true);
  assert.equal(engine.getPlayerState(a1.id).player.myHint, null);

  // Propose Hint again and approve -> all teammates see hint!
  engine.useHint(a1.id);
  assert.equal(engine.voteTeamPowerUp(a2.id, 'hint', true).status, 'approved');
  assert.ok(engine.getPlayerState(a3.id).player.myHint?.maskedText.includes('_'));

  // Propose Joker during answering (only 1 Yes of 3 -> pending)
  assert.equal(engine.toggleJoker(a1.id).pending, true);
  engine.submitAnswer(a1.id, 'sníh');
  engine.submitAnswer(a2.id, 'sníh');
  engine.submitAnswer(a3.id, 'sníh');
  engine.submitAnswer(soloRed.id, 'víno');

  // Pending Joker vote keeps TEAM_VOTING open!
  assert.equal(engine.finishAnswering().phase, PHASES.TEAM_VOTING);
  const voteRes = engine.voteTeamPowerUp(a2.id, 'joker', true);
  assert.equal(voteRes.status, 'approved');
  assert.equal(voteRes.allTeamVotesDone, true);
  engine.finishTeamVoting();
  const blueItem = engine.getHostState().evaluation.items.find((i) => i.actorId === 'team-blue');
  assert.equal(blueItem.jokerUsed, true);
  assert.equal(blueItem.points, 104); // 52 * 2
});

test('questionPack filters questions with vs without custom QUESTION_QUIPS', () => {
  const fullQuestions = require('../data/questions.json');
  const engine = new GameEngine(fullQuestions, { shuffle: false });
  assert.equal(engine.getPoolStats().available, 600);

  engine.updateSettings({ questionPack: 'with_quips' });
  assert.equal(engine.settings.questionPack, 'with_quips');
  assert.equal(engine.getPoolStats().available, 290);

  engine.updateSettings({ questionPack: 'without_quips' });
  assert.equal(engine.settings.questionPack, 'without_quips');
  assert.equal(engine.getPoolStats().available, 310);

  engine.updateSettings({ questionPack: 'all' });
  assert.equal(engine.getPoolStats().available, 600);
});

test('testMode runs 2 dedicated sandbox questions without polluting playedQuestionIds', () => {
  const fullQuestions = require('../data/questions.json');
  const engine = new GameEngine(fullQuestions, { shuffle: false });
  engine.joinPlayer({ name: 'Tester', socketId: 's1' });

  engine.updateSettings({ totalRounds: 8 });
  engine.updateSettings({ testMode: true });
  assert.equal(engine.settings.testMode, true);
  assert.equal(engine.settings.totalRounds, 2);
  assert.equal(engine.getPoolStats().available, 2);

  const start = engine.startGame();
  assert.equal(start.ok, true);
  assert.equal(engine.gameQuestions.length, 2);
  for (const q of engine.gameQuestions) {
    assert.ok(q.id >= 9900, `Expected sandbox question id, got ${q.id}`);
    const sum = q.answers.reduce((acc, a) => acc + a.points, 0);
    assert.equal(sum, 100);
  }
  // Test mode must never mark sandbox or main questions as played
  assert.equal(engine.playedQuestionIds.size, 0);

  engine.resetToLobby();
  engine.updateSettings({ testMode: false });
  assert.equal(engine.settings.testMode, false);
  assert.equal(engine.settings.totalRounds, 8);
  assert.equal(engine.getPoolStats().available, 600);
});

test('persistent played_questions.json, dual skip modes (refund vs keep_points), and 1-5 question ratings', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cntc-persist-'));
  const historyPath = path.join(tmpDir, 'played_questions.json');
  const ratingsPath = path.join(tmpDir, 'question_ratings.json');

  try {
    const sample = require('../data/questions.json').slice(0, 5);
    const e1 = new GameEngine(sample, {
      shuffle: false,
      playedHistoryPath: historyPath,
      ratingsPath,
    });
    const p1 = e1.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
    const p2 = e1.joinPlayer({ name: 'Adam', socketId: 's2' }).player;
    e1.updateSettings({ totalRounds: 2, noRepeat: true });
    e1.startGame();

    const firstQId = e1.getCurrentQuestion().id;
    assert.equal(e1.playedQuestionIds.has(firstQId), true);
    assert.equal(fs.existsSync(historyPath), true);

    // Earn points in sub-round 1, then trigger REFUND skip -> rolls back points & unmarks played!
    e1.submitAnswer(p1.id, e1.getCurrentQuestion().answers[0].text);
    e1.submitAnswer(p2.id, 'úplný nesmysl');
    e1.finishAnswering();
    e1.advanceFromEvaluation();
    assert.ok(e1.players.get(p1.id).score > 0);

    e1.proposeSkip(p1.id, 'refund');
    const voteRes = e1.voteSkip(p2.id, true);
    assert.equal(voteRes.resolved, 'passed');
    assert.equal(e1.skipRefunded, true);
    assert.equal(e1.players.get(p1.id).score, 0, 'Refund skip must roll back points from this question');
    assert.equal(e1.playedQuestionIds.has(firstQId), false, 'Refund skip must unmark question as played');

    // Advance replaces the refunded question with another one
    e1.advanceFromEvaluation();
    const secondQId = e1.getCurrentQuestion().id;
    assert.notEqual(secondQId, firstQId);

    // Earn points in sub-round 1, then trigger KEEP_POINTS skip -> keeps points and counts question!
    e1.submitAnswer(p1.id, e1.getCurrentQuestion().answers[0].text);
    e1.submitAnswer(p2.id, 'nesmysl');
    e1.finishAnswering();
    e1.advanceFromEvaluation();
    const ptsBeforeKeepSkip = e1.players.get(p1.id).score;
    assert.ok(ptsBeforeKeepSkip > 0);

    e1.proposeSkip(p1.id, 'keep_points');
    e1.voteSkip(p2.id, true);
    assert.equal(e1.skipRefunded, false);
    assert.equal(e1.players.get(p1.id).score, ptsBeforeKeepSkip, 'keep_points skip must preserve earned points');

    // Rate the question 1-5 on questionDone EVALUATION
    const pState = e1.getPlayerState(p1.id);
    assert.equal(pState.questionRating?.enabled, true);
    const rateRes = e1.rateCurrentQuestion(p1.id, { questionRating: 1, answersRating: 2 });
    assert.equal(rateRes.ok, true);
    const savedRatings = JSON.parse(fs.readFileSync(ratingsPath, 'utf8'));
    assert.equal(savedRatings[String(secondQId)].avgQuestion, 1);
    assert.equal(savedRatings[String(secondQId)].avgAnswers, 2);

    // Fresh GameEngine instance reloads played_questions.json from disk!
    const e2 = new GameEngine(sample, {
      shuffle: false,
      playedHistoryPath: historyPath,
      ratingsPath,
    });
    assert.equal(e2.playedQuestionIds.has(secondQId), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('streak awards +5 on 3rd hit and every subsequent hit (4x, 5x...), and selectedSources filters by source tag', () => {
  const fullQuestions = require('../data/questions.json');
  const engine = new GameEngine(fullQuestions, { shuffle: false });
  const stats = engine.getPoolStats();
  assert.ok(stats.sourceCounts.surveys >= 100);
  assert.ok(stats.sourceCounts.tv >= 70);

  engine.updateSettings({ selectedSources: ['surveys'] });
  assert.equal(engine.getPoolStats().available, stats.sourceCounts.surveys);
  engine.updateSettings({ selectedSources: [] });

  // Streak 1 -> 0, 2 -> 0, 3 -> +5, 4 -> +5!
  const p = engine.joinPlayer({ name: 'Streaker', socketId: 's-st' }).player;
  engine.updateSettings({ totalRounds: 2 });
  engine.startGame();
  const q1 = engine.getCurrentQuestion();
  for (let i = 0; i < 3; i++) {
    engine.submitAnswer(p.id, q1.answers[i].text);
    engine.finishAnswering();
    const item = engine.getHostState().evaluation.items[0];
    assert.equal(item.streak, i + 1);
    assert.equal(item.streakBonus, i + 1 >= 3 ? 5 : 0);
    engine.advanceFromEvaluation();
  }
  // Advance from STANDINGS to Q2 for 4th consecutive hit -> also +5!
  if (engine.phase === PHASES.EVALUATION) engine.advanceFromEvaluation();
  if (engine.phase === PHASES.STANDINGS) engine.startNextQuestion();
  const q2 = engine.getCurrentQuestion();
  engine.submitAnswer(p.id, q2.answers[0].text);
  engine.finishAnswering();
  const item4 = engine.getHostState().evaluation.items[0];
  assert.equal(item4.streak, 4);
  assert.equal(item4.streakBonus, 5);
});

test('powerUpsEnabled, singlePowerUpPerTurn, endgame multipliers, 12 distinct colors, updateTeam', () => {
  const { PLAYER_COLORS } = require('../server/gameEngine');
  const { DEFAULT_ONNX_PROFILE } = require('../server/semanticMatcher');
  assert.equal(PLAYER_COLORS.length, 12);
  assert.equal(new Set(PLAYER_COLORS).size, 12);
  assert.equal(DEFAULT_ONNX_PROFILE, 'bge-m3');

  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  assert.equal(engine.settings.answerSeconds, 30);
  assert.equal(engine.settings.finalMultiplier, 2);
  assert.equal(engine.settings.quipFrequency, 'always');
  assert.equal(engine.settings.powerUpsEnabled, true);
  assert.equal(engine.settings.singlePowerUpPerTurn, true);

  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1', color: PLAYER_COLORS[5] }).player;
  const p2 = engine.joinPlayer({ name: 'Jan', socketId: 's2', color: PLAYER_COLORS[5] }).player;
  assert.equal(p1.color, PLAYER_COLORS[5]);
  assert.notEqual(p2.color, p1.color); // unique color enforced!
  assert.equal(engine.setPlayerColor(p2.id, p1.color).ok, false);
  assert.equal(engine.setPlayerColor(p2.id, PLAYER_COLORS[11]).ok, true);

  // Team customization
  const upd = engine.updateTeam('team-blue', { name: 'Rychlíci', color: '#112233' });
  assert.equal(upd.ok, true);
  assert.equal(engine.getTeamDef('team-blue').name, 'Rychlíci');
  assert.equal(engine.getTeamDef('team-blue').color, '#112233');

  // powerUpsEnabled = false blocks all power-ups
  engine.updateSettings({
    totalRounds: 2,
    noRepeat: false,
    powerUpsEnabled: false,
    singlePowerUpPerTurn: true,
    penultimateMultiplier: 2,
    finalMultiplier: 3,
  });
  engine.startGame();
  assert.equal(engine.toggleJoker(p1.id).ok, false);
  assert.equal(engine.toggleShield(p1.id).ok, false);
  assert.equal(engine.useHint(p1.id).ok, false);

  // Re-enable power-ups in lobby: Q1 is penultimate (2x); Joker stacks additively (2x + Joker = 3x)
  // singlePowerUpPerTurn blocks Hint after Shield on p1, while p2 uses Joker in 2x round -> 3x
  engine.resetToLobby();
  engine.updateSettings({ powerUpsEnabled: true });
  engine.startGame();
  assert.equal(engine.getHostState().round.multiplier, 2);
  assert.equal(engine.toggleShield(p1.id).ok, true);
  assert.equal(engine.useHint(p1.id).ok, false);
  assert.equal(engine.toggleJoker(p1.id).ok, false); // singlePowerUpPerTurn blocks 2nd bonus on p1
  assert.equal(engine.toggleJoker(p2.id).ok, true); // p2 uses Joker in 2x round -> additive 3x!

  // p1 hits Sníh (52) * 2x (collision avoided since p2 hits Mléko) = 104
  // p2 hits Mléko (14) * 3x (2x round + Joker +1x) = 42
  engine.submitAnswer(p1.id, 'sníh');
  engine.submitAnswer(p2.id, 'mléko');
  engine.finishAnswering();
  const p1Eval = engine.getHostState().evaluation.items.find((i) => i.actorId === p1.id);
  const p2Eval = engine.getHostState().evaluation.items.find((i) => i.actorId === p2.id);
  assert.equal(p1Eval.points, 104);
  assert.equal(p2Eval.points, 42);
});

test('myHint is hidden from player state once hinted answer is revealed', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false });
  const p1 = engine.joinPlayer({ name: 'Eva', socketId: 's1' }).player;
  const p2 = engine.joinPlayer({ name: 'Jan', socketId: 's2' }).player;
  engine.updateSettings({ totalRounds: 1, noRepeat: false });
  engine.startGame();

  const hintRes = engine.useHint(p1.id);
  assert.equal(hintRes.ok, true);
  assert.ok(engine.getPlayerState(p1.id).player.myHint);

  // Even if another player guesses the hinted answer, once committed in next sub-round myHint is hidden
  const hintedAnswer = sampleQuestions[0].answers[hintRes.hint.answerIndex].text;
  engine.submitAnswer(p1.id, 'blbost');
  engine.submitAnswer(p2.id, hintedAnswer);
  engine.finishAnswering();
  engine.advanceFromEvaluation();
  assert.equal(engine.phase, PHASES.ANSWERING);
  assert.equal(engine.getPlayerState(p1.id).player.myHint, null);
});

test('playedOnly filters exclusively to already played questions and toggles mutually with noRepeat/testMode', () => {
  const qs = [
    ...sampleQuestions,
    {
      id: 3,
      question: 'Co má křídla?',
      respondents: 100,
      answers: [
        { text: 'Pták', points: 60, aliases: ['ptak'] },
        { text: 'Letadlo', points: 40, aliases: ['letadlo'] },
      ],
    },
  ];
  const engine = new GameEngine(qs, { shuffle: false });
  engine.joinPlayer({ name: 'Eva', socketId: 's1' });

  // Initially no played questions -> enabling playedOnly yields 0 available and blocks startGame
  assert.equal(engine.updateSettings({ noRepeat: true, playedOnly: true }).ok, true);
  assert.equal(engine.settings.playedOnly, true);
  assert.equal(engine.settings.noRepeat, false);
  assert.equal(engine.settings.testMode, false);
  assert.equal(engine.getFilteredQuestions().length, 0);
  assert.equal(engine.startGame().ok, false);

  // Toggling noRepeat back on disables playedOnly
  engine.updateSettings({ noRepeat: true });
  assert.equal(engine.settings.noRepeat, true);
  assert.equal(engine.settings.playedOnly, false);

  // Mark 2 of 3 questions as played
  engine.playedQuestionIds.add(1);
  engine.playedQuestionIds.add(3);

  // Turning testMode on clears playedOnly
  engine.updateSettings({ playedOnly: true });
  assert.equal(engine.settings.playedOnly, true);
  engine.updateSettings({ testMode: true });
  assert.equal(engine.settings.testMode, true);
  assert.equal(engine.settings.playedOnly, false);

  // Turning playedOnly on clears testMode and restricts pool strictly to played IDs
  engine.updateSettings({ playedOnly: true, totalRounds: 2 });
  assert.equal(engine.settings.testMode, false);
  assert.equal(engine.settings.noRepeat, false);
  assert.equal(engine.settings.playedOnly, true);
  const filteredIds = engine.getFilteredQuestions().map((q) => q.id).sort((a, b) => a - b);
  assert.deepEqual(filteredIds, [1, 3]);
  assert.equal(engine.startGame().ok, true);
  assert.deepEqual(engine.gameQuestions.map((q) => q.id).sort((a, b) => a - b), [1, 3]);
});
