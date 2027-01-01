'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { GameEngine, PHASES } = require('../server/gameEngine');
const { createAppServer } = require('../server/index');

const sampleQuestions = [
  {
    id: 101,
    question: 'Co trvá rodičům déle než dětem?',
    respondents: 100,
    answers: [
      { text: 'Práce s počítačem', points: 31, aliases: ['pocitac', 'prace na pc'] },
      { text: 'Jedení', points: 27, aliases: ['jidlo', 'jist'] },
      { text: 'Učení', points: 18, aliases: ['ucit se'] },
      { text: 'Nakupování', points: 13, aliases: ['nakup', 'nakupy'] },
      { text: 'Mytí', points: 11, aliases: ['sprcha', 'koupani'] },
    ],
  },
  {
    id: 102,
    question: 'Co si Češi dávají do čaje?',
    respondents: 100,
    answers: [
      { text: 'Citrón', points: 45, aliases: ['citron'] },
      { text: 'Med', points: 35, aliases: ['medik'] },
      { text: 'Cukr', points: 20, aliases: ['cukr krystal'] },
    ],
  },
  {
    id: 103,
    question: 'Co dělají lidé v pátek večer?',
    respondents: 100,
    answers: [
      { text: 'Jdou na pivo', points: 50, aliases: ['pivo', 'hospoda'] },
      { text: 'Koukají na TV', points: 30, aliases: ['televize', 'tv'] },
      { text: 'Spí', points: 20, aliases: ['spanek'] },
    ],
  },
];

function setupTwoTeams(engine) {
  engine.updateSettings({ mode: 'steal', totalRounds: 2, answerSeconds: 30 });
  const b1 = engine.joinPlayer({ name: 'B1', teamId: 'team-blue', socketId: 'sb1' }).player;
  const b2 = engine.joinPlayer({ name: 'B2', teamId: 'team-blue', socketId: 'sb2' }).player;
  const r1 = engine.joinPlayer({ name: 'R1', teamId: 'team-red', socketId: 'sr1' }).player;
  const r2 = engine.joinPlayer({ name: 'R2', teamId: 'team-red', socketId: 'sr2' }).player;
  return { b1, b2, r1, r2 };
}

function submitSteal(engine, playerId, text) {
  const prep = engine.prepareStealGuess(playerId, text);
  assert.equal(prep.ok, true, prep.error);
  return engine.resolveStealGuess();
}

test('Steal mode lobby locks teamCount=2, defaults totalRounds=5, requires players in both teams', () => {
  const fiveQs = [
    ...sampleQuestions,
    { id: 104, question: 'Q4', respondents: 100, answers: [{ text: 'A', points: 100, aliases: [] }] },
    { id: 105, question: 'Q5', respondents: 100, answers: [{ text: 'B', points: 100, aliases: [] }] },
    { id: 106, question: 'Q6', respondents: 100, answers: [{ text: 'C', points: 100, aliases: [] }] },
  ];
  const engine = new GameEngine(fiveQs, { shuffle: false, buzzDelayMs: 0 });
  engine.updateSettings({ teamCount: 4, totalRounds: 10 });
  const res = engine.updateSettings({ mode: 'steal' });
  assert.equal(res.ok, true);
  assert.equal(engine.settings.teamCount, 2);
  assert.equal(engine.settings.totalRounds, 5);

  // Power-ups disabled in steal mode
  const b1 = engine.joinPlayer({ name: 'B1', teamId: 'team-blue', socketId: 's1' }).player;
  assert.equal(engine.startGame().ok, false); // Red team empty

  engine.joinPlayer({ name: 'R1', teamId: 'team-red', socketId: 's2' });
  assert.equal(engine.startGame().ok, true);
  assert.equal(engine.phase, PHASES.FACEOFF_BUZZ);
  assert.equal(engine.toggleJoker(b1.id).ok, false);
  assert.equal(engine.toggleShield(b1.id).ok, false);
  assert.equal(engine.useHint(b1.id).ok, false);
});

