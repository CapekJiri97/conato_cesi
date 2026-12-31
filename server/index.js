'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const { GameEngine, PHASES, STEAL_TIMED_PHASES, STEAL_ANSWER_PHASES } = require('./gameEngine');
const { getLanAddresses, generateQrDataUrl } = require('./network');
const { buildGlobalDictionary, suggestSpellings } = require('./matcher');
const { createDefaultTts } = require('./tts');
const { createDefaultSemanticMatcher } = require('./semanticMatcher');

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const DEFAULT_QUESTIONS_PATH = path.join(__dirname, '..', 'data', 'questions.json');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function loadQuestions(questionsPath = DEFAULT_QUESTIONS_PATH) {
  const raw = fs.readFileSync(questionsPath, 'utf8');
  return JSON.parse(raw);
}

function normalizePublicUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/\S+$/i.test(s)) return '';
  return s;
}

function createAppServer(options = {}) {
  const port = options.port !== undefined ? options.port : DEFAULT_PORT;
  const questionsPath = options.questionsPath || DEFAULT_QUESTIONS_PATH;
  const readOnlyQuestions = Boolean(options.readOnlyQuestions);
  const questions = options.questions || loadQuestions(questionsPath);
  let globalDict = buildGlobalDictionary(questions);
  const engineOpts = {
    ...(options.engineOptions || {}),
  };
  if (!readOnlyQuestions) {
    if (!engineOpts.playedHistoryPath) {
      engineOpts.playedHistoryPath = path.join(__dirname, '..', 'data', 'played_questions.json');
    }
    if (!engineOpts.ratingsPath) {
      engineOpts.ratingsPath = path.join(__dirname, '..', 'data', 'question_ratings.json');
    }
  }
  const engine = new GameEngine(questions, engineOpts);
  const localTts = options.tts || createDefaultTts();
  const semanticMatcher =
    options.semanticMatcher ||
    createDefaultSemanticMatcher({ persistCache: !readOnlyQuestions });
  let publicUrl = normalizePublicUrl(options.publicUrl || process.env.PUBLIC_URL || '');

  const app = express();
  app.set('trust proxy', 1);
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: false },
  });

  function setPublicUrl(url) {
    publicUrl = normalizePublicUrl(url);
    io.to('host').emit('host:networkUpdated', { publicUrl: publicUrl || null });
    return publicUrl;
  }

  function getPublicUrl() {
    return publicUrl;
  }

  app.use(express.static(PUBLIC_DIR));
  const MUSIC_DIR = path.join(__dirname, '..', 'music');
  if (fs.existsSync(MUSIC_DIR)) {
    app.use('/music', express.static(MUSIC_DIR));
  }

  app.get(['/', '/play'], (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
  });

  app.get('/host', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'host.html'));
  });

  app.get('/api/info', async (req, res) => {
    try {
      const addr = server.address();
      const activePort = addr && typeof addr === 'object' ? addr.port : port;
      const addresses = getLanAddresses();
      const requestedIp = typeof req.query.ip === 'string' ? req.query.ip : null;
      const urls = addresses.map((a) => ({
        name: a.name,
        address: a.address,
        url: `http://${a.address}:${activePort}`,
        isPublic: false,
      }));
      if (publicUrl) {
        urls.unshift({
          name: '🌐 Online tunel (mimo Wi-Fi)',
          address: publicUrl,
          url: publicUrl,
          isPublic: true,
        });
      }
      const selected =
        urls.find((u) => u.address === requestedIp || u.url === requestedIp) || urls[0];
      const primaryUrl = selected ? selected.url : `http://127.0.0.1:${activePort}`;
      const qrDataUrl = await generateQrDataUrl(primaryUrl);
      res.json({
        port: activePort,
        selectedIp: selected ? selected.address : '127.0.0.1',
        primaryUrl,
        publicUrl: publicUrl || null,
        urls,
        qrDataUrl,
      });
    } catch {
      res.status(500).json({ error: 'Nepodařilo se načíst síťové informace.' });
    }
  });

  app.get('/api/tts/status', (_req, res) => {
    res.json(localTts.getStatus());
  });

  app.get('/api/matcher/status', (_req, res) => {
    res.json(semanticMatcher.getStatus());
  });

  app.get('/api/colors', (_req, res) => {
    res.json(engine.getColorPaletteState());
  });

  app.get('/api/export/matcher-log.csv', (_req, res) => {
    const csv = semanticMatcher.exportLogCsv();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="co-na-to-cesi-ai-log-${stamp}.csv"`);
    res.set('Cache-Control', 'no-store');
    res.send(csv);
  });

  const ttsStatsPath =
    !readOnlyQuestions
      ? options.ttsStatsPath || path.join(__dirname, '..', 'data', 'tts_stats.json')
      : null;
  let ttsStats = { entries: {} };
  let ttsStatsSaveTimer = null;

  if (ttsStatsPath && fs.existsSync(ttsStatsPath)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(ttsStatsPath, 'utf8'));
      if (loaded && typeof loaded.entries === 'object' && loaded.entries) {
        ttsStats.entries = loaded.entries;
      }
    } catch {
      ttsStats = { entries: {} };
    }
  }

  function recordTtsPlay(text, preset, result) {
    if (!ttsStatsPath || !text) return;
    const src = String(result?.source || 'piper');
    const voice =
      src === 'disk' || src === 'cache'
        ? preset === 'tomi'
          ? 'tomi_mp3'
          : `${preset}_cache`
        : src === 'edge'
          ? 'antonin_edge'
          : 'piper_offline';
    const key = `${voice}::${text}`;
    const now = new Date().toISOString();
    if (!ttsStats.entries[key]) {
      ttsStats.entries[key] = {
        voice,
        preset,
        source: src,
        text,
        count: 0,
        firstPlayedAt: now,
        lastPlayedAt: now,
      };
    }
    ttsStats.entries[key].count += 1;
    ttsStats.entries[key].lastPlayedAt = now;

    if (!ttsStatsSaveTimer) {
      ttsStatsSaveTimer = setTimeout(() => {
        ttsStatsSaveTimer = null;
        try {
          const all = Object.values(ttsStats.entries).sort((a, b) => b.count - a.count);
          const byVoice = {};
          let totalPlays = 0;
          for (const e of all) {
            totalPlays += e.count;
            byVoice[e.voice] = (byVoice[e.voice] || 0) + e.count;
          }
          const dir = path.dirname(ttsStatsPath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(
            ttsStatsPath,
            JSON.stringify(
              {
                updatedAt: new Date().toISOString(),
                summary: { totalPlays, uniqueTexts: all.length, byVoice },
                entries: ttsStats.entries,
              },
              null,
              2
            ) + '\n',
            'utf8'
          );
        } catch {
          // Non-fatal
        }
      }, 500);
      if (typeof ttsStatsSaveTimer.unref === 'function') ttsStatsSaveTimer.unref();
    }
  }

  app.get('/api/tts', async (req, res) => {
    const text = typeof req.query.text === 'string' ? req.query.text.trim() : '';
    const preset = typeof req.query.preset === 'string' ? req.query.preset.trim() : 'tomi';
    if (!text) {
      res.status(400).json({ error: 'Chybí text pro syntézu.' });
      return;
    }
    if (!localTts.isAvailable()) {
      res.status(503).json({ error: 'Lokální Piper TTS není dostupný.' });
      return;
    }
    try {
      const result = await localTts.synthesize(text, { preset });
      recordTtsPlay(text, preset, result);
      res.set('Content-Type', result.contentType || 'audio/wav');
      res.set('Cache-Control', 'private, max-age=3600');
      res.set('X-TTS-Cache', result.cached ? 'HIT' : 'MISS');
      res.set('X-TTS-Source', result.source || 'piper');
      res.send(result.audio || result.wav);
    } catch {
      res.status(500).json({ error: 'Syntéza řeči selhala.' });
    }
  });

  app.get('/api/audio-manifest', (_req, res) => {
    const audioDir = path.join(__dirname, '..', 'public', 'audio');
    const files = {};
    const music = {};
    try {
      if (fs.existsSync(audioDir)) {
        const entries = fs.readdirSync(audioDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (!['.mp3', '.wav', '.ogg', '.m4a', '.webm'].includes(ext)) continue;
          const base = path.basename(entry.name, ext).toLowerCase();
          if (base && !files[base]) {
            files[base] = `/audio/${encodeURIComponent(entry.name)}`;
          }
        }
      }
      if (fs.existsSync(MUSIC_DIR)) {
        const entries = fs.readdirSync(MUSIC_DIR, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (!['.mp3', '.wav', '.ogg', '.m4a', '.webm'].includes(ext)) continue;
          music[entry.name] = `/music/${encodeURIComponent(entry.name)}`;
        }
      }
    } catch {
      // Non-fatal: return empty manifest
    }
    res.json({ ok: true, files, music });
  });

  const TIMED_PHASES = new Set([
    PHASES.ANSWERING,
    PHASES.TEAM_VOTING,
    ...STEAL_TIMED_PHASES,
  ]);

  let phaseTimer = null;
  let buzzReadyTimer = null;
  let spotlightSync = null;
  let evalSeq = 0;

  function cancelPendingSemanticEval() {
    evalSeq += 1;
    engine.evaluatingSemantic = false;
  }

  async function resolveStealGuessAsync() {
    const pg = engine.steal?.pendingGuess;
    const question = engine.getCurrentQuestion();
    if (!pg || !question) return;

    const mySeq = ++evalSeq;
    const canRunSemantic =
      semanticMatcher &&
      (semanticMatcher.hasGemini() || semanticMatcher.hasOnnx());
    const evalMeta = {
      round: engine.currentQuestionIndex >= 0 ? engine.currentQuestionIndex + 1 : '',
      subRound: 1,
    };

    if (!pg.isTimeout && pg.needsVerification && canRunSemantic) {
      clearPhaseTimer();
      engine.evaluatingSemantic = true;
      engine.timerEndsAt = null;
      engine.timerDurationSec = 0;
      broadcastState();

      try {
        const updates = await semanticMatcher.resolveEntries(question, [pg], evalMeta);
        if (mySeq !== evalSeq || !engine.evaluatingSemantic) return;
        engine.evaluatingSemantic = false;
        engine.resolveStealGuess({ semanticUpdate: updates.get(pg.actorId) || null });
        schedulePhaseTimer();
        broadcastState();
      } catch {
        if (mySeq !== evalSeq || !engine.evaluatingSemantic) return;
        engine.evaluatingSemantic = false;
        engine.resolveStealGuess();
        schedulePhaseTimer();
        broadcastState();
      }
      return;
    }

    if (pg.rawText && semanticMatcher) {
      semanticMatcher.resolveEntries(question, [pg], evalMeta).catch(() => {});
    }
    engine.resolveStealGuess();
    schedulePhaseTimer();
    broadcastState();
  }

  function runStealPhaseTimeout() {
    if (engine.evaluatingSemantic) return;
    clearPhaseTimer();
    if (engine.phase === PHASES.FACEOFF_BUZZ) {
      engine.forceFinishFaceoffBuzz();
      schedulePhaseTimer();
      broadcastState();
    } else if (engine.phase === PHASES.PLAY_OR_PASS) {
      engine.finishPlayOrPass();
      schedulePhaseTimer();
      broadcastState();
    } else if (engine.isStealTeamMultiSubmitPhase()) {
      const res = engine.finishStealTeamSubmissions();
      if (res.action === 'evaluate') {
        resolveStealGuessAsync();
      } else {
        schedulePhaseTimer();
        broadcastState();
      }
    } else if (engine.phase === PHASES.STEAL_TEAM_DECIDE) {
      const res = engine.finalizeStealTeamDecision();
      if (res.ok && res.action === 'evaluate') {
        resolveStealGuessAsync();
      } else {
        broadcastState();
      }
    } else if (STEAL_ANSWER_PHASES.has(engine.phase)) {
      const res = engine.prepareStealGuess(null, '', { isTimeout: true });
      if (res.ok) {
        resolveStealGuessAsync();
      } else {
        broadcastState();
      }
    }
  }

  async function finalizeEvaluationAsync(prevPhase) {
    const question = engine.getCurrentQuestion();
    const mySeq = ++evalSeq;
    const canRunSemantic =
      semanticMatcher &&
      (semanticMatcher.hasGemini() || semanticMatcher.hasOnnx());

    const evalMeta = {
      round: engine.currentQuestionIndex >= 0 ? engine.currentQuestionIndex + 1 : '',
      subRound: engine.subRound,
    };

    if (
      engine.phase !== PHASES.EVALUATION ||
      !question ||
      !canRunSemantic ||
      !engine.hasPendingSemanticVerification()
    ) {
      // Still record Layer-1-certain entries into the CSV diagnostic log (0 ms, no ONNX/Gemini call)
      if (engine.phase === PHASES.EVALUATION && question && semanticMatcher && !engine.hasPendingSemanticVerification()) {
        semanticMatcher.resolveEntries(question, engine.evaluationEntries, evalMeta).catch(() => {});
      }
      engine.evaluatingSemantic = false;
      broadcastState();
      return;
    }

    // Hold visual phase on previous screen with evaluatingSemantic=true while Layer 2/3 resolves
    engine.phase = prevPhase;
    engine.evaluatingSemantic = true;
    engine.timerEndsAt = null;
    engine.timerDurationSec = 0;
    broadcastState();

    try {
      const updates = await semanticMatcher.resolveEntries(question, engine.evaluationEntries, evalMeta);
      if (mySeq !== evalSeq || !engine.evaluatingSemantic) return;
      engine.phase = PHASES.EVALUATION;
      engine.evaluatingSemantic = false;
      engine.applySemanticMatches(updates);
      broadcastState();
    } catch {
      if (mySeq !== evalSeq || !engine.evaluatingSemantic) return;
      engine.phase = PHASES.EVALUATION;
      engine.evaluatingSemantic = false;
      engine.recomputeEvaluation();
      engine.refreshQuip();
      broadcastState();
    }
  }

  function runFinishAnswering() {
    if (engine.evaluatingSemantic) return;
    clearPhaseTimer();
    clearSpotlightSync();
    const res = engine.finishAnswering();
    if (res.ok && res.phase === PHASES.EVALUATION) {
      finalizeEvaluationAsync(PHASES.ANSWERING);
    } else {
      schedulePhaseTimer();
      broadcastState();
    }
  }

  function runFinishTeamVoting() {
    if (engine.evaluatingSemantic) return;
    clearPhaseTimer();
    clearSpotlightSync();
    const res = engine.finishTeamVoting();
    if (res.ok && res.phase === PHASES.EVALUATION) {
      finalizeEvaluationAsync(PHASES.TEAM_VOTING);
    } else {
      broadcastState();
    }
  }

  function isHostConnected() {
    const room = io.sockets.adapter.rooms.get('host');
    return Boolean(room && room.size > 0);
  }

  function clearSpotlightSync() {
    spotlightSync = null;
  }

  function clearPhaseTimer() {
    if (phaseTimer) {
      clearTimeout(phaseTimer);
      phaseTimer = null;
    }
    if (buzzReadyTimer) {
      clearTimeout(buzzReadyTimer);
      buzzReadyTimer = null;
    }
  }

  function schedulePhaseTimer() {
    clearPhaseTimer();
    if (engine.paused || !engine.timerEndsAt) return;
    if (!TIMED_PHASES.has(engine.phase)) return;

    if (engine.phase === PHASES.FACEOFF_BUZZ && engine.steal?.buzzReadyAt) {
      const waitMs = engine.steal.buzzReadyAt - Date.now();
      if (waitMs > 0) {
        buzzReadyTimer = setTimeout(() => {
          buzzReadyTimer = null;
          if (!engine.paused && engine.phase === PHASES.FACEOFF_BUZZ) {
            broadcastState();
          }
        }, waitMs + 20);
      }
    }

    const delay = Math.max(0, engine.timerEndsAt - Date.now()) + 150;
    phaseTimer = setTimeout(() => {
      phaseTimer = null;
      if (engine.paused || engine.evaluatingSemantic) return;
      if (engine.phase === PHASES.ANSWERING) {
        runFinishAnswering();
      } else if (engine.phase === PHASES.TEAM_VOTING) {
        runFinishTeamVoting();
      } else if (STEAL_TIMED_PHASES.has(engine.phase)) {
        runStealPhaseTimeout();
      }
    }, delay);
  }

  function broadcastState() {
    const hostState = engine.getHostState();
    io.to('host').emit('host:state', hostState);
    io.to('tv').emit('host:state', hostState);
    const hostConnected = isHostConnected();
    for (const player of engine.players.values()) {
      if (player.connected && player.socketId) {
        const pState = engine.getPlayerState(player.id);
        if (pState) {
          pState.hostConnected = hostConnected;
          pState.spotlightSync = spotlightSync;
          io.to(player.socketId).emit('player:state', pState);
        }
      }
    }
  }

  io.on('connection', (socket) => {
    socket.on('host:join', (ack) => {
      socket.data.role = 'host';
      socket.join('host');
      const state = engine.getHostState();
      socket.emit('host:state', state);
      if (typeof ack === 'function') ack({ ok: true, state });
    });

    socket.on('tv:join', (ack) => {
      socket.data.role = 'tv';
      socket.join('tv');
      const state = engine.getHostState();
      socket.emit('host:state', state);
      if (typeof ack === 'function') ack({ ok: true, state });
    });

    socket.on('host:updateSettings', (patch, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.updateSettings(patch);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:resetHistory', (ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.resetQuestionHistory();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:kickPlayer', ({ playerId } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.kickPlayer(playerId);
      if (res.ok && res.socketId) {
        io.to(res.socketId).emit('player:kicked');
        const targetSocket = io.sockets.sockets.get(res.socketId);
        if (targetSocket) {
          targetSocket.data.playerId = null;
        }
      }
      broadcastState();
      if (typeof ack === 'function') ack({ ok: res.ok, error: res.error });
    });

    socket.on('host:setKing', ({ playerId } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.setKing(playerId);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:movePlayerTeam', ({ playerId, teamId } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.setPlayerTeam(playerId, teamId);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:updateTeam', ({ teamId, name, color } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.updateTeam(teamId, { name, color });
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:setOnnxProfile', async ({ profileId } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const res = await semanticMatcher.setOnnxProfile(profileId);
      io.to('host').emit('matcher:status', semanticMatcher.getStatus());
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:startGame', (ack) => {
      if (socket.data.role !== 'host') return;
      cancelPendingSemanticEval();
      clearSpotlightSync();
      semanticMatcher.clearLog();
      const res = engine.startGame();
      if (res.ok) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:togglePause', (ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.togglePause();
      if (res.ok) {
        if (res.paused) clearPhaseTimer();
        else schedulePhaseTimer();
      }
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:setTtsActive', ({ active } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const wasWaiting = Boolean(engine.steal?.awaitingSpeech);
      engine.setHostTtsActive(Boolean(active));
      if (wasWaiting && !engine.steal?.awaitingSpeech) {
        schedulePhaseTimer();
        broadcastState();
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('host:faceoffSpeechDone', (_payload, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.releaseFaceoffBuzzAfterSpeech();
      if (res.ok) {
        schedulePhaseTimer();
        broadcastState();
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:forceEndPhase', (ack) => {
      if (socket.data.role !== 'host') return;
      if (engine.evaluatingSemantic) {
        if (typeof ack === 'function') ack({ ok: true });
        return;
      }
      if (engine.phase === PHASES.ANSWERING) {
        runFinishAnswering();
        if (typeof ack === 'function') ack({ ok: true });
      } else if (engine.phase === PHASES.TEAM_VOTING) {
        runFinishTeamVoting();
        if (typeof ack === 'function') ack({ ok: true });
      } else if (STEAL_TIMED_PHASES.has(engine.phase)) {
        runStealPhaseTimeout();
        if (typeof ack === 'function') ack({ ok: true });
      } else {
        if (typeof ack === 'function') ack({ ok: false });
      }
    });

    socket.on('host:stealOverride', ({ answerIndex } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      if (engine.evaluatingSemantic) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Právě probíhá vyhodnocení.' });
        return;
      }
      clearPhaseTimer();
      const res = engine.overrideLastStealAction(answerIndex);
      if (res.ok && TIMED_PHASES.has(engine.phase)) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:stealDecision', ({ choice } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      if (engine.phase !== PHASES.PLAY_OR_PASS) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Teď se nerozhoduje.' });
        return;
      }
      clearPhaseTimer();
      const res = engine.finishPlayOrPass(choice);
      if (res.ok && TIMED_PHASES.has(engine.phase)) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:overrideAnswer', ({ actorId, override } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.setHostOverride(actorId, override);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:saveAlias', ({ answerIndex, rawAlias } = {}, ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.addAliasToCurrentQuestion(answerIndex, rawAlias);
      if (res.ok && res.added) {
        if (!readOnlyQuestions) {
          try {
            fs.writeFileSync(
              questionsPath,
              JSON.stringify(engine.allQuestions, null, 2) + '\n',
              'utf8'
            );
          } catch {
            if (typeof ack === 'function') {
              ack({ ok: false, error: 'Uloženo jen v paměti (chyba zápisu na disk).' });
            }
            return;
          }
        }
        globalDict = buildGlobalDictionary(engine.allQuestions);
        engine.recomputeEvaluation();
      }
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:revealRemaining', (ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.revealRemainingAnswers();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:spotlightSync', (payload, ack) => {
      if (socket.data.role !== 'host') return;
      spotlightSync = payload && typeof payload === 'object' ? payload : null;
      io.emit('player:spotlightSync', { spotlightSync, hostConnected: true });
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('host:nextQuip', (ack) => {
      if (socket.data.role !== 'host') return;
      const quip = engine.refreshQuip();
      broadcastState();
      if (typeof ack === 'function') ack({ ok: true, quip });
    });

    socket.on('host:skipBanter', (ack) => {
      if (socket.data.role !== 'host') return;
      const res = engine.skipBanter();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:advance', (ack) => {
      if (socket.data.role !== 'host') return;
      clearPhaseTimer();
      clearSpotlightSync();
      const res =
        engine.phase === PHASES.STANDINGS
          ? engine.startNextQuestion()
          : engine.phase === PHASES.STEAL_ROUND_END
            ? engine.advanceFromStealRoundEnd()
            : engine.advanceFromEvaluation({ forceEndQuestion: false });
      if (res.ok && TIMED_PHASES.has(res.phase)) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:endQuestion', (ack) => {
      if (socket.data.role !== 'host') return;
      clearPhaseTimer();
      clearSpotlightSync();
      const res = engine.advanceFromEvaluation({ forceEndQuestion: true });
      if (res.ok) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('host:resetLobby', (ack) => {
      if (socket.data.role !== 'host') return;
      cancelPendingSemanticEval();
      clearPhaseTimer();
      clearSpotlightSync();
      const res = engine.resetToLobby();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    // Player events
    socket.on('player:join', ({ name, token, teamId, color } = {}, ack) => {
      const res = engine.joinPlayer({
        name,
        token,
        teamId,
        color,
        socketId: socket.id,
      });
      if (!res.ok) {
        if (typeof ack === 'function') ack(res);
        return;
      }
      socket.data.role = 'player';
      socket.data.playerId = res.player.id;
      broadcastState();
      io.emit('lobby:colors', engine.getColorPaletteState());
      if (typeof ack === 'function') {
        const pState = engine.getPlayerState(res.player.id);
        if (pState) {
          pState.hostConnected = isHostConnected();
          pState.spotlightSync = spotlightSync;
        }
        ack({
          ok: true,
          token: res.player.token,
          playerId: res.player.id,
          reconnected: res.reconnected,
          state: pState,
        });
      }
    });

    socket.on('player:setColor', ({ color } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.setPlayerColor(playerId, color);
      if (res.ok) {
        broadcastState();
        io.emit('lobby:colors', engine.getColorPaletteState());
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:selectTeam', ({ teamId } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.setPlayerTeam(playerId, teamId);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:rename', ({ name } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.renamePlayer(playerId, name);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:toggleJoker', (ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.toggleJoker(playerId);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:toggleShield', (ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.toggleShield(playerId);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:useHint', (ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.useHint(playerId);
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:suggest', async ({ text } = {}, ack) => {
      const t0 = Date.now();
      const clean = typeof text === 'string' ? text.trim() : '';
      const mySeq = (socket.data.suggestSeq || 0) + 1;
      socket.data.suggestSeq = mySeq;

      const suggestions = suggestSpellings(clean, globalDict, 3);
      let duplicateWarning = engine.checkDuplicateGuess(clean);
      let dupSource = duplicateWarning ? 'lexical' : '';

      const question = engine.getCurrentQuestion();
      if (
        !duplicateWarning &&
        clean.length >= 3 &&
        (engine.phase === PHASES.ANSWERING || STEAL_ANSWER_PHASES.has(engine.phase)) &&
        question &&
        semanticMatcher &&
        semanticMatcher.hasOnnx()
      ) {
        const semDup = await semanticMatcher.checkSemanticDuplicate(
          question,
          engine.revealedIndices,
          engine.triedMisses,
          clean
        );
        if (socket.data.suggestSeq !== mySeq) return; // superseded by newer typing
        if (semDup) {
          duplicateWarning = semDup;
          dupSource = 'onnx';
        }
      }

      if (clean.length >= 3 && question && semanticMatcher) {
        const player = socket.data.playerId ? engine.players.get(socket.data.playerId) : null;
        semanticMatcher.recordLog({
          event_type: 'suggest',
          round: engine.currentQuestionIndex >= 0 ? engine.currentQuestionIndex + 1 : '',
          sub_round: engine.subRound,
          question_id: question.id,
          question_text: question.question,
          actor_label: player ? player.name : socket.data.playerId || '',
          input_text: clean,
          resolved_layer: dupSource ? `dup_${dupSource}` : suggestions.length > 0 ? 'spell_suggest' : 'clean',
          onnx_profile: semanticMatcher.enableOnnx ? semanticMatcher.getOnnxProfile().id : 'disabled',
          onnx_top_sim: duplicateWarning && duplicateWarning.score ? duplicateWarning.score : '',
          spell_suggestions: suggestions.join(' | '),
          duplicate_warning_type: duplicateWarning ? duplicateWarning.type : '',
          duplicate_warning_source: dupSource,
          duplicate_warning_text: duplicateWarning ? duplicateWarning.text : '',
          latency_ms: Date.now() - t0,
        });
      }

      if (typeof ack === 'function') ack({ suggestions, duplicateWarning });
    });

    socket.on('player:buzz', (ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      if (engine.evaluatingSemantic) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Právě probíhá vyhodnocení.' });
        return;
      }
      clearPhaseTimer();
      const res = engine.buzzFaceoff(playerId);
      if (res.ok) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:playOrPass', ({ choice } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.submitPlayOrPass(playerId, choice);
      if (res.ok && res.resolved !== 'pending') {
        clearPhaseTimer();
        schedulePhaseTimer();
      }
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:stealDecide', ({ optionIndex } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      if (engine.evaluatingSemantic) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Právě probíhá vyhodnocení.' });
        return;
      }
      const res = engine.submitStealTeamDecision(playerId, optionIndex);
      if (res.ok && res.resolved) {
        clearPhaseTimer();
        resolveStealGuessAsync();
      } else {
        broadcastState();
      }
      if (typeof ack === 'function') ack({ ok: res.ok, resolved: res.resolved, error: res.error });
    });

    socket.on('player:submitAnswer', ({ text } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      if (engine.evaluatingSemantic) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Právě probíhá vyhodnocení.' });
        return;
      }
      if (engine.isStealTeamMultiSubmitPhase()) {
        const res = engine.submitStealTeamProposal(playerId, text);
        if (res.ok && res.allSubmitted) {
          clearPhaseTimer();
          const fin = engine.finishStealTeamSubmissions();
          if (fin.action === 'evaluate') {
            resolveStealGuessAsync();
          } else {
            schedulePhaseTimer();
            broadcastState();
          }
        } else {
          broadcastState();
        }
        if (typeof ack === 'function') ack({ ok: res.ok, error: res.error });
        return;
      }
      if (engine.settings.mode === 'steal' && STEAL_ANSWER_PHASES.has(engine.phase)) {
        const res = engine.prepareStealGuess(playerId, text);
        if (res.ok) {
          resolveStealGuessAsync();
        }
        if (typeof ack === 'function') ack({ ok: res.ok, error: res.error });
        return;
      }
      const res = engine.submitAnswer(playerId, text);
      if (res.ok && res.allSubmitted) {
        runFinishAnswering();
      } else {
        broadcastState();
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:submitVote', ({ optionIndex } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      if (engine.evaluatingSemantic) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Právě probíhá vyhodnocení.' });
        return;
      }
      const res = engine.submitTeamVote(playerId, optionIndex);
      if (res.ok && res.allVoted) {
        runFinishTeamVoting();
      } else {
        broadcastState();
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:proposeSkip', (arg1, arg2) => {
      const hasPayload = arg1 && typeof arg1 === 'object' && typeof arg1 !== 'function';
      const mode = hasPayload ? arg1.mode || 'auto' : 'auto';
      const ack = typeof arg1 === 'function' ? arg1 : arg2;
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.proposeSkip(playerId, mode);
      if (res.ok && res.resolved === 'passed') {
        cancelPendingSemanticEval();
        clearPhaseTimer();
        clearSpotlightSync();
      }
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:rateQuestion', ({ questionRating, answersRating, judgingRating } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.rateCurrentQuestion(playerId, {
        questionRating,
        answersRating,
        judgingRating,
      });
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:answerBanter', ({ key } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.answerBanter(playerId, key);
      if (res.ok) broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:votePowerUp', ({ type, agree } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.voteTeamPowerUp(playerId, type, agree);
      if (engine.phase === PHASES.TEAM_VOTING && res.ok && res.allTeamVotesDone) {
        runFinishTeamVoting();
      } else {
        broadcastState();
      }
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:voteContinue', ({ vote } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.voteContinue(playerId, vote);
      if (res.ok && res.passed) {
        if (
          engine.phase === PHASES.EVALUATION &&
          isHostConnected() &&
          spotlightSync &&
          !spotlightSync.done
        ) {
          engine.continueVotes.clear();
          io.to('host').emit('host:spotlightAction', { action: 'skip' });
        } else {
          clearPhaseTimer();
          clearSpotlightSync();
          if (engine.phase === PHASES.STANDINGS) {
            const adv = engine.startNextQuestion();
            if (adv.ok && TIMED_PHASES.has(adv.phase)) schedulePhaseTimer();
          } else if (engine.phase === PHASES.STEAL_ROUND_END) {
            const adv = engine.advanceFromStealRoundEnd();
            if (adv.ok && TIMED_PHASES.has(adv.phase)) schedulePhaseTimer();
          } else if (engine.phase === PHASES.EVALUATION) {
            const adv = engine.advanceFromEvaluation({ forceEndQuestion: false });
            if (adv.ok && adv.phase === PHASES.ANSWERING) schedulePhaseTimer();
          } else if (engine.phase === PHASES.GAME_OVER) {
            engine.resetToLobby();
          }
        }
      }
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('player:voteSkip', ({ agree } = {}, ack) => {
      const playerId = socket.data.playerId;
      if (!playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Nejsi připojen.' });
        return;
      }
      const res = engine.voteSkip(playerId, agree);
      if (res.ok && res.resolved === 'passed') {
        cancelPendingSemanticEval();
        clearPhaseTimer();
        clearSpotlightSync();
      }
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    // ==================== KING (PHONE CONTROLLER) EVENTS ====================
    function requireKing(ack) {
      if (!engine.isKing(socket.data.playerId)) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Toto může ovládat jen král hry 👑.' });
        return false;
      }
      return true;
    }

    socket.on('king:startGame', (ack) => {
      if (!requireKing(ack)) return;
      cancelPendingSemanticEval();
      clearSpotlightSync();
      semanticMatcher.clearLog();
      const res = engine.startGame();
      if (res.ok) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:togglePause', (ack) => {
      if (!requireKing(ack)) return;
      const res = engine.togglePause();
      if (res.ok) {
        if (res.paused) clearPhaseTimer();
        else schedulePhaseTimer();
      }
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:forceEndPhase', (ack) => {
      if (!requireKing(ack)) return;
      if (engine.evaluatingSemantic) {
        if (typeof ack === 'function') ack({ ok: true });
        return;
      }
      if (engine.phase === PHASES.ANSWERING) {
        runFinishAnswering();
        if (typeof ack === 'function') ack({ ok: true });
      } else if (engine.phase === PHASES.TEAM_VOTING) {
        runFinishTeamVoting();
        if (typeof ack === 'function') ack({ ok: true });
      } else if (STEAL_TIMED_PHASES.has(engine.phase)) {
        runStealPhaseTimeout();
        if (typeof ack === 'function') ack({ ok: true });
      } else {
        if (typeof ack === 'function') ack({ ok: false });
      }
    });

    socket.on('king:stealDecision', ({ choice } = {}, ack) => {
      if (!requireKing(ack)) return;
      if (engine.phase !== PHASES.PLAY_OR_PASS) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Teď se nerozhoduje.' });
        return;
      }
      clearPhaseTimer();
      const res = engine.finishPlayOrPass(choice);
      if (res.ok && TIMED_PHASES.has(engine.phase)) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:revealRemaining', (ack) => {
      if (!requireKing(ack)) return;
      const res = engine.revealRemainingAnswers();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:advance', (ack) => {
      if (!requireKing(ack)) return;
      clearPhaseTimer();
      clearSpotlightSync();
      const res =
        engine.phase === PHASES.STANDINGS
          ? engine.startNextQuestion()
          : engine.phase === PHASES.STEAL_ROUND_END
            ? engine.advanceFromStealRoundEnd()
            : engine.advanceFromEvaluation({ forceEndQuestion: false });
      if (res.ok && TIMED_PHASES.has(res.phase)) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:endQuestion', (ack) => {
      if (!requireKing(ack)) return;
      clearPhaseTimer();
      clearSpotlightSync();
      const res = engine.advanceFromEvaluation({ forceEndQuestion: true });
      if (res.ok && res.phase === PHASES.ANSWERING) schedulePhaseTimer();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:resetLobby', (ack) => {
      if (!requireKing(ack)) return;
      cancelPendingSemanticEval();
      clearPhaseTimer();
      clearSpotlightSync();
      const res = engine.resetToLobby();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:skipBanter', (ack) => {
      if (!requireKing(ack)) return;
      const res = engine.skipBanter();
      broadcastState();
      if (typeof ack === 'function') ack(res);
    });

    socket.on('king:spotlightAction', ({ action } = {}, ack) => {
      if (!requireKing(ack)) return;
      if (action === 'next' || action === 'skip' || action === 'closeQuip') {
        io.to('host').emit('host:spotlightAction', { action });
        if (typeof ack === 'function') ack({ ok: true });
      } else {
        if (typeof ack === 'function') ack({ ok: false });
      }
    });

    socket.on('disconnect', () => {
      if (socket.data.role === 'player' && socket.data.playerId) {
        engine.disconnectSocket(socket.id);
        broadcastState();
      } else if (socket.data.role === 'host' && !isHostConnected()) {
        const wasWaiting = Boolean(engine.steal?.awaitingSpeech);
        engine.setHostTtsActive(false);
        if (wasWaiting && engine.phase === PHASES.FACEOFF_BUZZ) {
          schedulePhaseTimer();
          broadcastState();
        }
      }
    });
  });

  function close() {
    cancelPendingSemanticEval();
    clearPhaseTimer();
    return new Promise((resolve) => {
      io.close(() => {
        if (server.listening) {
          if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          server.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
  }

  return { app, server, io, engine, semanticMatcher, close, port, setPublicUrl, getPublicUrl };
}

if (require.main === module) {
  const instance = createAppServer();
  instance.server.listen(instance.port, '0.0.0.0', () => {
    const addrs = getLanAddresses();
    const primary = addrs[0];
    const mStatus = instance.semanticMatcher.getStatus();
    instance.semanticMatcher.warmup();
    console.log('');
    console.log('╔═════════════════════════════════════════════╗');
    console.log('║    CO NA TO ČEŠI — Párty hra spuštěna!      ║');
    console.log('╠═════════════════════════════════════════════╣');
    console.log(`║ Host (notebook): http://localhost:${instance.port}/host`);
    console.log(`║ Hráči (Wi-Fi):   http://${primary.address}:${instance.port}`);
    console.log(`║ AI rozhodčí:     ${mStatus.modeLabel}`);
    if (addrs.length > 1) {
      for (const a of addrs.slice(1)) {
        console.log(`║ Další IP (${a.name}): http://${a.address}:${instance.port}`);
      }
    }
    console.log('╟─────────────────────────────────────────────╢');
    console.log('║ Tip: Povol Node.js ve Windows Firewall.     ║');
    console.log('╚═════════════════════════════════════════════╝');
    console.log('');
  });
}

module.exports = { createAppServer, loadQuestions };
