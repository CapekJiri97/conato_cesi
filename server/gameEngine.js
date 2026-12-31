'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { matchAnswer, matchAnswerDetailed, canonicalizeProposal, normalizeText } = require('./matcher');
const {
  createQuipHistory,
  getMentionCount,
  recordMention,
  pickFairestActor,
  hasDirectBanterMatch,
  pickBanterQuestion,
  getBanterReaction,
  getMatonohaQuip,
  getAnswerPopupQuip,
  getOffBoardQuip,
  QUESTION_QUIPS,
} = require('./matonoha');

const TEAM_DEFS = [
  { id: 'team-blue', name: 'Modří', color: '#3b82f6', emoji: '🔵' },
  { id: 'team-red', name: 'Červení', color: '#ef4444', emoji: '🔴' },
  { id: 'team-green', name: 'Zelení', color: '#22c55e', emoji: '🟢' },
  { id: 'team-yellow', name: 'Žlutí', color: '#eab308', emoji: '🟡' },
  { id: 'team-purple', name: 'Fialoví', color: '#a855f7', emoji: '🟣' },
  { id: 'team-orange', name: 'Oranžoví', color: '#f97316', emoji: '🟠' },
];

const TOPIC_TAGS = [
  { id: 'jidlo', label: '🍽 Jídlo & pití' },
  { id: 'zivot', label: '💼 Běžný život' },
  { id: 'zabava', label: '🎬 Volný čas & sport' },
  { id: 'party', label: '🔥 Párty / 18+' },
];

const VALID_TAG_IDS = new Set(TOPIC_TAGS.map((t) => t.id));

// Dedicated 2-question sandbox set for Test Mode (never spoils or pollutes main 500-question history)
const TEST_QUESTIONS = [
  {
    id: 9901,
    source: 'test',
    primarySource: 'Testovací sada',
    question: 'Co si Češi nejčastěji dávají na chleba k snídani?',
    answerHint: 'Konkrétní potravina nebo pomazánka',
    detailLevel: 4,
    tags: ['rodina', 'jidlo'],
    answers: [
      { text: 'Máslo', points: 28, aliases: ['maslicko', 'maslo se soli', 'mazaci maslo'] },
      { text: 'Šunka / salám', points: 24, aliases: ['sunka', 'salam', 'uzeni', 'vysocina', 'sunkovy salam'] },
      { text: 'Sýr', points: 20, aliases: ['syrek', 'tvrdy syr', 'eidam', 'taveny syr', 'pomazankovy syr'] },
      { text: 'Marmeláda / džem', points: 12, aliases: ['marmelada', 'dzem', 'povidla', 'jahodova marmelada'] },
      { text: 'Paštika', points: 9, aliases: ['majka', 'jatrova pastika', 'pasticka'] },
      { text: 'Vajíčka / míchaná vejce', points: 7, aliases: ['vejce', 'vajicko', 'michana vajicka', 'volske oko'] },
    ],
  },
  {
    id: 9902,
    source: 'test',
    primarySource: 'Testovací sada',
    question: 'Co dělají lidé nejčastěji v pátek večer po práci?',
    answerHint: 'Konkrétní večerní aktivita nebo místo',
    detailLevel: 2,
    tags: ['rodina', 'zabava', 'zivot'],
    answers: [
      { text: 'Jdou do hospody / na pivo', points: 30, aliases: ['hospoda', 'na pivko', 'jdou pit', 'do baru', 'pivo s kamarady'] },
      { text: 'Koukají na televizi / film', points: 24, aliases: ['televize', 'telka', 'netflix', 'sleduji serial', 'pusti si film'] },
      { text: 'Jdou brzy spát / odpočívají', points: 18, aliases: ['spi', 'spanek', 'lezi na gauci', 'odpocinek', 'vali se doma'] },
      { text: 'Jedou na chatu / výlet', points: 12, aliases: ['chata', 'chalupa', 'vikend pryc', 'na chatu'] },
      { text: 'Sejdou se s přáteli / grilují', points: 9, aliases: ['kamaradi', 'grilovani', 'party', 'navsteva', 's prateli'] },
      { text: 'Uklízejí / nakupují', points: 7, aliases: ['uklid', 'nakup', 'do obchodu', 'velky nakup'] },
    ],
  },
];

const PLAYER_COLORS = [
  '#22d3ee', // cyan
  '#fb7185', // rose
  '#34d399', // emerald
  '#fbbf24', // amber
  '#c084fc', // purple
  '#fb923c', // orange
  '#38bdf8', // sky
  '#a3e635', // lime
  '#f472b6', // pink
  '#2dd4bf', // teal
  '#818cf8', // indigo
  '#f87171', // coral
  '#eab308', // gold
  '#4ade80', // green
  '#60a5fa', // blue
  '#e879f9', // fuchsia
  '#f59e0b', // honey
  '#ec4899', // magenta
  '#14b8a6', // aqua
  '#ef4444', // red
];

const PHASES = {
  LOBBY: 'LOBBY',
  STANDINGS: 'STANDINGS',
  ANSWERING: 'ANSWERING',
  TEAM_VOTING: 'TEAM_VOTING',
  EVALUATION: 'EVALUATION',
  FACEOFF_BUZZ: 'FACEOFF_BUZZ',
  FACEOFF_ANSWER: 'FACEOFF_ANSWER',
  PLAY_OR_PASS: 'PLAY_OR_PASS',
  TEAM_PLAY: 'TEAM_PLAY',
  STEAL_TEAM_DECIDE: 'STEAL_TEAM_DECIDE',
  STEAL_ATTEMPT: 'STEAL_ATTEMPT',
  STEAL_ROUND_END: 'STEAL_ROUND_END',
  GAME_OVER: 'GAME_OVER',
};

const STEAL_TIMED_PHASES = new Set([
  PHASES.FACEOFF_BUZZ,
  PHASES.FACEOFF_ANSWER,
  PHASES.PLAY_OR_PASS,
  PHASES.TEAM_PLAY,
  PHASES.STEAL_TEAM_DECIDE,
  PHASES.STEAL_ATTEMPT,
]);

const STEAL_ANSWER_PHASES = new Set([
  PHASES.FACEOFF_ANSWER,
  PHASES.TEAM_PLAY,
  PHASES.STEAL_ATTEMPT,
]);

const MAX_SUB_ROUNDS = 3;
const STREAK_BONUS_POINTS = 5;
const STREAK_BONUS_INTERVAL = 3;

function getCollisionPoints(basePoints, count) {
  if (count <= 1) return { points: basePoints, percent: 100 };
  const mult = count === 2 ? 0.75 : count === 3 ? 0.6 : 0.5;
  return {
    points: Math.max(1, Math.round(basePoints * mult)),
    percent: Math.round(mult * 100),
  };
}

function maskHintText(text) {
  const firstOption = String(text || '').split('/')[0].trim();
  if (!firstOption) return '';
  return firstOption
    .split(/\s+/)
    .map((word) => {
      const m = word.match(/^([^A-Za-zÀ-ž0-9]*)([A-Za-zÀ-ž0-9]+)([^A-Za-zÀ-ž0-9]*)$/);
      if (!m) return word;
      const [, lead, core, trail] = m;
      const chars = Array.from(core);
      const targetKeep =
        chars.length <= 3
          ? Math.max(1, Math.ceil(chars.length * 0.5))
          : Math.max(3, Math.ceil(chars.length * 0.5));
      const keep = Math.min(targetKeep, Math.max(1, chars.length - 1));
      const shown = chars.slice(0, keep).join('');
      const hidden = chars
        .slice(keep)
        .map(() => '_')
        .join(' ');
      return `${lead}${shown}${hidden ? ` ${hidden}` : ''}${trail}`;
    })
    .join('  ');
}