test('Face-off #1 instant win, rebuttal win/loss, and double-miss sudden death', () => {
  // Case A: #1 instant win
  const e1 = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  const p1 = setupTwoTeams(e1);
  assert.equal(e1.startGame().ok, true);
  assert.equal(e1.buzzFaceoff(p1.b2.id).ok, false); // Not captain
  assert.equal(e1.buzzFaceoff(p1.b1.id).ok, true);
  assert.equal(e1.phase, PHASES.FACEOFF_ANSWER);
  submitSteal(e1, p1.b1.id, 'práce s počítačem');
  assert.equal(e1.phase, PHASES.PLAY_OR_PASS);
  assert.equal(e1.steal.faceoffWinnerTeamId, 'team-blue');
  assert.equal(e1.steal.roundBank, 31);

  // Case B: rebuttal win (blue gets #3 Učení, red gets #2 Jedení)
  const e2 = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  const p2 = setupTwoTeams(e2);
  e2.startGame();
  e2.buzzFaceoff(p2.b1.id);
  submitSteal(e2, p2.b1.id, 'učení');
  assert.equal(e2.phase, PHASES.FACEOFF_ANSWER);
  assert.equal(e2.steal.faceoffStage, 'second_rebuttal');
  assert.equal(e2.steal.activePlayerId, p2.r1.id);
  submitSteal(e2, p2.r1.id, 'jedení');
  assert.equal(e2.phase, PHASES.PLAY_OR_PASS);
  assert.equal(e2.steal.faceoffWinnerTeamId, 'team-red');
  assert.equal(e2.steal.roundBank, 45);

  // Case C: rebuttal loss (blue gets #2 Jedení, red gets #3 Učení -> blue wins)
  const e3 = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  const p3 = setupTwoTeams(e3);
  e3.startGame();
  e3.buzzFaceoff(p3.b1.id);
  submitSteal(e3, p3.b1.id, 'jedení');
  submitSteal(e3, p3.r1.id, 'učení');
  assert.equal(e3.phase, PHASES.PLAY_OR_PASS);
  assert.equal(e3.steal.faceoffWinnerTeamId, 'team-blue');

  // Case D: double-miss -> sudden death alternates in original buzzer order
  const e4 = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  const p4 = setupTwoTeams(e4);
  e4.startGame();
  e4.buzzFaceoff(p4.r1.id); // Red buzzed first
  submitSteal(e4, p4.r1.id, 'nesmysl');
  assert.equal(e4.steal.faceoffStage, 'second_after_miss');
  assert.equal(e4.steal.activeTeamId, 'team-blue');
  submitSteal(e4, p4.b1.id, 'blbost');
  assert.equal(e4.steal.faceoffStage, 'sudden_death');
  assert.equal(e4.steal.activeTeamId, 'team-red');
  submitSteal(e4, p4.r1.id, 'mytí');
  assert.equal(e4.phase, PHASES.PLAY_OR_PASS);
  assert.equal(e4.steal.faceoffWinnerTeamId, 'team-red');
});

test('Play/Pass swaps teams, 3 strikes lead to successful steal vs failed steal, and round end rotates captains', () => {
  // Successful steal after pass (official Albi example!)
  const engine = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  engine.updateSettings({ finalMultiplier: 1 });
  const { b1, b2, r1, r2 } = setupTwoTeams(engine);
  engine.startGame();

  // Blue buzzes first -> Učení (18), Red rebuts -> Jedení (27) -> Red wins faceoff
  engine.buzzFaceoff(b1.id);
  submitSteal(engine, b1.id, 'učení');
  submitSteal(engine, r1.id, 'jedení');
  assert.equal(engine.phase, PHASES.PLAY_OR_PASS);
  assert.equal(engine.steal.roundBank, 45);

  // Red decides to PASS to Blue
  assert.equal(engine.submitPlayOrPass(b1.id, 'play').ok, false); // Blue can't vote
  engine.submitPlayOrPass(r1.id, 'pass');
  engine.submitPlayOrPass(r2.id, 'pass');
  assert.equal(engine.phase, PHASES.TEAM_PLAY);
  assert.equal(engine.steal.playingTeamId, 'team-blue');
  assert.equal(engine.steal.stealingTeamId, 'team-red');
  assert.equal(engine.steal.activePlayerId, b2.id); // Teammate after captain

  // Blue gets 1 hit (Nakupování = 13) then 3 strikes
  submitSteal(engine, b2.id, 'nakupování');
  assert.equal(engine.steal.roundBank, 58);
  assert.equal(engine.steal.activePlayerId, b1.id);
  submitSteal(engine, b1.id, 'spatna1');
  assert.equal(engine.steal.strikes, 1);
  submitSteal(engine, b2.id, 'spatna2');
  assert.equal(engine.steal.strikes, 2);
  submitSteal(engine, b1.id, 'spatna3');
  assert.equal(engine.phase, PHASES.STEAL_ATTEMPT);
  assert.equal(engine.steal.activeTeamId, 'team-red');
  assert.equal(engine.steal.activePlayerId, r1.id); // Red captain steals

  // Red steals with Mytí (11) -> gets entire bank 58 + 11 = 69, Blue gets 0!
  submitSteal(engine, r1.id, 'mytí');
  assert.equal(engine.phase, PHASES.STEAL_ROUND_END);
  assert.equal(engine.steal.roundOutcome, 'steal_success');
  assert.equal(engine.teamState.get('team-red').score, 69);
  assert.equal(engine.teamState.get('team-blue').score, 0);
  assert.equal(engine.showingRemaining, true);

  // Advance skips STANDINGS directly into next round FACEOFF_BUZZ with rotated captains (b2 and r2)
  assert.equal(engine.advanceFromStealRoundEnd().phase, PHASES.FACEOFF_BUZZ);
  assert.equal(engine.steal.captains['team-blue'], b2.id);
  assert.equal(engine.steal.captains['team-red'], r2.id);

  // Failed steal on Q2: Red wins faceoff, plays, hits nothing else, 3 strikes, Blue misses steal -> Red keeps bank
  engine.buzzFaceoff(r2.id);
  submitSteal(engine, r2.id, 'citrón'); // #1 (45)
  engine.submitPlayOrPass(r1.id, 'play');
  engine.submitPlayOrPass(r2.id, 'play');
  submitSteal(engine, r1.id, 'x1');
  submitSteal(engine, r2.id, 'x2');
  submitSteal(engine, r1.id, 'x3');
  assert.equal(engine.phase, PHASES.STEAL_ATTEMPT);
  assert.equal(engine.steal.activePlayerId, b2.id);
  submitSteal(engine, b2.id, 'blbost');
  assert.equal(engine.phase, PHASES.STEAL_ROUND_END);
  assert.equal(engine.steal.roundOutcome, 'steal_failed');
  assert.equal(engine.teamState.get('team-red').score, 69 + 45);
  assert.equal(engine.teamState.get('team-blue').score, 0);

  // Final round ends -> GAME_OVER
  assert.equal(engine.advanceFromStealRoundEnd().phase, PHASES.GAME_OVER);
});

test('Team play board clear awards full bank and Host override converts 3rd strike into hit', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  engine.updateSettings({ finalMultiplier: 1 });
  const { b1, b2, r1, r2 } = setupTwoTeams(engine);
  engine.startGame();
  engine.buzzFaceoff(b1.id);
  submitSteal(engine, b1.id, 'práce s počítačem'); // #1 (31)
  engine.submitPlayOrPass(b1.id, 'play');
  engine.submitPlayOrPass(b2.id, 'play');

  submitSteal(engine, b2.id, 'jedení'); // 27
  submitSteal(engine, b1.id, 'učení'); // 18
  submitSteal(engine, b2.id, 'nakupování'); // 13
  submitSteal(engine, b1.id, 'chyba1');
  submitSteal(engine, b2.id, 'chyba2');
  submitSteal(engine, b1.id, 'hygiena'); // Miss -> 3rd strike -> STEAL_ATTEMPT
  assert.equal(engine.phase, PHASES.STEAL_ATTEMPT);
  assert.equal(engine.steal.lastAction.canOverride, true);

  // Host overrides last guess to index 4 (Mytí = 11) -> clears board -> Blue wins full 100 b.!
  const ov = engine.overrideLastStealAction(4);
  assert.equal(ov.ok, true);
  assert.equal(engine.phase, PHASES.STEAL_ROUND_END);
  assert.equal(engine.steal.roundOutcome, 'board_cleared');
  assert.equal(engine.teamState.get('team-blue').score, 100);
  assert.equal(engine.teamState.get('team-red').score, 0);
  assert.ok(r1 && r2);
});