function clamp(num, min, max, fallback) {
  const n = Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function shuffle(arr, rng = Math.random) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const SOURCE_TAGS = [
  { id: 'surveys', label: '📊 Průzkumy & dotazníky' },
  { id: 'tv', label: '📺 TV & deskovky' },
  { id: 'magazines', label: '📰 Magazíny & rodina' },
  { id: 'community', label: '💬 Komunita & fóra' },
  { id: 'editorial', label: '✍️ Redakce' },
];

const VALID_SOURCE_IDS = new Set(SOURCE_TAGS.map((s) => s.id));

const REAL_SURVEY_SOURCE_RE = /vyplňto|ipsos|stem|cvvm|čsú|edenred|kupi|heureka|besip|slevomat|czechtourism|sazka|dpp|apek|nk čr|sda|kudy z nudy|foodora|sauto|policie|gastro ankety/i;
const TV_POLL_SOURCE_RE = /30 otazek|familienduell|5 proti 5|čsfd|co na to češi/i;
const COMMUNITY_SOURCE_RE = /reddit|r\/czech|r\/askeurope|r\/fragreddit|r\/slovakia|diskuze/i;
const MAGAZINE_SOURCE_RE = /emimino|modrý koník|proženy|žena-in|apetit|toprecepty|seznam médium|idnes|dotyk|lifee|blesk|ireceptář|kutil|dřevostavitel|extra\.cz|aha!|bazoš/i;

function getQuestionSourceTag(q) {
  const s = String(q?.primarySource || '');
  if (TV_POLL_SOURCE_RE.test(s)) return 'tv';
  if (REAL_SURVEY_SOURCE_RE.test(s)) return 'surveys';
  if (COMMUNITY_SOURCE_RE.test(s)) return 'community';
  if (MAGAZINE_SOURCE_RE.test(s)) return 'magazines';
  return 'editorial';
}

function getQuestionWeight(q) {
  if (!q) return 1;
  const tag = getQuestionSourceTag(q);
  return tag === 'surveys' || tag === 'tv' ? 2.0 : 1.0;
}

function weightedShuffle(arr, rng = Math.random) {
  // Exponential-key weighted sampling without replacement (higher weight -> earlier in order)
  return arr
    .map((item) => {
      const w = getQuestionWeight(item);
      const u = Math.max(1e-9, Math.min(1 - 1e-9, rng()));
      return { item, key: Math.pow(u, 1 / w) };
    })
    .sort((a, b) => b.key - a.key)
    .map((x) => x.item);
}

class GameEngine {
  constructor(questions, options = {}) {
    if (!Array.isArray(questions) || questions.length === 0) {
      throw new Error('Questions array must be non-empty');
    }
    this.allQuestions = questions;
    this.rng = typeof options.rng === 'function' ? options.rng : Math.random;
    this.shouldShuffle = options.shuffle !== false;
    this.playedHistoryPath = options.playedHistoryPath || null;
    this.ratingsPath = options.ratingsPath || null;

    this.settings = {
      mode: 'solo', // 'solo' | 'teams' | 'steal'
      stealAnswerMode: 'single', // 'single' | 'vote' | 'captain_pick'
      answerSeconds: 30,
      votingSeconds: 20,
      totalRounds: Math.min(10, questions.length),
      maxSubRounds: MAX_SUB_ROUNDS,
      teamCount: 2,
      noRepeat: true,
      playedOnly: false,
      familyOnly: false,
      testMode: false,
      selectedTags: [], // [] = all topics
      selectedSources: [], // [] = all sources
      questionPack: 'all', // 'all' | 'with_quips' | 'without_quips'
      quipFrequency: 'normal', // 'off' | 'low' | 'normal' | 'always'
      detailHintMode: 'text', // 'off' | 'text' | 'scale' | 'both'
      powerUpsEnabled: true,
      singlePowerUpPerTurn: false,
      penultimateMultiplier: 1, // 1..3
      finalMultiplier: 1, // 1..3
    };
    this.teamMeta = TEAM_DEFS.map((t) => ({ ...t }));

    this.playedQuestionIds = new Set();
    this.loadPlayedHistory();
    this.currentQuestionRatings = new Map(); // playerId -> { questionRating, answersRating }
    this.lastCompletedQuestion = null;
    this.lastCompletedRatings = new Map();
    this.questionStartSnapshot = null;

    this.phase = PHASES.LOBBY;
    this.players = new Map(); // playerId -> playerObj
    this.tokenToPlayerId = new Map(); // token -> playerId
    this.kingPlayerId = null;
    this.scoreHistory = []; // [{ label, scores: { actorId: number }, powerUps: { actorId: string[] } }]
    this.roundPowerUpsUsed = new Map(); // actorId -> Set<'joker'|'shield'|'hint'>
    this.teamState = new Map(); // teamId -> { score, streak, jokerAvailable, stats }
    this.initTeamState();

    this.gameQuestions = [];
    this.currentQuestionIndex = 0;
    this.subRound = 1;
    this.committedEmptySubRounds = 0;
    this.revealedIndices = new Set();
    this.revealedBy = new Map();
    this.showingRemaining = false;
    this.questionEndedByHost = false;

    this.timerEndsAt = null;
    this.timerDurationSec = 0;
    this.paused = false;
    this.pausedRemainingMs = 0;

    // Power-ups (each 1× per game)
    this.activeJokers = new Set(); // actorIds with joker armed for current sub-round
    this.activeShields = new Set(); // actorIds with shield armed for current sub-round
    this.subRoundHintUsers = new Set(); // actorIds that used hint in current sub-round
    this.activeHints = new Map(); // actorId -> { answerIndex, rank, points, maskedText }

    // Answering phase
    this.submissions = new Map();

    // Team voting phase
    this.teamProposals = new Map();
    this.teamVotes = new Map();
    this.teamResolved = new Map();
    this.teamPowerUpVotes = new Map(); // `${teamId}:${type}` -> { teamId, type, proposerId, proposerName, votes: Map, startedAt }

    // Evaluation phase
    this.evaluationEntries = [];
    this.hostOverrides = new Map();
    this.evaluationResult = null;
    this.evaluatingSemantic = false;

    // Skip-question voting
    this.skipVote = null;
    this.skipProposers = new Set();
    this.skippedByVote = false;
    this.skipRefunded = false;

    // Universal vote-to-continue (half or more of connected players)
    this.continueVotes = new Set();

    // Already-tried wrong guesses on current question (shown on phones)
    this.triedMisses = []; // [{ text, key }]

    // Moderator quip (Tomáš Matonoha / Tomi Paci / Comeback style)
    this.currentQuip = null;
    this.usedQuips = createQuipHistory();
    this.jokerRemindedThisGame = false;
    this.firstBloodAwarded = false;
    this.lastSubRoundOutcome = null;
    this.currentBanter = null;
    this.banterStandingsSlots = new Set();

    // Official "Krádež" (steal) mode state
    this.steal = null;
    this.stealCaptainOffsets = { 'team-blue': 0, 'team-red': 0 };
    this.hostTtsActive = false;
    this.buzzDelayMsOverride =
      typeof options.buzzDelayMs === 'number' ? Math.max(0, options.buzzDelayMs) : null;
  }

  setHostTtsActive(active) {
    this.hostTtsActive = Boolean(active);
    if (!this.hostTtsActive && this.phase === PHASES.FACEOFF_BUZZ && this.steal?.awaitingSpeech) {
      this.releaseFaceoffBuzzAfterSpeech();
    }
  }

  getFaceoffAnswerSeconds() {
    return Math.max(10, (Number(this.settings.answerSeconds) || 30) - 5);
  }

  releaseFaceoffBuzzAfterSpeech() {
    if (this.phase !== PHASES.FACEOFF_BUZZ || !this.steal || !this.steal.awaitingSpeech) {
      return { ok: false };
    }
    this.steal.awaitingSpeech = false;
    if (this.paused) {
      this.steal.pausedBuzzRemainingMs = this.steal.buzzDelayMs;
      this.pausedRemainingMs = this.steal.buzzDelayMs + 20 * 1000;
      this.steal.buzzReadyAt = null;
    } else {
      const nowMs = Date.now();
      this.steal.buzzReadyAt = nowMs + this.steal.buzzDelayMs;
      this.timerEndsAt = this.steal.buzzReadyAt + 20 * 1000;
    }
    return { ok: true };
  }

  isTeamBasedMode() {
    return this.settings.mode === 'teams' || this.settings.mode === 'steal';
  }

  getOtherTeamId(teamId) {
    return teamId === 'team-blue' ? 'team-red' : 'team-blue';
  }

  pickTeamMemberAt(teamId, offset = 0) {
    const members = this.getConnectedTeamMembers(teamId);
    if (members.length === 0) return null;
    const idx = ((Number(offset) || 0) % members.length + members.length) % members.length;
    return members[idx];
  }

  initTeamState() {
    this.teamState.clear();
    for (const def of TEAM_DEFS) {
      this.teamState.set(def.id, {
        score: 0,
        streak: 0,
        coldStreak: 0,
        lastPointsDelta: 0,
        jokerAvailable: true,
        shieldAvailable: true,
        hintAvailable: true,
        stats: { hits: 0, collisions: 0, misses: 0, streakBonuses: 0 },
      });
    }
  }

  getFilteredQuestions(packOverride = undefined) {
    if (this.settings.testMode && packOverride === undefined) {
      return TEST_QUESTIONS.slice();
    }
    const activePack = packOverride === undefined ? this.settings.questionPack : packOverride;
    let pool = this.allQuestions.slice();
    if (activePack === 'with_quips') {
      pool = pool.filter((q) => Boolean(QUESTION_QUIPS[q.id]));
    } else if (activePack === 'without_quips') {
      pool = pool.filter((q) => !QUESTION_QUIPS[q.id]);
    }
    if (this.settings.familyOnly) {
      pool = pool.filter((q) => {
        const tags = Array.isArray(q.tags) ? q.tags : ['rodina'];
        return !tags.includes('party');
      });
    }
    if (Array.isArray(this.settings.selectedTags) && this.settings.selectedTags.length > 0) {
      const selected = new Set(this.settings.selectedTags);
      pool = pool.filter((q) => {
        const tags = Array.isArray(q.tags) ? q.tags : [];
        return tags.some((t) => selected.has(t));
      });
    }
    if (Array.isArray(this.settings.selectedSources) && this.settings.selectedSources.length > 0) {
      const selectedSrc = new Set(this.settings.selectedSources);
      pool = pool.filter((q) => selectedSrc.has(getQuestionSourceTag(q)));
    }
    if (this.settings.playedOnly && packOverride === undefined) {
      pool = pool.filter((q) => this.playedQuestionIds.has(q.id));
    }
    return pool;
  }

  getPoolStats() {
    const filtered = this.getFilteredQuestions();
    const unplayed = filtered.filter((q) => !this.playedQuestionIds.has(q.id));
    const sourceCounts = {};
    for (const s of SOURCE_TAGS) sourceCounts[s.id] = 0;
    for (const q of this.allQuestions) {
      const st = getQuestionSourceTag(q);
      if (sourceCounts[st] !== undefined) sourceCounts[st] += 1;
    }
    return {
      totalAll: this.allQuestions.length,
      available: filtered.length,
      unplayed: unplayed.length,
      playedTotal: this.playedQuestionIds.size,
      sourceCounts,
      packCounts: {
        all: this.getFilteredQuestions('all').length,
        with_quips: this.getFilteredQuestions('with_quips').length,
        without_quips: this.getFilteredQuestions('without_quips').length,
      },
    };
  }

  loadPlayedHistory() {
    if (!this.playedHistoryPath) return;
    try {
      if (!fs.existsSync(this.playedHistoryPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.playedHistoryPath, 'utf8'));
      const ids = Array.isArray(raw) ? raw : Array.isArray(raw?.playedIds) ? raw.playedIds : [];
      for (const id of ids) {
        if (Number.isInteger(id)) this.playedQuestionIds.add(id);
      }
    } catch {
      // Non-fatal
    }
  }

  savePlayedHistory() {
    if (!this.playedHistoryPath) return;
    try {
      const dir = path.dirname(this.playedHistoryPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.playedHistoryPath,
        JSON.stringify(
          {
            playedIds: Array.from(this.playedQuestionIds).sort((a, b) => a - b),
            updatedAt: new Date().toISOString(),
          },
          null,
          2
        ) + '\n',
        'utf8'
      );
    } catch {
      // Non-fatal
    }
  }

  resetQuestionHistory() {
    this.playedQuestionIds.clear();
    this.savePlayedHistory();
    return { ok: true, poolStats: this.getPoolStats() };
  }

  captureActorsSnapshot() {
    const players = new Map();
    for (const [id, p] of this.players.entries()) {
      players.set(id, {
        score: p.score,
        streak: p.streak,
        coldStreak: p.coldStreak || 0,
        lastPointsDelta: p.lastPointsDelta || 0,
        jokerAvailable: p.jokerAvailable,
        shieldAvailable: p.shieldAvailable,
        hintAvailable: p.hintAvailable,
        stats: { ...p.stats },
      });
    }
    const teams = new Map();
    for (const [id, t] of this.teamState.entries()) {
      teams.set(id, {
        score: t.score,
        streak: t.streak,
        coldStreak: t.coldStreak || 0,
        lastPointsDelta: t.lastPointsDelta || 0,
        jokerAvailable: t.jokerAvailable,
        shieldAvailable: t.shieldAvailable,
        hintAvailable: t.hintAvailable,
        stats: { ...t.stats },
      });
    }
    return { players, teams };
  }

  restoreActorsSnapshot(snapshot) {
    if (!snapshot) return;
    for (const [id, saved] of snapshot.players.entries()) {
      const p = this.players.get(id);
      if (!p) continue;
      p.score = saved.score;
      p.streak = saved.streak;
      p.coldStreak = saved.coldStreak;
      p.lastPointsDelta = saved.lastPointsDelta;
      p.jokerAvailable = saved.jokerAvailable;
      p.shieldAvailable = saved.shieldAvailable;
      p.hintAvailable = saved.hintAvailable;
      p.stats = { ...saved.stats };
    }
    for (const [id, saved] of snapshot.teams.entries()) {
      const t = this.teamState.get(id);
      if (!t) continue;
      t.score = saved.score;
      t.streak = saved.streak;
      t.coldStreak = saved.coldStreak;
      t.lastPointsDelta = saved.lastPointsDelta;
      t.jokerAvailable = saved.jokerAvailable;
      t.shieldAvailable = saved.shieldAvailable;
      t.hintAvailable = saved.hintAvailable;
      t.stats = { ...saved.stats };
    }
  }

  rateCurrentQuestion(playerId, { questionRating, answersRating, judgingRating } = {}) {
    const useLastCompleted =
      (this.phase === PHASES.STANDINGS || this.phase === PHASES.GAME_OVER) &&
      Boolean(this.lastCompletedQuestion);
    const question = useLastCompleted ? this.lastCompletedQuestion : this.getCurrentQuestion();
    const ratingsMap = useLastCompleted ? this.lastCompletedRatings : this.currentQuestionRatings;
    const player = this.players.get(playerId);
    if (!question || !player) {
      return { ok: false, error: 'Nelze uložit hodnocení.' };
    }
    const prev = ratingsMap.get(playerId) || {
      questionRating: null,
      answersRating: null,
      judgingRating: null,
    };
    const next = { ...prev };
    if (questionRating !== undefined && questionRating !== null) {
      const qv = Number(questionRating);
      if (!Number.isInteger(qv) || qv < 1 || qv > 5) {
        return { ok: false, error: 'Hodnocení otázky musí být 1–5.' };
      }
      next.questionRating = qv;
    }
    if (answersRating !== undefined && answersRating !== null) {
      const av = Number(answersRating);
      if (!Number.isInteger(av) || av < 1 || av > 5) {
        return { ok: false, error: 'Hodnocení odpovědí musí být 1–5.' };
      }
      next.answersRating = av;
    }
    if (judgingRating !== undefined && judgingRating !== null) {
      const jv = Number(judgingRating);
      if (!Number.isInteger(jv) || jv < 1 || jv > 5) {
        return { ok: false, error: 'Hodnocení posuzování musí být 1–5.' };
      }
      next.judgingRating = jv;
    }
    ratingsMap.set(playerId, next);

    if (!this.settings.testMode && this.ratingsPath) {
      this.persistQuestionRating(question, player, next);
    }
    return { ok: true, rating: next };
  }

  persistQuestionRating(question, player, rating) {
    try {
      const dir = path.dirname(this.ratingsPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      let db = {};
      if (fs.existsSync(this.ratingsPath)) {
        try {
          db = JSON.parse(fs.readFileSync(this.ratingsPath, 'utf8')) || {};
        } catch {
          db = {};
        }
      }
      const key = String(question.id);
      if (!db[key]) {
        db[key] = {
          id: question.id,
          question: question.question,
          primarySource: question.primarySource || '',
          count: 0,
          avgQuestion: null,
          avgAnswers: null,
          avgJudging: null,
          entries: [],
        };
      }
      const rec = db[key];
      const existingIdx = rec.entries.findIndex(
        (e) => e.playerId === player.id && e.session === this.gameSessionId
      );
      const entry = {
        session: this.gameSessionId || 'default',
        playerId: player.id,
        playerName: player.name,
        questionRating: rating.questionRating,
        answersRating: rating.answersRating,
        judgingRating: rating.judgingRating ?? null,
        updatedAt: new Date().toISOString(),
      };
      if (existingIdx >= 0) rec.entries[existingIdx] = entry;
      else rec.entries.push(entry);

      const qVals = rec.entries.map((e) => e.questionRating).filter((v) => Number.isInteger(v));
      const aVals = rec.entries.map((e) => e.answersRating).filter((v) => Number.isInteger(v));
      const jVals = rec.entries.map((e) => e.judgingRating).filter((v) => Number.isInteger(v));
      rec.count = rec.entries.length;
      rec.avgQuestion = qVals.length
        ? Number((qVals.reduce((s, v) => s + v, 0) / qVals.length).toFixed(2))
        : null;
      rec.avgAnswers = aVals.length
        ? Number((aVals.reduce((s, v) => s + v, 0) / aVals.length).toFixed(2))
        : null;
      rec.avgJudging = jVals.length
        ? Number((jVals.reduce((s, v) => s + v, 0) / jVals.length).toFixed(2))
        : null;

      fs.writeFileSync(this.ratingsPath, JSON.stringify(db, null, 2) + '\n', 'utf8');
    } catch {
      // Non-fatal
    }
  }

  getActiveTeams() {
    return this.teamMeta.slice(0, this.settings.teamCount).map((def) => {
      const state = this.teamState.get(def.id);
      const members = Array.from(this.players.values()).filter((p) => p.teamId === def.id);
      return {
        ...def,
        score: state ? state.score : 0,
        streak: state ? state.streak : 0,
        coldStreak: state ? state.coldStreak || 0 : 0,
        jokerAvailable: state ? state.jokerAvailable : true,
        shieldAvailable: state ? state.shieldAvailable : true,
        hintAvailable: state ? state.hintAvailable : true,
        stats: state
          ? { ...state.stats }
          : { hits: 0, collisions: 0, misses: 0, streakBonuses: 0 },
        memberCount: members.length,
        connectedCount: members.filter((p) => p.connected).length,
      };
    });
  }

  getTeamDef(teamId) {
    return this.teamMeta.find((t) => t.id === teamId) || null;
  }

  updateTeam(teamId, { name, color } = {}) {
    const team = this.teamMeta.find((t) => t.id === teamId);
    if (!team) return { ok: false, error: 'Tým nenalezen.' };
    if (typeof name === 'string') {
      const cleanName = name.replace(/\s+/g, ' ').trim().slice(0, 20);
      if (cleanName) team.name = cleanName;
    }
    if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
      team.color = color.trim().toLowerCase();
    }
    return { ok: true, team: { ...team } };
  }

  pickSmallestTeamId() {
    const active = this.teamMeta.slice(0, this.settings.teamCount);
    let best = active[0].id;
    let bestCount = Infinity;
    for (const def of active) {
      const count = Array.from(this.players.values()).filter((p) => p.teamId === def.id).length;
      if (count < bestCount) {
        bestCount = count;
        best = def.id;
      }
    }
    return best;
  }

  ensureValidPlayerTeams() {
    const activeIds = new Set(this.teamMeta.slice(0, this.settings.teamCount).map((t) => t.id));
    for (const player of this.players.values()) {
      if (!player.teamId || !activeIds.has(player.teamId)) {
        player.teamId = this.pickSmallestTeamId();
      }
    }
  }

  getCurrentRoundMultiplier() {
    const total = this.gameQuestions.length;
    if (total <= 0) return 1;
    if (this.currentQuestionIndex === total - 1) {
      return clamp(this.settings.finalMultiplier, 1, 3, 1);
    }
    if (total >= 2 && this.currentQuestionIndex === total - 2) {
      return clamp(this.settings.penultimateMultiplier, 1, 3, 1);
    }
    return 1;
  }

  isDoubleFinalActive() {
    return this.getCurrentRoundMultiplier() > 1;
  }

  getUnusedJokerActors() {
    if (this.settings.mode === 'steal') return [];
    if (this.settings.mode === 'teams') {
      return this.getActiveTeams()
        .filter((t) => t.memberCount > 0 && t.jokerAvailable)
        .map((t) => t.name);
    }
    return Array.from(this.players.values())
      .filter((p) => p.connected && p.jokerAvailable)
      .map((p) => p.name);
  }

  checkDuplicateGuess(rawText) {
    const clean = typeof rawText === 'string' ? rawText.trim() : '';
    if (!clean) return null;
    const question = this.getCurrentQuestion();
    if (!question) return null;

    if (this.revealedIndices.size > 0) {
      const revealedSubset = [];
      for (const idx of this.revealedIndices) {
        if (question.answers[idx]) revealedSubset.push(question.answers[idx]);
      }
      const revDetailed = matchAnswerDetailed(clean, revealedSubset, {
        questionText: question.question,
      });
      if (
        revDetailed.match &&
        revDetailed.confidence === 'certain' &&
        revealedSubset[revDetailed.match.answerIndex]
      ) {
        return { type: 'revealed', text: revealedSubset[revDetailed.match.answerIndex].text };
      }
    }

    const key = canonicalizeProposal(clean) || normalizeText(clean);
    if (key) {
      const hit = this.triedMisses.find((m) => m.key === key);
      if (hit) {
        return { type: 'miss', text: hit.text };
      }
    }
    return null;
  }

  buildModeratorStats() {
    const leaderboard = this.getLeaderboard({ includeTentative: this.phase === PHASES.EVALUATION });
    const actors = [];
    if (this.isTeamBasedMode()) {
      for (const [id, st] of this.teamState.entries()) {
        const def = this.getTeamDef(id);
        actors.push({
          id,
          name: def ? def.name : id,
          score: st.score || 0,
          streak: st.streak || 0,
          coldStreak: st.coldStreak || 0,
          lastPointsDelta: st.lastPointsDelta || 0,
        });
      }
    } else {
      for (const p of this.players.values()) {
        if (!p.connected) continue;
        actors.push({
          id: p.id,
          name: p.name,
          score: p.score || 0,
          streak: p.streak || 0,
          coldStreak: p.coldStreak || 0,
          lastPointsDelta: p.lastPointsDelta || 0,
        });
      }
    }

    const leader = leaderboard[0] || null;
    const runnerUp = leaderboard[1] || null;
    const lastPlace = leaderboard.length >= 2 ? leaderboard[leaderboard.length - 1] : null;
    const gap = leader && runnerUp ? leader.score - runnerUp.score : 0;
    const gapToLeader = leader && lastPlace ? leader.score - lastPlace.score : 0;
    const tiedTop = leader
      ? leaderboard.filter((r) => r.score === leader.score && r.score > 0).map((r) => r.name)
      : [];

    const coldCandidates = actors
      .filter((a) => a.coldStreak >= 2)
      .sort(
        (a, b) =>
          getMentionCount(this.usedQuips, a.id) - getMentionCount(this.usedQuips, b.id) ||
          b.coldStreak - a.coldStreak
      );
    const hotCandidates = actors
      .filter((a) => a.streak >= 2)
      .sort(
        (a, b) =>
          getMentionCount(this.usedQuips, a.id) - getMentionCount(this.usedQuips, b.id) ||
          b.streak - a.streak
      );
    const comebackCandidates = actors
      .filter((a) => a.lastPointsDelta >= 25)
      .sort(
        (a, b) =>
          getMentionCount(this.usedQuips, a.id) - getMentionCount(this.usedQuips, b.id) ||
          b.lastPointsDelta - a.lastPointsDelta
      );

    const outcome = this.lastSubRoundOutcome || {};
    return {
      leader: leader ? { id: leader.id, name: leader.name, score: leader.score } : null,
      runnerUp: runnerUp ? { id: runnerUp.id, name: runnerUp.name, score: runnerUp.score } : null,
      lastPlace: lastPlace ? { id: lastPlace.id, name: lastPlace.name, score: lastPlace.score } : null,
      gap,
      gapToLeader,
      bigLead: Boolean(leader && runnerUp && gap >= 50),
      narrowGap: Boolean(leader && runnerUp && gap > 0 && gap <= 15),
      tiedPlayers: tiedTop.length >= 2 ? tiedTop : null,
      tieScore: leader ? leader.score : 0,
      coldPlayer: coldCandidates[0] || null,
      hotPlayer: hotCandidates[0] || null,
      comebackPlayer: comebackCandidates[0]
        ? {
            id: comebackCandidates[0].id,
            name: comebackCandidates[0].name,
            points: comebackCandidates[0].lastPointsDelta,
          }
        : null,
      questionsLeft: Math.max(
        0,
        this.gameQuestions.length -
          (this.phase === PHASES.STANDINGS
            ? this.currentQuestionIndex
            : this.currentQuestionIndex + 1)
      ),
      zeroRound: Boolean(outcome.zeroRound),
      everyoneHit: Boolean(outcome.everyoneHit),
      allSameCollision: Boolean(outcome.allSameCollision),
      firstBloodPlayer: outcome.firstBloodPlayer || null,
    };
  }

  refreshQuip() {
    const freq = this.settings.quipFrequency || 'normal';
    if (freq === 'off') {
      this.currentQuip = null;
      return null;
    }
    const question = this.getCurrentQuestion();
    const leaderboard = this.getLeaderboard({ includeTentative: this.phase === PHASES.EVALUATION });
    const winnerName = leaderboard.length > 0 ? leaderboard[0].name : '';
    const emptyRounds = this.evaluationResult
      ? this.evaluationResult.emptySubRounds
      : this.committedEmptySubRounds;

    const currentQuestionNum = this.currentQuestionIndex + 1;
    const allowJokerReminder =
      this.phase === PHASES.STANDINGS &&
      !this.jokerRemindedThisGame &&
      (currentQuestionNum === 4 || currentQuestionNum === 5);

    const stealWinDef =
      this.steal && this.steal.roundWinnerTeamId
        ? this.getTeamDef(this.steal.roundWinnerTeamId)
        : null;

    this.currentQuip = getMatonohaQuip({
      phase: this.phase,
      questionId: question ? question.id : null,
      question,
      evaluation: this.evaluationResult,
      board: this.getBoardView({ forHost: true }),
      skippedByVote: this.skippedByVote,
      emptySubRounds: emptyRounds,
      familyOnly: Boolean(this.settings.familyOnly),
      unusedJokerNames: this.getUnusedJokerActors(),
      allowJokerReminder,
      questionsLeft: Math.max(0, this.gameQuestions.length - this.currentQuestionIndex),
      currentQuestionNum,
      leaderName: winnerName,
      winnerName,
      stealOutcome: this.steal ? this.steal.roundOutcome : null,
      stealWinnerName: stealWinDef ? stealWinDef.name : '',
      stealBank: this.steal ? this.steal.roundAwardedPoints || this.steal.roundBank : 0,
      moderatorStats: this.buildModeratorStats(),
      usedQuips: this.usedQuips,
      rng: this.rng,
    });
    if (this.currentQuip && this.phase === PHASES.ANSWERING) {
      // Q1-300 already have rich custom off-board & answer quips -> fewer intros (55%, mostly custom);
      // Q301-500 rely on generic Comeback jokes -> higher intro presence (85%)
      const hasCustomPack = Boolean(question && QUESTION_QUIPS[question.id]);
      const p =
        freq === 'always'
          ? 1.0
          : freq === 'low'
            ? hasCustomPack
              ? 0.2
              : 0.3
            : hasCustomPack
              ? 0.55
              : 0.85;
      this.currentQuip.speakIntro = this.rng() < p;
    } else if (this.currentQuip && this.phase === PHASES.FACEOFF_BUZZ) {
      // In Krádež mode, keep Tomi Paci at ~50% of classic frequency so the pace stays snappy
      const hasCustomPack = Boolean(question && QUESTION_QUIPS[question.id]);
      const p =
        freq === 'always'
          ? 1.0
          : freq === 'low'
            ? 0.15
            : hasCustomPack
              ? 0.28
              : 0.42;
      this.currentQuip.speakIntro = this.rng() < p;
    } else if (
      this.currentQuip &&
      (this.phase === PHASES.STEAL_ATTEMPT || this.phase === PHASES.STEAL_ROUND_END)
    ) {
      const p = freq === 'always' ? 1.0 : freq === 'low' ? 0.2 : 0.5;
      this.currentQuip.speakPhase = this.rng() < p;
    }
    if (this.currentQuip && this.currentQuip.isJokerReminder) {
      this.jokerRemindedThisGame = true;
    }
    return this.currentQuip;
  }

  updateSettings(patch = {}) {
    if (this.phase !== PHASES.LOBBY) {
      return { ok: false, error: 'Nastavení lze měnit pouze v lobby.' };
    }
    const prevMode = this.settings.mode;
    if (patch.mode === 'solo' || patch.mode === 'teams' || patch.mode === 'steal') {
      this.settings.mode = patch.mode;
    }
    if (
      patch.stealAnswerMode === 'single' ||
      patch.stealAnswerMode === 'vote' ||
      patch.stealAnswerMode === 'captain_pick'
    ) {
      this.settings.stealAnswerMode = patch.stealAnswerMode;
    }
    if (patch.answerSeconds !== undefined) {
      this.settings.answerSeconds = clamp(patch.answerSeconds, 20, 50, this.settings.answerSeconds);
    }
    if (patch.maxSubRounds !== undefined) {
      this.settings.maxSubRounds = clamp(patch.maxSubRounds, 1, 5, this.settings.maxSubRounds);
    }
    if (patch.votingSeconds !== undefined) {
      this.settings.votingSeconds = clamp(patch.votingSeconds, 10, 30, this.settings.votingSeconds);
    }
    if (this.settings.mode === 'steal') {
      this.settings.teamCount = 2;
      this.ensureValidPlayerTeams();
      if (patch.totalRounds === undefined && prevMode !== 'steal' && !this.settings.testMode) {
        const availableNow = Math.max(1, this.getFilteredQuestions().length);
        this.settings.totalRounds = Math.min(5, availableNow);
      }
    } else if (patch.teamCount !== undefined) {
      this.settings.teamCount = clamp(patch.teamCount, 2, 6, this.settings.teamCount);
      this.ensureValidPlayerTeams();
    }
    if (patch.noRepeat !== undefined) {
      this.settings.noRepeat = Boolean(patch.noRepeat);
      if (this.settings.noRepeat) this.settings.playedOnly = false;
    }
    if (patch.familyOnly !== undefined) {
      this.settings.familyOnly = Boolean(patch.familyOnly);
      if (this.settings.familyOnly) {
        this.settings.selectedTags = this.settings.selectedTags.filter((t) => t !== 'party');
      }
    }
    if (Array.isArray(patch.selectedTags)) {
      this.settings.selectedTags = patch.selectedTags.filter((t) => VALID_TAG_IDS.has(t));
      if (this.settings.familyOnly) {
        this.settings.selectedTags = this.settings.selectedTags.filter((t) => t !== 'party');
      }
    }
    if (Array.isArray(patch.selectedSources)) {
      this.settings.selectedSources = patch.selectedSources.filter((s) => VALID_SOURCE_IDS.has(s));
    }
    if (
      patch.questionPack === 'all' ||
      patch.questionPack === 'with_quips' ||
      patch.questionPack === 'without_quips'
    ) {
      this.settings.questionPack = patch.questionPack;
    }
    if (
      patch.quipFrequency === 'off' ||
      patch.quipFrequency === 'low' ||
      patch.quipFrequency === 'normal' ||
      patch.quipFrequency === 'always'
    ) {
      this.settings.quipFrequency = patch.quipFrequency;
    }
    if (
      patch.detailHintMode === 'off' ||
      patch.detailHintMode === 'text' ||
      patch.detailHintMode === 'scale' ||
      patch.detailHintMode === 'both'
    ) {
      this.settings.detailHintMode = patch.detailHintMode;
    }
    if (patch.powerUpsEnabled !== undefined) {
      this.settings.powerUpsEnabled = Boolean(patch.powerUpsEnabled);
    }
    if (patch.singlePowerUpPerTurn !== undefined) {
      this.settings.singlePowerUpPerTurn = Boolean(patch.singlePowerUpPerTurn);
    }
    if (patch.penultimateMultiplier !== undefined) {
      this.settings.penultimateMultiplier = clamp(
        patch.penultimateMultiplier,
        1,
        3,
        this.settings.penultimateMultiplier
      );
    }
    if (patch.finalMultiplier !== undefined) {
      this.settings.finalMultiplier = clamp(
        patch.finalMultiplier,
        1,
        3,
        this.settings.finalMultiplier
      );
    }
    if (patch.testMode !== undefined) {
      const nextTest = Boolean(patch.testMode);
      const wasTest = Boolean(this.settings.testMode);
      this.settings.testMode = nextTest;
      if (nextTest && !wasTest) {
        this.settings.playedOnly = false;
        this._roundsBeforeTestMode = this.settings.totalRounds;
        this.settings.totalRounds = TEST_QUESTIONS.length;
      } else if (!nextTest && wasTest && patch.totalRounds === undefined) {
        const restore = this._roundsBeforeTestMode || Math.min(10, this.allQuestions.length);
        this.settings.totalRounds = restore;
      }
    }
    if (patch.playedOnly !== undefined) {
      this.settings.playedOnly = Boolean(patch.playedOnly);
      if (this.settings.playedOnly) {
        this.settings.noRepeat = false;
        if (this.settings.testMode) {
          this.settings.testMode = false;
          if (patch.totalRounds === undefined && this._roundsBeforeTestMode) {
            this.settings.totalRounds = this._roundsBeforeTestMode;
          }
        }
      }
    }

    const available = Math.max(1, this.getFilteredQuestions().length);
    if (patch.totalRounds !== undefined) {
      this.settings.totalRounds = clamp(patch.totalRounds, 1, available, this.settings.totalRounds);
    } else if (this.settings.totalRounds > available) {
      this.settings.totalRounds = available;
    }
    return { ok: true, settings: { ...this.settings } };
  }

  isColorTaken(color, excludePlayerId = null) {
    const target = String(color || '').trim().toLowerCase();
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      if (excludePlayerId && p.id === excludePlayerId) continue;
      if (String(p.color || '').toLowerCase() === target) return true;
    }
    return false;
  }

  getColorPaletteState() {
    const taken = [];
    for (const p of this.players.values()) {
      if (!p.connected || !p.color) continue;
      taken.push({
        color: String(p.color).toLowerCase(),
        playerId: p.id,
        playerName: p.name,
      });
    }
    return {
      palette: PLAYER_COLORS.slice(),
      taken,
    };
  }

  pickPlayerColor() {
    for (const c of PLAYER_COLORS) {
      if (!this.isColorTaken(c)) return c;
    }
    const counts = new Map();
    for (const c of PLAYER_COLORS) counts.set(c, 0);
    for (const p of this.players.values()) {
      if (p.color && counts.has(p.color)) {
        counts.set(p.color, counts.get(p.color) + 1);
      }
    }
    let best = PLAYER_COLORS[0];
    let bestCount = Infinity;
    for (const c of PLAYER_COLORS) {
      if (counts.get(c) < bestCount) {
        bestCount = counts.get(c);
        best = c;
      }
    }
    return best;
  }

  setPlayerColor(playerId, color) {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };
    const norm = String(color || '').trim().toLowerCase();
    if (!PLAYER_COLORS.includes(norm)) {
      return { ok: false, error: 'Neplatná barva z palety.' };
    }
    if (this.isColorTaken(norm, playerId)) {
      return { ok: false, error: 'Tuhle barvu už má jiný hráč.' };
    }
    player.color = norm;
    return { ok: true, color: norm };
  }

  ensureKing() {
    const current = this.kingPlayerId ? this.players.get(this.kingPlayerId) : null;
    if (current && current.connected) return this.kingPlayerId;
    const next = Array.from(this.players.values()).find((p) => p.connected);
    this.kingPlayerId = next ? next.id : null;
    return this.kingPlayerId;
  }

  setKing(playerId) {
    const player = this.players.get(playerId);
    if (!player || !player.connected) {
      return { ok: false, error: 'Hráč není připojen.' };
    }
    this.kingPlayerId = playerId;
    return { ok: true, kingPlayerId: playerId };
  }

  isKing(playerId) {
    return Boolean(playerId && this.kingPlayerId === playerId);
  }

  recordPowerUpUsed(actorId, type) {
    if (!actorId || !type) return;
    if (!this.roundPowerUpsUsed.has(actorId)) {
      this.roundPowerUpsUsed.set(actorId, new Set());
    }
    this.roundPowerUpsUsed.get(actorId).add(type);
  }

  recordScoreSnapshot(label) {
    const scores = {};
    if (this.isTeamBasedMode()) {
      for (const team of this.getActiveTeams()) {
        if (team.memberCount > 0) {
          scores[team.id] = team.score;
        }
      }
    } else {
      for (const p of this.players.values()) {
        scores[p.id] = p.score;
      }
    }
    const powerUps = {};
    const order = ['joker', 'shield', 'hint'];
    for (const [actorId, set] of this.roundPowerUpsUsed.entries()) {
      const list = order.filter((t) => set.has(t));
      if (list.length > 0) powerUps[actorId] = list;
    }
    this.roundPowerUpsUsed.clear();
    this.scoreHistory.push({ label, scores, powerUps });
  }

  getScoreSeries() {
    if (this.scoreHistory.length === 0) return { labels: [], series: [] };
    const labels = this.scoreHistory.map((s) => s.label);
    const actors =
      this.isTeamBasedMode()
        ? this.getActiveTeams()
            .filter((t) => t.memberCount > 0 || this.scoreHistory.some((s) => t.id in s.scores))
            .map((t) => ({ id: t.id, name: t.name, color: t.color, emoji: t.emoji }))
        : Array.from(this.players.values()).map((p) => ({
            id: p.id,
            name: p.name,
            color: p.color || '#22d3ee',
            emoji: '👤',
          }));

    const series = actors.map((a) => ({
      ...a,
      values: this.scoreHistory.map((snap) =>
        Object.prototype.hasOwnProperty.call(snap.scores, a.id) ? snap.scores[a.id] : 0
      ),
      powerUps: this.scoreHistory.map((snap) =>
        snap.powerUps && Array.isArray(snap.powerUps[a.id]) ? snap.powerUps[a.id] : []
      ),
    }));
    return { labels, series };
  }

  joinPlayer({ name, token, socketId, teamId, color }) {
    if (token && this.tokenToPlayerId.has(token)) {
      const existingId = this.tokenToPlayerId.get(token);
      const existing = this.players.get(existingId);
      if (existing) {
        existing.connected = true;
        existing.socketId = socketId;
        if (typeof name === 'string' && name.trim().length > 0 && this.phase === PHASES.LOBBY) {
          existing.name = this.sanitizeName(name);
        }
        if (typeof color === 'string' && this.phase === PHASES.LOBBY) {
          const norm = color.trim().toLowerCase();
          if (PLAYER_COLORS.includes(norm) && !this.isColorTaken(norm, existing.id)) {
            existing.color = norm;
          }
        }
        this.ensureKing();
        return { ok: true, player: this.serializePlayer(existing), reconnected: true };
      }
    }

    const cleanName = this.sanitizeName(name);
    if (!cleanName) {
      return { ok: false, error: 'Zadej prosím přezdívku.' };
    }

    const activeIds = new Set(this.teamMeta.slice(0, this.settings.teamCount).map((t) => t.id));
    const assignedTeam =
      teamId && activeIds.has(teamId) ? teamId : this.pickSmallestTeamId();

    const normColor = typeof color === 'string' ? color.trim().toLowerCase() : '';
    const assignedColor =
      PLAYER_COLORS.includes(normColor) && !this.isColorTaken(normColor)
        ? normColor
        : this.pickPlayerColor();

    const id = crypto.randomUUID();
    const newToken =
      token && typeof token === 'string' && token.length >= 8 ? token : crypto.randomUUID();

    const player = {
      id,
      token: newToken,
      name: cleanName,
      color: assignedColor,
      teamId: assignedTeam,
      score: 0,
      streak: 0,
      jokerAvailable: true,
      shieldAvailable: true,
      hintAvailable: true,
      stats: { hits: 0, collisions: 0, misses: 0, streakBonuses: 0 },
      connected: true,
      socketId,
    };

    this.players.set(id, player);
    this.tokenToPlayerId.set(newToken, id);
    this.ensureKing();
    return { ok: true, player: this.serializePlayer(player), reconnected: false };
  }

  sanitizeName(name) {
    if (typeof name !== 'string') return '';
    return name.replace(/\s+/g, ' ').trim().slice(0, 20);
  }

  disconnectSocket(socketId) {
    for (const player of this.players.values()) {
      if (player.socketId === socketId) {
        player.connected = false;
        player.socketId = null;
        if (this.skipVote) {
          this.skipVote.votes.delete(player.id);
          this.evaluateSkipVote();
        }
        this.continueVotes.delete(player.id);
        this.cleanupTeamPowerUpVotesForPlayer(player.id, player.teamId);
        if (this.settings.mode === 'steal' && this.steal) {
          if (this.steal.playPassVotes) {
            this.steal.playPassVotes.delete(player.id);
          }
          if (this.steal.teamSubmissions) {
            this.steal.teamSubmissions.delete(player.id);
          }
          if (this.steal.teamVotes) {
            this.steal.teamVotes.delete(player.id);
          }
          this.ensureStealActivePlayers();
          if (this.phase === PHASES.PLAY_OR_PASS) {
            this.evaluatePlayOrPassVote();
          }
        }
        this.ensureKing();
        return player.id;
      }
    }
    return null;
  }

  kickPlayer(playerId) {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };
    const oldSocketId = player.socketId;
    this.tokenToPlayerId.delete(player.token);
    this.players.delete(playerId);
    this.submissions.delete(playerId);
    this.activeJokers.delete(playerId);
    this.activeShields.delete(playerId);
    this.activeHints.delete(playerId);
    for (const voteMap of this.teamVotes.values()) {
      voteMap.delete(playerId);
    }
    if (this.skipVote) {
      this.skipVote.votes.delete(playerId);
      this.evaluateSkipVote();
    }
    this.continueVotes.delete(playerId);
    this.cleanupTeamPowerUpVotesForPlayer(playerId, player.teamId);
    if (this.settings.mode === 'steal' && this.steal) {
      if (this.steal.playPassVotes) {
        this.steal.playPassVotes.delete(playerId);
      }
      if (this.steal.teamSubmissions) {
        this.steal.teamSubmissions.delete(playerId);
      }
      if (this.steal.teamVotes) {
        this.steal.teamVotes.delete(playerId);
      }
      this.ensureStealActivePlayers();
      if (this.phase === PHASES.PLAY_OR_PASS) {
        this.evaluatePlayOrPassVote();
      }
    }
    if (
      this.currentBanter &&
      this.currentBanter.status === 'asking' &&
      this.currentBanter.targetPlayerId === playerId
    ) {
      this.currentBanter.status = 'skipped';
    }
    this.ensureKing();
    return { ok: true, socketId: oldSocketId };
  }

  setPlayerTeam(playerId, teamId) {
    if (this.phase !== PHASES.LOBBY) {
      return { ok: false, error: 'Tým lze měnit pouze v lobby.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };
    const activeIds = new Set(this.teamMeta.slice(0, this.settings.teamCount).map((t) => t.id));
    if (!activeIds.has(teamId)) return { ok: false, error: 'Neplatný tým.' };
    player.teamId = teamId;
    return { ok: true };
  }

  renamePlayer(playerId, newName) {
    if (this.phase !== PHASES.LOBBY) {
      return { ok: false, error: 'Přezdívku lze měnit jen v lobby před hrou.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };
    const clean = this.sanitizeName(newName);
    if (!clean) {
      return { ok: false, error: 'Zadej prosím přezdívku.' };
    }
    player.name = clean;
    return { ok: true, name: clean };
  }

  getCurrentQuestion() {
    return this.gameQuestions[this.currentQuestionIndex] || null;
  }

  startGame() {
    const connectedPlayers = Array.from(this.players.values()).filter((p) => p.connected);
    if (connectedPlayers.length === 0) {
      return { ok: false, error: 'Nejprve se musí připojit alespoň jeden hráč.' };
    }

    const filtered = this.getFilteredQuestions();
    if (filtered.length === 0) {
      return { ok: false, error: 'Pro zvolená témata a balíček otázek nejsou k dispozici žádné otázky.' };
    }

    if (this.settings.mode === 'steal') {
      this.settings.teamCount = 2;
      this.ensureValidPlayerTeams();
      const blueCount = this.getConnectedTeamMembers('team-blue').length;
      const redCount = this.getConnectedTeamMembers('team-red').length;
      if (blueCount === 0 || redCount === 0) {
        return {
          ok: false,
          error:
            'V režimu Krádež musí být alespoň 1 připojený hráč v každém ze 2 týmů (Modří i Červení).',
        };
      }
    } else if (this.settings.mode === 'teams') {
      this.ensureValidPlayerTeams();
    }

    this.usedQuips = createQuipHistory();
    this.jokerRemindedThisGame = false;
    this.firstBloodAwarded = false;
    this.lastSubRoundOutcome = null;
    this.currentBanter = null;
    this.banterStandingsSlots = new Set();
    this.steal = null;
    this.stealCaptainOffsets = { 'team-blue': 0, 'team-red': 0 };
    for (const player of this.players.values()) {
      player.score = 0;
      player.streak = 0;
      player.coldStreak = 0;
      player.lastPointsDelta = 0;
      player.jokerAvailable = true;
      player.shieldAvailable = true;
      player.hintAvailable = true;
      player.stats = { hits: 0, collisions: 0, misses: 0, streakBonuses: 0 };
    }
    this.initTeamState();

    const targetCount = Math.min(this.settings.totalRounds, filtered.length);
    let ordered;
    if (this.settings.noRepeat) {
      const unplayed = filtered.filter((q) => !this.playedQuestionIds.has(q.id));
      const played = filtered.filter((q) => this.playedQuestionIds.has(q.id));
      const orderedUnplayed = this.shouldShuffle ? weightedShuffle(unplayed, this.rng) : unplayed;
      const orderedPlayed = this.shouldShuffle ? weightedShuffle(played, this.rng) : played;
      ordered = [...orderedUnplayed, ...orderedPlayed];
    } else {
      ordered = this.shouldShuffle ? weightedShuffle(filtered, this.rng) : filtered;
    }

    this.gameSessionId = crypto.randomUUID();
    this.gameQuestions = ordered.slice(0, targetCount);
    this.currentQuestionIndex = 0;
    this.lastCompletedQuestion = null;
    this.lastCompletedRatings = new Map();
    this.scoreHistory = [];
    this.roundPowerUpsUsed.clear();
    this.jokerRemindedThisGame = false;
    this.stealCaptainOffsets = { 'team-blue': 0, 'team-red': 0 };
    this.recordScoreSnapshot('Start');
    this.resetQuestionState();
    if (this.settings.mode === 'steal') {
      this.enterFaceoffBuzz();
    } else {
      this.enterAnswering();
    }
    return { ok: true };
  }

  resetQuestionState() {
    this.subRound = 1;
    this.committedEmptySubRounds = 0;
    this.revealedIndices.clear();
    this.revealedBy.clear();
    this.showingRemaining = false;
    this.questionEndedByHost = false;
    this.skipVote = null;
    this.skipProposers.clear();
    this.skippedByVote = false;
    this.skipRefunded = false;
    this.skipMode = null;
    this.currentQuestionRatings = new Map();
    this.questionStartSnapshot = this.captureActorsSnapshot();
    this.triedMisses = [];
    this.paused = false;
    this.pausedRemainingMs = 0;
    this.activeJokers.clear();
    this.activeShields.clear();
    this.subRoundHintUsers.clear();
    this.activeHints.clear();
    this.teamPowerUpVotes.clear();
    this.continueVotes.clear();
    this.steal = null;
  }

  enterAnswering() {
    this.phase = PHASES.ANSWERING;
    this.submissions.clear();
    this.teamProposals.clear();
    this.teamVotes.clear();
    this.teamResolved.clear();
    this.teamPowerUpVotes.clear();
    this.continueVotes.clear();
    this.evaluationEntries = [];
    this.hostOverrides.clear();
    this.evaluationResult = null;
    this.evaluatingSemantic = false;
    this.showingRemaining = false;
    this.skipVote = null;
    this.paused = false;
    this.pausedRemainingMs = 0;
    this.activeJokers.clear();
    this.activeShields.clear();
    this.subRoundHintUsers.clear();

    const q = this.getCurrentQuestion();
    if (q && this.subRound === 1 && !this.settings.testMode) {
      this.playedQuestionIds.add(q.id);
      this.savePlayedHistory();
    }

    this.timerDurationSec = this.settings.answerSeconds;
    this.timerEndsAt = Date.now() + this.settings.answerSeconds * 1000;
    if (this.subRound === 1) {
      this.refreshQuip();
    }
  }

  togglePause() {
    const canPause =
      this.phase === PHASES.ANSWERING ||
      this.phase === PHASES.TEAM_VOTING ||
      STEAL_TIMED_PHASES.has(this.phase);
    if (!canPause) {
      return { ok: false, error: 'Pauza je dostupná jen během odpočtu.' };
    }
    if (!this.paused) {
      this.paused = true;
      this.pausedRemainingMs = this.timerEndsAt
        ? Math.max(1000, this.timerEndsAt - Date.now())
        : 0;
      this.timerEndsAt = null;
      if (this.phase === PHASES.FACEOFF_BUZZ && this.steal?.buzzReadyAt) {
        this.steal.pausedBuzzRemainingMs = Math.max(0, this.steal.buzzReadyAt - Date.now());
        this.steal.buzzReadyAt = null;
      }
      return { ok: true, paused: true };
    }
    this.paused = false;
    this.timerEndsAt = Date.now() + Math.max(1000, this.pausedRemainingMs);
    this.pausedRemainingMs = 0;
    if (this.phase === PHASES.FACEOFF_BUZZ && this.steal) {
      if (this.steal.pausedBuzzRemainingMs > 0) {
        this.steal.buzzReadyAt = Date.now() + this.steal.pausedBuzzRemainingMs;
      }
      this.steal.pausedBuzzRemainingMs = 0;
    }
    return { ok: true, paused: false };
  }

  // ==================== TEAM POWER-UP VOTING ====================
  getConnectedTeamMembers(teamId) {
    return Array.from(this.players.values()).filter((p) => p.teamId === teamId && p.connected);
  }

  cleanupTeamPowerUpVotesForPlayer(playerId, teamId) {
    for (const [key, vote] of Array.from(this.teamPowerUpVotes.entries())) {
      if (vote.teamId !== teamId) continue;
      vote.votes.delete(playerId);
      this.evaluateTeamPowerUpVote(vote.teamId, vote.type);
    }
  }

  pickHintForActor(actorId, holder) {
    const question = this.getCurrentQuestion();
    if (!question) return { ok: false, error: 'Žádná aktivní otázka.' };
    if (this.activeHints.has(actorId)) {
      return { ok: true, hint: this.activeHints.get(actorId), alreadyActive: true };
    }
    if (!holder || !holder.hintAvailable) {
      return { ok: false, error: 'Nápověda už byla v této hře použita.' };
    }
    const unrevealed = [];
    for (let idx = 0; idx < question.answers.length; idx++) {
      if (!this.revealedIndices.has(idx)) {
        unrevealed.push({ idx, ans: question.answers[idx] });
      }
    }
    if (unrevealed.length === 0) {
      return { ok: false, error: 'Všechny odpovědi už jsou odhalené.' };
    }
    // Strongest unrevealed answer EXCEPT #1 (index 0); fall back to #1 only if it's the sole unrevealed answer
    const nonTop = unrevealed
      .filter((entry) => entry.idx > 0)
      .sort((a, b) => b.ans.points - a.ans.points || a.idx - b.idx);
    const picked = nonTop.length > 0 ? nonTop[0] : unrevealed[0];
    const hint = {
      answerIndex: picked.idx,
      rank: picked.idx + 1,
      points: picked.ans.points,
      maskedText: maskHintText(picked.ans.text),
    };
    holder.hintAvailable = false;
    this.subRoundHintUsers.add(actorId);
    this.recordPowerUpUsed(actorId, 'hint');
    this.activeHints.set(actorId, hint);
    return { ok: true, hint };
  }

  evaluateTeamPowerUpVote(teamId, type) {
    const key = `${teamId}:${type}`;
    const vote = this.teamPowerUpVotes.get(key);
    if (!vote) return 'none';
    const members = this.getConnectedTeamMembers(teamId);
    const totalVoters = members.length;
    if (totalVoters === 0) {
      this.teamPowerUpVotes.delete(key);
      return 'rejected';
    }
    let yesCount = 0;
    let noCount = 0;
    for (const m of members) {
      if (!vote.votes.has(m.id)) continue;
      if (vote.votes.get(m.id)) yesCount += 1;
      else noCount += 1;
    }
    const needed = Math.floor(totalVoters / 2) + 1;
    if (yesCount >= needed) {
      this.teamPowerUpVotes.delete(key);
      if (type === 'joker') this.activeJokers.add(teamId);
      else if (type === 'shield') this.activeShields.add(teamId);
      else if (type === 'hint') {
        const holder = this.teamState.get(teamId);
        this.pickHintForActor(teamId, holder);
      }
      return 'approved';
    }
    if (noCount > totalVoters - needed) {
      this.teamPowerUpVotes.delete(key);
      return 'rejected';
    }
    return 'pending';
  }

  resolvePendingTeamPowerUpVotesForEvaluation() {
    for (const [key, vote] of Array.from(this.teamPowerUpVotes.entries())) {
      if (vote.type === 'hint') {
        this.teamPowerUpVotes.delete(key);
        continue;
      }
      const members = this.getConnectedTeamMembers(vote.teamId);
      let yesCount = 0;
      let noCount = 0;
      for (const m of members) {
        if (!vote.votes.has(m.id)) continue;
        if (vote.votes.get(m.id)) yesCount += 1;
        else noCount += 1;
      }
      if (yesCount > noCount) {
        if (vote.type === 'joker') this.activeJokers.add(vote.teamId);
        else if (vote.type === 'shield') this.activeShields.add(vote.teamId);
      }
      this.teamPowerUpVotes.delete(key);
    }
  }

  areAllTeamVotesComplete() {
    for (const [teamId, tVotes] of this.teamVotes.entries()) {
      const connectedMembers = this.getConnectedTeamMembers(teamId);
      if (connectedMembers.some((m) => !tVotes.has(m.id))) {
        return false;
      }
    }
    for (const vote of this.teamPowerUpVotes.values()) {
      if (vote.type === 'joker' || vote.type === 'shield') {
        return false;
      }
    }
    return true;
  }

  getTeamPowerUpVoteSummaries(teamId, forPlayerId = null) {
    if (this.settings.mode !== 'teams') return [];
    const members = this.getConnectedTeamMembers(teamId);
    const totalVoters = members.length;
    const needed = Math.floor(totalVoters / 2) + 1;
    const out = [];
    for (const vote of this.teamPowerUpVotes.values()) {
      if (vote.teamId !== teamId) continue;
      let yesCount = 0;
      let noCount = 0;
      for (const m of members) {
        if (!vote.votes.has(m.id)) continue;
        if (vote.votes.get(m.id)) yesCount += 1;
        else noCount += 1;
      }
      out.push({
        type: vote.type,
        proposerName: vote.proposerName,
        yesCount,
        noCount,
        needed,
        totalVoters,
        myVote: forPlayerId && vote.votes.has(forPlayerId) ? vote.votes.get(forPlayerId) : null,
      });
    }
    return out;
  }

  proposeTeamPowerUp(player, type) {
    const teamId = player.teamId;
    const key = `${teamId}:${type}`;
    const existing = this.teamPowerUpVotes.get(key);
    if (existing) {
      existing.votes.set(player.id, true);
      const status = this.evaluateTeamPowerUpVote(teamId, type);
      return {
        ok: true,
        pending: status === 'pending',
        active: status === 'approved',
        status,
        hint: type === 'hint' && status === 'approved' ? this.activeHints.get(teamId) : undefined,
      };
    }
    this.teamPowerUpVotes.set(key, {
      teamId,
      type,
      proposerId: player.id,
      proposerName: player.name,
      votes: new Map([[player.id, true]]),
      startedAt: Date.now(),
    });
    const status = this.evaluateTeamPowerUpVote(teamId, type);
    return {
      ok: true,
      pending: status === 'pending',
      active: status === 'approved',
      status,
      hint: type === 'hint' && status === 'approved' ? this.activeHints.get(teamId) : undefined,
    };
  }

  voteTeamPowerUp(playerId, type, agree) {
    if (type !== 'joker' && type !== 'shield' && type !== 'hint') {
      return { ok: false, error: 'Neplatný power-up.' };
    }
    const allowedPhase =
      this.phase === PHASES.ANSWERING ||
      (this.phase === PHASES.TEAM_VOTING && (type === 'joker' || type === 'shield'));
    if (!allowedPhase) {
      return { ok: false, error: 'Teď nelze hlasovat o power-upu.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };
    const key = `${player.teamId}:${type}`;
    const vote = this.teamPowerUpVotes.get(key);
    if (!vote) {
      return { ok: false, error: 'Žádné hlasování o tomto power-upu neprobíhá.' };
    }
    vote.votes.set(playerId, Boolean(agree));
    const status = this.evaluateTeamPowerUpVote(player.teamId, type);
    const allTeamVotesDone =
      this.phase === PHASES.TEAM_VOTING ? this.areAllTeamVotesComplete() : false;
    return { ok: true, status, allTeamVotesDone };
  }

  hasPowerUpUsedThisTurn(actorId, exceptType = null) {
    if (exceptType !== 'joker' && this.activeJokers.has(actorId)) return true;
    if (exceptType !== 'shield' && this.activeShields.has(actorId)) return true;
    if (exceptType !== 'hint' && this.subRoundHintUsers.has(actorId)) return true;
    return false;
  }

  toggleJoker(playerId) {
    if (this.settings.mode === 'steal') {
      return { ok: false, error: 'V režimu Krádež se bonusy nepoužívají.' };
    }
    if (!this.settings.powerUpsEnabled) {
      return { ok: false, error: 'Bonusy jsou v této hře vypnuté.' };
    }
    if (this.phase !== PHASES.ANSWERING && this.phase !== PHASES.TEAM_VOTING) {
      return { ok: false, error: 'Žolíka lze aktivovat jen před vyhodnocením.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };

    const actorId = this.settings.mode === 'teams' ? player.teamId : player.id;
    const available =
      this.settings.mode === 'teams'
        ? Boolean(this.teamState.get(actorId)?.jokerAvailable)
        : Boolean(player.jokerAvailable);

    if (!available) {
      return { ok: false, error: 'Žolík ×2 už byl v této hře použit.' };
    }
    if (
      !this.activeJokers.has(actorId) &&
      this.settings.singlePowerUpPerTurn &&
      this.hasPowerUpUsedThisTurn(actorId, 'joker')
    ) {
      return { ok: false, error: 'V tomto nastavení lze použít jen 1 bonus na odpověď.' };
    }

    if (this.settings.mode === 'teams' && this.getConnectedTeamMembers(actorId).length >= 2) {
      if (this.activeJokers.has(actorId)) {
        return { ok: true, active: true, alreadyActive: true };
      }
      return this.proposeTeamPowerUp(player, 'joker');
    }

    if (this.activeJokers.has(actorId)) {
      this.activeJokers.delete(actorId);
      return { ok: true, active: false };
    }
    this.activeJokers.add(actorId);
    return { ok: true, active: true };
  }

  toggleShield(playerId) {
    if (this.settings.mode === 'steal') {
      return { ok: false, error: 'V režimu Krádež se bonusy nepoužívají.' };
    }
    if (!this.settings.powerUpsEnabled) {
      return { ok: false, error: 'Bonusy jsou v této hře vypnuté.' };
    }
    if (this.phase !== PHASES.ANSWERING && this.phase !== PHASES.TEAM_VOTING) {
      return { ok: false, error: 'Štít lze aktivovat jen před vyhodnocením.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };

    const actorId = this.settings.mode === 'teams' ? player.teamId : player.id;
    const available =
      this.settings.mode === 'teams'
        ? Boolean(this.teamState.get(actorId)?.shieldAvailable)
        : Boolean(player.shieldAvailable);

    if (!available) {
      return { ok: false, error: 'Štít už byl v této hře použit.' };
    }
    if (
      !this.activeShields.has(actorId) &&
      this.settings.singlePowerUpPerTurn &&
      this.hasPowerUpUsedThisTurn(actorId, 'shield')
    ) {
      return { ok: false, error: 'V tomto nastavení lze použít jen 1 bonus na odpověď.' };
    }

    if (this.settings.mode === 'teams' && this.getConnectedTeamMembers(actorId).length >= 2) {
      if (this.activeShields.has(actorId)) {
        return { ok: true, active: true, alreadyActive: true };
      }
      return this.proposeTeamPowerUp(player, 'shield');
    }

    if (this.activeShields.has(actorId)) {
      this.activeShields.delete(actorId);
      return { ok: true, active: false };
    }
    this.activeShields.add(actorId);
    return { ok: true, active: true };
  }

  useHint(playerId) {
    if (this.settings.mode === 'steal') {
      return { ok: false, error: 'V režimu Krádež se bonusy nepoužívají.' };
    }
    if (!this.settings.powerUpsEnabled) {
      return { ok: false, error: 'Bonusy jsou v této hře vypnuté.' };
    }
    if (this.phase !== PHASES.ANSWERING) {
      return { ok: false, error: 'Nápovědu lze použít jen během odpovídání.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };
    const question = this.getCurrentQuestion();
    if (!question) return { ok: false, error: 'Žádná aktivní otázka.' };

    const actorId = this.settings.mode === 'teams' ? player.teamId : player.id;
    if (this.activeHints.has(actorId)) {
      return { ok: true, hint: this.activeHints.get(actorId), alreadyActive: true };
    }

    const holder = this.settings.mode === 'teams' ? this.teamState.get(actorId) : player;
    if (!holder || !holder.hintAvailable) {
      return { ok: false, error: 'Nápověda už byla v této hře použita.' };
    }
    if (this.settings.singlePowerUpPerTurn && this.hasPowerUpUsedThisTurn(actorId, 'hint')) {
      return { ok: false, error: 'V tomto nastavení lze použít jen 1 bonus na odpověď.' };
    }

    if (this.settings.mode === 'teams' && this.getConnectedTeamMembers(actorId).length >= 2) {
      return this.proposeTeamPowerUp(player, 'hint');
    }

    return this.pickHintForActor(actorId, holder);
  }

  submitAnswer(playerId, rawText) {
    if (this.phase !== PHASES.ANSWERING) {
      return { ok: false, error: 'Teď nelze odesílat odpovědi.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };

    const clean =
      typeof rawText === 'string' ? rawText.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (!clean) return { ok: false, error: 'Napiš nějakou odpověď.' };
    if (!normalizeText(clean)) {
      return { ok: false, error: 'Napiš odpověď slovy (ne jen emoji nebo znaky).' };
    }

    this.submissions.set(playerId, clean);

    const connected = Array.from(this.players.values()).filter((p) => p.connected);
    const allSubmitted =
      connected.length > 0 && connected.every((p) => this.submissions.has(p.id));
    return { ok: true, allSubmitted };
  }

  finishAnswering() {
    if (this.phase !== PHASES.ANSWERING) return { ok: false };
    this.paused = false;
    this.pausedRemainingMs = 0;
    this.timerEndsAt = null;
    this.timerDurationSec = 0;

    if (this.settings.mode === 'solo') {
      this.buildSoloEvaluation();
      return { ok: true, phase: PHASES.EVALUATION };
    }

    this.teamProposals.clear();
    this.teamVotes.clear();
    this.teamResolved.clear();
    let needsVoting = false;

    const activeTeams = this.teamMeta.slice(0, this.settings.teamCount);
    for (const def of activeTeams) {
      const members = Array.from(this.players.values()).filter((p) => p.teamId === def.id);
      if (members.length === 0) continue;

      const grouped = new Map();
      for (const m of members) {
        const sub = this.submissions.get(m.id);
        if (!sub) continue;
        const key = canonicalizeProposal(sub) || sub.toLowerCase();
        if (!grouped.has(key)) {
          grouped.set(key, { key, text: sub, count: 0, proposers: [] });
        }
        const entry = grouped.get(key);
        entry.count += 1;
        entry.proposers.push(m.name);
      }

      const proposals = Array.from(grouped.values()).sort((a, b) => b.count - a.count);
      this.teamProposals.set(def.id, proposals);

      if (proposals.length === 0) {
        this.teamResolved.set(def.id, { text: '', fromVote: false });
      } else if (proposals.length === 1) {
        this.teamResolved.set(def.id, { text: proposals[0].text, fromVote: false });
      } else {
        needsVoting = true;
        this.teamVotes.set(def.id, new Map());
      }
    }

    // Clear pending hint votes (hints only apply during answering)
    for (const [key, vote] of Array.from(this.teamPowerUpVotes.entries())) {
      if (vote.type === 'hint') this.teamPowerUpVotes.delete(key);
    }
    const hasPendingPowerUpVote = Array.from(this.teamPowerUpVotes.values()).some(
      (v) => v.type === 'joker' || v.type === 'shield'
    );
    if (hasPendingPowerUpVote) needsVoting = true;

    this.continueVotes.clear();

    if (needsVoting) {
      this.phase = PHASES.TEAM_VOTING;
      this.timerDurationSec = this.settings.votingSeconds;
      this.timerEndsAt = Date.now() + this.settings.votingSeconds * 1000;
      this.refreshQuip();
      return { ok: true, phase: PHASES.TEAM_VOTING };
    }

    this.resolvePendingTeamPowerUpVotesForEvaluation();
    this.buildTeamEvaluation();
    return { ok: true, phase: PHASES.EVALUATION };
  }

  submitTeamVote(playerId, optionIndex) {
    if (this.phase !== PHASES.TEAM_VOTING) {
      return { ok: false, error: 'Hlasování teď neprobíhá.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };

    const voteMap = this.teamVotes.get(player.teamId);
    const proposals = this.teamProposals.get(player.teamId) || [];
    if (!voteMap || proposals.length < 2) {
      return { ok: false, error: 'Tvůj tým teď nehlasuje.' };
    }
    const idx = Number(optionIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= proposals.length) {
      return { ok: false, error: 'Neplatná volba.' };
    }

    voteMap.set(playerId, idx);

    return { ok: true, allVoted: this.areAllTeamVotesComplete() };
  }

  finishTeamVoting() {
    if (this.phase !== PHASES.TEAM_VOTING) return { ok: false };
    this.paused = false;
    this.pausedRemainingMs = 0;
    this.timerEndsAt = null;
    this.timerDurationSec = 0;
    this.continueVotes.clear();

    for (const [teamId, voteMap] of this.teamVotes.entries()) {
      const proposals = this.teamProposals.get(teamId) || [];
      if (proposals.length === 0) {
        this.teamResolved.set(teamId, { text: '', fromVote: true });
        continue;
      }

      const tally = new Array(proposals.length).fill(0);
      for (const idx of voteMap.values()) {
        if (idx >= 0 && idx < tally.length) tally[idx] += 1;
      }

      const totalVotes = tally.reduce((a, b) => a + b, 0);
      const weights = totalVotes > 0 ? tally : proposals.map((p) => Math.max(1, p.count));
      const totalWeight = weights.reduce((a, b) => a + b, 0);

      // Weighted probabilistic lottery (e.g. 3:2:1 gives 50% / 33% / 17% chance)
      const roll = this.rng() * totalWeight;
      let acc = 0;
      let pickedIdx = weights.findIndex((w) => w > 0);
      if (pickedIdx < 0) pickedIdx = 0;
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] <= 0) continue;
        acc += weights[i];
        if (roll < acc) {
          pickedIdx = i;
          break;
        }
      }
      const chancePercent =
        totalWeight > 0 ? Math.round((weights[pickedIdx] / totalWeight) * 100) : 100;

      this.teamResolved.set(teamId, {
        text: proposals[pickedIdx].text,
        fromVote: true,
        winningVotes: tally[pickedIdx],
        totalVotes,
        weight: weights[pickedIdx],
        totalWeight,
        chancePercent,
        weightedDraw: true,
      });
    }

    this.resolvePendingTeamPowerUpVotesForEvaluation();
    this.buildTeamEvaluation();
    return { ok: true, phase: PHASES.EVALUATION };
  }

  buildSoloEvaluation() {
    const question = this.getCurrentQuestion();
    this.evaluationEntries = [];
    this.hostOverrides.clear();

    for (const player of this.players.values()) {
      if (!player.connected && !this.submissions.has(player.id)) continue;
      const rawText = this.submissions.get(player.id) || '';
      const detailed = rawText
        ? matchAnswerDetailed(rawText, question.answers, { questionText: question.question })
        : { match: null, suggestions: [], confidence: 'none', needsVerification: false };
      this.evaluationEntries.push({
        actorId: player.id,
        actorType: 'player',
        label: player.name,
        color: player.color || '#22d3ee',
        emoji: '●',
        rawText,
        autoMatch: detailed.match,
        autoSuggestions: detailed.suggestions,
        autoConfidence: detailed.confidence || 'none',
        needsVerification: Boolean(rawText && detailed.needsVerification),
      });
    }

    this.phase = PHASES.EVALUATION;
    this.recomputeEvaluation();
    this.refreshQuip();
  }

  buildTeamEvaluation() {
    const question = this.getCurrentQuestion();
    this.evaluationEntries = [];
    this.hostOverrides.clear();

    const activeTeams = this.teamMeta.slice(0, this.settings.teamCount);
    for (const def of activeTeams) {
      const members = Array.from(this.players.values()).filter((p) => p.teamId === def.id);
      if (members.length === 0) continue;
      const resolved = this.teamResolved.get(def.id) || { text: '' };
      const rawText = resolved.text || '';
      const detailed = rawText
        ? matchAnswerDetailed(rawText, question.answers, { questionText: question.question })
        : { match: null, suggestions: [], confidence: 'none', needsVerification: false };
      this.evaluationEntries.push({
        actorId: def.id,
        actorType: 'team',
        label: def.name,
        color: def.color,
        emoji: def.emoji,
        rawText,
        autoMatch: detailed.match,
        autoSuggestions: detailed.suggestions,
        autoConfidence: detailed.confidence || 'none',
        needsVerification: Boolean(rawText && detailed.needsVerification),
        teamVoteChance: resolved.weightedDraw ? resolved.chancePercent : null,
        weightedDraw: Boolean(resolved.weightedDraw),
      });
    }

    this.phase = PHASES.EVALUATION;
    this.recomputeEvaluation();
    this.refreshQuip();
  }

  hasPendingSemanticVerification() {
    return this.evaluationEntries.some(
      (entry) => Boolean(entry.rawText && entry.rawText.trim()) && Boolean(entry.needsVerification)
    );
  }

  applySemanticMatches(updates) {
    if (this.phase !== PHASES.EVALUATION || !(updates instanceof Map) || updates.size === 0) {
      return false;
    }
    let changed = false;
    for (const entry of this.evaluationEntries) {
      if (!updates.has(entry.actorId)) continue;
      const upd = updates.get(entry.actorId);
      if (!upd) continue;
      entry.autoMatch = upd.match || null;
      entry.autoConfidence = upd.match ? upd.match.confidence || 'certain' : 'none';
      entry.missReason = upd.match ? '' : upd.missReason || '';
      entry.aiReason = upd.aiReason || '';
      entry.aiModel = upd.aiModel || '';
      entry.resolvedByGemini = Boolean(upd.resolvedByGemini);
      entry.needsVerification = false;
      if (Array.isArray(upd.suggestions)) {
        entry.autoSuggestions = upd.suggestions;
      }
      changed = true;
    }
    if (changed) {
      this.recomputeEvaluation();
      this.refreshQuip();
    }
    return changed;
  }

  setHostOverride(actorId, override) {
    if (this.phase !== PHASES.EVALUATION) {
      return { ok: false, error: 'Úpravy jsou možné pouze při vyhodnocení.' };
    }
    const exists = this.evaluationEntries.some((e) => e.actorId === actorId);
    if (!exists) return { ok: false, error: 'Položka nenalezena.' };

    const question = this.getCurrentQuestion();
    if (!override || override.type === 'auto') {
      this.hostOverrides.delete(actorId);
    } else if (override.type === 'reject') {
      this.hostOverrides.set(actorId, { type: 'reject' });
    } else if (override.type === 'match') {
      const idx = Number(override.answerIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= question.answers.length) {
        return { ok: false, error: 'Neplatná odpověď.' };
      }
      this.hostOverrides.set(actorId, { type: 'match', answerIndex: idx });
    } else {
      return { ok: false, error: 'Neplatná akce.' };
    }

    this.recomputeEvaluation();
    this.refreshQuip();
    return { ok: true };
  }

  addAliasToCurrentQuestion(answerIndex, rawAlias) {
    const question = this.getCurrentQuestion();
    if (!question) {
      return { ok: false, error: 'Žádná aktivní otázka.' };
    }
    const idx = Number(answerIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= question.answers.length) {
      return { ok: false, error: 'Neplatný index odpovědi.' };
    }
    const normAlias = normalizeText(rawAlias);
    if (!normAlias || normAlias.length < 2) {
      return { ok: false, error: 'Synonymum je příliš krátké.' };
    }

    // Prevent cross-answer alias collision within same question
    for (let i = 0; i < question.answers.length; i++) {
      if (i === idx) continue;
      const other = question.answers[i];
      const otherTerms = new Set(
        [other.text, ...other.text.split('/'), ...(other.aliases || [])].map(normalizeText)
      );
      if (otherTerms.has(normAlias)) {
        return { ok: false, error: `Synonymum „${normAlias}“ už patří jiné odpovědi.` };
      }
    }

    const target = question.answers[idx];
    if (!Array.isArray(target.aliases)) target.aliases = [];
    const existingSet = new Set(target.aliases.map(normalizeText));
    if (existingSet.has(normAlias)) {
      return {
        ok: true,
        added: false,
        questionId: question.id,
        answerIndex: idx,
        alias: normAlias,
      };
    }

    target.aliases.push(normAlias);
    return {
      ok: true,
      added: true,
      questionId: question.id,
      answerIndex: idx,
      alias: normAlias,
    };
  }

  getActorScore(actorId, actorType) {
    if (actorType === 'team') {
      const state = this.teamState.get(actorId);
      return state ? state.score : 0;
    }
    const player = this.players.get(actorId);
    return player ? player.score : 0;
  }

  getActorStreak(actorId, actorType) {
    if (actorType === 'team') {
      const state = this.teamState.get(actorId);
      return state ? state.streak : 0;
    }
    const player = this.players.get(actorId);
    return player ? player.streak : 0;
  }

  recomputeEvaluation() {
    const question = this.getCurrentQuestion();
    if (!question) {
      this.evaluationResult = null;
      return;
    }

    const finalMultiplier = this.getCurrentRoundMultiplier();

    const items = this.evaluationEntries.map((entry) => {
      const override = this.hostOverrides.get(entry.actorId) || null;
      let effectiveAnswerIndex = null;
      let matchSource = 'none';

      if (override) {
        if (override.type === 'match') {
          effectiveAnswerIndex = override.answerIndex;
          matchSource = 'host';
        } else if (override.type === 'reject') {
          effectiveAnswerIndex = null;
          matchSource = 'host_reject';
        }
      } else if (entry.autoMatch) {
        effectiveAnswerIndex = entry.autoMatch.answerIndex;
        matchSource = entry.autoMatch.matchType;
      }

      const suggestions =
        effectiveAnswerIndex === null && Array.isArray(entry.autoSuggestions)
          ? entry.autoSuggestions.filter((s) => !this.revealedIndices.has(s.answerIndex))
          : [];

      const jokerUsed = this.activeJokers.has(entry.actorId);
      const shieldUsed = this.activeShields.has(entry.actorId);
      const prevStreak = this.getActorStreak(entry.actorId, entry.actorType);
      const normRaw = normalizeText(entry.rawText);
      const alreadyInTarget =
        effectiveAnswerIndex !== null &&
        Array.isArray(question.answers[effectiveAnswerIndex].aliases) &&
        question.answers[effectiveAnswerIndex].aliases.includes(normRaw);

      return {
        ...entry,
        override,
        matchedIndex: effectiveAnswerIndex,
        matchedText:
          effectiveAnswerIndex !== null ? question.answers[effectiveAnswerIndex].text : null,
        matchSource,
        missReason: effectiveAnswerIndex === null ? entry.missReason || '' : '',
        aiReason: entry.aiReason || '',
        aiModel: entry.aiModel || '',
        resolvedByGemini: Boolean(entry.resolvedByGemini),
        suggestions,
        canSaveAlias:
          Boolean(override && override.type === 'match' && normRaw.length >= 2 && !alreadyInTarget),
        status: 'miss',
        basePoints: 0,
        finalMultiplier,
        jokerUsed,
        shieldUsed,
        shieldSavedCollision: false,
        shieldSavedStreak: false,
        streak: shieldUsed ? prevStreak : 0,
        streakBonus: 0,
        points: 0,
        collisionPercent: 100,
        committedScore: this.getActorScore(entry.actorId, entry.actorType),
        previewTotalScore: this.getActorScore(entry.actorId, entry.actorType),
        collisionCount: 0,
      };
    });

    const hitGroups = new Map();
    for (const item of items) {
      if (item.matchedIndex === null) {
        item.status = 'miss';
        if (item.shieldUsed && item.streak > 0) item.shieldSavedStreak = true;
        continue;
      }
      if (this.revealedIndices.has(item.matchedIndex)) {
        item.status = 'already_revealed';
        if (item.shieldUsed && item.streak > 0) item.shieldSavedStreak = true;
        continue;
      }
      if (!hitGroups.has(item.matchedIndex)) hitGroups.set(item.matchedIndex, []);
      hitGroups.get(item.matchedIndex).push(item);
    }

    const newlyRevealedIndices = [];
    const newlyRevealedMeta = {};

    for (const [ansIdx, group] of hitGroups.entries()) {
      const basePts = question.answers[ansIdx].points;
      const k = group.length;
      const { points: ptsEach, percent: collisionPercent } = getCollisionPoints(basePts, k);
      newlyRevealedIndices.push(ansIdx);
      newlyRevealedMeta[ansIdx] = {
        labels: group.map((g) => g.label),
        actors: group.map((g) => ({ label: g.label, color: g.color })),
        pointsEach: ptsEach * finalMultiplier,
        collision: k > 1,
        collisionCount: k,
        collisionPercent,
        subRound: this.subRound,
      };
      for (const item of group) {
        const prevStreak = this.getActorStreak(item.actorId, item.actorType);
        item.streak = prevStreak + 1;
        item.streakBonus = item.streak >= STREAK_BONUS_INTERVAL ? STREAK_BONUS_POINTS : 0;
        const shieldSaves = k > 1 && item.shieldUsed;
        const effectiveBase = shieldSaves ? basePts : ptsEach;
        const totalMult = finalMultiplier + (item.jokerUsed ? 1 : 0);
        item.basePoints = effectiveBase;
        item.points = effectiveBase * totalMult + item.streakBonus;
        item.previewTotalScore = item.committedScore + item.points;
        item.collisionCount = k;
        item.collisionPercent = shieldSaves ? 100 : collisionPercent;
        item.shieldSavedCollision = shieldSaves;
        item.status = k > 1 ? 'collision' : 'hit';
      }
    }

    newlyRevealedIndices.sort((a, b) => a - b);

    // Pick at most 1 hit popup quip per evaluation sub-round according to quipFrequency
    const freq = this.settings.quipFrequency || 'normal';
    const hitRollChance = freq === 'off' ? 0 : freq === 'low' ? 0.25 : freq === 'always' ? 1.0 : 0.64;
    const missRollChance = freq === 'off' ? 0 : freq === 'low' ? 0.25 : freq === 'always' ? 1.0 : 0.75;
    const stepQuips = {};
    const quipCandidates = [];
    if (hitRollChance > 0) {
      for (const ansIdx of newlyRevealedIndices) {
        const group = hitGroups.get(ansIdx) || [];
        const hasStreak = group.some((g) => g.streakBonus > 0);
        const quip = getAnswerPopupQuip({
          answerText: question.answers[ansIdx].text,
          rank: ansIdx + 1,
          points: question.answers[ansIdx].points,
          totalAnswers: question.answers.length,
          collision: group.length > 1,
          streakBonus: hasStreak ? STREAK_BONUS_POINTS : 0,
          familyOnly: Boolean(this.settings.familyOnly),
          usedQuips: this.usedQuips,
          force: freq === 'always',
          rng: this.rng,
        });
        if (quip) {
          const rankWeight = quip.priority === 'high' ? 3 : quip.priority === 'medium' ? 2 : 1;
          quipCandidates.push({ ansIdx, quip, rankWeight });
        }
      }
      quipCandidates.sort((a, b) => b.rankWeight - a.rankWeight || a.ansIdx - b.ansIdx);
      if (quipCandidates.length > 0 && this.rng() < hitRollChance) {
        const chosen = quipCandidates[0];
        const cleanQuip = {
          text: chosen.quip.text,
          speechParts: chosen.quip.speechParts || [chosen.quip.text],
          mood: chosen.quip.mood,
        };
        stepQuips[chosen.ansIdx] = cleanQuip;
        if (newlyRevealedMeta[chosen.ansIdx]) {
          newlyRevealedMeta[chosen.ansIdx].popupQuip = cleanQuip;
        }
      }
    }

    // Attach at most 1 tailored Comeback off-board roast popup for a missed guess
    if (!this.settings.familyOnly && missRollChance > 0 && this.rng() < missRollChance) {
      let offBoardAttached = false;
      const missedCandidates = items
        .filter((item) => item.status === 'miss' && item.rawText)
        .sort(
          (a, b) =>
            getMentionCount(this.usedQuips, a.actorId) -
            getMentionCount(this.usedQuips, b.actorId)
        );
      for (const item of missedCandidates) {
        if (offBoardAttached) break;
        const roast = getOffBoardQuip({
          questionId: question.id,
          guessText: item.rawText,
          familyOnly: false,
          history: this.usedQuips,
          rng: this.rng,
        });
        if (roast) {
          recordMention(this.usedQuips, item.actorId);
          item.popupQuip = {
            text: roast.text,
            speechParts: roast.speechParts || [roast.text],
            mood: roast.mood || 'strike',
            source: roast.source,
          };
          offBoardAttached = true;
        }
      }
    }

    // Compute live sub-round outcome flags for moderator commentary
    const hitItems = items.filter((i) => i.status === 'hit' || i.status === 'collision');
    const allSameCollision =
      items.length >= 2 &&
      hitItems.length === items.length &&
      new Set(hitItems.map((i) => i.matchedIndex)).size === 1;
    let firstBloodPlayer = null;
    if (!this.firstBloodAwarded && hitItems.length > 0) {
      firstBloodPlayer = { id: hitItems[0].actorId, name: hitItems[0].label };
    }
    this.lastSubRoundOutcome = {
      zeroRound: !this.skippedByVote && items.length > 0 && newlyRevealedIndices.length === 0,
      everyoneHit: items.length >= 2 && hitItems.length === items.length && !allSameCollision,
      allSameCollision,
      firstBloodPlayer,
    };

    const totalRevealedCount = this.revealedIndices.size + newlyRevealedIndices.length;
    const isEmptyRound = !this.skippedByVote && newlyRevealedIndices.length === 0;
    const emptySubRounds = this.committedEmptySubRounds + (isEmptyRound ? 1 : 0);
    const endedByStrikes = false;
    const endedByMaxSubRounds = this.subRound >= this.settings.maxSubRounds;
    const allBoardRevealed = totalRevealedCount >= question.answers.length;
    const questionDone =
      allBoardRevealed || endedByMaxSubRounds || this.skippedByVote || this.questionEndedByHost;

    this.evaluationResult = {
      items,
      newlyRevealedIndices,
      newlyRevealedMeta,
      stepQuips,
      totalRevealedCount,
      targetRevealCount: question.answers.length,
      emptySubRounds,
      maxEmptySubRounds: 0,
      endedByStrikes,
      endedByMaxSubRounds,
      maxSubRounds: this.settings.maxSubRounds,
      skippedByVote: this.skippedByVote,
      skipRefunded: this.skipRefunded,
      isDoubleFinal: false,
      questionDone,
    };
  }

  // ==================== OFFICIAL "KRÁDEŽ" (STEAL) MODE ====================
  ensureStealActivePlayers() {
    if (!this.steal) return;
    for (const tid of ['team-blue', 'team-red']) {
      const capId = this.steal.captains[tid];
      const cap = capId ? this.players.get(capId) : null;
      if (!cap || !cap.connected || cap.teamId !== tid) {
        const replacement = this.pickTeamMemberAt(tid, this.steal.turnCursor[tid] || 0);
        this.steal.captains[tid] = replacement ? replacement.id : null;
      }
    }

    if (this.phase === PHASES.FACEOFF_ANSWER || this.phase === PHASES.STEAL_ATTEMPT) {
      const tid = this.steal.activeTeamId;
      if (tid) {
        const active = this.steal.activePlayerId
          ? this.players.get(this.steal.activePlayerId)
          : null;
        if (!active || !active.connected || active.teamId !== tid) {
          this.steal.activePlayerId = this.steal.captains[tid] || null;
        }
      }
    } else if (this.phase === PHASES.TEAM_PLAY) {
      const tid = this.steal.playingTeamId || this.steal.activeTeamId;
      if (tid) {
        const active = this.steal.activePlayerId
          ? this.players.get(this.steal.activePlayerId)
          : null;
        if (!active || !active.connected || active.teamId !== tid) {
          const replacement = this.pickTeamMemberAt(tid, this.steal.turnCursor[tid] || 0);
          this.steal.activePlayerId = replacement ? replacement.id : null;
        }
      }
    } else if (this.phase === PHASES.STEAL_TEAM_DECIDE) {
      const tid = this.steal.activeTeamId;
      if (tid) {
        const active = this.steal.activePlayerId
          ? this.players.get(this.steal.activePlayerId)
          : null;
        if (!active || !active.connected || active.teamId !== tid) {
          const replacement = this.pickTeamMemberAt(tid, this.steal.turnCursor[tid] || 0);
          this.steal.activePlayerId = replacement ? replacement.id : null;
        }
      }
    }
  }

  enterFaceoffBuzz() {
    this.phase = PHASES.FACEOFF_BUZZ;
    this.continueVotes.clear();
    this.skipVote = null;
    this.paused = false;
    this.pausedRemainingMs = 0;
    this.evaluatingSemantic = false;
    this.showingRemaining = false;

    const q = this.getCurrentQuestion();
    if (q && !this.settings.testMode) {
      this.playedQuestionIds.add(q.id);
      this.savePlayedHistory();
    }

    const blueCap = this.pickTeamMemberAt('team-blue', this.stealCaptainOffsets['team-blue']);
    const redCap = this.pickTeamMemberAt('team-red', this.stealCaptainOffsets['team-red']);
    this.stealCaptainOffsets['team-blue'] += 1;
    this.stealCaptainOffsets['team-red'] += 1;

    const buzzDelayMs =
      this.buzzDelayMsOverride !== null
        ? this.buzzDelayMsOverride
        : Math.round(3200 + this.rng() * 2800);
    const holdForSpeech = Boolean(this.hostTtsActive && this.buzzDelayMsOverride === null);
    const speechCapMs = 35000;
    const nowMs = Date.now();
    const initialReadyAt = holdForSpeech
      ? nowMs + speechCapMs + buzzDelayMs
      : nowMs + buzzDelayMs;

    this.steal = {
      roundBank: 0,
      strikes: 0,
      maxStrikes: 3,
      captains: {
        'team-blue': blueCap ? blueCap.id : null,
        'team-red': redCap ? redCap.id : null,
      },
      awaitingSpeech: holdForSpeech,
      buzzDelayMs,
      buzzReadyAt: initialReadyAt,
      pausedBuzzRemainingMs: 0,
      firstBuzzerTeamId: null,
      secondTeamId: null,
      activeTeamId: null,
      activePlayerId: null,
      faceoffStage: 'buzz',
      faceoffFirstHit: null,
      faceoffAttempt: 1,
      faceoffWinnerTeamId: null,
      playPassVotes: new Map(),
      decision: null,
      playingTeamId: null,
      stealingTeamId: null,
      turnCursor: { 'team-blue': 0, 'team-red': 0 },
      teamSubmissions: new Map(),
      teamProposals: [],
      teamVotes: new Map(),
      decideForPhase: null,
      roundWinnerTeamId: null,
      roundOutcome: null,
      roundAwardedPoints: 0,
      lastAction: null,
      lastActionSeq: 0,
      quipsSpokenThisRound: 0,
      preLastGuessSnapshot: null,
      pendingGuess: null,
    };

    this.timerDurationSec = 20;
    this.timerEndsAt = initialReadyAt + 20 * 1000;
    this.refreshQuip();
  }

  recordStealAction(action) {
    if (!this.steal) return;
    this.steal.lastActionSeq = (this.steal.lastActionSeq || 0) + 1;
    this.steal.lastAction = {
      seq: this.steal.lastActionSeq,
      ...action,
    };
  }

  buzzFaceoff(playerId, { now = Date.now() } = {}) {
    if (this.phase !== PHASES.FACEOFF_BUZZ || !this.steal) {
      return { ok: false, error: 'Teď se nebzučí.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    if (this.steal.awaitingSpeech) {
      return { ok: false, error: 'Počkej, až Tomi Paci dočte otázku!' };
    }
    this.ensureStealActivePlayers();
    const player = this.players.get(playerId);
    if (!player || !player.connected) {
      return { ok: false, error: 'Hráč není připojen.' };
    }
    if (this.steal.captains[player.teamId] !== player.id) {
      return { ok: false, error: 'Na bzučák může zmáčknout jen kapitán týmu pro toto kolo.' };
    }

    const buzzReadyAt = this.steal.buzzReadyAt || 0;
    const isFalseStart = Boolean(buzzReadyAt && now < buzzReadyAt);
    const reactionMs = isFalseStart ? 0 : buzzReadyAt ? Math.max(0, now - buzzReadyAt) : 0;

    const firstTeamId = isFalseStart ? this.getOtherTeamId(player.teamId) : player.teamId;
    const secondTeamId = this.getOtherTeamId(firstTeamId);
    const firstDef = this.getTeamDef(firstTeamId);
    const offenderDef = this.getTeamDef(player.teamId);
    const activeCaptainId = isFalseStart ? this.steal.captains[firstTeamId] : player.id;

    this.steal.buzzReadyAt = null;
    this.steal.pausedBuzzRemainingMs = 0;
    this.steal.firstBuzzerTeamId = firstTeamId;
    this.steal.secondTeamId = secondTeamId;
    this.steal.activeTeamId = firstTeamId;
    this.steal.activePlayerId = activeCaptainId;
    this.steal.faceoffStage = 'first_answer';
    this.steal.preLastGuessSnapshot = null;

    if (isFalseStart) {
      this.recordStealAction({
        type: 'false_start',
        teamId: firstTeamId,
        teamName: firstDef ? firstDef.name : firstTeamId,
        offenderTeamId: player.teamId,
        offenderName: player.name,
        playerId: activeCaptainId,
        playerName: activeCaptainId ? this.players.get(activeCaptainId)?.name || '' : '',
        text: `⚡ ULITÝ START! ${player.name} (${offenderDef ? offenderDef.name : ''}) zmáčkl před zelenou — začínají ${firstDef ? firstDef.name : firstTeamId}!`,
        canOverride: false,
      });
    } else {
      this.recordStealAction({
        type: 'buzz',
        teamId: firstTeamId,
        teamName: firstDef ? firstDef.name : firstTeamId,
        playerId: player.id,
        playerName: player.name,
        reactionMs,
        text:
          reactionMs > 0
            ? `🟢 ${player.name} (${firstDef ? firstDef.name : ''}) zabzučel za ${reactionMs} ms!`
            : `🔔 ${player.name} (${firstDef ? firstDef.name : ''}) byl nejrychlejší na bzučáku!`,
        canOverride: false,
      });
    }

    this.phase = PHASES.FACEOFF_ANSWER;
    const faceoffSec = this.getFaceoffAnswerSeconds();
    this.timerDurationSec = faceoffSec;
    this.timerEndsAt = Date.now() + faceoffSec * 1000;
    return isFalseStart
      ? { ok: true, falseStart: true, teamId: firstTeamId, offenderTeamId: player.teamId }
      : { ok: true, falseStart: false, reactionMs, teamId: firstTeamId, playerName: player.name };
  }

  forceFinishFaceoffBuzz() {
    if (this.phase !== PHASES.FACEOFF_BUZZ || !this.steal) return { ok: false };
    this.ensureStealActivePlayers();
    const firstTeamId = this.rng() < 0.5 ? 'team-blue' : 'team-red';
    const secondTeamId = this.getOtherTeamId(firstTeamId);
    const captainId = this.steal.captains[firstTeamId];
    const captain = captainId ? this.players.get(captainId) : null;
    const firstDef = this.getTeamDef(firstTeamId);

    this.steal.firstBuzzerTeamId = firstTeamId;
    this.steal.secondTeamId = secondTeamId;
    this.steal.activeTeamId = firstTeamId;
    this.steal.activePlayerId = captainId;
    this.steal.faceoffStage = 'first_answer';
    this.steal.preLastGuessSnapshot = null;

    this.recordStealAction({
      type: 'buzz',
      teamId: firstTeamId,
      teamName: firstDef ? firstDef.name : firstTeamId,
      playerId: captainId,
      playerName: captain ? captain.name : '',
      text: `Nikdo nezabzučel — začíná náhodně ${firstDef ? firstDef.name : firstTeamId}!`,
      canOverride: false,
    });

    this.phase = PHASES.FACEOFF_ANSWER;
    const faceoffSec = this.getFaceoffAnswerSeconds();
    this.timerDurationSec = faceoffSec;
    this.timerEndsAt = Date.now() + faceoffSec * 1000;
    return { ok: true, teamId: firstTeamId };
  }

  captureStealPreGuessSnapshot() {
    const s = this.steal;
    const revealedByCopy = new Map();
    for (const [k, v] of this.revealedBy.entries()) {
      revealedByCopy.set(k, {
        ...v,
        labels: Array.isArray(v.labels) ? v.labels.slice() : [],
        actors: Array.isArray(v.actors) ? v.actors.map((a) => ({ ...a })) : [],
      });
    }
    return {
      phase: this.phase,
      revealedIndices: new Set(this.revealedIndices),
      revealedBy: revealedByCopy,
      triedMisses: this.triedMisses.map((m) => ({ ...m })),
      showingRemaining: this.showingRemaining,
      scoreHistoryLength: this.scoreHistory.length,
      actors: this.captureActorsSnapshot(),
      lastCompletedQuestion: this.lastCompletedQuestion,
      lastCompletedRatings: new Map(this.lastCompletedRatings),
      steal: {
        roundBank: s.roundBank,
        strikes: s.strikes,
        maxStrikes: s.maxStrikes,
        captains: { ...s.captains },
        firstBuzzerTeamId: s.firstBuzzerTeamId,
        secondTeamId: s.secondTeamId,
        activeTeamId: s.activeTeamId,
        activePlayerId: s.activePlayerId,
        faceoffStage: s.faceoffStage,
        faceoffFirstHit: s.faceoffFirstHit ? { ...s.faceoffFirstHit } : null,
        faceoffAttempt: s.faceoffAttempt,
        faceoffWinnerTeamId: s.faceoffWinnerTeamId,
        playPassVotes: new Map(s.playPassVotes),
        decision: s.decision,
        playingTeamId: s.playingTeamId,
        stealingTeamId: s.stealingTeamId,
        turnCursor: { ...s.turnCursor },
        teamSubmissions: new Map(s.teamSubmissions || []),
        teamProposals: Array.isArray(s.teamProposals)
          ? s.teamProposals.map((p) => ({
              ...p,
              proposers: Array.isArray(p.proposers) ? p.proposers.slice() : [],
              proposerIds: Array.isArray(p.proposerIds) ? p.proposerIds.slice() : [],
            }))
          : [],
        teamVotes: new Map(s.teamVotes || []),
        decideForPhase: s.decideForPhase || null,
        roundWinnerTeamId: s.roundWinnerTeamId,
        roundOutcome: s.roundOutcome,
        roundAwardedPoints: s.roundAwardedPoints,
        lastAction: s.lastAction ? { ...s.lastAction } : null,
        lastActionSeq: s.lastActionSeq,
        quipsSpokenThisRound: s.quipsSpokenThisRound || 0,
        pendingGuess: s.pendingGuess ? { ...s.pendingGuess } : null,
      },
    };
  }

  clearStealTeamTurnState() {
    if (!this.steal) return;
    this.steal.teamSubmissions = new Map();
    this.steal.teamProposals = [];
    this.steal.teamVotes = new Map();
    this.steal.decideForPhase = null;
  }

  isStealTeamMultiSubmitPhase() {
    return (
      this.settings.mode === 'steal' &&
      (this.settings.stealAnswerMode === 'vote' ||
        this.settings.stealAnswerMode === 'captain_pick') &&
      (this.phase === PHASES.TEAM_PLAY || this.phase === PHASES.STEAL_ATTEMPT)
    );
  }

  submitStealTeamProposal(playerId, rawText) {
    if (!this.isStealTeamMultiSubmitPhase() || !this.steal) {
      return { ok: false, error: 'Teď nelze posílat týmový návrh.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    if (this.steal.awaitingSpeech) {
      return { ok: false, error: 'Počkej, až Tomi Paci dočte otázku!' };
    }
    this.ensureStealActivePlayers();
    const player = this.players.get(playerId);
    if (!player || !player.connected) {
      return { ok: false, error: 'Hráč nenalezen.' };
    }
    if (player.teamId !== this.steal.activeTeamId) {
      return { ok: false, error: 'Teď odpovídá soupeřův tým.' };
    }
    const clean =
      typeof rawText === 'string' ? rawText.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (!clean) return { ok: false, error: 'Napiš nějakou odpověď.' };
    if (!normalizeText(clean)) {
      return { ok: false, error: 'Napiš odpověď slovy (ne jen emoji nebo znaky).' };
    }
    if (!this.steal.teamSubmissions) this.steal.teamSubmissions = new Map();
    this.steal.teamSubmissions.set(playerId, clean);
    const members = this.getConnectedTeamMembers(this.steal.activeTeamId);
    const allSubmitted =
      members.length > 0 && members.every((m) => this.steal.teamSubmissions.has(m.id));
    return { ok: true, allSubmitted };
  }

  finishStealTeamSubmissions() {
    if (!this.isStealTeamMultiSubmitPhase() || !this.steal) {
      return { ok: false, error: 'Nejsme ve fázi sběru odpovědí týmu.' };
    }
    const members = this.getConnectedTeamMembers(this.steal.activeTeamId);
    const subs = this.steal.teamSubmissions || new Map();
    const grouped = new Map();
    for (const m of members) {
      const sub = subs.get(m.id);
      if (!sub) continue;
      const key = canonicalizeProposal(sub) || sub.toLowerCase();
      if (!grouped.has(key)) {
        grouped.set(key, { key, text: sub, count: 0, proposers: [], proposerIds: [] });
      }
      const entry = grouped.get(key);
      entry.count += 1;
      entry.proposers.push(m.name);
      entry.proposerIds.push(m.id);
    }
    const proposals = Array.from(grouped.values()).sort((a, b) => b.count - a.count);

    if (proposals.length === 0) {
      this.clearStealTeamTurnState();
      const res = this.prepareStealGuess(null, '', { isTimeout: true });
      return { ok: res.ok, action: 'evaluate', error: res.error };
    }
    if (proposals.length === 1) {
      const picked = proposals[0];
      this.clearStealTeamTurnState();
      const res = this.prepareStealGuess(null, picked.text, {
        forceTeamSubmit: true,
        submitterLabel: picked.proposers.join(', '),
      });
      return { ok: res.ok, action: 'evaluate', error: res.error };
    }

    this.steal.decideForPhase = this.phase;
    this.steal.teamProposals = proposals;
    this.steal.teamVotes = new Map();
    this.phase = PHASES.STEAL_TEAM_DECIDE;
    this.timerDurationSec = this.settings.votingSeconds;
    this.timerEndsAt = Date.now() + this.settings.votingSeconds * 1000;
    return { ok: true, action: 'decide', phase: PHASES.STEAL_TEAM_DECIDE };
  }

  submitStealTeamDecision(playerId, optionIndex) {
    if (this.phase !== PHASES.STEAL_TEAM_DECIDE || !this.steal) {
      return { ok: false, error: 'Teď se nevybírá týmová odpověď.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    if (this.steal.awaitingSpeech) {
      return { ok: false, error: 'Počkej, až Tomi Paci dočte otázku!' };
    }
    this.ensureStealActivePlayers();
    const player = this.players.get(playerId);
    if (!player || !player.connected) {
      return { ok: false, error: 'Hráč nenalezen.' };
    }
    if (player.teamId !== this.steal.activeTeamId) {
      return { ok: false, error: 'Rozhoduje jen tým na tahu.' };
    }
    const proposals = this.steal.teamProposals || [];
    const idx = Number(optionIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= proposals.length) {
      return { ok: false, error: 'Neplatná volba.' };
    }

    if (this.settings.stealAnswerMode === 'captain_pick') {
      if (player.id !== this.steal.activePlayerId) {
        return { ok: false, error: 'Finální odpověď vybírá určený hráč na tahu.' };
      }
      const fin = this.finalizeStealTeamDecision(idx);
      return { ...fin, resolved: true };
    }

    if (!this.steal.teamVotes) this.steal.teamVotes = new Map();
    this.steal.teamVotes.set(playerId, idx);
    const members = this.getConnectedTeamMembers(this.steal.activeTeamId);
    const allVoted = members.length > 0 && members.every((m) => this.steal.teamVotes.has(m.id));
    if (allVoted) {
      const fin = this.finalizeStealTeamDecision();
      return { ...fin, resolved: true };
    }
    return { ok: true, resolved: false };
  }

  finalizeStealTeamDecision(forcedOptionIndex = null) {
    if (this.phase !== PHASES.STEAL_TEAM_DECIDE || !this.steal) {
      return { ok: false, error: 'Teď se nevybírá týmová odpověď.' };
    }
    const proposals = this.steal.teamProposals || [];
    if (proposals.length === 0) {
      this.phase = this.steal.decideForPhase || PHASES.TEAM_PLAY;
      this.clearStealTeamTurnState();
      const res = this.prepareStealGuess(null, '', { isTimeout: true });
      return { ok: res.ok, action: 'evaluate', error: res.error };
    }

    let pickedIdx = 0;
    if (Number.isInteger(forcedOptionIndex) && forcedOptionIndex >= 0 && forcedOptionIndex < proposals.length) {
      pickedIdx = forcedOptionIndex;
    } else if (this.settings.stealAnswerMode === 'captain_pick') {
      const ownIdx = proposals.findIndex(
        (p) => Array.isArray(p.proposerIds) && p.proposerIds.includes(this.steal.activePlayerId)
      );
      pickedIdx = ownIdx >= 0 ? ownIdx : 0;
    } else {
      const tally = new Array(proposals.length).fill(0);
      for (const v of (this.steal.teamVotes || new Map()).values()) {
        if (v >= 0 && v < tally.length) tally[v] += 1;
      }
      const totalVotes = tally.reduce((a, b) => a + b, 0);
      const weights = totalVotes > 0 ? tally : proposals.map((p) => Math.max(1, p.count));
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      const roll = this.rng() * totalWeight;
      let acc = 0;
      pickedIdx = weights.findIndex((w) => w > 0);
      if (pickedIdx < 0) pickedIdx = 0;
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] <= 0) continue;
        acc += weights[i];
        if (roll < acc) {
          pickedIdx = i;
          break;
        }
      }
    }

    const chosen = proposals[pickedIdx] || proposals[0];
    this.phase = this.steal.decideForPhase || PHASES.TEAM_PLAY;
    this.clearStealTeamTurnState();
    const res = this.prepareStealGuess(null, chosen.text, {
      forceTeamSubmit: true,
      submitterLabel: chosen.proposers.join(', '),
    });
    return { ok: res.ok, action: 'evaluate', chosenText: chosen.text, error: res.error };
  }

  prepareStealGuess(
    playerId,
    rawText,
    { isTimeout = false, forceTeamSubmit = false, submitterLabel = '' } = {}
  ) {
    if (!STEAL_ANSWER_PHASES.has(this.phase) || !this.steal) {
      return { ok: false, error: 'Teď nelze odeslat odpověď.' };
    }
    if (!isTimeout && !forceTeamSubmit && this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    const question = this.getCurrentQuestion();
    if (!question) {
      return { ok: false, error: 'Žádná aktivní otázka.' };
    }
    this.ensureStealActivePlayers();

    const activePlayer = this.steal.activePlayerId
      ? this.players.get(this.steal.activePlayerId)
      : null;

    if (!isTimeout && !forceTeamSubmit) {
      if (!activePlayer || playerId !== activePlayer.id) {
        return { ok: false, error: 'Teď není tvůj tah.' };
      }
    }

    const clean = isTimeout
      ? ''
      : typeof rawText === 'string'
        ? rawText.replace(/\s+/g, ' ').trim().slice(0, 60)
        : '';

    if (!isTimeout) {
      if (!clean) return { ok: false, error: 'Napiš nějakou odpověď.' };
      if (!normalizeText(clean)) {
        return { ok: false, error: 'Napiš odpověď slovy (ne jen emoji nebo znaky).' };
      }
    }

    const detailed = clean
      ? matchAnswerDetailed(clean, question.answers, { questionText: question.question })
      : { match: null, suggestions: [], confidence: 'none', needsVerification: false };

    const teamId = forceTeamSubmit
      ? this.steal.activeTeamId
      : activePlayer
        ? activePlayer.teamId
        : this.steal.activeTeamId;
    const label = forceTeamSubmit
      ? submitterLabel || this.getTeamDef(teamId)?.name || teamId || ''
      : activePlayer
        ? activePlayer.name
        : this.getTeamDef(teamId)?.name || teamId || '';

    const pendingGuess = {
      actorId: forceTeamSubmit ? teamId || 'team' : activePlayer ? activePlayer.id : teamId || 'timeout',
      playerId: forceTeamSubmit ? null : activePlayer ? activePlayer.id : null,
      teamId,
      label,
      rawText: clean,
      autoMatch: detailed.match,
      autoSuggestions: detailed.suggestions,
      autoConfidence: detailed.confidence || 'none',
      needsVerification: Boolean(clean && detailed.needsVerification),
      phase: this.phase,
      isTimeout: Boolean(isTimeout),
    };

    this.steal.pendingGuess = pendingGuess;
    return {
      ok: true,
      needsVerification: pendingGuess.needsVerification,
      pendingGuess,
    };
  }

  resolveStealGuess({ forcedAnswerIndex = undefined, semanticUpdate = null } = {}) {
    if (!this.steal || !this.steal.pendingGuess) {
      return { ok: false, error: 'Chybí čekající odpověď.' };
    }
    const question = this.getCurrentQuestion();
    if (!question) {
      this.steal.pendingGuess = null;
      return { ok: false, error: 'Žádná aktivní otázka.' };
    }

    const pg = this.steal.pendingGuess;
    const isOverride = Number.isInteger(forcedAnswerIndex);

    if (!isOverride) {
      this.steal.preLastGuessSnapshot = this.captureStealPreGuessSnapshot();
    }

    let matchedIndex = null;
    if (isOverride) {
      matchedIndex = forcedAnswerIndex;
    } else if (semanticUpdate) {
      matchedIndex = semanticUpdate.match ? semanticUpdate.match.answerIndex : null;
    } else {
      matchedIndex = pg.autoMatch ? pg.autoMatch.answerIndex : null;
    }

    const isAlreadyRevealed = matchedIndex !== null && this.revealedIndices.has(matchedIndex);
    const isValidHit =
      matchedIndex !== null &&
      matchedIndex >= 0 &&
      matchedIndex < question.answers.length &&
      !isAlreadyRevealed;

    const teamDef = this.getTeamDef(pg.teamId);
    const teamState = this.teamState.get(pg.teamId);
    const teamName = teamDef ? teamDef.name : pg.teamId;
    const teamColor = teamDef ? teamDef.color : '#22d3ee';
    const hasUnrevealedLeft = this.revealedIndices.size < question.answers.length;

    const recordMissIfNeeded = () => {
      if (!isAlreadyRevealed && pg.rawText) {
        const key = canonicalizeProposal(pg.rawText) || normalizeText(pg.rawText);
        if (key && !this.triedMisses.some((m) => m.key === key)) {
          this.triedMisses.push({ text: pg.rawText, key });
        }
      }
    };

    const revealTile = (idx) => {
      const ans = question.answers[idx];
      const roundMult = this.getCurrentRoundMultiplier();
      const awardedPts = ans.points * roundMult;
      this.revealedIndices.add(idx);
      this.revealedBy.set(idx, {
        labels: [pg.label],
        actors: [{ label: pg.label, color: teamColor }],
        pointsEach: awardedPts,
        collision: false,
        collisionCount: 1,
        collisionPercent: 100,
        subRound: 1,
      });
      this.steal.roundBank += awardedPts;
      if (teamState) teamState.stats.hits += 1;
      return ans;
    };

    const overrideEligible = Boolean(
      !isOverride && pg.rawText && !isAlreadyRevealed && hasUnrevealedLeft
    );
    const aiReason = !isOverride && semanticUpdate ? semanticUpdate.aiReason || '' : '';
    const aiModel = !isOverride && semanticUpdate ? semanticUpdate.aiModel || '' : '';
    const resolvedByGemini = Boolean(!isOverride && semanticUpdate?.resolvedByGemini);
    const missReason =
      !isOverride && semanticUpdate && !semanticUpdate.match ? semanticUpdate.missReason || '' : '';

    // Attach Tomi Paci commentary for hit / miss / steal according to quipFrequency
    const qFreq = this.settings.quipFrequency || 'normal';
    const stealCap = qFreq === 'off' ? 0 : qFreq === 'low' ? 1 : qFreq === 'always' ? 99 : 2;
    const stealHitChance =
      qFreq === 'off'
        ? 0
        : qFreq === 'low'
          ? pg.phase === PHASES.STEAL_ATTEMPT
            ? 0.25
            : 0.1
          : qFreq === 'always'
            ? 1.0
            : pg.phase === PHASES.STEAL_ATTEMPT
              ? 0.5
              : 0.22;
    const stealMissChance =
      qFreq === 'off' ? 0 : qFreq === 'low' ? 0.12 : qFreq === 'always' ? 1.0 : 0.25;
    let popupQuip = null;
    if ((this.steal.quipsSpokenThisRound || 0) < stealCap) {
      if (isValidHit && question.answers[matchedIndex]) {
        const ans = question.answers[matchedIndex];
        if (this.rng() < stealHitChance) {
          const qRes = getAnswerPopupQuip({
            answerText: ans.text,
            rank: matchedIndex + 1,
            points: ans.points,
            totalAnswers: question.answers.length,
            collision: false,
            streakBonus: 0,
            familyOnly: Boolean(this.settings.familyOnly),
            usedQuips: this.usedQuips,
            force: qFreq === 'always',
            rng: this.rng,
          });
          if (qRes) {
            popupQuip = {
              text: qRes.text,
              speechParts: qRes.speechParts || [qRes.text],
              mood: qRes.mood || 'hit',
            };
          }
        }
      } else if (
        !isValidHit &&
        pg.rawText &&
        !this.settings.familyOnly &&
        this.rng() < stealMissChance
      ) {
        const roast = getOffBoardQuip({
          questionId: question.id,
          guessText: pg.rawText,
          familyOnly: false,
          history: this.usedQuips,
          rng: this.rng,
        });
        if (roast) {
          popupQuip = {
            text: roast.text,
            speechParts: roast.speechParts || [roast.text],
            mood: roast.mood || 'strike',
          };
        }
      }
      if (popupQuip) {
        this.steal.quipsSpokenThisRound = (this.steal.quipsSpokenThisRound || 0) + 1;
      }
    }
    const origRecordStealAction = this.recordStealAction.bind(this);
    const recordActionWithMeta = (action) => {
      const enriched = {
        ...action,
        ...(aiReason ? { aiReason, aiModel } : {}),
        ...(resolvedByGemini ? { resolvedByGemini: true } : {}),
        ...(popupQuip ? { popupQuip } : {}),
      };
      origRecordStealAction(enriched);
      if (popupQuip) this.currentQuip = popupQuip;
    };
    this.recordStealAction = recordActionWithMeta;
    try {

    if (pg.phase === PHASES.FACEOFF_ANSWER) {
      if (isValidHit) {
        const ans = revealTile(matchedIndex);
        const allRevealed = this.revealedIndices.size >= question.answers.length;
        const stage = this.steal.faceoffStage;

        if (stage === 'first_answer') {
          if (matchedIndex === 0 || allRevealed) {
            this.steal.faceoffWinnerTeamId = this.steal.firstBuzzerTeamId;
            this.recordStealAction({
              type: 'hit',
              teamId: pg.teamId,
              teamName,
              playerName: pg.label,
              rawText: pg.rawText,
              matchedIndex,
              matchedText: ans.text,
              points: ans.points,
              overridden: isOverride,
              text: `${pg.label} (${teamName}) trefil(a) #${matchedIndex + 1} „${ans.text}“ (+${ans.points} b.) — ${teamName} vyhrávají rozstřel!`,
              canOverride: false,
            });
            if (allRevealed) {
              this.finishStealRound(this.steal.firstBuzzerTeamId, 'faceoff_cleared');
            } else {
              this.enterPlayOrPass();
            }
          } else {
            this.steal.faceoffFirstHit = {
              teamId: this.steal.firstBuzzerTeamId,
              answerIndex: matchedIndex,
              rank: matchedIndex + 1,
              points: ans.points,
              text: ans.text,
            };
            this.steal.faceoffStage = 'second_rebuttal';
            this.steal.activeTeamId = this.steal.secondTeamId;
            this.ensureStealActivePlayers();
            this.steal.activePlayerId = this.steal.captains[this.steal.secondTeamId];
            const faceoffSec = this.getFaceoffAnswerSeconds();
            this.timerDurationSec = faceoffSec;
            this.timerEndsAt = Date.now() + faceoffSec * 1000;
            this.recordStealAction({
              type: 'hit',
              teamId: pg.teamId,
              teamName,
              playerName: pg.label,
              rawText: pg.rawText,
              matchedIndex,
              matchedText: ans.text,
              points: ans.points,
              overridden: isOverride,
              text: `${pg.label} (${teamName}) trefil(a) #${matchedIndex + 1} „${ans.text}“ (${ans.points} b.). Soupeř musí trefit lépe bodovanou odpověď!`,
              canOverride: false,
            });
          }
        } else if (stage === 'second_rebuttal') {
          const beat =
            this.steal.faceoffFirstHit && matchedIndex < this.steal.faceoffFirstHit.answerIndex;
          const winnerId = beat ? this.steal.secondTeamId : this.steal.firstBuzzerTeamId;
          const winnerDef = this.getTeamDef(winnerId);
          this.steal.faceoffWinnerTeamId = winnerId;
          this.recordStealAction({
            type: 'hit',
            teamId: pg.teamId,
            teamName,
            playerName: pg.label,
            rawText: pg.rawText,
            matchedIndex,
            matchedText: ans.text,
            points: ans.points,
            overridden: isOverride,
            text: beat
              ? `${pg.label} (${teamName}) překonal(a) soupeře s #${matchedIndex + 1} „${ans.text}“ (+${ans.points} b.) — ${winnerDef?.name} vyhrávají rozstřel!`
              : `${pg.label} (${teamName}) trefil(a) jen #${matchedIndex + 1} „${ans.text}“ (+${ans.points} b.) — rozstřel vyhrávají ${winnerDef?.name}!`,
            canOverride: false,
          });
          if (allRevealed) {
            this.finishStealRound(winnerId, 'faceoff_cleared');
          } else {
            this.enterPlayOrPass();
          }
        } else {
          // second_after_miss or sudden_death
          this.steal.faceoffWinnerTeamId = pg.teamId;
          this.recordStealAction({
            type: 'hit',
            teamId: pg.teamId,
            teamName,
            playerName: pg.label,
            rawText: pg.rawText,
            matchedIndex,
            matchedText: ans.text,
            points: ans.points,
            overridden: isOverride,
            text: `${pg.label} (${teamName}) trefil(a) #${matchedIndex + 1} „${ans.text}“ (+${ans.points} b.) — ${teamName} vyhrávají rozstřel!`,
            canOverride: false,
          });
          if (allRevealed) {
            this.finishStealRound(pg.teamId, 'faceoff_cleared');
          } else {
            this.enterPlayOrPass();
          }
        }
      } else {
        recordMissIfNeeded();
        if (teamState) teamState.stats.misses += 1;
        const stage = this.steal.faceoffStage;
        const reasonText = pg.isTimeout
          ? 'vypršel čas'
          : isAlreadyRevealed
            ? 'už bylo odhaleno'
            : missReason || 'mimo tabuli';
        const shortReason = pg.isTimeout
          ? 'vypršel čas'
          : isAlreadyRevealed
            ? 'už bylo odhaleno'
            : aiReason
              ? 'mimo tabuli'
              : missReason || 'mimo tabuli';

        if (stage === 'first_answer') {
          this.steal.faceoffStage = 'second_after_miss';
          this.steal.activeTeamId = this.steal.secondTeamId;
          this.ensureStealActivePlayers();
          this.steal.activePlayerId = this.steal.captains[this.steal.secondTeamId];
          const faceoffSec = this.getFaceoffAnswerSeconds();
          this.timerDurationSec = faceoffSec;
          this.timerEndsAt = Date.now() + faceoffSec * 1000;
          this.recordStealAction({
            type: pg.isTimeout ? 'timeout' : 'miss',
            teamId: pg.teamId,
            teamName,
            playerName: pg.label,
            rawText: pg.rawText,
            missReason: reasonText,
            text: pg.isTimeout
              ? `${pg.label} (${teamName}) nestihl(a) odpovědět. Šanci má soupeř — stačí jakákoliv trefa!`
              : `${pg.label} (${teamName}): „${pg.rawText}“ — ${shortReason}. Šanci má soupeř!`,
            canOverride: overrideEligible,
          });
        } else if (stage === 'second_rebuttal') {
          const winnerId = this.steal.firstBuzzerTeamId;
          const winnerDef = this.getTeamDef(winnerId);
          this.steal.faceoffWinnerTeamId = winnerId;
          this.recordStealAction({
            type: pg.isTimeout ? 'timeout' : 'miss',
            teamId: pg.teamId,
            teamName,
            playerName: pg.label,
            rawText: pg.rawText,
            missReason: reasonText,
            text: pg.isTimeout
              ? `${pg.label} (${teamName}) nestihl(a) odpovědět — rozstřel vyhrávají ${winnerDef?.name}!`
              : `${pg.label} (${teamName}): „${pg.rawText}“ — ${shortReason}. Rozstřel vyhrávají ${winnerDef?.name}!`,
            canOverride: overrideEligible,
          });
          this.enterPlayOrPass();
        } else {
          // second_after_miss or sudden_death -> alternate in original buzzer order
          const nextTeamId =
            pg.teamId === this.steal.firstBuzzerTeamId
              ? this.steal.secondTeamId
              : this.steal.firstBuzzerTeamId;
          const nextDef = this.getTeamDef(nextTeamId);
          this.steal.faceoffStage = 'sudden_death';
          this.steal.faceoffAttempt += 1;
          this.steal.activeTeamId = nextTeamId;
          this.ensureStealActivePlayers();
          this.steal.activePlayerId = this.steal.captains[nextTeamId];
          const faceoffSec = this.getFaceoffAnswerSeconds();
          this.timerDurationSec = faceoffSec;
          this.timerEndsAt = Date.now() + faceoffSec * 1000;
          this.recordStealAction({
            type: pg.isTimeout ? 'timeout' : 'miss',
            teamId: pg.teamId,
            teamName,
            playerName: pg.label,
            rawText: pg.rawText,
            missReason: reasonText,
            text: pg.isTimeout
              ? `${pg.label} (${teamName}) nestihl(a) — náhlá smrt pokračuje (${nextDef?.name})!`
              : `${pg.label} (${teamName}): „${pg.rawText}“ — ${shortReason}. Náhlá smrt: hrají ${nextDef?.name}!`,
            canOverride: overrideEligible,
          });
        }
      }
    } else if (pg.phase === PHASES.TEAM_PLAY) {
      if (isValidHit) {
        const ans = revealTile(matchedIndex);
        this.recordStealAction({
          type: 'hit',
          teamId: pg.teamId,
          teamName,
          playerName: pg.label,
          rawText: pg.rawText,
          matchedIndex,
          matchedText: ans.text,
          points: ans.points,
          overridden: isOverride,
          text: `${pg.label} (${teamName}) trefil(a) #${matchedIndex + 1} „${ans.text}“ (+${ans.points} b. do banku)!`,
          canOverride: false,
        });
        if (this.revealedIndices.size >= question.answers.length) {
          this.finishStealRound(this.steal.playingTeamId, 'board_cleared');
        } else {
          this.steal.turnCursor[this.steal.playingTeamId] += 1;
          const nextMember = this.pickTeamMemberAt(
            this.steal.playingTeamId,
            this.steal.turnCursor[this.steal.playingTeamId]
          );
          this.steal.activePlayerId = nextMember ? nextMember.id : null;
          this.clearStealTeamTurnState();
          this.timerDurationSec = this.settings.answerSeconds;
          this.timerEndsAt = Date.now() + this.settings.answerSeconds * 1000;
        }
      } else {
        this.steal.strikes += 1;
        recordMissIfNeeded();
        if (teamState) teamState.stats.misses += 1;
        const reasonText = pg.isTimeout
          ? 'vypršel čas'
          : isAlreadyRevealed
            ? 'už bylo odhaleno'
            : missReason || 'mimo tabuli';
        const shortReason = pg.isTimeout
          ? 'vypršel čas'
          : isAlreadyRevealed
            ? 'už bylo odhaleno'
            : aiReason
              ? 'mimo tabuli'
              : missReason || 'mimo tabuli';

        if (this.steal.strikes >= this.steal.maxStrikes) {
          const stealDef = this.getTeamDef(this.steal.stealingTeamId);
          this.recordStealAction({
            type: 'strike',
            strikes: this.steal.strikes,
            teamId: pg.teamId,
            teamName,
            playerName: pg.label,
            rawText: pg.rawText,
            missReason: reasonText,
            text: `❌❌❌ TŘETÍ KŘÍŽEK (${pg.label}: ${pg.rawText ? `„${pg.rawText}“` : 'čas'})! Šanci na KRÁDEŽ mají ${stealDef?.name}!`,
            canOverride: overrideEligible,
          });
          this.enterStealAttempt();
        } else {
          this.recordStealAction({
            type: 'strike',
            strikes: this.steal.strikes,
            teamId: pg.teamId,
            teamName,
            playerName: pg.label,
            rawText: pg.rawText,
            missReason: reasonText,
            text: `${'❌'.repeat(this.steal.strikes)} Křížek ${this.steal.strikes}/${this.steal.maxStrikes} (${pg.label}: ${pg.rawText ? `„${pg.rawText}“` : 'čas'} — ${shortReason})`,
            canOverride: overrideEligible,
          });
          this.steal.turnCursor[this.steal.playingTeamId] += 1;
          const nextMember = this.pickTeamMemberAt(
            this.steal.playingTeamId,
            this.steal.turnCursor[this.steal.playingTeamId]
          );
          this.steal.activePlayerId = nextMember ? nextMember.id : null;
          this.clearStealTeamTurnState();
          this.timerDurationSec = this.settings.answerSeconds;
          this.timerEndsAt = Date.now() + this.settings.answerSeconds * 1000;
        }
      }
    } else if (pg.phase === PHASES.STEAL_ATTEMPT) {
      if (isValidHit) {
        const ans = revealTile(matchedIndex);
        this.recordStealAction({
          type: 'steal_hit',
          teamId: pg.teamId,
          teamName,
          playerName: pg.label,
          rawText: pg.rawText,
          matchedIndex,
          matchedText: ans.text,
          points: ans.points,
          overridden: isOverride,
          text: `🚨 KRÁDEŽ ÚSPĚŠNÁ! ${pg.label} (${teamName}) trefil(a) #${matchedIndex + 1} „${ans.text}“ (+${ans.points} b.) a krade celý bank ${this.steal.roundBank} b.!`,
          canOverride: false,
        });
        this.finishStealRound(this.steal.stealingTeamId, 'steal_success');
      } else {
        recordMissIfNeeded();
        if (teamState) teamState.stats.misses += 1;
        const playDef = this.getTeamDef(this.steal.playingTeamId);
        const reasonText = pg.isTimeout
          ? 'vypršel čas'
          : isAlreadyRevealed
            ? 'už bylo odhaleno'
            : missReason || 'mimo tabuli';
        const shortReason = pg.isTimeout
          ? 'vypršel čas'
          : isAlreadyRevealed
            ? 'už bylo odhaleno'
            : aiReason
              ? 'mimo tabuli'
              : missReason || 'mimo tabuli';
        this.recordStealAction({
          type: 'steal_miss',
          teamId: pg.teamId,
          teamName,
          playerName: pg.label,
          rawText: pg.rawText,
          missReason: reasonText,
          text: `🛡️ KRÁDEŽ NEVYŠLA (${pg.label}: ${pg.rawText ? `„${pg.rawText}“` : 'čas'} — ${shortReason}). ${playDef?.name} si nechávají bank ${this.steal.roundBank} b.!`,
          canOverride: overrideEligible,
        });
        this.finishStealRound(this.steal.playingTeamId, 'steal_failed');
      }
    }
    } finally {
      this.recordStealAction = origRecordStealAction;
    }

    this.steal.pendingGuess = null;
    return { ok: true, phase: this.phase, lastAction: this.steal.lastAction };
  }

  overrideLastStealAction(answerIndex) {
    if (
      this.settings.mode !== 'steal' ||
      !this.steal ||
      !this.steal.preLastGuessSnapshot ||
      !this.steal.lastAction?.canOverride
    ) {
      return { ok: false, error: 'Poslední tah nelze přepsat.' };
    }
    const question = this.getCurrentQuestion();
    const idx = Number(answerIndex);
    if (!question || !Number.isInteger(idx) || idx < 0 || idx >= question.answers.length) {
      return { ok: false, error: 'Neplatná odpověď.' };
    }
    const snap = this.steal.preLastGuessSnapshot;
    if (snap.revealedIndices.has(idx)) {
      return { ok: false, error: 'Tato odpověď už byla odhalena dříve.' };
    }

    this.phase = snap.phase;
    this.revealedIndices = new Set(snap.revealedIndices);
    this.revealedBy = new Map();
    for (const [k, v] of snap.revealedBy.entries()) {
      this.revealedBy.set(k, {
        ...v,
        labels: Array.isArray(v.labels) ? v.labels.slice() : [],
        actors: Array.isArray(v.actors) ? v.actors.map((a) => ({ ...a })) : [],
      });
    }
    this.triedMisses = snap.triedMisses.map((m) => ({ ...m }));
    this.showingRemaining = snap.showingRemaining;
    this.scoreHistory = this.scoreHistory.slice(0, snap.scoreHistoryLength);
    this.restoreActorsSnapshot(snap.actors);
    this.lastCompletedQuestion = snap.lastCompletedQuestion;
    this.lastCompletedRatings = new Map(snap.lastCompletedRatings);
    this.continueVotes.clear();

    this.steal = {
      ...snap.steal,
      captains: { ...snap.steal.captains },
      faceoffFirstHit: snap.steal.faceoffFirstHit ? { ...snap.steal.faceoffFirstHit } : null,
      playPassVotes: new Map(snap.steal.playPassVotes),
      turnCursor: { ...snap.steal.turnCursor },
      teamSubmissions: new Map(snap.steal.teamSubmissions || []),
      teamProposals: Array.isArray(snap.steal.teamProposals)
        ? snap.steal.teamProposals.map((p) => ({
            ...p,
            proposers: Array.isArray(p.proposers) ? p.proposers.slice() : [],
            proposerIds: Array.isArray(p.proposerIds) ? p.proposerIds.slice() : [],
          }))
        : [],
      teamVotes: new Map(snap.steal.teamVotes || []),
      decideForPhase: snap.steal.decideForPhase || null,
      lastAction: snap.steal.lastAction ? { ...snap.steal.lastAction } : null,
      pendingGuess: snap.steal.pendingGuess ? { ...snap.steal.pendingGuess } : null,
      preLastGuessSnapshot: null,
    };

    return this.resolveStealGuess({ forcedAnswerIndex: idx });
  }

  enterPlayOrPass() {
    this.phase = PHASES.PLAY_OR_PASS;
    this.steal.activeTeamId = this.steal.faceoffWinnerTeamId;
    this.steal.activePlayerId = null;
    this.steal.playPassVotes = new Map();
    this.timerDurationSec = 15;
    this.timerEndsAt = Date.now() + 15 * 1000;
  }

  submitPlayOrPass(playerId, choice) {
    if (this.phase !== PHASES.PLAY_OR_PASS || !this.steal) {
      return { ok: false, error: 'Teď se nerozhoduje o hraní/přenechání.' };
    }
    if (this.paused) {
      return { ok: false, error: 'Hra je pozastavená hostem.' };
    }
    if (choice !== 'play' && choice !== 'pass') {
      return { ok: false, error: 'Neplatná volba.' };
    }
    const player = this.players.get(playerId);
    if (!player || !player.connected) {
      return { ok: false, error: 'Hráč nenalezen.' };
    }
    if (player.teamId !== this.steal.faceoffWinnerTeamId) {
      return { ok: false, error: 'Rozhoduje jen tým, který vyhrál rozstřel.' };
    }
    this.steal.playPassVotes.set(playerId, choice);
    const resolved = this.evaluatePlayOrPassVote();
    return { ok: true, resolved };
  }

  evaluatePlayOrPassVote() {
    if (this.phase !== PHASES.PLAY_OR_PASS || !this.steal) return 'none';
    const members = this.getConnectedTeamMembers(this.steal.faceoffWinnerTeamId);
    if (members.length === 0) {
      this.finishPlayOrPass('play');
      return 'play';
    }
    let playCount = 0;
    let passCount = 0;
    for (const m of members) {
      const v = this.steal.playPassVotes.get(m.id);
      if (v === 'play') playCount += 1;
      else if (v === 'pass') passCount += 1;
    }
    const needed = Math.floor(members.length / 2) + 1;
    if (playCount >= needed) {
      this.finishPlayOrPass('play');
      return 'play';
    }
    if (passCount >= needed) {
      this.finishPlayOrPass('pass');
      return 'pass';
    }
    if (playCount + passCount >= members.length) {
      const decision = passCount > playCount ? 'pass' : 'play';
      this.finishPlayOrPass(decision);
      return decision;
    }
    return 'pending';
  }

  finishPlayOrPass(forcedChoice = null) {
    if (this.phase !== PHASES.PLAY_OR_PASS || !this.steal) return { ok: false };
    let choice = forcedChoice;
    if (choice !== 'play' && choice !== 'pass') {
      const members = this.getConnectedTeamMembers(this.steal.faceoffWinnerTeamId);
      let playCount = 0;
      let passCount = 0;
      for (const m of members) {
        const v = this.steal.playPassVotes.get(m.id);
        if (v === 'play') playCount += 1;
        else if (v === 'pass') passCount += 1;
      }
      choice = passCount > playCount ? 'pass' : 'play';
    }

    const winnerId = this.steal.faceoffWinnerTeamId;
    const playingTeamId = choice === 'play' ? winnerId : this.getOtherTeamId(winnerId);
    const stealingTeamId = this.getOtherTeamId(playingTeamId);

    this.steal.decision = choice;
    this.steal.playingTeamId = playingTeamId;
    this.steal.stealingTeamId = stealingTeamId;

    const members = this.getConnectedTeamMembers(playingTeamId);
    let startOffset = 0;
    if (members.length > 1) {
      const capIdx = members.findIndex((m) => m.id === this.steal.captains[playingTeamId]);
      startOffset = capIdx >= 0 ? (capIdx + 1) % members.length : 0;
    }
    this.steal.turnCursor[playingTeamId] = startOffset;
    const firstSpeaker = this.pickTeamMemberAt(playingTeamId, startOffset);

    this.steal.activeTeamId = playingTeamId;
    this.steal.activePlayerId = firstSpeaker ? firstSpeaker.id : null;
    this.steal.preLastGuessSnapshot = null;
    this.clearStealTeamTurnState();

    const winnerDef = this.getTeamDef(winnerId);
    const playDef = this.getTeamDef(playingTeamId);
    this.recordStealAction({
      type: 'decision',
      decision: choice,
      teamId: winnerId,
      teamName: winnerDef ? winnerDef.name : winnerId,
      playingTeamId,
      playingTeamName: playDef ? playDef.name : playingTeamId,
      text:
        choice === 'play'
          ? `${winnerDef?.name} se rozhodli HRÁT!`
          : `${winnerDef?.name} PŘENECHALI otázku týmu ${playDef?.name}!`,
      canOverride: false,
    });

    this.phase = PHASES.TEAM_PLAY;
    this.timerDurationSec = this.settings.answerSeconds;
    this.timerEndsAt = Date.now() + this.settings.answerSeconds * 1000;
    return { ok: true, decision: choice, playingTeamId };
  }

  enterStealAttempt() {
    this.phase = PHASES.STEAL_ATTEMPT;
    this.steal.activeTeamId = this.steal.stealingTeamId;
    this.ensureStealActivePlayers();
    this.steal.activePlayerId = this.steal.captains[this.steal.stealingTeamId];
    this.clearStealTeamTurnState();
    const sec = Math.max(30, this.settings.answerSeconds);
    this.timerDurationSec = sec;
    this.timerEndsAt = Date.now() + sec * 1000;
    this.refreshQuip();
  }

  finishStealRound(winnerTeamId, outcome) {
    this.phase = PHASES.STEAL_ROUND_END;
    this.timerEndsAt = null;
    this.timerDurationSec = 0;
    this.paused = false;
    this.pausedRemainingMs = 0;
    this.showingRemaining = true;
    this.continueVotes.clear();

    const bank = this.steal ? this.steal.roundBank : 0;
    if (winnerTeamId && bank > 0) {
      const tState = this.teamState.get(winnerTeamId);
      if (tState) {
        tState.score += bank;
        tState.lastPointsDelta = bank;
      }
    }
    const loserTeamId = winnerTeamId ? this.getOtherTeamId(winnerTeamId) : null;
    if (loserTeamId) {
      const lState = this.teamState.get(loserTeamId);
      if (lState) lState.lastPointsDelta = 0;
    }

    if (this.steal) {
      this.steal.roundWinnerTeamId = winnerTeamId || null;
      this.steal.roundOutcome = outcome;
      this.steal.roundAwardedPoints = winnerTeamId ? bank : 0;
      this.steal.activePlayerId = null;
    }

    if (!(this.skippedByVote && this.skipRefunded)) {
      const completedNum = this.currentQuestionIndex + 1;
      this.recordScoreSnapshot(`K${completedNum}`);
      const q = this.gameQuestions[this.currentQuestionIndex] || null;
      this.lastCompletedQuestion = q;
      this.lastCompletedRatings = new Map(this.currentQuestionRatings);
    }
    this.refreshQuip();
  }

  advanceFromStealRoundEnd() {
    if (this.phase !== PHASES.STEAL_ROUND_END) {
      return { ok: false, error: 'Teď nelze pokračovat.' };
    }
    this.continueVotes.clear();

    if (this.skippedByVote && this.skipRefunded) {
      const usedIds = new Set(this.gameQuestions.map((q) => q.id));
      const pool = this.getFilteredQuestions().filter((q) => !usedIds.has(q.id));
      const unplayed = pool.filter((q) => !this.playedQuestionIds.has(q.id));
      const candidates = unplayed.length > 0 ? unplayed : pool;
      if (candidates.length > 0) {
        const replacement = candidates[Math.floor(this.rng() * candidates.length)];
        this.gameQuestions[this.currentQuestionIndex] = replacement;
        this.resetQuestionState();
        this.enterFaceoffBuzz();
        return { ok: true, phase: PHASES.FACEOFF_BUZZ, refunded: true };
      }
    }

    if (this.currentQuestionIndex + 1 < this.gameQuestions.length) {
      // In Krádež mode, scoreboard is always visible on the main board — skip STANDINGS to save time!
      this.currentQuestionIndex += 1;
      this.resetQuestionState();
      this.enterFaceoffBuzz();
      return { ok: true, phase: PHASES.FACEOFF_BUZZ, nextQuestion: true };
    }

    this.phase = PHASES.GAME_OVER;
    this.timerEndsAt = null;
    this.timerDurationSec = 0;
    this.skipVote = null;
    this.refreshQuip();
    return { ok: true, phase: PHASES.GAME_OVER };
  }

  getPlayPassSummary(forPlayerId = null) {
    if (!this.steal || !this.steal.faceoffWinnerTeamId) return null;
    const members = this.getConnectedTeamMembers(this.steal.faceoffWinnerTeamId);
    let playCount = 0;
    let passCount = 0;
    for (const m of members) {
      const v = this.steal.playPassVotes.get(m.id);
      if (v === 'play') playCount += 1;
      else if (v === 'pass') passCount += 1;
    }
    const needed = Math.floor(members.length / 2) + 1;
    return {
      playCount,
      passCount,
      needed,
      totalVoters: members.length,
      myVote: forPlayerId ? this.steal.playPassVotes.get(forPlayerId) || null : null,
    };
  }

  buildStealView({ forHost = false, forPlayerId = null } = {}) {
    if (this.settings.mode !== 'steal' || !this.steal) return null;
    const s = this.steal;
    const question = this.getCurrentQuestion();
    const playerName = (id) => (id ? this.players.get(id)?.name || '' : '');
    const blueDef = this.getTeamDef('team-blue');
    const redDef = this.getTeamDef('team-red');
    const blueState = this.teamState.get('team-blue');
    const redState = this.teamState.get('team-red');
    const winDef = s.roundWinnerTeamId ? this.getTeamDef(s.roundWinnerTeamId) : null;
    const faceoffWinDef = s.faceoffWinnerTeamId ? this.getTeamDef(s.faceoffWinnerTeamId) : null;
    const activeDef = s.activeTeamId ? this.getTeamDef(s.activeTeamId) : null;
    const playDef = s.playingTeamId ? this.getTeamDef(s.playingTeamId) : null;
    const stealDef = s.stealingTeamId ? this.getTeamDef(s.stealingTeamId) : null;

    const overrideChoices =
      forHost && s.lastAction?.canOverride && question && s.preLastGuessSnapshot
        ? question.answers
            .map((a, idx) => ({
              index: idx,
              label: `${idx + 1}. ${a.text} (${a.points} b.)`,
              alreadyRevealed: s.preLastGuessSnapshot.revealedIndices.has(idx),
            }))
            .filter((c) => !c.alreadyRevealed)
        : [];

    const player = forPlayerId ? this.players.get(forPlayerId) : null;
    const isMyBuzzTurn = Boolean(
      player &&
        this.phase === PHASES.FACEOFF_BUZZ &&
        s.captains[player.teamId] === player.id
    );
    const isMultiSubmit = this.isStealTeamMultiSubmitPhase();
    const activeMembers = s.activeTeamId ? this.getConnectedTeamMembers(s.activeTeamId) : [];
    const teamSubs = s.teamSubmissions || new Map();
    const submittedCount = isMultiSubmit
      ? activeMembers.filter((m) => teamSubs.has(m.id)).length
      : 0;
    const mySubmittedText =
      isMultiSubmit && player && teamSubs.has(player.id) ? teamSubs.get(player.id) : null;

    let decideOptions = [];
    if (this.phase === PHASES.STEAL_TEAM_DECIDE && Array.isArray(s.teamProposals)) {
      const counts = new Array(s.teamProposals.length).fill(0);
      for (const v of (s.teamVotes || new Map()).values()) {
        if (v >= 0 && v < counts.length) counts[v] += 1;
      }
      const totalVotes = counts.reduce((a, b) => a + b, 0);
      const weights =
        totalVotes > 0 ? counts : s.teamProposals.map((p) => Math.max(1, p.count));
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      decideOptions = s.teamProposals.map((p, idx) => ({
        index: idx,
        text: p.text,
        proposerCount: p.count,
        proposers: p.proposers || [],
        votes: counts[idx],
        chancePercent: totalWeight > 0 ? Math.round((weights[idx] / totalWeight) * 100) : 0,
      }));
    }

    const myDecideVote =
      this.phase === PHASES.STEAL_TEAM_DECIDE && forPlayerId && s.teamVotes?.has(forPlayerId)
        ? s.teamVotes.get(forPlayerId)
        : null;
    const canDecideVote = Boolean(
      player &&
        this.phase === PHASES.STEAL_TEAM_DECIDE &&
        this.settings.stealAnswerMode === 'vote' &&
        player.teamId === s.activeTeamId
    );
    const canCaptainPick = Boolean(
      player &&
        this.phase === PHASES.STEAL_TEAM_DECIDE &&
        this.settings.stealAnswerMode === 'captain_pick' &&
        player.id === s.activePlayerId
    );

    const isMyAnswerTurn = Boolean(
      player &&
        (isMultiSubmit
          ? player.teamId === s.activeTeamId
          : STEAL_ANSWER_PHASES.has(this.phase) && s.activePlayerId === player.id)
    );
    const canVotePlayPass = Boolean(
      player &&
        this.phase === PHASES.PLAY_OR_PASS &&
        player.teamId === s.faceoffWinnerTeamId
    );

    return {
      roundBank: s.roundBank,
      strikes: s.strikes,
      maxStrikes: s.maxStrikes,
      stealAnswerMode: this.settings.stealAnswerMode,
      isMultiSubmit,
      submittedCount,
      teamMemberCount: activeMembers.length,
      mySubmittedText,
      decideMode: this.phase === PHASES.STEAL_TEAM_DECIDE ? this.settings.stealAnswerMode : null,
      decideOptions,
      myDecideVote,
      canDecideVote,
      canCaptainPick,
      teams: [
        {
          id: 'team-blue',
          name: blueDef.name,
          color: blueDef.color,
          emoji: blueDef.emoji,
          score: blueState ? blueState.score : 0,
          captainId: s.captains['team-blue'],
          captainName: playerName(s.captains['team-blue']),
        },
        {
          id: 'team-red',
          name: redDef.name,
          color: redDef.color,
          emoji: redDef.emoji,
          score: redState ? redState.score : 0,
          captainId: s.captains['team-red'],
          captainName: playerName(s.captains['team-red']),
        },
      ],
      captains: {
        'team-blue': { id: s.captains['team-blue'], name: playerName(s.captains['team-blue']) },
        'team-red': { id: s.captains['team-red'], name: playerName(s.captains['team-red']) },
      },
      firstBuzzerTeamId: s.firstBuzzerTeamId,
      secondTeamId: s.secondTeamId,
      awaitingSpeech: Boolean(s.awaitingSpeech),
      buzzDelayMs: s.buzzDelayMs || 0,
      buzzReadyAt: s.buzzReadyAt || null,
      buzzReady: !s.awaitingSpeech && (!s.buzzReadyAt || Date.now() >= s.buzzReadyAt),
      serverNow: Date.now(),
      activeTeamId: s.activeTeamId,
      activeTeamName: activeDef ? activeDef.name : null,
      activeTeamColor: activeDef ? activeDef.color : null,
      activeTeamEmoji: activeDef ? activeDef.emoji : null,
      activePlayerId: s.activePlayerId,
      activePlayerName: playerName(s.activePlayerId),
      faceoffStage: s.faceoffStage,
      faceoffFirstHit: s.faceoffFirstHit,
      faceoffAttempt: s.faceoffAttempt,
      faceoffWinnerTeamId: s.faceoffWinnerTeamId,
      faceoffWinnerTeamName: faceoffWinDef ? faceoffWinDef.name : null,
      playPassSummary: this.phase === PHASES.PLAY_OR_PASS ? this.getPlayPassSummary(forPlayerId) : null,
      decision: s.decision,
      playingTeamId: s.playingTeamId,
      playingTeamName: playDef ? playDef.name : null,
      stealingTeamId: s.stealingTeamId,
      stealingTeamName: stealDef ? stealDef.name : null,
      roundWinnerTeamId: s.roundWinnerTeamId,
      roundWinnerTeamName: winDef ? winDef.name : null,
      roundWinnerTeamColor: winDef ? winDef.color : null,
      roundWinnerTeamEmoji: winDef ? winDef.emoji : null,
      roundOutcome: s.roundOutcome,
      roundAwardedPoints: s.roundAwardedPoints,
      hasMoreQuestions: this.currentQuestionIndex + 1 < this.gameQuestions.length,
      lastAction: s.lastAction,
      overrideChoices,
      isMyBuzzTurn,
      isMyAnswerTurn,
      canVotePlayPass,
      myPlayPassVote: forPlayerId ? s.playPassVotes.get(forPlayerId) || null : null,
    };
  }

  // ==================== SKIP-QUESTION VOTING ====================
  proposeSkip(playerId, mode = 'auto') {
    const canSkip =
      this.phase === PHASES.ANSWERING ||
      this.phase === PHASES.TEAM_VOTING ||
      this.phase === PHASES.EVALUATION ||
      STEAL_TIMED_PHASES.has(this.phase);
    if (!canSkip) {
      return { ok: false, error: 'Teď nelze přeskočit otázku.' };
    }
    if (this.phase === PHASES.EVALUATION && this.evaluationResult?.questionDone) {
      return { ok: false, error: 'Tato otázka už končí.' };
    }
    if (this.skipVote) {
      return { ok: false, error: 'Hlasování o přeskočení už probíhá.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };

    const actorKey = this.isTeamBasedMode() ? player.teamId : player.id;
    if (this.skipProposers.has(actorKey)) {
      return { ok: false, error: 'Na tuto otázku už jste přeskočení navrhli.' };
    }

    const zeroAnswers =
      this.subRound === 1 &&
      this.revealedIndices.size === 0 &&
      this.submissions.size === 0 &&
      this.evaluationEntries.every((e) => !e.rawText);
    const resolvedMode =
      mode === 'refund' || mode === 'keep_points'
        ? mode
        : zeroAnswers
          ? 'refund'
          : 'keep_points';

    const team = this.isTeamBasedMode() ? this.getTeamDef(player.teamId) : null;
    const proposerLabel = team ? `${team.emoji} ${team.name}` : player.name;

    this.skipProposers.add(actorKey);
    const votes = new Map();
    votes.set(player.id, true);
    this.skipVote = {
      proposerId: player.id,
      proposerLabel,
      mode: resolvedMode,
      votes,
      startedAt: Date.now(),
    };

    const resolution = this.evaluateSkipVote();
    return { ok: true, resolved: resolution, mode: resolvedMode };
  }

  voteSkip(playerId, agree) {
    if (!this.skipVote) {
      return { ok: false, error: 'Žádné hlasování o přeskočení neprobíhá.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };

    this.skipVote.votes.set(playerId, Boolean(agree));
    const resolution = this.evaluateSkipVote();
    return { ok: true, resolved: resolution };
  }

  evaluateSkipVote() {
    if (!this.skipVote) return 'none';
    const connected = Array.from(this.players.values()).filter((p) => p.connected);
    const totalVoters = connected.length;
    if (totalVoters === 0) {
      this.skipVote = null;
      return 'rejected';
    }

    let yesCount = 0;
    let noCount = 0;
    for (const p of connected) {
      if (!this.skipVote.votes.has(p.id)) continue;
      if (this.skipVote.votes.get(p.id)) yesCount += 1;
      else noCount += 1;
    }

    const needed = Math.floor(totalVoters / 2) + 1;

    if (yesCount >= needed) {
      const mode = this.skipVote.mode || 'keep_points';
      const isRefund = mode === 'refund';
      const currentQ = this.getCurrentQuestion();
      this.skippedByVote = true;
      this.skipRefunded = isRefund;
      this.skipMode = mode;
      this.skipVote = null;
      this.paused = false;
      this.pausedRemainingMs = 0;
      this.timerEndsAt = null;
      this.timerDurationSec = 0;
      this.showingRemaining = true;
      this.teamPowerUpVotes.clear();
      this.continueVotes.clear();

      if (this.settings.mode === 'steal') {
        if (isRefund) {
          this.restoreActorsSnapshot(this.questionStartSnapshot);
          this.roundPowerUpsUsed.clear();
          if (currentQ && !this.settings.testMode) {
            this.playedQuestionIds.delete(currentQ.id);
            this.savePlayedHistory();
          }
        }
        if (this.steal) {
          this.steal.pendingGuess = null;
          this.steal.preLastGuessSnapshot = null;
          this.recordStealAction({
            type: 'skip',
            text: isRefund
              ? '⏭ Otázka byla zrušena hlasováním (0 b., dostanete náhradní).'
              : '⏭ Otázka byla přeskočena hlasováním (0 b. za toto kolo).',
            canOverride: false,
          });
        }
        this.finishStealRound(null, 'skipped');
        return 'passed';
      }

      if (isRefund) {
        // Cancel ALL points/streaks/power-ups from this question & unmark from played history
        this.restoreActorsSnapshot(this.questionStartSnapshot);
        this.roundPowerUpsUsed.clear();
        if (currentQ && !this.settings.testMode) {
          this.playedQuestionIds.delete(currentQ.id);
          this.savePlayedHistory();
        }
        this.evaluationEntries = [];
        this.hostOverrides.clear();
        this.phase = PHASES.EVALUATION;
      } else if (this.phase === PHASES.ANSWERING || this.phase === PHASES.TEAM_VOTING) {
        // Keep points earned in earlier sub-rounds of this question, discard unsubmitted draft
        this.evaluationEntries = [];
        this.hostOverrides.clear();
        this.phase = PHASES.EVALUATION;
      }
      this.recomputeEvaluation();
      this.refreshQuip();
      return 'passed';
    }

    if (noCount > totalVoters - needed) {
      this.skipVote = null;
      return 'rejected';
    }

    return 'pending';
  }

  getSkipVoteSummary(forPlayerId = null) {
    if (!this.skipVote) return null;
    const connected = Array.from(this.players.values()).filter((p) => p.connected);
    const totalVoters = connected.length;
    let yesCount = 0;
    let noCount = 0;
    for (const p of connected) {
      if (!this.skipVote.votes.has(p.id)) continue;
      if (this.skipVote.votes.get(p.id)) yesCount += 1;
      else noCount += 1;
    }
    const needed = Math.floor(totalVoters / 2) + 1;
    return {
      active: true,
      mode: this.skipVote.mode || 'keep_points',
      proposerLabel: this.skipVote.proposerLabel,
      yesCount,
      noCount,
      needed,
      totalVoters,
      myVote:
        forPlayerId && this.skipVote.votes.has(forPlayerId)
          ? this.skipVote.votes.get(forPlayerId)
          : null,
    };
  }

  // ==================== VOTE TO CONTINUE ====================
  getContinueVoteSummary(forPlayerId = null) {
    if (
      this.phase !== PHASES.EVALUATION &&
      this.phase !== PHASES.STANDINGS &&
      this.phase !== PHASES.STEAL_ROUND_END &&
      this.phase !== PHASES.GAME_OVER
    ) {
      return null;
    }
    if (
      this.phase === PHASES.STANDINGS &&
      this.currentBanter &&
      this.currentBanter.status === 'asking'
    ) {
      return null;
    }
    const connected = Array.from(this.players.values()).filter((p) => p.connected);
    const totalVoters = connected.length;
    const needed = totalVoters > 0 ? Math.min(totalVoters, Math.floor(totalVoters * 0.51) + 1) : 1;
    let count = 0;
    for (const p of connected) {
      if (this.continueVotes.has(p.id)) count += 1;
    }
    return {
      active: true,
      count,
      needed,
      totalVoters,
      myVote: Boolean(forPlayerId && this.continueVotes.has(forPlayerId)),
    };
  }

  voteContinue(playerId, vote = undefined) {
    if (
      this.phase !== PHASES.EVALUATION &&
      this.phase !== PHASES.STANDINGS &&
      this.phase !== PHASES.STEAL_ROUND_END &&
      this.phase !== PHASES.GAME_OVER
    ) {
      return { ok: false, error: 'Teď nelze hlasovat o pokračování.' };
    }
    if (
      this.phase === PHASES.STANDINGS &&
      this.currentBanter &&
      this.currentBanter.status === 'asking'
    ) {
      return { ok: false, error: 'Nejdřív počkej na odpověď u otázky Tomiho Paciho.' };
    }
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: 'Hráč nenalezen.' };

    if (typeof vote === 'boolean') {
      if (vote) this.continueVotes.add(playerId);
      else this.continueVotes.delete(playerId);
    } else if (this.continueVotes.has(playerId)) {
      this.continueVotes.delete(playerId);
    } else {
      this.continueVotes.add(playerId);
    }

    const summary = this.getContinueVoteSummary(playerId);
    return { ok: true, passed: summary.count >= summary.needed, summary };
  }

  revealRemainingAnswers() {
    if (this.phase !== PHASES.EVALUATION && this.phase !== PHASES.GAME_OVER) {
      return { ok: false };
    }
    this.showingRemaining = true;
    this.continueVotes.clear();
    return { ok: true };
  }

  advanceFromEvaluation({ forceEndQuestion = false } = {}) {
    if (this.phase !== PHASES.EVALUATION || !this.evaluationResult) {
      return { ok: false, error: 'Teď nelze pokračovat.' };
    }

    const question = this.getCurrentQuestion();
    const wantsEndQuestion = Boolean(
      this.evaluationResult.questionDone || forceEndQuestion || this.questionEndedByHost
    );
    const hasUnrevealed =
      Boolean(question) &&
      this.evaluationResult.totalRevealedCount < question.answers.length &&
      !(this.skippedByVote && this.skipRefunded);

    // Mandatory step: reveal remaining unguessed answers on the board BEFORE moving to STANDINGS / GAME_OVER
    if (wantsEndQuestion && !this.showingRemaining && hasUnrevealed) {
      this.showingRemaining = true;
      this.continueVotes.clear();
      if (forceEndQuestion) {
        this.questionEndedByHost = true;
        this.evaluationResult.questionDone = true;
      }
      return { ok: true, phase: PHASES.EVALUATION, revealedRemainingFirst: true };
    }

    this.continueVotes.clear();
    this.teamPowerUpVotes.clear();

    for (const item of this.evaluationResult.items) {
      if (item.actorType === 'player') {
        const player = this.players.get(item.actorId);
        if (!player) continue;
        player.score += item.points;
        player.streak = item.streak;
        player.lastPointsDelta = item.points;
        if (item.jokerUsed) {
          player.jokerAvailable = false;
          this.recordPowerUpUsed(item.actorId, 'joker');
        }
        if (item.shieldUsed) {
          player.shieldAvailable = false;
          this.recordPowerUpUsed(item.actorId, 'shield');
        }
        if (item.streakBonus > 0) player.stats.streakBonuses += 1;
        if (item.status === 'hit') {
          player.stats.hits += 1;
          player.coldStreak = 0;
          this.firstBloodAwarded = true;
        } else if (item.status === 'collision') {
          player.stats.hits += 1;
          player.stats.collisions += 1;
          player.coldStreak = 0;
          this.firstBloodAwarded = true;
        } else {
          player.stats.misses += 1;
          player.coldStreak = (player.coldStreak || 0) + 1;
        }
      } else {
        const tState = this.teamState.get(item.actorId);
        if (!tState) continue;
        tState.score += item.points;
        tState.streak = item.streak;
        tState.lastPointsDelta = item.points;
        if (item.jokerUsed) {
          tState.jokerAvailable = false;
          this.recordPowerUpUsed(item.actorId, 'joker');
        }
        if (item.shieldUsed) {
          tState.shieldAvailable = false;
          this.recordPowerUpUsed(item.actorId, 'shield');
        }
        if (item.streakBonus > 0) tState.stats.streakBonuses += 1;
        if (item.status === 'hit') {
          tState.stats.hits += 1;
          tState.coldStreak = 0;
          this.firstBloodAwarded = true;
        } else if (item.status === 'collision') {
          tState.stats.hits += 1;
          tState.stats.collisions += 1;
          tState.coldStreak = 0;
          this.firstBloodAwarded = true;
        } else {
          tState.stats.misses += 1;
          tState.coldStreak = (tState.coldStreak || 0) + 1;
        }
      }
    }

    for (const ansIdx of this.evaluationResult.newlyRevealedIndices) {
      this.revealedIndices.add(ansIdx);
      this.revealedBy.set(ansIdx, this.evaluationResult.newlyRevealedMeta[ansIdx]);
    }

    // Record missed guesses on this question so phones can display them & warn against repeats
    for (const item of this.evaluationResult.items) {
      if (item.status === 'miss' && item.rawText) {
        const key = canonicalizeProposal(item.rawText) || normalizeText(item.rawText);
        if (key && !this.triedMisses.some((m) => m.key === key)) {
          this.triedMisses.push({ text: item.rawText, key });
        }
      }
    }

    // If skipped with zero answers, replace this question with a fresh one so totalRounds is preserved!
    if (this.skippedByVote && this.skipRefunded) {
      const usedIds = new Set(this.gameQuestions.map((q) => q.id));
      const pool = this.getFilteredQuestions().filter((q) => !usedIds.has(q.id));
      const unplayed = pool.filter((q) => !this.playedQuestionIds.has(q.id));
      const candidates = unplayed.length > 0 ? unplayed : pool;
      if (candidates.length > 0) {
        const replacement = candidates[Math.floor(this.rng() * candidates.length)];
        this.gameQuestions[this.currentQuestionIndex] = replacement;
        this.resetQuestionState();
        this.enterAnswering();
        return { ok: true, phase: PHASES.ANSWERING, refunded: true };
      }
    }

    const qNum = this.currentQuestionIndex + 1;
    const subLabel = `O${qNum}.${this.subRound}`;
    if (!this.skippedByVote || !this.skipRefunded) {
      this.recordScoreSnapshot(subLabel);
    }

    if (this.evaluationResult.questionDone || forceEndQuestion || this.questionEndedByHost) {
      const completedQuestion = this.gameQuestions[this.currentQuestionIndex] || null;
      this.lastCompletedQuestion = completedQuestion;
      this.lastCompletedRatings = new Map(this.currentQuestionRatings);

      if (this.currentQuestionIndex + 1 < this.gameQuestions.length) {
        const prevQuestion = completedQuestion;
        const prevTags = prevQuestion && Array.isArray(prevQuestion.tags) ? prevQuestion.tags : [];
        this.currentQuestionIndex += 1;
        this.resetQuestionState();
        this.phase = PHASES.STANDINGS;
        this.timerEndsAt = null;
        this.timerDurationSec = 0;
        this.evaluationEntries = [];
        this.hostOverrides.clear();
        this.evaluationResult = null;
        this.currentBanter = null;
        // Launch A/B/C/D banter ONLY if the preceding question has a pre-mapped banter
        const banterFreq = this.settings.quipFrequency || 'normal';
        const banterChance =
          banterFreq === 'off' ? 0 : banterFreq === 'low' ? 0.1 : banterFreq === 'always' ? 0.6 : 0.25;
        if (
          !this.settings.familyOnly &&
          banterChance > 0 &&
          prevQuestion &&
          hasDirectBanterMatch(prevQuestion.id) &&
          this.rng() < banterChance
        ) {
          this.startModeratorBanter(prevTags, prevQuestion);
        }
        this.refreshQuip();
        return { ok: true, phase: PHASES.STANDINGS, nextQuestion: true };
      }
      this.phase = PHASES.GAME_OVER;
      this.timerEndsAt = null;
      this.timerDurationSec = 0;
      this.skipVote = null;
      this.activeJokers.clear();
      this.activeShields.clear();
      this.refreshQuip();
      return { ok: true, phase: PHASES.GAME_OVER };
    }

    this.committedEmptySubRounds = this.evaluationResult.emptySubRounds;
    this.subRound += 1;
    this.enterAnswering();
    return { ok: true, phase: PHASES.ANSWERING, nextQuestion: false };
  }

  startModeratorBanter(topics = [], prevQuestion = null) {
    const connectedPlayers = Array.from(this.players.values()).filter((p) => p.connected);
    if (connectedPlayers.length === 0) return null;
    const q = pickBanterQuestion({
      questionId: prevQuestion ? prevQuestion.id : null,
      question: prevQuestion,
      topics,
      strictDirect: Boolean(prevQuestion),
      history: this.usedQuips,
      rng: this.rng,
    });
    if (!q) return null;
    const target = pickFairestActor(connectedPlayers, this.usedQuips, this.rng);
    if (!target) return null;
    recordMention(this.usedQuips, target.id);
    this.currentBanter = {
      id: `${q.id}-${this.currentQuestionIndex}`,
      questionId: q.id,
      targetPlayerId: target.id,
      targetPlayerName: target.name,
      targetPlayerColor: target.color || '#22d3ee',
      prompt: q.prompt,
      questionSpeechParts: [`Hele ${target.name}!`, q.prompt],
      options: q.options.map((o) => ({ key: o.key, label: o.label })),
      _optionMap: q.options,
      status: 'asking',
      chosenKey: null,
      chosenLabel: null,
      reaction: null,
    };
    return this.getPublicBanter();
  }

  getPublicBanter() {
    if (!this.currentBanter) return null;
    const b = this.currentBanter;
    return {
      id: b.id,
      questionId: b.questionId,
      targetPlayerId: b.targetPlayerId,
      targetPlayerName: b.targetPlayerName,
      targetPlayerColor: b.targetPlayerColor,
      prompt: b.prompt,
      questionSpeechParts: b.questionSpeechParts,
      options: b.options,
      status: b.status,
      chosenKey: b.chosenKey,
      chosenLabel: b.chosenLabel,
      reaction: b.reaction,
    };
  }

  answerBanter(playerId, key) {
    if (this.phase !== PHASES.STANDINGS || !this.currentBanter) {
      return { ok: false, error: 'Teď není aktivní otázka od moderátora.' };
    }
    if (this.currentBanter.status !== 'asking') {
      return { ok: false, error: 'Tahle otázka už byla zodpovězena.' };
    }
    if (this.currentBanter.targetPlayerId !== playerId) {
      return { ok: false, error: 'Tahle otázka míří na jiného hráče.' };
    }
    const cleanKey = String(key || '').toUpperCase().trim();
    const opt = (this.currentBanter._optionMap || []).find((o) => o.key === cleanKey);
    if (!opt) {
      return { ok: false, error: 'Neplatná odpověď.' };
    }
    const reaction = getBanterReaction({
      reactionId: opt.reactionId,
      playerName: this.currentBanter.targetPlayerName,
      choiceLabel: opt.label,
      history: this.usedQuips,
      rng: this.rng,
    });
    this.currentBanter.status = 'answered';
    this.currentBanter.chosenKey = opt.key;
    this.currentBanter.chosenLabel = opt.label;
    this.currentBanter.reaction = reaction;
    return { ok: true, banter: this.getPublicBanter() };
  }

  skipBanter() {
    if (!this.currentBanter) return { ok: false };
    this.currentBanter.status = 'skipped';
    return { ok: true, banter: this.getPublicBanter() };
  }

  startNextQuestion() {
    if (this.phase !== PHASES.STANDINGS) {
      return { ok: false, error: 'Teď nelze spustit další otázku.' };
    }
    this.currentBanter = null;
    this.continueVotes.clear();
    if (this.settings.mode === 'steal') {
      this.enterFaceoffBuzz();
      return { ok: true, phase: PHASES.FACEOFF_BUZZ };
    }
    this.enterAnswering();
    return { ok: true, phase: PHASES.ANSWERING };
  }

  resetToLobby() {
    this.phase = PHASES.LOBBY;
    this.gameQuestions = [];
    this.currentQuestionIndex = 0;
    this.lastCompletedQuestion = null;
    this.lastCompletedRatings = new Map();
    this.scoreHistory = [];
    this.roundPowerUpsUsed.clear();
    this.resetQuestionState();
    this.timerEndsAt = null;
    this.timerDurationSec = 0;
    this.submissions.clear();
    this.teamProposals.clear();
    this.teamVotes.clear();
    this.teamResolved.clear();
    this.teamPowerUpVotes.clear();
    this.continueVotes.clear();
    this.evaluationEntries = [];
    this.hostOverrides.clear();
    this.evaluationResult = null;
    this.evaluatingSemantic = false;
    this.currentQuip = null;
    this.jokerRemindedThisGame = false;
    this.usedQuips = createQuipHistory();
    this.jokerRemindedThisGame = false;
    this.firstBloodAwarded = false;
    this.lastSubRoundOutcome = null;
    this.currentBanter = null;
    this.banterStandingsSlots = new Set();
    this.steal = null;
    this.stealCaptainOffsets = { 'team-blue': 0, 'team-red': 0 };
    for (const player of this.players.values()) {
      player.score = 0;
      player.streak = 0;
      player.coldStreak = 0;
      player.lastPointsDelta = 0;
      player.jokerAvailable = true;
      player.shieldAvailable = true;
      player.hintAvailable = true;
      player.stats = { hits: 0, collisions: 0, misses: 0, streakBonuses: 0 };
    }
    this.initTeamState();
    return { ok: true };
  }

  serializePlayer(player) {
    const team = this.getTeamDef(player.teamId);
    return {
      id: player.id,
      token: player.token,
      name: player.name,
      color: player.color || '#22d3ee',
      isKing: this.kingPlayerId === player.id,
      teamId: player.teamId,
      teamName: team ? team.name : null,
      teamColor: team ? team.color : null,
      teamEmoji: team ? team.emoji : null,
      score: player.score,
      streak: player.streak,
      jokerAvailable: player.jokerAvailable,
      shieldAvailable: player.shieldAvailable,
      hintAvailable: player.hintAvailable,
      stats: { ...player.stats },
      connected: player.connected,
      submitted: this.submissions.has(player.id),
    };
  }

  getLeaderboard({ includeTentative = false } = {}) {
    const tentativeById = new Map();
    const streakById = new Map();
    if (includeTentative && this.phase === PHASES.EVALUATION && this.evaluationResult) {
      for (const item of this.evaluationResult.items) {
        tentativeById.set(item.actorId, item.points);
        streakById.set(item.actorId, item.streak);
      }
    }

    if (this.isTeamBasedMode()) {
      return this.getActiveTeams()
        .map((team) => {
          const tentative = tentativeById.get(team.id) || 0;
          const previewStreak = streakById.has(team.id) ? streakById.get(team.id) : team.streak;
          return {
            id: team.id,
            name: team.name,
            color: team.color,
            emoji: team.emoji,
            score: team.score,
            tentativePoints: tentative,
            previewScore: team.score + tentative,
            streak: previewStreak,
            jokerAvailable: team.jokerAvailable,
            stats: team.stats,
            memberCount: team.memberCount,
            connectedCount: team.connectedCount,
          };
        })
        .sort((a, b) => b.previewScore - a.previewScore || b.stats.hits - a.stats.hits);
    }

    return Array.from(this.players.values())
      .map((p) => {
        const tentative = tentativeById.get(p.id) || 0;
        const previewStreak = streakById.has(p.id) ? streakById.get(p.id) : p.streak;
        return {
          id: p.id,
          name: p.name,
          color: p.color || '#22d3ee',
          emoji: '●',
          isKing: this.kingPlayerId === p.id,
          score: p.score,
          tentativePoints: tentative,
          previewScore: p.score + tentative,
          streak: previewStreak,
          jokerAvailable: p.jokerAvailable,
          stats: { ...p.stats },
          connected: p.connected,
        };
      })
      .sort((a, b) => b.previewScore - a.previewScore || b.stats.hits - a.stats.hits);
  }

  getBoardView({ forHost = false } = {}) {
    const question = this.getCurrentQuestion();
    if (!question) return [];

    const newlySet = new Set(
      this.evaluationResult ? this.evaluationResult.newlyRevealedIndices : []
    );

    return question.answers.map((ans, index) => {
      const wasRevealed = this.revealedIndices.has(index);
      const isNew = this.phase === PHASES.EVALUATION && newlySet.has(index);
      const revealRemaining =
        this.showingRemaining &&
        (this.phase === PHASES.STEAL_ROUND_END ||
          (forHost && (this.phase === PHASES.EVALUATION || this.phase === PHASES.GAME_OVER)));
      const visible = wasRevealed || isNew || revealRemaining;

      const meta = isNew
        ? this.evaluationResult.newlyRevealedMeta[index]
        : this.revealedBy.get(index) || null;

      return {
        index,
        rank: index + 1,
        revealed: visible,
        isNew,
        wasRevealed,
        unclaimed: !wasRevealed && !isNew && revealRemaining,
        text: visible ? ans.text : null,
        points: visible ? ans.points : null,
        meta: visible ? meta : null,
      };
    });
  }

  getHostState() {
    const question = this.getCurrentQuestion();
    const playersList = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color || '#22d3ee',
      isKing: this.kingPlayerId === p.id,
      teamId: p.teamId,
      score: p.score,
      streak: p.streak,
      coldStreak: p.coldStreak || 0,
      jokerAvailable: p.jokerAvailable,
      jokerActive: this.activeJokers.has(p.id),
      shieldAvailable: p.shieldAvailable,
      shieldActive: this.activeShields.has(p.id),
      hintAvailable: p.hintAvailable,
      stats: { ...p.stats },
      connected: p.connected,
      submitted: this.submissions.has(p.id),
    }));

    const teamsList = this.getActiveTeams();

    let teamVotingSummary = null;
    if (this.phase === PHASES.TEAM_VOTING) {
      teamVotingSummary = teamsList
        .filter((t) => t.memberCount > 0)
        .map((t) => {
          const proposals = this.teamProposals.get(t.id) || [];
          const voteMap = this.teamVotes.get(t.id);
          const resolved = this.teamResolved.get(t.id);
          const connectedMembers = Array.from(this.players.values()).filter(
            (p) => p.teamId === t.id && p.connected
          );
          const pendingPowerUpVotes = Array.from(this.teamPowerUpVotes.values()).filter(
            (v) => v.teamId === t.id
          ).length;
          if (!voteMap || proposals.length < 2) {
            return {
              teamId: t.id,
              name: t.name,
              color: t.color,
              emoji: t.emoji,
              status: pendingPowerUpVotes > 0 ? 'voting' : proposals.length === 0 ? 'empty' : 'auto',
              autoText: resolved ? resolved.text : null,
              votedCount: 0,
              totalCount: connectedMembers.length,
              optionCount: proposals.length,
              pendingPowerUpVotes,
            };
          }
          return {
            teamId: t.id,
            name: t.name,
            color: t.color,
            emoji: t.emoji,
            status: 'voting',
            optionCount: proposals.length,
            votedCount: voteMap.size,
            totalCount: connectedMembers.length,
            pendingPowerUpVotes,
          };
        });
    }

    const overrideChoices =
      this.phase === PHASES.EVALUATION && question
        ? question.answers.map((a, idx) => ({
            index: idx,
            label: `${idx + 1}. ${a.text} (${a.points} b.)`,
            alreadyRevealed: this.revealedIndices.has(idx),
          }))
        : [];

    const emptySubRounds = this.evaluationResult
      ? this.evaluationResult.emptySubRounds
      : this.committedEmptySubRounds;

    const poolStats = this.getPoolStats();

    return {
      phase: this.phase,
      settings: { ...this.settings },
      topics: TOPIC_TAGS,
      sourceTags: SOURCE_TAGS,
      poolStats,
      maxQuestions: Math.max(1, poolStats.available),
      kingPlayerId: this.kingPlayerId,
      colorPalette: this.getColorPaletteState(),
      players: playersList,
      teams: teamsList,
      paused: this.paused,
      evaluatingSemantic: Boolean(this.evaluatingSemantic),
      pausedRemainingSec: this.paused ? Math.ceil(this.pausedRemainingMs / 1000) : 0,
      round: {
        current: this.gameQuestions.length > 0 ? this.currentQuestionIndex + 1 : 0,
        total: this.gameQuestions.length || this.settings.totalRounds,
        subRound: this.subRound,
        maxSubRounds: this.settings.maxSubRounds,
        revealedCount: this.evaluationResult
          ? this.evaluationResult.totalRevealedCount
          : this.revealedIndices.size,
        targetRevealCount: question ? question.answers.length : 0,
        totalAnswers: question ? question.answers.length : 0,
        emptySubRounds,
        maxEmptySubRounds: 0,
        multiplier: this.getCurrentRoundMultiplier(),
        isDoubleFinal: this.isDoubleFinalActive(),
      },
      question:
        question && this.phase !== PHASES.STANDINGS
          ? {
              id: question.id,
              text: question.question,
              answerHint: question.answerHint || '',
              detailLevel: Number.isInteger(question.detailLevel) ? question.detailLevel : 3,
              tags: question.tags || [],
              source: question.source || 'db',
              primarySource:
                question.primarySource ||
                (question.source === 'ai' ? 'AI redakce' : '30 otazek.txt (Co na to Češi)'),
              sourceDate: question.sourceDate || '',
            }
          : null,
      quip: this.currentQuip,
      banter: this.getPublicBanter(),
      skipVote: this.getSkipVoteSummary(null),
      continueVote: this.getContinueVoteSummary(null),
      board: this.phase === PHASES.STANDINGS ? [] : this.getBoardView({ forHost: true }),
      showingRemaining: this.showingRemaining,
      steal: this.buildStealView({ forHost: true }),
      timerEndsAt: this.timerEndsAt,
      timerDurationSec: this.timerDurationSec,
      submissionStats: {
        submitted: playersList.filter((p) => p.submitted && p.connected).length,
        total: playersList.filter((p) => p.connected).length,
      },
      teamVotingSummary,
      evaluation: this.evaluationResult
        ? {
            items: this.evaluationResult.items,
            newlyRevealedIndices: this.evaluationResult.newlyRevealedIndices,
            stepQuips: this.evaluationResult.stepQuips || {},
            totalRevealedCount: this.evaluationResult.totalRevealedCount,
            targetRevealCount: this.evaluationResult.targetRevealCount,
            emptySubRounds: this.evaluationResult.emptySubRounds,
            maxEmptySubRounds: this.evaluationResult.maxEmptySubRounds,
            endedByStrikes: this.evaluationResult.endedByStrikes,
            endedByMaxSubRounds: this.evaluationResult.endedByMaxSubRounds,
            maxSubRounds: this.evaluationResult.maxSubRounds,
            skippedByVote: this.evaluationResult.skippedByVote,
            skipRefunded: this.evaluationResult.skipRefunded,
            isDoubleFinal: false,
            questionDone: this.evaluationResult.questionDone,
            hasMoreQuestions: this.currentQuestionIndex + 1 < this.gameQuestions.length,
            overrideChoices,
          }
        : null,
      leaderboard: this.getLeaderboard({ includeTentative: this.phase === PHASES.EVALUATION }),
      scoreSeries: this.getScoreSeries(),
    };
  }

  getPlayerState(playerId) {
    const player = this.players.get(playerId);
    if (!player) return null;

    const question = this.getCurrentQuestion();
    const team = this.getTeamDef(player.teamId);
    const activeTeams = this.getActiveTeams();

    const revealedAnswers = question
      ? Array.from(this.revealedIndices)
          .sort((a, b) => a - b)
          .map((idx) => ({
            rank: idx + 1,
            text: question.answers[idx].text,
            points: question.answers[idx].points,
          }))
      : [];

    let voting = null;
    if (this.phase === PHASES.TEAM_VOTING && this.settings.mode === 'teams') {
      const proposals = this.teamProposals.get(player.teamId) || [];
      const voteMap = this.teamVotes.get(player.teamId);
      const resolved = this.teamResolved.get(player.teamId);
      if (voteMap && proposals.length >= 2) {
        const counts = new Array(proposals.length).fill(0);
        for (const v of voteMap.values()) {
          if (v >= 0 && v < counts.length) counts[v] += 1;
        }
        const totalVotes = counts.reduce((a, b) => a + b, 0);
        const liveWeights = totalVotes > 0 ? counts : proposals.map((p) => Math.max(1, p.count));
        const totalLiveWeight = liveWeights.reduce((a, b) => a + b, 0);
        voting = {
          needed: true,
          weighted: true,
          totalVotes,
          myVote: voteMap.has(playerId) ? voteMap.get(playerId) : null,
          options: proposals.map((p, idx) => ({
            index: idx,
            text: p.text,
            proposerCount: p.count,
            votes: counts[idx],
            chancePercent:
              totalLiveWeight > 0 ? Math.round((liveWeights[idx] / totalLiveWeight) * 100) : 0,
          })),
        };
      } else {
        voting = {
          needed: false,
          autoText: resolved ? resolved.text : null,
        };
      }
    }

    const myActorId = this.isTeamBasedMode() ? player.teamId : player.id;
    let myEvaluation = null;
    let joinedMidRound = false;
    if (this.phase === PHASES.EVALUATION && this.evaluationResult) {
      const entry = this.evaluationResult.items.find((i) => i.actorId === myActorId) || null;
      if (entry) {
        myEvaluation = {
          rawText: entry.rawText,
          matchedText: entry.matchedText,
          status: entry.status,
          basePoints: entry.basePoints,
          finalMultiplier: entry.finalMultiplier,
          jokerUsed: entry.jokerUsed,
          shieldUsed: entry.shieldUsed,
          shieldSavedCollision: entry.shieldSavedCollision,
          shieldSavedStreak: entry.shieldSavedStreak,
          streak: entry.streak,
          streakBonus: entry.streakBonus,
          points: entry.points,
          collisionCount: entry.collisionCount,
          collisionPercent: entry.collisionPercent,
          matchSource: entry.matchSource,
          missReason: entry.missReason || '',
          aiReason: entry.aiReason || '',
          aiModel: entry.aiModel || '',
          resolvedByGemini: Boolean(entry.resolvedByGemini),
          teamVoteChance: entry.teamVoteChance ?? null,
          weightedDraw: Boolean(entry.weightedDraw),
        };
      } else if (!this.skippedByVote) {
        joinedMidRound = true;
      }
    }

    const leaderboard = this.getLeaderboard({ includeTentative: this.phase === PHASES.EVALUATION });
    const myRankIndex = leaderboard.findIndex((row) => row.id === myActorId);
    const myRank = myRankIndex >= 0 ? myRankIndex + 1 : null;
    const myActorEntry = myRankIndex >= 0 ? leaderboard[myRankIndex] : null;

    const jokerAvailable =
      this.isTeamBasedMode()
        ? Boolean(this.teamState.get(player.teamId)?.jokerAvailable)
        : Boolean(player.jokerAvailable);
    const jokerActive = this.activeJokers.has(myActorId);
    const shieldAvailable =
      this.isTeamBasedMode()
        ? Boolean(this.teamState.get(player.teamId)?.shieldAvailable)
        : Boolean(player.shieldAvailable);
    const shieldActive = this.activeShields.has(myActorId);
    const hintAvailable =
      this.isTeamBasedMode()
        ? Boolean(this.teamState.get(player.teamId)?.hintAvailable)
        : Boolean(player.hintAvailable);
    const rawHint = this.activeHints.get(myActorId) || null;
    const myHint =
      rawHint && !this.revealedIndices.has(rawHint.answerIndex) ? rawHint : null;
    const committedScore = myActorEntry ? myActorEntry.score : player.score;
    const committedStreak = this.getActorStreak(
      myActorId,
      this.isTeamBasedMode() ? 'team' : 'player'
    );
    const boardSlots =
      question && this.phase !== PHASES.STANDINGS
        ? question.answers.map((ans, idx) => {
            const wasRevealed = this.revealedIndices.has(idx);
            const showOnEnd =
              this.showingRemaining &&
              (this.phase === PHASES.STEAL_ROUND_END ||
                (this.phase === PHASES.EVALUATION && this.skippedByVote));
            const visible = wasRevealed || showOnEnd;
            return {
              index: idx,
              rank: idx + 1,
              revealed: visible,
              unclaimed: !wasRevealed && showOnEnd,
              text: visible ? ans.text : null,
              points: visible ? ans.points : null,
            };
          })
        : [];
    const connectedPlayers = Array.from(this.players.values()).filter((p) => p.connected);

    const canProposeSkip =
      !this.skipVote &&
      !this.skipProposers.has(myActorId) &&
      (this.phase === PHASES.ANSWERING ||
        this.phase === PHASES.TEAM_VOTING ||
        STEAL_TIMED_PHASES.has(this.phase) ||
        (this.phase === PHASES.EVALUATION && !this.evaluationResult?.questionDone));

    const emptySubRounds = this.evaluationResult
      ? this.evaluationResult.emptySubRounds
      : this.committedEmptySubRounds;

    return {
      phase: this.phase,
      paused: this.paused,
      evaluatingSemantic: Boolean(this.evaluatingSemantic),
      pausedRemainingSec: this.paused ? Math.ceil(this.pausedRemainingMs / 1000) : 0,
      settings: {
        mode: this.settings.mode,
        stealAnswerMode: this.settings.stealAnswerMode,
        quipFrequency: this.settings.quipFrequency,
        detailHintMode: this.settings.detailHintMode,
        powerUpsEnabled: Boolean(this.settings.powerUpsEnabled),
        singlePowerUpPerTurn: Boolean(this.settings.singlePowerUpPerTurn),
        penultimateMultiplier: this.settings.penultimateMultiplier,
        finalMultiplier: this.settings.finalMultiplier,
        answerSeconds: this.settings.answerSeconds,
        votingSeconds: this.settings.votingSeconds,
        totalRounds: this.gameQuestions.length || this.settings.totalRounds,
        teamCount: this.settings.teamCount,
      },
      colorPalette: this.getColorPaletteState(),
      player: {
        id: player.id,
        name: player.name,
        color: player.color || '#22d3ee',
        isKing: this.kingPlayerId === player.id,
        teamId: player.teamId,
        teamName: team ? team.name : null,
        teamColor: team ? team.color : null,
        teamEmoji: team ? team.emoji : null,
        score: player.score,
        committedScore,
        streak: myActorEntry ? myActorEntry.streak : player.streak,
        committedStreak,
        jokerAvailable,
        jokerActive,
        shieldAvailable,
        shieldActive,
        hintAvailable,
        hintUsedThisTurn: this.subRoundHintUsers.has(myActorId),
        myHint,
        stats: { ...player.stats },
        submitted: this.submissions.has(player.id),
        submittedText: this.submissions.get(player.id) || null,
      },
      teams: activeTeams.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        emoji: t.emoji,
        memberCount: t.memberCount,
        score: t.score,
      })),
      round: {
        current: this.gameQuestions.length > 0 ? this.currentQuestionIndex + 1 : 0,
        total: this.gameQuestions.length || this.settings.totalRounds,
        subRound: this.subRound,
        maxSubRounds: this.settings.maxSubRounds,
        emptySubRounds,
        maxEmptySubRounds: 0,
        skippedByVote: this.skippedByVote,
        skipRefunded: this.skipRefunded,
        questionDone: Boolean(this.evaluationResult?.questionDone || this.questionEndedByHost),
        showingRemaining: this.showingRemaining,
        allRevealed: Boolean(question && this.revealedIndices.size >= question.answers.length),
        hasMoreQuestions: this.currentQuestionIndex + 1 < this.gameQuestions.length,
        multiplier: this.getCurrentRoundMultiplier(),
        isDoubleFinal: this.isDoubleFinalActive(),
      },
      question:
        question && this.phase !== PHASES.STANDINGS
          ? {
              id: question.id,
              text: question.question,
              answerHint: question.answerHint || '',
              detailLevel: Number.isInteger(question.detailLevel) ? question.detailLevel : 3,
              source: question.source || 'db',
              primarySource:
                question.primarySource ||
                (question.source === 'ai' ? 'AI redakce' : '30 otazek.txt (Co na to Češi)'),
              sourceDate: question.sourceDate || '',
            }
          : null,
      revealedAnswers,
      boardSlots,
      steal: this.buildStealView({ forHost: false, forPlayerId: playerId }),
      quip: this.phase === PHASES.EVALUATION ? null : this.currentQuip,
      banter: this.getPublicBanter(),
      questionRating: (() => {
        if (
          this.phase === PHASES.STEAL_ROUND_END &&
          question &&
          !this.skipRefunded
        ) {
          return {
            enabled: true,
            questionId: question.id,
            questionText: question.question,
            myRating: this.currentQuestionRatings.get(playerId) || {
              questionRating: null,
              answersRating: null,
              judgingRating: null,
            },
          };
        }
        if (
          this.phase === PHASES.EVALUATION &&
          question &&
          !this.skipRefunded &&
          Boolean(this.evaluationResult?.questionDone || this.questionEndedByHost)
        ) {
          return {
            enabled: true,
            questionId: question.id,
            questionText: question.question,
            myRating: this.currentQuestionRatings.get(playerId) || {
              questionRating: null,
              answersRating: null,
              judgingRating: null,
            },
          };
        }
        if (
          (this.phase === PHASES.STANDINGS || this.phase === PHASES.GAME_OVER) &&
          this.lastCompletedQuestion
        ) {
          return {
            enabled: true,
            questionId: this.lastCompletedQuestion.id,
            questionText: this.lastCompletedQuestion.question,
            myRating: this.lastCompletedRatings.get(playerId) || {
              questionRating: null,
              answersRating: null,
              judgingRating: null,
            },
          };
        }
        return null;
      })(),
      submissionStats: {
        submitted: connectedPlayers.filter((p) => this.submissions.has(p.id)).length,
        total: connectedPlayers.length,
      },
      leaderboard: leaderboard.map((row, idx) => ({
        rank: idx + 1,
        id: row.id,
        name: row.name,
        color: row.color || '#22d3ee',
        emoji: row.emoji || '●',
        score: row.score,
        previewScore: row.previewScore,
        streak: row.streak,
      })),
      myActorId,
      triedMisses: this.triedMisses.map((m) => m.text),
      timerEndsAt: this.timerEndsAt,
      timerDurationSec: this.timerDurationSec,
      voting,
      teamPowerUpVotes: this.getTeamPowerUpVoteSummaries(player.teamId, playerId),
      skipVote: this.getSkipVoteSummary(playerId),
      continueVote: this.getContinueVoteSummary(playerId),
      canProposeSkip,
      joinedMidRound,
      evaluation: myEvaluation,
      summary: {
        rank: myRank,
        totalActors: leaderboard.length,
        score: myActorEntry ? myActorEntry.previewScore : player.score,
        streak: myActorEntry ? myActorEntry.streak : player.streak,
        stats: myActorEntry ? myActorEntry.stats : { ...player.stats },
      },
    };
  }
}

module.exports = {
  GameEngine,
  PHASES,
  STEAL_TIMED_PHASES,
  STEAL_ANSWER_PHASES,
  TEAM_DEFS,
  TOPIC_TAGS,
  PLAYER_COLORS,
  MAX_SUB_ROUNDS,
  STREAK_BONUS_POINTS,
  STREAK_BONUS_INTERVAL,
  getCollisionPoints,
};