test('Disconnect mid-round reassigns active captain/speaker automatically', () => {
  const engine = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  engine.updateSettings({ finalMultiplier: 1 });
  const { b1, b2, r1 } = setupTwoTeams(engine);
  engine.startGame();
  assert.equal(engine.steal.captains['team-blue'], b1.id);

  // b1 disconnects during FACEOFF_BUZZ -> b2 becomes Blue captain and can buzz!
  engine.disconnectSocket('sb1');
  assert.equal(engine.steal.captains['team-blue'], b2.id);
  assert.equal(engine.buzzFaceoff(b2.id).ok, true);
  assert.equal(engine.phase, PHASES.FACEOFF_ANSWER);
  assert.equal(engine.steal.activePlayerId, b2.id);
  assert.ok(r1);
});

test('Traffic-light buzzer: red wait, false start gives opponent first turn, green records reactionMs, pause preserves delay', () => {
  // False start before green
  const e1 = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 2000 });
  const p1 = setupTwoTeams(e1);
  e1.startGame();
  const viewBefore = e1.getHostState().steal;
  assert.equal(viewBefore.buzzReady, false);
  assert.ok(viewBefore.buzzReadyAt > Date.now());

  const fsRes = e1.buzzFaceoff(p1.b1.id, { now: e1.steal.buzzReadyAt - 500 });
  assert.equal(fsRes.ok, true);
  assert.equal(fsRes.falseStart, true);
  assert.equal(fsRes.teamId, 'team-red');
  assert.equal(fsRes.offenderTeamId, 'team-blue');
  assert.equal(e1.steal.lastAction.type, 'false_start');
  assert.equal(e1.steal.activeTeamId, 'team-red');
  assert.equal(e1.steal.activePlayerId, p1.r1.id);

  // Valid buzz after green records reactionMs + pause/resume preserves remaining red-light delay
  const e2 = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 2000 });
  const p2 = setupTwoTeams(e2);
  e2.startGame();
  e2.togglePause();
  assert.equal(e2.steal.buzzReadyAt, null);
  assert.ok(e2.steal.pausedBuzzRemainingMs > 0);
  e2.togglePause();
  assert.ok(e2.steal.buzzReadyAt > Date.now());
  assert.equal(e2.steal.pausedBuzzRemainingMs, 0);

  const okRes = e2.buzzFaceoff(p2.r1.id, { now: e2.steal.buzzReadyAt + 240 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.falseStart, false);
  assert.equal(okRes.reactionMs, 240);
  assert.equal(okRes.teamId, 'team-red');
  assert.equal(e2.steal.lastAction.type, 'buzz');
  assert.match(e2.steal.lastAction.text, /240 ms/);

  // Faceoff answer timer is 5s shorter than normal answerSeconds (30->25, 20->15)
  assert.equal(e2.timerDurationSec, 25);
  const eShort = new GameEngine(sampleQuestions, { shuffle: false, buzzDelayMs: 0 });
  const ps = setupTwoTeams(eShort);
  eShort.updateSettings({ answerSeconds: 20 });
  eShort.startGame();
  eShort.buzzFaceoff(ps.b1.id);
  assert.equal(eShort.timerDurationSec, 15);

  // Default random buzzDelayMs is longer (3.2s..6.0s) and awaitingSpeech holds buzzer until host finishes reading
  const eSpeech = new GameEngine(sampleQuestions, { shuffle: false, rng: () => 0.5 });
  const psp = setupTwoTeams(eSpeech);
  eSpeech.setHostTtsActive(true);
  eSpeech.startGame();
  assert.ok(eSpeech.steal.buzzDelayMs >= 3200 && eSpeech.steal.buzzDelayMs <= 6000);
  assert.equal(eSpeech.steal.awaitingSpeech, true);
  assert.equal(eSpeech.getHostState().steal.buzzReady, false);
  const blockedBuzz = eSpeech.buzzFaceoff(psp.b1.id, { now: Date.now() });
  assert.equal(blockedBuzz.ok, false);
  assert.equal(eSpeech.releaseFaceoffBuzzAfterSpeech().ok, true);
  assert.equal(eSpeech.steal.awaitingSpeech, false);
  assert.ok(eSpeech.steal.buzzReadyAt >= Date.now() + eSpeech.steal.buzzDelayMs - 50);
  assert.equal(eSpeech.getHostState().steal.buzzReady, false);
});

test('All 600 questions have spoiler-free answerHint and Krádež exposes answerHint with ~50% quip frequency', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { isQuipSpoilerFree } = require('../server/matonoha');
  const questions = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'data', 'questions.json'), 'utf8')
  );
  assert.equal(questions.length, 600);
  for (const q of questions) {
    assert.equal(typeof q.answerHint, 'string', `Missing answerHint on Q${q.id}`);
    assert.ok(q.answerHint.trim().length >= 5, `Too short answerHint on Q${q.id}`);
    assert.ok(q.answerHint.length <= 75, `Too long answerHint on Q${q.id}: ${q.answerHint}`);
    assert.ok(
      Number.isInteger(q.detailLevel) && q.detailLevel >= 1 && q.detailLevel <= 5,
      `Invalid detailLevel on Q${q.id}: ${q.detailLevel}`
    );
    assert.equal(
      isQuipSpoilerFree(q.answerHint, q),
      true,
      `Spoiler answerHint on Q${q.id}: ${q.answerHint}`
    );
  }

  // Verify answerHint exposure & mid-round quip cap (<= 2) in Krádež mode
  const engine = new GameEngine(
    [
      {
        ...sampleQuestions[0],
        answerHint: 'Krátká každodenní činnost',
        detailLevel: 2,
      },
    ],
    { shuffle: false, buzzDelayMs: 0, rng: () => 0.01 }
  );
  const { b1, b2 } = setupTwoTeams(engine);
  engine.updateSettings({ detailHintMode: 'both', quipFrequency: 'normal' });
  engine.startGame();
  assert.equal(engine.getHostState().settings.detailHintMode, 'both');
  assert.equal(engine.getPlayerState(b1.id).settings.detailHintMode, 'both');
  assert.equal(engine.getHostState().question.answerHint, 'Krátká každodenní činnost');
  assert.equal(engine.getHostState().question.detailLevel, 2);
  assert.equal(engine.getPlayerState(b1.id).question.detailLevel, 2);

  engine.buzzFaceoff(b1.id);
  submitSteal(engine, b1.id, 'práce s počítačem');
  engine.submitPlayOrPass(b1.id, 'play');
  engine.submitPlayOrPass(b2.id, 'play');
  submitSteal(engine, b2.id, 'jedení');
  submitSteal(engine, b1.id, 'učení');
  submitSteal(engine, b2.id, 'nakupování');
  assert.ok(engine.steal.quipsSpokenThisRound <= 2, 'Mid-round quips should be capped at 2');

  // Verify quipFrequency: off suppresses quips, low caps Krádež at 1, always forces speech
  const eOff = new GameEngine([sampleQuestions[0]], { shuffle: false, buzzDelayMs: 0, rng: () => 0.01 });
  const pOff = setupTwoTeams(eOff);
  eOff.updateSettings({ quipFrequency: 'off' });
  eOff.startGame();
  assert.equal(eOff.currentQuip, null);
  eOff.buzzFaceoff(pOff.b1.id);
  const rOff = submitSteal(eOff, pOff.b1.id, 'práce s počítačem');
  assert.equal(rOff.lastAction.popupQuip, undefined);

  const eLow = new GameEngine([sampleQuestions[0]], { shuffle: false, buzzDelayMs: 0, rng: () => 0.01 });
  const pLow = setupTwoTeams(eLow);
  eLow.updateSettings({ quipFrequency: 'low' });
  eLow.startGame();
  eLow.buzzFaceoff(pLow.b1.id);
  submitSteal(eLow, pLow.b1.id, 'práce s počítačem');
  eLow.submitPlayOrPass(pLow.b1.id, 'play');
  eLow.submitPlayOrPass(pLow.b2.id, 'play');
  submitSteal(eLow, pLow.b2.id, 'jedení');
  submitSteal(eLow, pLow.b1.id, 'učení');
  assert.ok(eLow.steal.quipsSpokenThisRound <= 1, 'Low quipFrequency should cap Krádež at 1');

  const eAlways = new GameEngine([sampleQuestions[0]], { shuffle: false, buzzDelayMs: 0, rng: () => 0.99 });
  const pAlways = setupTwoTeams(eAlways);
  eAlways.updateSettings({ quipFrequency: 'always' });
  eAlways.startGame();
  assert.equal(eAlways.currentQuip.speakIntro, true);
  eAlways.buzzFaceoff(pAlways.b1.id);
  const rAlways = submitSteal(eAlways, pAlways.b1.id, 'práce s počítačem');
  assert.ok(rAlways.lastAction.popupQuip?.text, 'Always quipFrequency should produce popupQuip even with rng=0.99');
});

test('Steal answer modes: vote & captain_pick, Tomi Paci quips, and judgingRating', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tmpRatings = path.join(os.tmpdir(), `cntc-ratings-${Date.now()}.json`);

  try {
    // 1. vote mode: unanimous skips voting, divergent triggers STEAL_TEAM_DECIDE weighted vote
    const e1 = new GameEngine(sampleQuestions, {
      shuffle: false,
      buzzDelayMs: 0,
      ratingsPath: tmpRatings,
      rng: () => 0.1,
    });
    const p1 = setupTwoTeams(e1);
    e1.updateSettings({ stealAnswerMode: 'vote' });
    e1.startGame();
    assert.ok(e1.currentQuip?.text); // FACEOFF_BUZZ quip

    e1.buzzFaceoff(p1.b1.id);
    submitSteal(e1, p1.b1.id, 'práce s počítačem'); // #1
    e1.submitPlayOrPass(p1.b1.id, 'play');
    e1.submitPlayOrPass(p1.b2.id, 'play');
    assert.equal(e1.phase, PHASES.TEAM_PLAY);
    assert.equal(e1.isStealTeamMultiSubmitPhase(), true);

    // Unanimous proposal -> directly evaluates
    assert.equal(e1.submitStealTeamProposal(p1.b1.id, 'jedení').allSubmitted, false);
    assert.equal(e1.submitStealTeamProposal(p1.b2.id, 'jedení').allSubmitted, true);
    const fin1 = e1.finishStealTeamSubmissions();
    assert.equal(fin1.action, 'evaluate');
    e1.resolveStealGuess();
    assert.equal(e1.steal.roundBank, 58);

    // Divergent proposals -> STEAL_TEAM_DECIDE -> vote resolves
    e1.submitStealTeamProposal(p1.b1.id, 'učení');
    e1.submitStealTeamProposal(p1.b2.id, 'nakupování');
    const fin2 = e1.finishStealTeamSubmissions();
    assert.equal(fin2.action, 'decide');
    assert.equal(e1.phase, PHASES.STEAL_TEAM_DECIDE);
    assert.equal(e1.submitStealTeamDecision(p1.b1.id, 0).resolved, false);
    assert.equal(e1.submitStealTeamDecision(p1.b2.id, 0).resolved, true);
    e1.resolveStealGuess();
    assert.equal(e1.steal.roundBank, 76);

    // 2. captain_pick mode: only activePlayerId can choose final proposal
    const e2 = new GameEngine(sampleQuestions, {
      shuffle: false,
      buzzDelayMs: 0,
      ratingsPath: tmpRatings,
      rng: () => 0.1,
    });
    const p2 = setupTwoTeams(e2);
    e2.updateSettings({ stealAnswerMode: 'captain_pick' });
    e2.startGame();
    e2.buzzFaceoff(p2.b1.id);
    submitSteal(e2, p2.b1.id, 'práce s počítačem');
    e2.submitPlayOrPass(p2.b1.id, 'play');
    e2.submitPlayOrPass(p2.b2.id, 'play');
    e2.submitStealTeamProposal(p2.b1.id, 'učení');
    e2.submitStealTeamProposal(p2.b2.id, 'jedení');
    e2.finishStealTeamSubmissions();
    assert.equal(e2.phase, PHASES.STEAL_TEAM_DECIDE);
    const activePickId = e2.steal.activePlayerId;
    const otherId = activePickId === p2.b1.id ? p2.b2.id : p2.b1.id;
    assert.equal(e2.submitStealTeamDecision(otherId, 0).ok, false);
    assert.equal(e2.submitStealTeamDecision(activePickId, 1).resolved, true);
    e2.resolveStealGuess();
    assert.equal(e2.steal.roundBank, 58);

    // 3. Tomi Paci quips in STEAL_ATTEMPT and STEAL_ROUND_END
    e2.enterStealAttempt();
    assert.ok(e2.currentQuip?.text);
    e2.finishStealRound('team-red', 'steal_success');
    assert.ok(e2.currentQuip?.text);

    // 4. 3rd rating scale: judgingRating persisted & averaged
    assert.equal(
      e2.rateCurrentQuestion(p2.b1.id, { questionRating: 1, answersRating: 2, judgingRating: 1 }).ok,
      true
    );
    assert.equal(
      e2.rateCurrentQuestion(p2.r1.id, { questionRating: 2, answersRating: 2, judgingRating: 3 }).ok,
      true
    );
    const db = JSON.parse(fs.readFileSync(tmpRatings, 'utf8'));
    assert.equal(db['101'].avgJudging, 2);
  } finally {
    if (fs.existsSync(tmpRatings)) fs.unlinkSync(tmpRatings);
  }
});

test('End-to-end Socket.IO flow in Steal mode', async () => {
  const srv = createAppServer({
    port: 0,
    questions: sampleQuestions,
    readOnlyQuestions: true,
    engineOptions: { shuffle: false, buzzDelayMs: 0 },
    semanticMatcher: {
      hasGemini: () => false,
      hasOnnx: () => false,
      getStatus: () => ({ modeLabel: 'Základní', gemini: 'off', onnx: 'off' }),
      clearLog: () => {},
      resolveEntries: async () => new Map(),
      warmup: () => {},
      exportLogCsv: () => '',
    },
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const connect = () =>
    new Promise((resolve) => {
      const s = ioClient(baseUrl, { transports: ['websocket'] });
      s.on('connect', () => resolve(s));
    });
  const emitAck = (sock, evt, payload) =>
    new Promise((resolve) => {
      if (payload === undefined) sock.emit(evt, resolve);
      else sock.emit(evt, payload, resolve);
    });

  const host = await connect();
  const blue = await connect();
  const red = await connect();

  try {
    await emitAck(host, 'host:join');
    await emitAck(host, 'host:updateSettings', { mode: 'steal', totalRounds: 1, finalMultiplier: 1 });
    await emitAck(blue, 'player:join', { name: 'Modrý', teamId: 'team-blue' });
    await emitAck(red, 'player:join', { name: 'Červený', teamId: 'team-red' });

    const startRes = await emitAck(host, 'host:startGame');
    assert.equal(startRes.ok, true);
    assert.equal(srv.engine.phase, PHASES.FACEOFF_BUZZ);

    const buzzRes = await emitAck(blue, 'player:buzz');
    assert.equal(buzzRes.ok, true);
    assert.equal(srv.engine.phase, PHASES.FACEOFF_ANSWER);

    const ansRes = await emitAck(blue, 'player:submitAnswer', { text: 'práce s počítačem' });
    assert.equal(ansRes.ok, true);
    assert.equal(srv.engine.phase, PHASES.PLAY_OR_PASS);

    const decRes = await emitAck(blue, 'player:playOrPass', { choice: 'play' });
    assert.equal(decRes.ok, true);
    assert.equal(srv.engine.phase, PHASES.TEAM_PLAY);

    // Clear remaining 4 answers -> STEAL_ROUND_END -> advance -> GAME_OVER
    for (const ans of ['jedení', 'učení', 'nakupování', 'mytí']) {
      const r = await emitAck(blue, 'player:submitAnswer', { text: ans });
      assert.equal(r.ok, true);
    }
    assert.equal(srv.engine.phase, PHASES.STEAL_ROUND_END);
    assert.equal(srv.engine.teamState.get('team-blue').score, 100);

    await emitAck(host, 'host:advance');
    assert.equal(srv.engine.phase, PHASES.GAME_OVER);
  } finally {
    host.disconnect();
    blue.disconnect();
    red.disconnect();
    await srv.close();
  }
});
