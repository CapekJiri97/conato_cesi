import { sound } from './sound.js';
import { startConfetti, stopConfetti } from './confetti.js';
import { tts } from './tts.js';
import { renderScoreChart } from './chart.js';
import { enableWakeLock } from './wakeLock.js';

enableWakeLock();

const RULES_KEY = 'cntc_rules_seen';
const SPOTLIGHT_DURATION_MS = 3400; // Snappy per-player/miss reveal
const SPOTLIGHT_COLLISION_MS = 5400; // Grouped collision reveal
const AUTO_ADVANCE_SEC = 10;
const _params = new URLSearchParams(window.location.search);
const IS_SPECTATOR_TV = _params.get('tv') === '1' || _params.get('spectator') === '1';
const socket = io();

tts.onSpeakingChange = (speaking) => sound.setMusicDucking(speaking);

let currentState = null;
let lastPhase = null;
let lastRoundNum = 0;
let lastPlayerCount = 0;
let lastTickSec = null;
let timerInterval = null;
let lastStealScores = { 'team-blue': 0, 'team-red': 0 };
let lastStealLeadAnnouncedRound = null;

// Spotlight step-by-step evaluation reveal state
let spotlightKey = null;
let spotlightSteps = [];
let spotlightIndex = 0;
let spotlightDone = false;
let spotlightTimer = null;
let spotlightProgressInterval = null;

let popupTimer = null;
let popupDelayTimer = null;
let lastSpokenQuestionKey = null;
let lastSpokenBanterAskKey = null;
let lastSpokenBanterReactionKey = null;
let lastSkippedBanterKey = null;

// 10-second auto-continue countdown state (EVALUATION recap + STANDINGS)
let autoAdvanceInterval = null;
let autoAdvanceDeadline = null;
let autoAdvanceKey = null;
let autoAdvancePaused = false;
let autoAdvanceMode = null; // 'recap' | 'standings' | 'steal_end' | null
let lastSyncedRemainingKey = null;
let lastStealActionSeq = 0;
let stealModalTimer = null;
let faceoffSpeechSafetyTimer = null;
let lastBuzzGreenKey = null;

function isHostSpeechActive() {
  return Boolean(tts.enabled && !sound.muted && tts.isSupported());
}

function syncHostTtsActive() {
  if (IS_SPECTATOR_TV) return;
  if (socket && socket.connected) {
    socket.emit('host:setTtsActive', { active: isHostSpeechActive() });
  }
}

let gameOverOutroTimer = null;

function clearGameOverOutroTimer() {
  if (gameOverOutroTimer) {
    clearTimeout(gameOverOutroTimer);
    gameOverOutroTimer = null;
  }
}

function clearFaceoffSpeechSafetyTimer() {
  if (faceoffSpeechSafetyTimer) {
    clearTimeout(faceoffSpeechSafetyTimer);
    faceoffSpeechSafetyTimer = null;
  }
}

function computeReadingDurationMs(
  texts,
  { baseMs = 2000, charsPerSec = 16, minMs = 4200, maxMs = 22000 } = {}
) {
  const combined = (Array.isArray(texts) ? texts : [texts])
    .map((t) => String(t || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
  const ms = baseMs + Math.round((combined.length / charsPerSec) * 1000);
  return Math.max(minMs, Math.min(maxMs, ms));
}

const STEAL_PHASES = new Set([
  'FACEOFF_BUZZ',
  'FACEOFF_ANSWER',
  'PLAY_OR_PASS',
  'TEAM_PLAY',
  'STEAL_TEAM_DECIDE',
  'STEAL_ATTEMPT',
  'STEAL_ROUND_END',
]);
const STEAL_TIMED_PHASES = new Set([
  'FACEOFF_BUZZ',
  'FACEOFF_ANSWER',
  'PLAY_OR_PASS',
  'TEAM_PLAY',
  'STEAL_TEAM_DECIDE',
  'STEAL_ATTEMPT',
]);

const el = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==================== MODALS & FULLSCREEN ====================
function openRules() {
  el('rulesModal').classList.remove('hidden');
}

function closeRules() {
  el('rulesModal').classList.add('hidden');
  localStorage.setItem(RULES_KEY, '1');
  if (currentState) syncAutoAdvance(currentState);
}

function isAnyModalOpen() {
  return (
    !el('matonohaModal').classList.contains('hidden') ||
    !el('rulesModal').classList.contains('hidden') ||
    Boolean(el('stealEventModal') && !el('stealEventModal').classList.contains('hidden')) ||
    Boolean(popupDelayTimer)
  );
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

el('rulesBtn').addEventListener('click', openRules);
el('closeRulesBtn').addEventListener('click', closeRules);
el('rulesModal').addEventListener('click', (e) => {
  if (e.target === el('rulesModal')) closeRules();
});

el('fullscreenBtn').addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  el('fullscreenBtn').textContent = document.fullscreenElement ? '⛶ Ukončit FS' : '⛶ Fullscreen';
});

if (IS_SPECTATOR_TV) {
  document.body.classList.add('spectator-tv');
  document.title = 'Co na to Češi — TV režim';
  const badge = el('hostBrandBadge');
  if (badge) badge.textContent = '📺 TV';
  el('backToMobileBtn')?.classList.remove('hidden');
} else if (localStorage.getItem(RULES_KEY) !== '1') {
  openRules();
}

// ==================== MUTE & TTS ====================
function updateMuteButton() {
  el('muteBtn').textContent = sound.muted ? '🔇 Ztlumeno' : '🔊 Zvuk';
}

function updateTtsButton() {
  el('ttsBtn').textContent = tts.enabled ? '🎙️ Tomi Paci' : '🤐 Bez hlasu';
}

function buildAnswerContextForStep(step) {
  if (!step) return null;
  const items = Array.isArray(step.items) && step.items.length > 0 ? step.items : step.item ? [step.item] : [];
  if (items.length === 0) return null;
  const item = items[0];

  if (step.kind === 'answer' && step.collision && items.length > 1) {
    const pct = item.collisionPercent || 75;
    const chips = items
      .map(
        (it) => `<span class="matonoha-ctx-chip" style="--actor-color:${escapeHtml(it.color || '#22d3ee')};">
          <span class="actor-dot" style="--actor-color:${escapeHtml(it.color || '#22d3ee')};"></span>
          <span>${escapeHtml(it.label)}</span>
          ${it.rawText ? `<span style="color:var(--muted); font-weight:600;">„${escapeHtml(it.rawText)}“</span>` : ''}
          <span class="mono" style="color:var(--gold);">+${it.points} b.</span>
        </span>`
      )
      .join('');
    const leadHtml =
      Array.isArray(step.tookLeadActors) && step.tookLeadActors.length > 0
        ? `<div class="lead-callout">👑 ${escapeHtml(step.tookLeadActors[0])} jde do vedení!</div>`
        : '';
    return {
      kind: 'collision',
      accentColor: '#ffcc00',
      html: `
        <div class="matonoha-ctx-head">
          <span class="matonoha-ctx-actor"><span style="color:var(--gold);">⚡ SRÁŽKA (${items.length}× • ${pct} %)</span></span>
          <span class="matonoha-ctx-pts">+${item.basePoints} b.</span>
        </div>
        <div class="matonoha-ctx-main">
          <span class="matonoha-ctx-rank">${step.rank}.</span>
          <span>${escapeHtml(step.text || '')}</span>
        </div>
        <div class="matonoha-ctx-chips">${chips}</div>
        ${leadHtml}
      `,
    };
  }

  const color = item.color || '#22d3ee';
  const badges = [
    item.jokerUsed ? '<span class="joker-badge">🃏 ×2</span>' : '',
    item.shieldSavedStreak
      ? '<span class="shield-badge">🛡️ SÉRIE</span>'
      : item.shieldSavedCollision
        ? '<span class="shield-badge">🛡️ 100 %</span>'
        : '',
    item.streakBonus > 0 ? `<span class="streak-badge">🔥 +${item.streakBonus}</span>` : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (step.kind === 'misses') {
    const isRepeat = item.status === 'already_revealed';
    const typed = item.rawText ? `„${escapeHtml(item.rawText)}“` : '— bez odpovědi —';
    return {
      kind: 'misses',
      accentColor: color,
      html: `
        <div class="matonoha-ctx-head">
          <span class="matonoha-ctx-actor">
            <span class="actor-dot" style="--actor-color:${escapeHtml(color)}; width:14px; height:14px;"></span>
            <span>${escapeHtml(item.label)}</span>
            ${badges}
          </span>
          <span class="matonoha-ctx-pts" style="color:var(--danger);">0 b.</span>
        </div>
        <div class="matonoha-ctx-main">
          <span class="matonoha-ctx-rank">${isRepeat ? '↺ UŽ BYLO' : 'MIMO'}</span>
          <span>${typed}</span>
        </div>
        <div class="matonoha-ctx-sub">${
          isRepeat
            ? `Již odhaleno na tabuli: ${escapeHtml(item.matchedText || '')}`
            : item.rawText
              ? item.missReason && !(item.resolvedByGemini && item.aiReason)
                ? `Mimo tabuli • ${escapeHtml(item.missReason)}`
                : 'Mimo tabuli • 0 bodů'
              : 'Nebyla odeslána odpověď • 0 bodů'
        }</div>
      `,
    };
  }

  const leadHtml =
    Array.isArray(step.tookLeadActors) && step.tookLeadActors.length > 0
      ? `<div class="lead-callout">👑 ${escapeHtml(step.tookLeadActors[0])} jde do vedení!</div>`
      : '';
  return {
    kind: step.collision ? 'collision' : 'hit',
    accentColor: color,
    html: `
      <div class="matonoha-ctx-head">
        <span class="matonoha-ctx-actor">
          <span class="actor-dot" style="--actor-color:${escapeHtml(color)}; width:14px; height:14px;"></span>
          <span>${escapeHtml(item.label)}</span>
          ${badges}
        </span>
        <span class="matonoha-ctx-pts" style="color:var(--success);">+${item.points} b.</span>
      </div>
      <div class="matonoha-ctx-main">
        <span class="matonoha-ctx-rank">${step.rank}.</span>
        <span>${escapeHtml(step.text || '')}</span>
      </div>
      ${item.rawText ? `<div class="matonoha-ctx-sub">Napsal(a): „${escapeHtml(item.rawText)}“</div>` : ''}
      ${leadHtml}
    `,
  };
}

function buildAnswerContextForBanter(banter) {
  if (!banter) return null;
  const color = banter.targetPlayerColor || '#ffcc00';
  return {
    kind: 'banter',
    accentColor: color,
    html: `
      <div class="matonoha-ctx-head">
        <span class="matonoha-ctx-actor">
          <span class="actor-dot" style="--actor-color:${escapeHtml(color)}; width:14px; height:14px;"></span>
          <span>🎤 ${escapeHtml(banter.targetPlayerName || 'Hráč')} odpověděl(a)</span>
        </span>
      </div>
      <div class="matonoha-ctx-sub" style="margin-top:0; color:#fef3c7;">${escapeHtml(banter.prompt || '')}</div>
      <div class="matonoha-ctx-banter-choice">
        <span class="banter-key">${escapeHtml(banter.chosenKey || '')}</span>
        <span>${escapeHtml(banter.chosenLabel || '')}</span>
      </div>
    `,
  };
}

function hideMatonohaPopup() {
  if (popupDelayTimer) {
    clearTimeout(popupDelayTimer);
    popupDelayTimer = null;
  }
  if (popupTimer) {
    clearTimeout(popupTimer);
    popupTimer = null;
  }
  tts.stop();
  el('matonohaModal').classList.add('hidden');
  el('matonohaModalBox').classList.remove('is-speaking');
  el('matonohaModalStack')?.classList.remove('has-context');
  const ctxEl = el('matonohaAnswerContext');
  if (ctxEl) {
    ctxEl.className = 'matonoha-answer-context hidden';
    ctxEl.innerHTML = '';
  }
  const gemBox = el('matonohaGeminiBox');
  if (gemBox) {
    gemBox.classList.add('hidden');
    const gemText = el('matonohaGeminiText');
    if (gemText) gemText.textContent = '';
  }
  if (currentState) syncAutoAdvance(currentState);
}

function dismissMatonohaPopup() {
  const wasSpotlight = currentState?.phase === 'EVALUATION' && !spotlightDone;
  hideMatonohaPopup();
  if (wasSpotlight) {
    clearSpotlightTimers();
    spotlightTimer = setTimeout(() => advanceSpotlightStep(), 500);
  }
}

function showMatonohaPopup(
  quip,
  { speak = true, autoHideMs = 7500, delayMs = 0, context = null, geminiRejectReason = '', onSpeechDone } = {}
) {
  if (!quip || !quip.text) return;
  hideMatonohaPopup();

  const trigger = () => {
    stopAutoAdvance();
    const modal = el('matonohaModal');
    const stack = el('matonohaModalStack');
    const ctxEl = el('matonohaAnswerContext');
    const box = el('matonohaModalBox');

    if (ctxEl && stack && context && context.html) {
      ctxEl.className = `matonoha-answer-context kind-${context.kind || 'hit'}`;
      ctxEl.style.setProperty('--actor-color', context.accentColor || '#22d3ee');
      ctxEl.innerHTML = context.html;
      stack.classList.add('has-context');
    } else if (ctxEl && stack) {
      ctxEl.className = 'matonoha-answer-context hidden';
      ctxEl.innerHTML = '';
      stack.classList.remove('has-context');
    }

    modal.classList.remove('hidden');
    box.className = `matonoha-modal-box mood-${quip.mood || 'hit'}`;
    el('matonohaModalText').textContent = quip.text;

    const gemBox = el('matonohaGeminiBox');
    const gemText = el('matonohaGeminiText');
    if (gemBox && gemText) {
      if (geminiRejectReason) {
        gemText.textContent = geminiRejectReason;
        gemBox.classList.remove('hidden');
      } else {
        gemBox.classList.add('hidden');
        gemText.textContent = '';
      }
    }

    let speechDoneCalled = false;
    const notifySpeechDone = () => {
      if (speechDoneCalled) return;
      speechDoneCalled = true;
      if (typeof onSpeechDone === 'function') onSpeechDone();
    };

    const scheduleClose = (ms, { callOnSpeechDone = false } = {}) => {
      if (popupTimer) clearTimeout(popupTimer);
      popupTimer = setTimeout(() => {
        if (callOnSpeechDone) tts.stop();
        modal.classList.add('hidden');
        box.classList.remove('is-speaking');
        stack?.classList.remove('has-context');
        if (ctxEl) {
          ctxEl.className = 'matonoha-answer-context hidden';
          ctxEl.innerHTML = '';
        }
        popupTimer = null;
        if (callOnSpeechDone) notifySpeechDone();
        if (currentState) syncAutoAdvance(currentState);
      }, ms);
    };

    const ctxPlain = String(context?.html || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const readingMs = computeReadingDurationMs([ctxPlain, quip.text, geminiRejectReason], {
      baseMs: 2200,
      charsPerSec: 16,
      minMs: 4500,
      maxMs: 24000,
    });
    const postSpeechTailMs = geminiRejectReason
      ? Math.max(3000, Math.round((geminiRejectReason.length / 17) * 1000))
      : 1800;
    const openedAt = Date.now();

    if (speak && tts.enabled && !sound.muted && tts.isSupported()) {
      const speechOpts = {
        isMuted: sound.muted,
        onStart: () => {
          box.classList.add('is-speaking');
          // Once audio actually starts playing, allow generous speaking cap for long/hybrid quips
          scheduleClose(32000, { callOnSpeechDone: true });
        },
        onPartStart: () => {
          box.classList.add('is-speaking');
          // Refresh safety cap when each part starts so Tomi Paci's MP3 after Antonín is never cut short
          scheduleClose(32000, { callOnSpeechDone: true });
        },
        onEnd: () => {
          box.classList.remove('is-speaking');
          const elapsed = Date.now() - openedAt;
          scheduleClose(Math.max(postSpeechTailMs, readingMs - elapsed));
          notifySpeechDone();
        },
      };
      if (Array.isArray(quip.speechParts) && quip.speechParts.length > 1) {
        tts.speakSequence(quip.speechParts, speechOpts);
      } else {
        tts.speak(quip.text, speechOpts);
      }
      // Safety timeout only while waiting for audio to load/start (never cuts off normal speech)
      scheduleClose(18000, { callOnSpeechDone: true });
    } else {
      scheduleClose(Math.max(autoHideMs || 0, readingMs));
      notifySpeechDone();
    }
  };

  if (delayMs > 0) {
    stopAutoAdvance();
    popupDelayTimer = setTimeout(() => {
      popupDelayTimer = null;
      trigger();
    }, delayMs);
  } else {
    trigger();
  }
}

el('matonohaModal').addEventListener('click', () => {
  dismissMatonohaPopup();
});

function cancelPendingOrOpenSpeechPopup() {
  el('matonohaModalBox').classList.remove('is-speaking');
  const hadDelay = Boolean(popupDelayTimer);
  const modalOpen = !el('matonohaModal').classList.contains('hidden');
  if (hadDelay) {
    clearTimeout(popupDelayTimer);
    popupDelayTimer = null;
  }
  if (modalOpen || hadDelay) {
    dismissMatonohaPopup();
  }
}

el('ttsBtn').addEventListener('click', () => {
  tts.toggle();
  updateTtsButton();
  syncHostTtsActive();
  if (!tts.enabled) {
    cancelPendingOrOpenSpeechPopup();
    if (currentState?.phase === 'FACEOFF_BUZZ' && currentState?.steal?.awaitingSpeech) {
      clearFaceoffSpeechSafetyTimer();
      socket.emit('host:faceoffSpeechDone');
    }
  }
});
updateTtsButton();

el('muteBtn').addEventListener('click', () => {
  sound.toggleMute();
  syncHostTtsActive();
  if (sound.muted) {
    tts.stop();
    cancelPendingOrOpenSpeechPopup();
    if (currentState?.phase === 'FACEOFF_BUZZ' && currentState?.steal?.awaitingSpeech) {
      clearFaceoffSpeechSafetyTimer();
      socket.emit('host:faceoffSpeechDone');
    }
  }
  updateMuteButton();
});
updateMuteButton();
tts.ensureStatusReady?.().then(() => syncHostTtsActive());

// ==================== NETWORK INFO / QR ====================
async function loadNetworkInfo(ip = '') {
  try {
    const query = ip ? `?ip=${encodeURIComponent(ip)}` : '';
    const res = await fetch(`/api/info${query}`);
    const data = await res.json();
    if (data.error) return;
    el('qrImage').src = data.qrDataUrl;
    el('joinUrlText').textContent = data.primaryUrl;
    el('topUrlBadge').textContent = data.primaryUrl;

    const ipSelect = el('ipSelect');
    if (Array.isArray(data.urls) && data.urls.length > 1) {
      ipSelect.classList.remove('hidden');
      ipSelect.innerHTML = data.urls
        .map(
          (u) =>
            `<option value="${escapeHtml(u.address)}" ${
              u.address === data.selectedIp ? 'selected' : ''
            }>${escapeHtml(u.name)} — ${escapeHtml(u.address)}</option>`
        )
        .join('');
    } else {
      ipSelect.classList.add('hidden');
    }
  } catch {
    el('joinUrlText').textContent = window.location.origin;
    el('topUrlBadge').textContent = window.location.origin;
  }
}

el('ipSelect').addEventListener('change', (e) => loadNetworkInfo(e.target.value));
loadNetworkInfo();

function applyMatcherStatusUI(data) {
  if (!data) return;
  const pill = el('matcherStatusPill');
  if (pill) {
    pill.textContent = `🧠 Rozhodčí: ${data.modeLabel || 'Základní'}`;
    pill.classList.toggle('is-ai', data.gemini === 'ready');
    pill.classList.toggle('is-onnx', data.gemini !== 'ready' && data.onnx === 'ready');
    const tipParts = [
      `Gemini (${data.geminiModel || 'flash-lite'}): ${data.gemini === 'ready' ? 'aktivní' : 'bez klíče v .env'}`,
      `ONNX (${data.onnxModel || 'e5-base'}): ${data.onnx}`,
      `Cache: ${data.cacheEntries || 0} položek`,
    ];
    pill.dataset.tooltip = tipParts.join(' • ');
  }
  const activeProfile = data.onnxProfile || 'base';
  currentOnnxProfile = activeProfile;
  el('onnxSmallBtn')?.classList.toggle('active', activeProfile === 'small');
  el('onnxBaseBtn')?.classList.toggle('active', activeProfile === 'base');
  el('onnxBgeBtn')?.classList.toggle('active', activeProfile === 'bge-m3');
  updateModeratorSummary(currentState?.settings);
  if (data.onnx === 'loading' || data.onnx === 'idle') {
    setTimeout(loadMatcherStatus, 2500);
  }
}

async function loadMatcherStatus() {
  const pill = el('matcherStatusPill');
  if (!pill) return;
  try {
    const res = await fetch('/api/matcher/status', {
      headers: { 'ngrok-skip-browser-warning': '1' },
    });
    if (!res.ok) return;
    const data = await res.json();
    applyMatcherStatusUI(data);
  } catch {
    pill.textContent = '🧠 Rozhodčí: Základní';
  }
}
loadMatcherStatus();

socket.on('matcher:status', (data) => {
  applyMatcherStatusUI(data);
});

el('onnxProfileGroup')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-onnx-profile]');
  if (!btn) return;
  const profileId = btn.dataset.onnxProfile;
  socket.emit('host:setOnnxProfile', { profileId }, (res) => {
    if (res && res.status) {
      applyMatcherStatusUI(res.status);
    } else {
      loadMatcherStatus();
    }
  });
});

// ==================== LOBBY CONTROLS ====================
let currentOnnxProfile = 'bge-m3';

const LOBBY_PRESETS = {
  default: {
    label: 'Základní',
    onnxProfile: 'bge-m3',
    patch: {
      answerSeconds: 30,
      totalRounds: 5,
      maxSubRounds: 3,
      powerUpsEnabled: true,
      singlePowerUpPerTurn: true,
      penultimateMultiplier: 1,
      finalMultiplier: 2,
      familyOnly: false,
      playedOnly: false,
      testMode: false,
      quipFrequency: 'always',
      detailHintMode: 'text',
      selectedTags: [],
      selectedSources: [],
      questionPack: 'all',
    },
  },
  quick: {
    label: 'Rychlá párty',
    patch: {
      answerSeconds: 25,
      totalRounds: 6,
      maxSubRounds: 2,
      powerUpsEnabled: true,
      singlePowerUpPerTurn: false,
      penultimateMultiplier: 1,
      finalMultiplier: 2,
      familyOnly: false,
      playedOnly: false,
      testMode: false,
      quipFrequency: 'normal',
      detailHintMode: 'text',
      selectedTags: [],
      selectedSources: [],
      questionPack: 'all',
    },
  },
  classic: {
    label: 'Klasika',
    patch: {
      answerSeconds: 30,
      totalRounds: 10,
      maxSubRounds: 3,
      powerUpsEnabled: true,
      singlePowerUpPerTurn: false,
      penultimateMultiplier: 1,
      finalMultiplier: 1,
      familyOnly: false,
      playedOnly: false,
      testMode: false,
      quipFrequency: 'normal',
      detailHintMode: 'text',
      selectedTags: [],
      selectedSources: [],
      questionPack: 'all',
    },
  },
  family: {
    label: 'Rodina',
    patch: {
      answerSeconds: 35,
      totalRounds: 8,
      maxSubRounds: 3,
      powerUpsEnabled: true,
      singlePowerUpPerTurn: false,
      penultimateMultiplier: 1,
      finalMultiplier: 2,
      familyOnly: true,
      playedOnly: false,
      testMode: false,
      quipFrequency: 'normal',
      detailHintMode: 'both',
      selectedTags: [],
      selectedSources: [],
      questionPack: 'all',
    },
  },
  tvshow: {
    label: 'TV Show',
    patch: {
      answerSeconds: 30,
      totalRounds: 12,
      maxSubRounds: 3,
      powerUpsEnabled: true,
      singlePowerUpPerTurn: true,
      penultimateMultiplier: 2,
      finalMultiplier: 3,
      familyOnly: false,
      playedOnly: false,
      testMode: false,
      quipFrequency: 'always',
      detailHintMode: 'text',
      selectedTags: [],
      selectedSources: [],
      questionPack: 'all',
    },
  },
  hardcore: {
    label: 'Hardcore',
    patch: {
      answerSeconds: 20,
      totalRounds: 10,
      maxSubRounds: 2,
      powerUpsEnabled: false,
      singlePowerUpPerTurn: false,
      penultimateMultiplier: 2,
      finalMultiplier: 3,
      familyOnly: false,
      playedOnly: false,
      testMode: false,
      quipFrequency: 'low',
      detailHintMode: 'off',
      selectedTags: [],
      selectedSources: [],
      questionPack: 'all',
    },
  },
};

const QUIP_FREQ_LABELS = {
  off: 'Vyp',
  low: 'Málo',
  normal: 'Často',
  always: 'Pořád',
};

const DETAIL_MODE_LABELS = {
  off: 'Vyp',
  text: 'Popis',
  scale: 'Škála',
  both: 'Obojí',
};

const ONNX_PROFILE_LABELS = {
  small: 'E5-Small',
  base: 'E5-Base',
  'bge-m3': 'BGE-M3',
};

const STEAL_MODE_LABELS = {
  single: 'Střídání',
  vote: 'Hlasování',
  captain_pick: 'Vybírá 1',
};

function matchesPreset(settings, preset, poolStats) {
  if (!settings || !preset) return false;
  const p = preset.patch;
  const available = poolStats && typeof poolStats.available === 'number' ? poolStats.available : null;
  const expectedRounds = available !== null ? Math.min(p.totalRounds, Math.max(1, available)) : p.totalRounds;
  if (Number(settings.totalRounds) !== expectedRounds) return false;
  if (Number(settings.answerSeconds) !== p.answerSeconds) return false;
  if (Number(settings.maxSubRounds || 3) !== p.maxSubRounds) return false;
  if ((settings.powerUpsEnabled !== false) !== p.powerUpsEnabled) return false;
  if (Boolean(settings.singlePowerUpPerTurn) !== p.singlePowerUpPerTurn) return false;
  if ((Number(settings.penultimateMultiplier) || 1) !== p.penultimateMultiplier) return false;
  if ((Number(settings.finalMultiplier) || 1) !== p.finalMultiplier) return false;
  if (Boolean(settings.familyOnly) !== p.familyOnly) return false;
  if (Boolean(settings.playedOnly) !== Boolean(p.playedOnly)) return false;
  if (Boolean(settings.testMode) !== p.testMode) return false;
  if ((settings.quipFrequency || 'normal') !== p.quipFrequency) return false;
  if ((settings.detailHintMode || 'text') !== p.detailHintMode) return false;
  if ((settings.questionPack || 'all') !== p.questionPack) return false;
  if (Array.isArray(settings.selectedTags) && settings.selectedTags.length > 0) return false;
  if (Array.isArray(settings.selectedSources) && settings.selectedSources.length > 0) return false;
  return true;
}

function updatePresetUI(settings, poolStats) {
  let activeId = null;
  for (const [id, preset] of Object.entries(LOBBY_PRESETS)) {
    if (matchesPreset(settings, preset, poolStats)) {
      activeId = id;
      break;
    }
  }
  el('presetGroup')?.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === activeId);
  });
  const labelEl = el('presetActiveLabel');
  if (labelEl) {
    labelEl.textContent = activeId ? LOBBY_PRESETS[activeId].label : 'Vlastní';
  }
}

function updateModeratorSummary(settings) {
  const summaryEl = el('accModeratorSummary');
  if (!summaryEl) return;
  const qFreq = (settings && settings.quipFrequency) || 'normal';
  const dMode = (settings && settings.detailHintMode) || 'text';
  const qLabel = QUIP_FREQ_LABELS[qFreq] || 'Často';
  const dLabel = DETAIL_MODE_LABELS[dMode] || 'Popis';
  const onnxLabel = ONNX_PROFILE_LABELS[currentOnnxProfile] || 'E5-Base';
  summaryEl.textContent = `Tomi: ${qLabel} • Tip: ${dLabel} • ${onnxLabel}`;
}

function updateAccordionSummaries(state) {
  const { settings, poolStats } = state;
  const isSteal = settings.mode === 'steal';
  const subRounds = settings.maxSubRounds || 3;
  const sMode = settings.stealAnswerMode || 'single';

  const basicEl = el('accBasicSummary');
  if (basicEl) {
    if (isSteal) {
      basicEl.textContent = `2 týmy • ${settings.totalRounds} kol • ${settings.answerSeconds} s • ${STEAL_MODE_LABELS[sMode] || 'Střídání'}`;
    } else if (settings.mode === 'teams') {
      basicEl.textContent = `${settings.teamCount} týmy • ${settings.totalRounds} kol • ${settings.answerSeconds} s • ${formatAttemptsLabel(subRounds)}`;
    } else {
      basicEl.textContent = `${settings.totalRounds} kol • ${settings.answerSeconds} s • ${formatAttemptsLabel(subRounds)}`;
    }
  }

  const bonusesEl = el('accBonusesSummary');
  if (bonusesEl) {
    const puOn = settings.powerUpsEnabled !== false;
    const penMult = Number(settings.penultimateMultiplier) || 1;
    const finMult = Number(settings.finalMultiplier) || 1;
    const puText = puOn ? (settings.singlePowerUpPerTurn ? 'Bonusy (max 1)' : 'Bonusy ZAP') : 'Bez bonusů';
    bonusesEl.textContent = `${puText} • Závěr ${penMult}×/${finMult}×`;
  }

  const questionsEl = el('accQuestionsSummary');
  if (questionsEl) {
    const parts = [];
    if (settings.testMode) {
      parts.push('Test (2)');
    } else {
      if (settings.playedOnly) parts.push('Jen odehrané');
      if (settings.familyOnly) parts.push('Rodina');
      const tagCount = Array.isArray(settings.selectedTags) ? settings.selectedTags.length : 0;
      const srcCount = Array.isArray(settings.selectedSources) ? settings.selectedSources.length : 0;
      if (tagCount > 0) parts.push(`${tagCount} tém.`);
      if (srcCount > 0) parts.push(`${srcCount} zdr.`);
      if (parts.length === 0) parts.push('Vše');
    }
    if (poolStats) {
      const countText =
        settings.playedOnly || !settings.noRepeat
          ? `${poolStats.available} ot.`
          : `${poolStats.unplayed}/${poolStats.available}`;
      parts.push(countText);
    }
    questionsEl.textContent = parts.join(' • ');
  }

  updateModeratorSummary(settings);
}

function sendSettings(patch) {
  if (IS_SPECTATOR_TV) return;
  socket.emit('host:updateSettings', patch, (res) => {
    el('lobbyError').textContent = res && !res.ok ? res.error || '' : '';
  });
}

const DETAIL_LEVEL_LABELS = {
  1: 'Velmi obecné',
  2: 'Spíš obecné',
  3: 'Střední detail',
  4: 'Konkrétní',
  5: 'Přesný název / značka',
};

function formatQuestionHintHtml(question, mode = 'text', { prefix = 'Tip na formát: ' } = {}) {
  if (!question || mode === 'off') return '';
  const lvl = Math.max(1, Math.min(5, Number(question.detailLevel) || 3));
  const dots = '●'.repeat(lvl) + '○'.repeat(5 - lvl);
  const text = String(question.answerHint || '').trim();
  const scaleHtml = `<span class="question-hint-scale"><span class="detail-dots">${dots}</span> ${lvl}/5</span>`;
  const textHtml = text ? `<span>🎯 ${escapeHtml(prefix)}${escapeHtml(text)}</span>` : '';

  if (mode === 'scale') return scaleHtml;
  if (mode === 'both') {
    if (textHtml) return `${scaleHtml}<span class="question-hint-sep">•</span>${textHtml}`;
    return scaleHtml;
  }
  return textHtml;
}

el('modeSoloBtn').addEventListener('click', () => sendSettings({ mode: 'solo' }));
el('modeTeamsBtn').addEventListener('click', () => sendSettings({ mode: 'teams' }));
el('modeStealBtn')?.addEventListener('click', () => sendSettings({ mode: 'steal' }));
el('presetGroup')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-preset]');
  if (!btn) return;
  const preset = LOBBY_PRESETS[btn.dataset.preset];
  if (!preset) return;
  sendSettings(preset.patch);
  if (preset.onnxProfile && !IS_SPECTATOR_TV) {
    socket.emit('host:setOnnxProfile', { profileId: preset.onnxProfile }, (res) => {
      if (res && res.status) applyMatcherStatusUI(res.status);
    });
  }
});
el('stealModeSingleBtn')?.addEventListener('click', () => sendSettings({ stealAnswerMode: 'single' }));
el('stealModeVoteBtn')?.addEventListener('click', () => sendSettings({ stealAnswerMode: 'vote' }));
el('stealModeCaptainBtn')?.addEventListener('click', () => sendSettings({ stealAnswerMode: 'captain_pick' }));
el('quipFreqGroup')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-quip-freq]');
  if (!btn) return;
  sendSettings({ quipFrequency: btn.dataset.quipFreq });
});
el('detailHintModeGroup')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-detail-mode]');
  if (!btn) return;
  sendSettings({ detailHintMode: btn.dataset.detailMode });
});

el('endgameMultGroup')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-mult-preset]');
  if (!btn) return;
  const [pen, fin] = String(btn.dataset.multPreset || '1-1').split('-').map(Number);
  sendSettings({ penultimateMultiplier: pen || 1, finalMultiplier: fin || 1 });
});
el('penultimateMultSelect')?.addEventListener('change', (e) => {
  sendSettings({ penultimateMultiplier: Number(e.target.value) || 1 });
});
el('finalMultSelect')?.addEventListener('change', (e) => {
  sendSettings({ finalMultiplier: Number(e.target.value) || 1 });
});
el('powerUpsEnabledBtn')?.addEventListener('click', () => {
  if (!currentState) return;
  sendSettings({ powerUpsEnabled: !currentState.settings.powerUpsEnabled });
});
el('singlePowerUpBtn')?.addEventListener('click', () => {
  if (!currentState) return;
  sendSettings({ singlePowerUpPerTurn: !currentState.settings.singlePowerUpPerTurn });
});
el('stealEventModal')?.addEventListener('click', () => {
  dismissStealEventModal();
});

el('teamCountRange').addEventListener('input', (e) => {
  el('teamCountVal').textContent = e.target.value;
});
el('teamCountRange').addEventListener('change', (e) => {
  sendSettings({ teamCount: Number(e.target.value) });
});

el('answerSecRange').addEventListener('input', (e) => {
  el('answerSecVal').textContent = `${e.target.value} s`;
});
el('answerSecRange').addEventListener('change', (e) => {
  sendSettings({ answerSeconds: Number(e.target.value) });
});

el('roundsInput')?.addEventListener('input', (e) => {
  const val = Number(e.target.value);
  if (Number.isFinite(val) && val >= 1) {
    el('roundsVal').textContent = String(Math.round(val));
  }
});
el('roundsInput')?.addEventListener('change', (e) => {
  const maxQ = Number(e.target.max) || 586;
  const val = Math.max(1, Math.min(maxQ, Math.round(Number(e.target.value) || 1)));
  e.target.value = String(val);
  el('roundsVal').textContent = String(val);
  sendSettings({ totalRounds: val });
});

function formatAttemptsLabel(n) {
  return n === 1 ? '1 pokus' : n >= 2 && n <= 4 ? `${n} pokusy` : `${n} pokusů`;
}

el('maxSubRoundsRange')?.addEventListener('input', (e) => {
  el('maxSubRoundsVal').textContent = formatAttemptsLabel(Number(e.target.value));
});
el('maxSubRoundsRange')?.addEventListener('change', (e) => {
  sendSettings({ maxSubRounds: Number(e.target.value) });
});

el('topicChips').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-topic]');
  if (!chip || !currentState) return;
  const tag = chip.dataset.topic;
  if (tag === 'ALL') {
    sendSettings({ selectedTags: [] });
    return;
  }
  const current = new Set(currentState.settings.selectedTags || []);
  if (current.has(tag)) current.delete(tag);
  else current.add(tag);
  sendSettings({ selectedTags: Array.from(current) });
});

el('sourceChips')?.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-source-tag]');
  if (!chip || !currentState) return;
  const src = chip.dataset.sourceTag;
  if (src === 'ALL') {
    sendSettings({ selectedSources: [] });
    return;
  }
  const current = new Set(currentState.settings.selectedSources || []);
  if (current.has(src)) current.delete(src);
  else current.add(src);
  sendSettings({ selectedSources: Array.from(current) });
});

el('familyOnlyBtn').addEventListener('click', () => {
  if (!currentState) return;
  sendSettings({ familyOnly: !currentState.settings.familyOnly });
});

el('noRepeatBtn').addEventListener('click', () => {
  if (!currentState) return;
  sendSettings({ noRepeat: !currentState.settings.noRepeat });
});

el('playedOnlyBtn')?.addEventListener('click', () => {
  if (!currentState) return;
  sendSettings({ playedOnly: !currentState.settings.playedOnly });
});

el('testModeBtn')?.addEventListener('click', () => {
  if (!currentState) return;
  sendSettings({ testMode: !currentState.settings.testMode });
});

el('resetHistoryBtn').addEventListener('click', () => {
  if (IS_SPECTATOR_TV) return;
  if (!window.confirm('Opravdu smazat historii odehraných otázek?')) return;
  socket.emit('host:resetHistory');
});

el('startGameBtn').addEventListener('click', () => {
  if (IS_SPECTATOR_TV) return;
  sound.ensureContext();
  clearSpotlightTimers();
  hideMatonohaPopup();
  lastSpokenQuestionKey = null;
  spotlightKey = null;
  socket.emit('host:startGame', (res) => {
    el('lobbyError').textContent = res && !res.ok ? res.error || 'Nepodařilo se spustit hru.' : '';
  });
});

// ==================== GAME CONTROLS ====================
el('pauseBtn').addEventListener('click', () => {
  if (!IS_SPECTATOR_TV) socket.emit('host:togglePause');
});
el('nextQuipBtn').addEventListener('click', () => {
  socket.emit('host:nextQuip', (res) => {
    if (res && res.ok && res.quip) {
      showMatonohaPopup(res.quip, { speak: true, autoHideMs: 4200 });
    }
  });
});
el('standingsNextQuipBtn').addEventListener('click', () => {
  socket.emit('host:nextQuip', (res) => {
    if (res && res.ok && res.quip) {
      showMatonohaPopup(res.quip, { speak: true, autoHideMs: 4200 });
    }
  });
});

el('startNextQuestionBtn').addEventListener('click', () => {
  if (IS_SPECTATOR_TV) return;
  sound.ensureContext();
  stopAutoAdvance();
  autoAdvancePaused = false;
  socket.emit('host:advance');
});

function toggleAutoAdvancePause() {
  autoAdvancePaused = !autoAdvancePaused;
  if (autoAdvancePaused) {
    if (autoAdvanceInterval) {
      clearInterval(autoAdvanceInterval);
      autoAdvanceInterval = null;
    }
    autoAdvanceDeadline = null;
  } else if (currentState) {
    syncAutoAdvance(currentState, true);
  }
  updateAutoAdvanceButtons();
}

el('autoAdvanceToggleBtn').addEventListener('click', toggleAutoAdvancePause);
el('standingsAutoPauseBtn').addEventListener('click', toggleAutoAdvancePause);
el('stealAutoPauseBtn')?.addEventListener('click', toggleAutoAdvancePause);

el('stealAdvanceBtn')?.addEventListener('click', () => {
  if (IS_SPECTATOR_TV) return;
  stopAutoAdvance();
  autoAdvancePaused = false;
  socket.emit('host:advance');
});

el('forceEndAnswerBtn')?.addEventListener('click', () => socket.emit('host:forceEndPhase'));
el('forceEndVoteBtn')?.addEventListener('click', () => socket.emit('host:forceEndPhase'));
el('revealRemainingBtn')?.addEventListener('click', () => socket.emit('host:revealRemaining'));

el('spotNextBtn').addEventListener('click', advanceSpotlightStep);
el('spotSkipBtn').addEventListener('click', finishSpotlight);
el('replaySpotlightBtn').addEventListener('click', () => {
  if (!currentState || currentState.phase !== 'EVALUATION') return;
  spotlightKey = null;
  ensureSpotlight(currentState);
  renderGame(currentState);
});

el('endQuestionBtn')?.addEventListener('click', () => {
  stopAutoAdvance();
  autoAdvancePaused = false;
  clearSpotlightTimers();
  socket.emit('host:endQuestion');
});

el('advanceBtn').addEventListener('click', () => {
  if (IS_SPECTATOR_TV) return;
  stopAutoAdvance();
  autoAdvancePaused = false;
  clearSpotlightTimers();
  socket.emit('host:advance');
});

el('resetLobbyBtn').addEventListener('click', () => {
  if (confirm('Opravdu ukončit rozehranou hru a vrátit všechny do lobby?')) {
    stopAutoAdvance();
    autoAdvancePaused = false;
    clearSpotlightTimers();
    hideMatonohaPopup();
    spotlightKey = null;
    socket.emit('host:resetLobby');
  }
});

function formatLeaderboardText(leaderboard) {
  const medals = ['🥇', '🥈', '🥉'];
  const lines = ['🏆 Co na to Češi — Výsledky'];
  for (let i = 0; i < (leaderboard || []).length; i++) {
    const r = leaderboard[i];
    const prefix = medals[i] || `${i + 1}.`;
    lines.push(`${prefix} ${r.name} — ${r.score} b.`);
  }
  return lines.join('\n');
}

async function copyTextSafe(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

el('copyResultsBtn')?.addEventListener('click', async () => {
  const lb = currentState?.leaderboard || [];
  if (lb.length === 0) return;
  const ok = await copyTextSafe(formatLeaderboardText(lb));
  const btn = el('copyResultsBtn');
  if (!btn) return;
  btn.textContent = ok ? '✓ Zkopírováno!' : '✕ Nepodařilo se';
  setTimeout(() => {
    btn.textContent = '📋 Kopírovat výsledky';
  }, 2000);
});

el('playAgainBtn').addEventListener('click', () => {
  stopAutoAdvance();
  autoAdvancePaused = false;
  clearSpotlightTimers();
  hideMatonohaPopup();
  spotlightKey = null;
  socket.emit('host:resetLobby');
});

el('lobbyRoster').addEventListener('click', (e) => {
  if (IS_SPECTATOR_TV) return;
  const kingBtn = e.target.closest('[data-set-king]');
  if (kingBtn) {
    socket.emit('host:setKing', { playerId: kingBtn.dataset.setKing });
    return;
  }
  const kickBtn = e.target.closest('[data-kick]');
  if (kickBtn) socket.emit('host:kickPlayer', { playerId: kickBtn.dataset.kick });
});

el('lobbyRoster').addEventListener('change', (e) => {
  if (IS_SPECTATOR_TV) return;
  const moveSelect = e.target.closest('[data-move-player]');
  if (moveSelect) {
    socket.emit('host:movePlayerTeam', {
      playerId: moveSelect.dataset.movePlayer,
      teamId: moveSelect.value,
    });
    return;
  }
  const teamNameInput = e.target.closest('[data-team-name-id]');
  if (teamNameInput) {
    socket.emit('host:updateTeam', {
      teamId: teamNameInput.dataset.teamNameId,
      name: teamNameInput.value,
    });
    return;
  }
  const teamColorInput = e.target.closest('[data-team-color-id]');
  if (teamColorInput) {
    socket.emit('host:updateTeam', {
      teamId: teamColorInput.dataset.teamColorId,
      color: teamColorInput.value,
    });
  }
});

// ==================== KEYBOARD SHORTCUTS ====================
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

  if (e.key === 'f' || e.key === 'F') {
    toggleFullscreen();
    return;
  }
  if (e.key === 'v' || e.key === 'V') {
    tts.toggle();
    updateTtsButton();
    syncHostTtsActive();
    if (!tts.enabled) {
      cancelPendingOrOpenSpeechPopup();
      if (!IS_SPECTATOR_TV && currentState?.phase === 'FACEOFF_BUZZ' && currentState?.steal?.awaitingSpeech) {
        clearFaceoffSpeechSafetyTimer();
        socket.emit('host:faceoffSpeechDone');
      }
    }
    return;
  }
  if (e.key === 'm' || e.key === 'M') {
    sound.toggleMute();
    syncHostTtsActive();
    if (sound.muted) {
      tts.stop();
      cancelPendingOrOpenSpeechPopup();
      if (!IS_SPECTATOR_TV && currentState?.phase === 'FACEOFF_BUZZ' && currentState?.steal?.awaitingSpeech) {
        clearFaceoffSpeechSafetyTimer();
        socket.emit('host:faceoffSpeechDone');
      }
    }
    updateMuteButton();
    return;
  }
  if (e.key === '?' || e.key === 'h' || e.key === 'H') {
    if (el('rulesModal').classList.contains('hidden')) openRules();
    else closeRules();
    return;
  }
  if (e.key === 'Escape') {
    if (!el('stealEventModal')?.classList.contains('hidden')) dismissStealEventModal();
    else if (!el('matonohaModal').classList.contains('hidden')) dismissMatonohaPopup();
    else if (!el('rulesModal').classList.contains('hidden')) closeRules();
    return;
  }
  if (!currentState) return;
  if (e.key === 'p' || e.key === 'P') {
    if (IS_SPECTATOR_TV) return;
    if (
      currentState.phase === 'ANSWERING' ||
      currentState.phase === 'TEAM_VOTING' ||
      STEAL_TIMED_PHASES.has(currentState.phase)
    ) {
      socket.emit('host:togglePause');
    }
    return;
  }
  if (
    e.code === 'Space' &&
    tag !== 'BUTTON' &&
    el('rulesModal').classList.contains('hidden')
  ) {
    e.preventDefault();
    if (!el('stealEventModal')?.classList.contains('hidden')) {
      dismissStealEventModal();
      return;
    }
    if (!el('matonohaModal').classList.contains('hidden')) {
      dismissMatonohaPopup();
      return;
    }
    if (IS_SPECTATOR_TV) return;
    if (currentState.phase === 'STANDINGS' || currentState.phase === 'STEAL_ROUND_END') {
      socket.emit('host:advance');
    } else if (currentState.phase === 'EVALUATION') {
      if (!spotlightDone && spotlightSteps.length > 0) {
        advanceSpotlightStep();
      } else {
        clearSpotlightTimers();
        socket.emit('host:advance');
      }
    }
  }
});

// ==================== AUTO-CONTINUE COUNTDOWN (10s) ====================
function stopAutoAdvance() {
  if (autoAdvanceInterval) {
    clearInterval(autoAdvanceInterval);
    autoAdvanceInterval = null;
  }
  autoAdvanceDeadline = null;
  autoAdvanceMode = null;
}

function getBaseAdvanceLabel(state) {
  if (!state) return 'Pokračovat ▸';
  if (state.phase === 'STANDINGS') {
    return '★ DALŠÍ OTÁZKA ▸ (Mezerník)';
  }
  if (state.phase === 'STEAL_ROUND_END') {
    return state.steal?.hasMoreQuestions
      ? 'Další kolo ▸ (Mezerník)'
      : 'Zobrazit výsledky ▸ (Mezerník)';
  }
  const ev = state.evaluation;
  if (!ev) return 'Pokračovat ▸';
  if (ev.skipRefunded) return 'Náhradní otázka ▸';
  if (ev.questionDone) {
    if (!state.showingRemaining && ev.totalRevealedCount < ev.targetRevealCount) {
      return '👁 Odhalit zbylé odpovědi ▸';
    }
    return ev.hasMoreQuestions ? 'Průběžné pořadí ▸' : 'Zobrazit výsledky ▸';
  }
  return `Další pokus (${state.round.subRound + 1} / ${state.round.maxSubRounds}) ▸`;
}

function updateAutoAdvanceButtons(remainingSec = null) {
  const showRecap = currentState?.phase === 'EVALUATION' && spotlightDone;
  const showStandings =
    currentState?.phase === 'STANDINGS' && currentState.banter?.status !== 'asking';
  const showStealEnd = currentState?.phase === 'STEAL_ROUND_END';

  const recapToggle = el('autoAdvanceToggleBtn');
  const standingsToggle = el('standingsAutoPauseBtn');
  const stealToggle = el('stealAutoPauseBtn');

  if (recapToggle) {
    recapToggle.classList.toggle('hidden', !showRecap);
    recapToggle.textContent = autoAdvancePaused ? '▶ Obnovit odpočet' : '⏸ Zastavit odpočet';
  }
  if (standingsToggle) {
    standingsToggle.classList.toggle('hidden', !showStandings);
    standingsToggle.textContent = autoAdvancePaused ? '▶ Obnovit odpočet' : '⏸ Zastavit odpočet';
  }
  if (stealToggle) {
    stealToggle.classList.toggle('hidden', !showStealEnd);
    stealToggle.textContent = autoAdvancePaused ? '▶ Obnovit odpočet' : '⏸ Zastavit odpočet';
  }

  if (showStealEnd && currentState) {
    const base = getBaseAdvanceLabel(currentState);
    const sBtn = el('stealAdvanceBtn');
    if (sBtn) {
      if (!autoAdvancePaused && remainingSec !== null && remainingSec >= 0) {
        sBtn.textContent = `${base} (${remainingSec}s)`;
      } else if (autoAdvancePaused) {
        sBtn.textContent = `${base} (pauza)`;
      } else {
        sBtn.textContent = base;
      }
    }
  }

  if (showRecap && currentState) {
    const base = getBaseAdvanceLabel(currentState);
    if (!autoAdvancePaused && remainingSec !== null && remainingSec >= 0) {
      el('advanceBtn').textContent = `${base} (${remainingSec}s)`;
    } else if (autoAdvancePaused) {
      el('advanceBtn').textContent = `${base} (pauza)`;
    } else {
      el('advanceBtn').textContent = base;
    }
    if (currentState.evaluation?.skippedByVote) {
      const notice = el('evalNotice');
      if (notice) {
        const suffix =
          !autoAdvancePaused && remainingSec !== null && remainingSec >= 0
            ? ` (pokračujeme za ${remainingSec} s)`
            : autoAdvancePaused
            ? ' (odpočet pozastaven)'
            : '';
        notice.className = 'eval-notice skip';
        notice.textContent = currentState.evaluation.skipRefunded
          ? `⏭ Otázka přeskočena — všechny odpovědi! Pak dostanete náhradní${suffix}.`
          : `⏭ Otázka přeskočena hlasováním — všechny odpovědi!${suffix}`;
      }
    }
  }

  if (showStandings && currentState) {
    const base = getBaseAdvanceLabel(currentState);
    if (!autoAdvancePaused && remainingSec !== null && remainingSec >= 0) {
      el('startNextQuestionBtn').textContent = `${base} (${remainingSec}s)`;
    } else if (autoAdvancePaused) {
      el('startNextQuestionBtn').textContent = `${base} (pauza)`;
    } else {
      el('startNextQuestionBtn').textContent = base;
    }
  }
}

function syncAutoAdvance(state, forceRestart = false) {
  if (!state) {
    stopAutoAdvance();
    return;
  }

  let mode = null;
  let key = null;
  if (state.phase === 'STANDINGS') {
    if (state.banter && state.banter.status === 'asking') {
      stopAutoAdvance();
      updateAutoAdvanceButtons(null);
      return;
    }
    mode = 'standings';
    key = `STANDINGS-${state.round.current}`;
  } else if (state.phase === 'STEAL_ROUND_END') {
    mode = 'steal_end';
    key = `STEAL_END-${state.round.current}`;
  } else if (state.phase === 'EVALUATION' && spotlightDone) {
    // Wait if questionDone needs mandatory revealRemaining first (finishSpotlight emits it automatically)
    const needsReveal =
      state.evaluation?.questionDone &&
      !state.evaluation?.skipRefunded &&
      !state.showingRemaining &&
      state.evaluation.totalRevealedCount < state.evaluation.targetRevealCount;
    if (!needsReveal) {
      mode = 'recap';
      key = `RECAP-${state.round.current}-${state.round.subRound}-${state.showingRemaining ? 1 : 0}-${
        state.evaluation?.skippedByVote ? 'skip' : 'norm'
      }`;
    }
  }

  if (!mode || isAnyModalOpen()) {
    stopAutoAdvance();
    updateAutoAdvanceButtons(null);
    return;
  }

  if (key !== autoAdvanceKey) {
    autoAdvanceKey = key;
    autoAdvancePaused = false;
  }

  if (autoAdvancePaused) {
    if (autoAdvanceInterval) {
      clearInterval(autoAdvanceInterval);
      autoAdvanceInterval = null;
    }
    autoAdvanceDeadline = null;
    autoAdvanceMode = mode;
    updateAutoAdvanceButtons(null);
    return;
  }

  if (!forceRestart && autoAdvanceInterval && autoAdvanceMode === mode && autoAdvanceDeadline) {
    const rem = Math.max(0, Math.ceil((autoAdvanceDeadline - Date.now()) / 1000));
    updateAutoAdvanceButtons(rem);
    return;
  }

  stopAutoAdvance();
  autoAdvanceMode = mode;
  autoAdvanceDeadline = Date.now() + AUTO_ADVANCE_SEC * 1000;
  updateAutoAdvanceButtons(AUTO_ADVANCE_SEC);

  autoAdvanceInterval = setInterval(() => {
    if (!currentState || autoAdvancePaused || isAnyModalOpen()) {
      updateAutoAdvanceButtons(null);
      return;
    }
    const remMs = autoAdvanceDeadline - Date.now();
    const remSec = Math.max(0, Math.ceil(remMs / 1000));
    updateAutoAdvanceButtons(remSec);
    if (remMs <= 0) {
      stopAutoAdvance();
      autoAdvancePaused = false;
      clearSpotlightTimers();
      socket.emit('host:advance');
    }
  }, 200);
}

// ==================== SPOTLIGHT REVEAL ENGINE ====================
function clearSpotlightTimers() {
  if (spotlightTimer) {
    clearTimeout(spotlightTimer);
    spotlightTimer = null;
  }
  if (spotlightProgressInterval) {
    clearInterval(spotlightProgressInterval);
    spotlightProgressInterval = null;
  }
}

function buildSpotlightSteps(state) {
  const { evaluation, board } = state;
  if (!evaluation || evaluation.skippedByVote) return [];

  const stepQuips = evaluation.stepQuips || {};
  const usedQuipAns = new Set();

  const missSteps = [];
  const hitGroups = new Map();

  for (const item of evaluation.items) {
    const isMiss = item.status === 'miss' || item.status === 'already_revealed';
    if (isMiss || item.matchedIndex === null) {
      missSteps.push({
        kind: 'misses',
        answerIndex: null,
        rank: null,
        text: null,
        boardPoints: 0,
        points: 0,
        collision: false,
        collisionCount: 0,
        popupQuip: item.popupQuip || null,
        item,
        items: [item],
      });
    } else {
      const idx = item.matchedIndex;
      if (!hitGroups.has(idx)) hitGroups.set(idx, []);
      hitGroups.get(idx).push(item);
    }
  }

  // Group colliding hits on the same answer into ONE step with extended duration!
  const hitSteps = [];
  for (const [ansIdx, group] of hitGroups.entries()) {
    const slot = board[ansIdx] || null;
    const isCollision = group.length > 1;
    let popupQuip = null;
    if (stepQuips[ansIdx] && !usedQuipAns.has(ansIdx)) {
      usedQuipAns.add(ansIdx);
      popupQuip = stepQuips[ansIdx];
    }
    hitSteps.push({
      kind: 'answer',
      answerIndex: ansIdx,
      rank: slot ? slot.rank : ansIdx + 1,
      text: slot ? slot.text : group[0].matchedText,
      boardPoints: slot && slot.points !== null ? slot.points : group[0].basePoints,
      points: group[0].points,
      collision: isCollision,
      collisionCount: group.length,
      popupQuip,
      item: group[0],
      items: group,
    });
  }

  hitSteps.sort((a, b) => a.boardPoints - b.boardPoints || a.rank - b.rank);
  const steps = [...missSteps, ...hitSteps];

  // Track running scores across spotlight steps to detect lead changes ("jde do vedení")
  const runningScores = new Map();
  const isTeamMode = state.settings?.mode === 'teams';
  if (isTeamMode && Array.isArray(state.teams)) {
    for (const t of state.teams) {
      runningScores.set(t.id, Number(t.score) || 0);
    }
  } else if (Array.isArray(state.players)) {
    for (const p of state.players) {
      if (p && p.connected !== false) {
        runningScores.set(p.id, Number(p.score) || 0);
      }
    }
  }
  for (const it of evaluation.items || []) {
    if (it && it.actorId !== undefined && typeof it.committedScore === 'number') {
      runningScores.set(it.actorId, it.committedScore);
    }
  }
  if (runningScores.size >= 2) {
    const getMaxStats = () => {
      let max = -Infinity;
      let count = 0;
      for (const val of runningScores.values()) {
        if (val > max) {
          max = val;
          count = 1;
        } else if (val === max) {
          count += 1;
        }
      }
      return { max, count };
    };
    for (const step of steps) {
      step.tookLeadActors = [];
      if (step.kind !== 'answer') continue;
      const before = getMaxStats();
      const wasSoleLeader = new Map();
      for (const it of step.items || []) {
        const prev = runningScores.get(it.actorId) || 0;
        wasSoleLeader.set(it.actorId, prev > 0 && prev === before.max && before.count === 1);
      }
      for (const it of step.items || []) {
        const prev = runningScores.get(it.actorId) || 0;
        runningScores.set(it.actorId, prev + (Number(it.points) || 0));
      }
      const after = getMaxStats();
      if (after.max <= 0 || after.count !== 1) continue;
      for (const it of step.items || []) {
        const next = runningScores.get(it.actorId) || 0;
        if ((Number(it.points) || 0) > 0 && !wasSoleLeader.get(it.actorId) && next === after.max) {
          it.tookLead = true;
          step.tookLeadActors.push(it.label);
        }
      }
    }
  } else {
    for (const step of steps) step.tookLeadActors = [];
  }

  return steps;
}

function playStepSound(step) {
  if (!step) return;
  if (step.kind === 'misses') {
    sound.playMiss();
    const actors = currentState?.settings?.mode === 'teams' ? currentState?.teams : currentState?.players;
    const hasColdStreak =
      Array.isArray(actors) &&
      step.items.some((it) => {
        const match = actors.find((a) => a && a.id === it.actorId);
        return match && (match.coldStreak || 0) >= 2;
      });
    if (hasColdStreak) sound.playEventMusic('three_strikes');
    return;
  }
  if (Array.isArray(step.tookLeadActors) && step.tookLeadActors.length > 0) {
    if (!sound.playEventMusic('lead_change')) sound.playLeadChange();
  } else if (step.items.some((i) => i.streakBonus > 0)) {
    if (!sound.playEventMusic('big_streak')) sound.playStreak();
  } else if (step.collision) {
    sound.playCollision();
  } else if (step.rank === 1) {
    sound.playTopAnswer();
  } else {
    sound.playFlip();
  }
}

function scheduleSpotlightAutoAdvance(durationMs = SPOTLIGHT_DURATION_MS) {
  clearSpotlightTimers();
  if (spotlightDone || spotlightSteps.length === 0) return;

  const startedAt = Date.now();
  const bar = el('spotProgressBar');
  if (bar) bar.style.width = '0%';

  spotlightProgressInterval = setInterval(() => {
    const pct = Math.min(100, ((Date.now() - startedAt) / durationMs) * 100);
    if (bar) bar.style.width = `${pct}%`;
  }, 80);

  spotlightTimer = setTimeout(() => {
    advanceSpotlightStep();
  }, durationMs);
}

function emitSpotlightSync(state, popupQuip = null) {
  if (IS_SPECTATOR_TV) return;
  if (!state || state.phase !== 'EVALUATION') return;
  const key = `${state.round.current}-${state.round.subRound}`;
  const revealedAnswerIndices = [];
  const revealedActorIds = [];
  let revealedItems = [];
  let currentStep = null;

  const projectStepItems = (step) =>
    (step?.items || []).map((it) => ({
      actorId: it.actorId,
      label: it.label,
      color: it.color,
      rawText: it.rawText,
      status: it.status,
      matchedText: it.matchedText,
      rank: step.rank,
      points: it.points,
      boardPoints: step.boardPoints,
      collision: step.collision,
      collisionPercent: it.collisionPercent,
      jokerUsed: it.jokerUsed,
      shieldUsed: it.shieldUsed,
      shieldSavedCollision: it.shieldSavedCollision,
      streak: it.streak,
      streakBonus: it.streakBonus,
      aiReason: it.aiReason || '',
      resolvedByGemini: Boolean(it.resolvedByGemini),
    }));

  if (spotlightDone || spotlightSteps.length === 0) {
    for (const slot of state.board || []) {
      if (slot.revealed) revealedAnswerIndices.push(slot.index);
    }
    for (const item of state.evaluation?.items || []) {
      revealedActorIds.push(item.actorId);
    }
    if (spotlightSteps.length > 0) {
      revealedItems = spotlightSteps.flatMap(projectStepItems);
    } else {
      const board = state.board || [];
      revealedItems = (state.evaluation?.items || []).map((it) => {
        const slot =
          it.matchedIndex !== null && it.matchedIndex !== undefined ? board[it.matchedIndex] : null;
        return {
          actorId: it.actorId,
          label: it.label,
          color: it.color,
          rawText: it.rawText,
          status: it.status,
          matchedText: it.matchedText,
          rank: slot
            ? slot.rank
            : it.matchedIndex !== null && it.matchedIndex !== undefined
              ? it.matchedIndex + 1
              : null,
          points: it.points,
          boardPoints: slot && slot.points !== null ? slot.points : it.basePoints || 0,
          collision: Boolean(it.collision || (it.collisionPercent && it.collisionPercent < 100)),
          collisionPercent: it.collisionPercent,
          jokerUsed: it.jokerUsed,
          shieldUsed: it.shieldUsed,
          shieldSavedCollision: it.shieldSavedCollision,
          streak: it.streak,
          streakBonus: it.streakBonus,
        };
      });
    }
  } else {
    const visibleSteps = spotlightSteps.slice(0, spotlightIndex + 1);
    for (const s of visibleSteps) {
      if (!s) continue;
      if (s.kind === 'answer' && s.answerIndex !== null) {
        revealedAnswerIndices.push(s.answerIndex);
      }
      for (const it of s.items || []) {
        revealedActorIds.push(it.actorId);
      }
    }
    revealedItems = visibleSteps.flatMap(projectStepItems);
    const s = spotlightSteps[spotlightIndex];
    if (s) {
      currentStep = {
        kind: s.kind,
        answerIndex: s.answerIndex,
        rank: s.rank,
        text: s.text,
        boardPoints: s.boardPoints,
        collision: s.collision,
        collisionCount: s.collisionCount,
        items: (s.items || []).map((it) => ({
          actorId: it.actorId,
          label: it.label,
          color: it.color,
          rawText: it.rawText,
          status: it.status,
          matchedText: it.matchedText,
          basePoints: it.basePoints,
          points: it.points,
          collisionPercent: it.collisionPercent,
          jokerUsed: it.jokerUsed,
          shieldUsed: it.shieldUsed,
          shieldSavedCollision: it.shieldSavedCollision,
          shieldSavedStreak: it.shieldSavedStreak,
          streak: it.streak,
          streakBonus: it.streakBonus,
          aiReason: it.aiReason || '',
          resolvedByGemini: Boolean(it.resolvedByGemini),
          previewTotalScore: it.previewTotalScore,
        })),
      };
    }
  }

  socket.emit('host:spotlightSync', {
    key,
    done: Boolean(spotlightDone || spotlightSteps.length === 0),
    stepIndex: spotlightIndex,
    totalSteps: spotlightSteps.length,
    revealedAnswerIndices,
    revealedActorIds,
    revealedItems,
    currentStep,
    fullBoard: spotlightDone || spotlightSteps.length === 0 ? state.board : null,
    quip: spotlightDone ? state.quip : null,
    popupQuip: popupQuip && popupQuip.text ? popupQuip : null,
  });
}

function runSpotlightStepEffects(step) {
  playStepSound(step);
  if (step && step.popupQuip && step.popupQuip.text) {
    const useTts = tts.enabled && !sound.muted && tts.isSupported();
    if (useTts) {
      // Wait for audio to finish loading & playing before advancing spotlight
      clearSpotlightTimers();
    } else {
      scheduleSpotlightAutoAdvance(6000);
    }
    if (currentState) emitSpotlightSync(currentState, step.popupQuip);
    const missGemItem =
      step.kind === 'misses' && Array.isArray(step.items)
        ? step.items.find((it) => it && it.resolvedByGemini && it.aiReason)
        : null;
    showMatonohaPopup(step.popupQuip, {
      speak: true,
      delayMs: 350,
      autoHideMs: 5500,
      context: buildAnswerContextForStep(step),
      geminiRejectReason: missGemItem ? missGemItem.aiReason : '',
      onSpeechDone: () => {
        if (!spotlightDone && spotlightSteps[spotlightIndex] === step) {
          clearSpotlightTimers();
          if (useTts) {
            scheduleSpotlightAutoAdvance(1500);
          } else {
            spotlightTimer = setTimeout(() => advanceSpotlightStep(), 1300);
          }
        }
      },
    });
  } else {
    hideMatonohaPopup();
    if (currentState) emitSpotlightSync(currentState, null);
    const dur = step && step.collision ? SPOTLIGHT_COLLISION_MS : SPOTLIGHT_DURATION_MS;
    scheduleSpotlightAutoAdvance(dur);
  }
}

function ensureSpotlight(state) {
  const isSkip = Boolean(state.evaluation?.skippedByVote);
  const key = `${state.round.current}-${state.round.subRound}-${isSkip ? 'skip' : 'run'}`;
  if (key === spotlightKey) return;

  spotlightKey = key;
  lastSyncedRemainingKey = null;

  if (isSkip) {
    clearSpotlightTimers();
    hideMatonohaPopup();
    spotlightSteps = [];
    spotlightIndex = 0;
    spotlightDone = true;
    autoAdvancePaused = false;
    emitSpotlightSync(state, null);
    sound.playSkip();
    syncAutoAdvance(state, true);
    return;
  }

  spotlightSteps = buildSpotlightSteps(state);
  spotlightIndex = 0;
  spotlightDone = spotlightSteps.length === 0;

  if (tts.enabled && !sound.muted && spotlightSteps.length > 0) {
    const parts = [];
    for (const st of spotlightSteps) {
      if (!st || !st.popupQuip) continue;
      if (Array.isArray(st.popupQuip.speechParts) && st.popupQuip.speechParts.length > 0) {
        parts.push(...st.popupQuip.speechParts);
      } else if (st.popupQuip.text) {
        parts.push(st.popupQuip.text);
      }
    }
    if (parts.length > 0) tts.prefetch(parts);
  }

  if (!spotlightDone) {
    runSpotlightStepEffects(spotlightSteps[0]);
  } else {
    clearSpotlightTimers();
    emitSpotlightSync(state, null);
    if (state.evaluation?.newlyRevealedIndices?.length === 0) sound.playStrike();
  }
}

function advanceSpotlightStep() {
  if (spotlightDone || spotlightSteps.length === 0) return;
  hideMatonohaPopup();
  if (spotlightIndex + 1 < spotlightSteps.length) {
    spotlightIndex += 1;
    runSpotlightStepEffects(spotlightSteps[spotlightIndex]);
    if (currentState) renderGame(currentState);
  } else {
    finishSpotlight();
  }
}

function finishSpotlight() {
  clearSpotlightTimers();
  hideMatonohaPopup();
  spotlightDone = true;
  if (currentState) {
    if (
      Array.isArray(currentState.board) &&
      currentState.board.length > 0 &&
      currentState.board.every((s) => s.revealed) &&
      !currentState.evaluation?.skippedByVote
    ) {
      sound.playEventMusic('board_cleared');
    } else if (currentState.evaluation?.newlyRevealedIndices?.length === 0) {
      sound.playEventMusic('all_missed');
    }
    if (currentState.evaluation?.endedByStrikes) {
      sound.playStrike();
    }
    // Automatically reveal unguessed answers on the board when the question is ending
    if (
      currentState.evaluation?.questionDone &&
      !currentState.evaluation?.skipRefunded &&
      !currentState.showingRemaining &&
      currentState.evaluation.totalRevealedCount < currentState.evaluation.targetRevealCount
    ) {
      socket.emit('host:revealRemaining');
    }
    emitSpotlightSync(currentState, null);
    renderGame(currentState);
    syncAutoAdvance(currentState);
  }
}

function getVisibleBoardForSpotlight(board) {
  if (spotlightDone || spotlightSteps.length === 0) {
    return { board, focusIndex: null };
  }
  const unlockedIndices = new Set();
  for (let i = 0; i <= spotlightIndex; i++) {
    const step = spotlightSteps[i];
    if (step && step.kind === 'answer') {
      unlockedIndices.add(step.answerIndex);
    }
  }
  const activeStep = spotlightSteps[spotlightIndex];
  const focusIndex = activeStep && activeStep.kind === 'answer' ? activeStep.answerIndex : null;

  const masked = board.map((slot) => {
    const show = slot.wasRevealed || unlockedIndices.has(slot.index) || (currentState?.showingRemaining && spotlightDone);
    if (show) return slot;
    return {
      ...slot,
      revealed: false,
      isNew: false,
      text: null,
      points: null,
      meta: null,
    };
  });
  return { board: masked, focusIndex };
}

// ==================== TIMER ====================
function updateTimerLoop() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  const timerWrap = el('timerWrap');
  const hasTimer =
    currentState &&
    (currentState.phase === 'ANSWERING' ||
      currentState.phase === 'TEAM_VOTING' ||
      STEAL_TIMED_PHASES.has(currentState.phase));
  if (!hasTimer) {
    timerWrap.classList.add('hidden');
    lastTickSec = null;
    return;
  }

  timerWrap.classList.remove('hidden');

  if (currentState.paused) {
    el('timerNum').textContent = `${currentState.pausedRemainingSec}s ⏸`;
    el('timerNum').classList.remove('urgent');
    el('timerBar').classList.remove('urgent');
    return;
  }

  if (!currentState.timerEndsAt) {
    timerWrap.classList.add('hidden');
    return;
  }

  const tick = () => {
    const remainingMs = Math.max(0, currentState.timerEndsAt - Date.now());
    const remainingSec = Math.ceil(remainingMs / 1000);
    const totalMs = Math.max(1000, currentState.timerDurationSec * 1000);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));

    const bar = el('timerBar');
    const num = el('timerNum');
    bar.style.width = `${pct}%`;
    num.textContent = `${remainingSec}s`;

    const urgent = remainingSec <= 5;
    bar.classList.toggle('urgent', urgent);
    num.classList.toggle('urgent', urgent);

    if (urgent && remainingSec > 0 && remainingSec !== lastTickSec) {
      sound.playTick();
      lastTickSec = remainingSec;
    }
  };
  tick();
  timerInterval = setInterval(tick, 150);
}

function renderStrikes(count, max) {
  const icons = [];
  for (let i = 0; i < max; i++) {
    icons.push(i < count ? '❌' : '○');
  }
  return `Pokusy bez trefy: ${icons.join(' ')}`;
}

// ==================== RENDERERS ====================
function renderLobby(state) {
  const { settings, players, teams, topics, sourceTags, poolStats, maxQuestions } = state;
  const isSteal = settings.mode === 'steal';
  const isTeamsLike = settings.mode === 'teams' || isSteal;
  el('modeSoloBtn').classList.toggle('active', settings.mode === 'solo');
  el('modeTeamsBtn').classList.toggle('active', settings.mode === 'teams');
  el('modeStealBtn')?.classList.toggle('active', isSteal);
  el('stealAnswerModeGroup')?.classList.toggle('hidden', !isSteal);
  const sMode = settings.stealAnswerMode || 'single';
  el('stealModeSingleBtn')?.classList.toggle('active', sMode === 'single');
  el('stealModeVoteBtn')?.classList.toggle('active', sMode === 'vote');
  el('stealModeCaptainBtn')?.classList.toggle('active', sMode === 'captain_pick');
  const qFreq = settings.quipFrequency || 'normal';
  el('quipFreqGroup')?.querySelectorAll('[data-quip-freq]').forEach((b) => {
    b.classList.toggle('active', b.dataset.quipFreq === qFreq);
  });
  const dMode = settings.detailHintMode || 'text';
  el('detailHintModeGroup')?.querySelectorAll('[data-detail-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.detailMode === dMode);
  });
  const penMult = Number(settings.penultimateMultiplier) || 1;
  const finMult = Number(settings.finalMultiplier) || 1;
  el('endgameMultGroup')?.querySelectorAll('[data-mult-preset]').forEach((b) => {
    b.classList.toggle('active', b.dataset.multPreset === `${penMult}-${finMult}`);
  });
  if (el('penultimateMultSelect')) el('penultimateMultSelect').value = String(penMult);
  if (el('finalMultSelect')) el('finalMultSelect').value = String(finMult);
  const puOn = settings.powerUpsEnabled !== false;
  el('powerUpsEnabledBtn')?.classList.toggle('active', puOn);
  const singlePuBtn = el('singlePowerUpBtn');
  if (singlePuBtn) {
    singlePuBtn.classList.toggle('active', Boolean(settings.singlePowerUpPerTurn));
    singlePuBtn.disabled = !puOn;
    singlePuBtn.style.opacity = puOn ? '1' : '0.45';
  }
  el('teamCountGroup').style.opacity = settings.mode === 'teams' ? '1' : '0.4';
  el('teamCountRange').disabled = settings.mode !== 'teams';
  const maxSubEl = el('maxSubRoundsRange');
  if (maxSubEl) {
    maxSubEl.disabled = isSteal;
    if (maxSubEl.parentElement) maxSubEl.parentElement.style.opacity = isSteal ? '0.4' : '1';
  }

  el('teamCountRange').value = settings.teamCount;
  el('teamCountVal').textContent = isSteal ? '2 (fix)' : settings.teamCount;
  el('answerSecRange').value = settings.answerSeconds;
  el('answerSecVal').textContent = `${settings.answerSeconds} s`;
  const roundsEl = el('roundsInput');
  if (roundsEl) {
    roundsEl.max = Math.max(1, maxQuestions);
    if (document.activeElement !== roundsEl) {
      roundsEl.value = settings.totalRounds;
    }
  }
  el('roundsVal').textContent = settings.totalRounds;
  const subRounds = settings.maxSubRounds || 3;
  if (el('maxSubRoundsRange')) el('maxSubRoundsRange').value = subRounds;
  if (el('maxSubRoundsVal')) el('maxSubRoundsVal').textContent = formatAttemptsLabel(subRounds);

  const selected = new Set(settings.selectedTags || []);
  const allActive = selected.size === 0;
  el('topicChips').innerHTML = [
    `<button type="button" class="tag-chip ${allActive ? 'active' : ''}" data-topic="ALL">★ Vše</button>`,
    ...(topics || [])
      .filter((t) => !(settings.familyOnly && t.id === 'party'))
      .map(
        (t) =>
          `<button type="button" class="tag-chip ${
            selected.has(t.id) ? 'active' : ''
          }" data-topic="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`
      ),
  ].join('');

  const sourceChipsEl = el('sourceChips');
  if (sourceChipsEl && Array.isArray(sourceTags)) {
    const selectedSrc = new Set(settings.selectedSources || []);
    const allSrcActive = selectedSrc.size === 0;
    const sc = (poolStats && poolStats.sourceCounts) || {};
    sourceChipsEl.innerHTML = [
      `<button type="button" class="tag-chip ${allSrcActive ? 'active' : ''}" data-source-tag="ALL">★ Vše</button>`,
      ...sourceTags.map((s) => {
        const cnt = typeof sc[s.id] === 'number' ? ` (${sc[s.id]})` : '';
        return `<button type="button" class="tag-chip ${
          selectedSrc.has(s.id) ? 'active' : ''
        }" data-source-tag="${escapeHtml(s.id)}">${escapeHtml(s.label)}${cnt}</button>`;
      }),
    ].join('');
  }

  if (poolStats) {
    el('poolCounter').textContent = settings.playedOnly
      ? `${poolStats.available} odehraných k dispozici`
      : settings.noRepeat
        ? poolStats.playedTotal > 0
          ? `${poolStats.unplayed} / ${poolStats.available} nehraných (${poolStats.playedTotal} odehráno)`
          : `${poolStats.unplayed} / ${poolStats.available} nehraných`
        : `${poolStats.available} dostupných`;
    el('resetHistoryBtn').classList.toggle('hidden', poolStats.playedTotal === 0);
    el('startGameBtn').disabled = poolStats.available === 0;
  }

  el('familyOnlyBtn').classList.toggle('active', Boolean(settings.familyOnly));
  el('noRepeatBtn').classList.toggle('active', Boolean(settings.noRepeat));
  const playedOnlyBtn = el('playedOnlyBtn');
  if (playedOnlyBtn) {
    playedOnlyBtn.classList.toggle('active', Boolean(settings.playedOnly));
    playedOnlyBtn.disabled = Boolean(poolStats && poolStats.playedTotal === 0 && !settings.playedOnly);
  }
  el('testModeBtn')?.classList.toggle('active', Boolean(settings.testMode));

  updatePresetUI(settings, poolStats);
  updateAccordionSummaries(state);

  const connectedCount = players.filter((p) => p.connected).length;
  el('playerCountPill').textContent = `${connectedCount} ${
    connectedCount === 1 ? 'hráč' : connectedCount >= 2 && connectedCount <= 4 ? 'hráči' : 'hráčů'
  }`;

  const roster = el('lobbyRoster');
  if (players.length === 0) {
    roster.innerHTML =
      '<div class="empty-hint">Zatím se nikdo nepřipojil. Naskenujte QR kód na telefonu!</div>';
    return;
  }

  if (settings.mode === 'solo') {
    roster.innerHTML = `<div class="roster-grid">${players
      .map(
        (p) => `
      <div class="player-chip ${p.connected ? '' : 'offline'}" style="border-left: 6px solid ${escapeHtml(p.color || '#22d3ee')};">
        <div class="player-chip-name">
          <span class="actor-dot" style="--actor-color: ${escapeHtml(p.color || '#22d3ee')};"></span>
          <span>${p.isKing ? '👑 ' : ''}${escapeHtml(p.name)}</span>
        </div>
        <span style="display:flex; align-items:center; gap:2px;">
          <button class="king-crown-btn ${p.isKing ? 'is-king' : ''}" data-set-king="${escapeHtml(p.id)}" title="Nastavit jako krále (ovládání hry z telefonu)" type="button">👑</button>
          <button class="kick-btn" data-kick="${escapeHtml(p.id)}" title="Odebrat hráče" type="button">✕</button>
        </span>
      </div>`
      )
      .join('')}</div>`;
  } else {
    roster.innerHTML = `<div class="team-columns">${teams
      .map((team) => {
        const members = players.filter((p) => p.teamId === team.id);
        return `
        <div class="team-box" style="--team-color: ${escapeHtml(team.color)};">
          <div class="team-box-header" style="gap:6px;">
            <span style="display:flex; align-items:center; gap:6px; flex:1; min-width:0;">
              <span>${escapeHtml(team.emoji)}</span>
              <input
                type="color"
                class="team-color-input"
                data-team-color-id="${escapeHtml(team.id)}"
                value="${escapeHtml(team.color)}"
                title="Změnit barvu týmu"
                aria-label="Barva týmu"
              />
              <input
                type="text"
                class="team-name-input"
                data-team-name-id="${escapeHtml(team.id)}"
                value="${escapeHtml(team.name)}"
                maxlength="20"
                title="Upravit název týmu"
                aria-label="Název týmu"
              />
            </span>
            <span class="pill">${members.length}</span>
          </div>
          ${
            members.length === 0
              ? '<div style="color: var(--muted); font-size: 0.85rem;">Prázdný tým</div>'
              : members
                  .map(
                    (m) => `
              <div class="team-member-row">
                <span style="display:flex; align-items:center; gap:6px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                  <span class="actor-dot" style="--actor-color: ${escapeHtml(m.color || team.color)};"></span>
                  ${m.isKing ? '👑 ' : ''}${escapeHtml(m.name)}
                </span>
                <span style="display:flex; align-items:center; gap:3px;">
                  <button class="king-crown-btn ${m.isKing ? 'is-king' : ''}" data-set-king="${escapeHtml(m.id)}" title="Nastavit jako krále" type="button">👑</button>
                  <select class="team-move-select" data-move-player="${escapeHtml(m.id)}" aria-label="Přesunout do týmu">
                    ${teams
                      .map(
                        (opt) =>
                          `<option value="${escapeHtml(opt.id)}" ${
                            opt.id === m.teamId ? 'selected' : ''
                          }>${escapeHtml(opt.emoji)}</option>`
                      )
                      .join('')}
                  </select>
                  <button class="kick-btn" data-kick="${escapeHtml(m.id)}" title="Odebrat" type="button">✕</button>
                </span>
              </div>`
                  )
                  .join('')
          }
        </div>`;
      })
      .join('')}</div>`;
  }
}

function renderBanterHost(state) {
  const card = el('standingsBanterCard');
  const quipCard = el('standingsQuipCard');
  if (!card) return;
  const b = state.banter;
  const hasActiveBanter = Boolean(b && b.status !== 'skipped');
  quipCard?.classList.toggle('hidden', hasActiveBanter);
  if (!hasActiveBanter) {
    if (b?.status === 'skipped' && b.id !== lastSkippedBanterKey) {
      lastSkippedBanterKey = b.id;
      tts.stop();
    }
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');
  const badge = el('banterTargetBadge');
  badge.textContent =
    b.status === 'answered'
      ? `🎤 ${b.targetPlayerName} odpověděl(a)`
      : `🎤 Tomi Paci se ptá: ${b.targetPlayerName}`;
  badge.style.borderColor = b.targetPlayerColor || 'var(--gold)';
  el('skipBanterBtn').classList.toggle('hidden', b.status === 'answered');
  el('banterHostPrompt').textContent = b.prompt || '';
  el('banterHostOptions').innerHTML = (b.options || [])
    .map((opt) => {
      const chosen = b.status === 'answered' && b.chosenKey === opt.key;
      const dimmed = b.status === 'answered' && !chosen;
      return `<div class="banter-host-opt ${chosen ? 'is-chosen' : ''} ${dimmed ? 'is-dim' : ''}">
        <span class="banter-key">${escapeHtml(opt.key)}</span>
        <span class="banter-label">${escapeHtml(opt.label)}</span>
      </div>`;
    })
    .join('');

  if (b.status === 'answered' && b.reaction?.text && b.id !== lastSpokenBanterReactionKey) {
    lastSpokenBanterReactionKey = b.id;
    sound.playFlip();
    if (tts.enabled && !sound.muted) {
      tts.prefetch(b.reaction.speechParts || [b.reaction.text]);
    }
    showMatonohaPopup(b.reaction, {
      speak: true,
      delayMs: 3000,
      autoHideMs: 8500,
      context: buildAnswerContextForBanter(b),
    });
  }
}

el('skipBanterBtn')?.addEventListener('click', () => {
  socket.emit('host:skipBanter');
});

function renderStandings(state) {
  const { round, leaderboard, quip } = state;
  el('standingsNextPill').textContent = `Chystá se otázka ${round.current} / ${round.total}`;

  el('standingsQuipText').textContent =
    quip && quip.text ? quip.text : 'Připravte si telefony, jdeme na další otázku!';

  renderBanterHost(state);

  const list = el('standingsList');
  list.classList.toggle('two-col', leaderboard.length > 5);
  const medals = ['🥇', '🥈', '🥉'];
  list.innerHTML = leaderboard
    .map(
      (row, idx) => `
    <div class="standings-row ${idx === 0 ? 'rank-1' : ''}" style="--row-color: ${escapeHtml(row.color)};">
      <span class="standings-rank">${medals[idx] || `${idx + 1}.`}</span>
      <span class="standings-name">${escapeHtml(row.emoji)} ${escapeHtml(row.name)}</span>
      <span class="standings-meta">
        ${row.streak >= 2 ? `<span class="streak-badge">🔥 ${row.streak}×</span>` : ''}
        ${row.jokerAvailable ? `<span class="joker-badge">🃏</span>` : ''}
      </span>
      <span class="standings-score">${row.score} b.</span>
    </div>`
    )
    .join('');
}

function renderPhaseStepper(phase, mode = 'solo') {
  const stepper = el('phaseStepper');
  if (!stepper) return;
  if (mode === 'steal') {
    const map = {
      FACEOFF_BUZZ: 0,
      FACEOFF_ANSWER: 0,
      PLAY_OR_PASS: 1,
      TEAM_PLAY: 2,
      STEAL_TEAM_DECIDE: 2,
      STEAL_ATTEMPT: 3,
      STEAL_ROUND_END: 3,
    };
    const currentIdx = map[phase] ?? -1;
    const labels = ['[1] ROZSTŘEL', '[2] HRÁT / PŘENECHAT', '[3] ODPOVÍDÁNÍ', '[4] KRÁDEŽ'];
    stepper.innerHTML = labels
      .map((lbl, idx) => {
        const cls = idx === currentIdx ? 'active' : idx < currentIdx ? 'done' : '';
        return `<span class="step-node ${cls}">${lbl}</span>`;
      })
      .join('<span>▸</span>');
    return;
  }
  const order = ['ANSWERING', 'TEAM_VOTING', 'EVALUATION'];
  const currentIdx = order.indexOf(phase);
  const labels = ['[1] ODPOVĚDI', '[2] HLASOVÁNÍ', '[3] VYHODNOCENÍ'];
  stepper.innerHTML = labels
    .map((lbl, idx) => {
      const cls = idx === currentIdx ? 'active' : idx >= 0 && idx < currentIdx ? 'done' : '';
      return `<span class="step-node ${cls}">${lbl}</span>`;
    })
    .join('<span>▸</span>');
}

function renderBoard(board, focusIndex = null) {
  const grid = el('boardGrid');
  grid.innerHTML = board
    .map((slot) => {
      const classes = ['board-tile'];
      if (slot.revealed) classes.push('revealed');
      if (slot.isNew) classes.push('is-new');
      if (slot.unclaimed) classes.push('is-unclaimed');
      if (slot.meta && slot.meta.collision) classes.push('is-collision');
      if (focusIndex !== null && slot.index === focusIndex) classes.push('spotlight-focus');

      return `
      <div class="${classes.join(' ')}">
        <div class="tile-inner">
          <div class="tile-face tile-front">
            <div class="tile-slot-num">${slot.rank}</div>
          </div>
          <div class="tile-face tile-back">
            <div class="tile-rank">${slot.rank}.</div>
            <div class="tile-text-wrap">
              <div class="tile-answer">${slot.revealed ? escapeHtml(slot.text) : ''}${
        slot.unclaimed ? '<span class="unclaimed-badge">NEODHALENO</span>' : ''
      }</div>
            </div>
            <div class="tile-points">${slot.revealed ? slot.points : ''}</div>
          </div>
        </div>
      </div>`;
    })
    .join('');
}

function renderSpotlightCard(step, stepNum, totalSteps) {
  const card = el('evalSpotlight');
  const isGroupedCollision = step.kind === 'answer' && step.collision && step.items.length > 1;
  const item = step.item;
  card.className = 'spotlight-card';
  card.style.setProperty('--actor-color', isGroupedCollision ? '#ffcc00' : item.color || '#22d3ee');

  if (isGroupedCollision) {
    const pct = item.collisionPercent || 75;
    const leadBadge =
      Array.isArray(step.tookLeadActors) && step.tookLeadActors.length > 0
        ? `<span class="lead-badge">👑 ${escapeHtml(step.tookLeadActors[0])} JDE DO VEDENÍ!</span>`
        : '';
    el('spotHeroPlayer').innerHTML = `
      <span style="color:var(--gold);">⚡ SRÁŽKA!</span>
      <span class="pill" style="border-color:var(--gold); color:var(--gold);">${step.collisionCount}× • ${pct} %</span>
      ${leadBadge}
    `;
    card.classList.add('kind-collision');
    el('spotRank').textContent = `${step.rank}.`;
    el('spotAnswer').textContent = step.text;
    el('spotTyped').textContent = `Všichni dali stejnou odpověď — každý dostává ${pct} % bodů!`;
    el('spotPoints').textContent = `+${item.basePoints} b.`;

    el('spotPlayers').innerHTML = step.items
      .map(
        (it) => `
      <div class="spotlight-player-chip" style="--actor-color:${escapeHtml(it.color || '#22d3ee')};">
        <span class="actor-dot" style="--actor-color:${escapeHtml(it.color || '#22d3ee')};"></span>
        <span>${escapeHtml(it.label)}</span>
        ${it.rawText ? `<span style="color:var(--muted); font-weight:600;">„${escapeHtml(it.rawText)}“</span>` : ''}
        ${it.jokerUsed ? '<span class="joker-badge">🃏 ×2</span>' : ''}
        ${it.shieldSavedCollision ? '<span class="shield-badge">🛡️ ŠTÍT 100 %</span>' : it.shieldUsed ? '<span class="shield-badge">🛡️</span>' : ''}
        ${it.streakBonus > 0 ? `<span class="streak-badge">🔥 +${it.streakBonus}</span>` : it.streak >= 2 ? `<span class="streak-badge">🔥 ${it.streak}×</span>` : ''}
        <span class="spotlight-player-gain">+${it.points} b.</span>
        <span class="spotlight-player-total">(celkem ${it.previewTotalScore} b.)</span>
      </div>`
      )
      .join('');
  } else {
    const leadBadge =
      Array.isArray(step.tookLeadActors) && step.tookLeadActors.length > 0
        ? '<span class="lead-badge">👑 JDE DO VEDENÍ!</span>'
        : '';
    el('spotHeroPlayer').innerHTML = `
      <span class="actor-dot" style="--actor-color:${escapeHtml(item.color || '#22d3ee')}; width:18px; height:18px;"></span>
      <span>${escapeHtml(item.label)}</span>
      ${item.jokerUsed ? '<span class="joker-badge">🃏 ŽOLÍK ×2</span>' : ''}
      ${item.shieldSavedStreak ? '<span class="shield-badge">🛡️ SÉRIE ZACHRÁNĚNA</span>' : item.shieldSavedCollision ? '<span class="shield-badge">🛡️ ŠTÍT 100 %</span>' : item.shieldUsed ? '<span class="shield-badge">🛡️ ŠTÍT</span>' : ''}
      ${item.streakBonus > 0 ? `<span class="streak-badge">🔥 SÉRIE +${item.streakBonus}</span>` : item.streak >= 2 ? `<span class="streak-badge">🔥 ${item.streak}×</span>` : ''}
      ${leadBadge}
    `;

    if (step.kind === 'misses') {
      card.classList.add('kind-misses');
      if (item.status === 'already_revealed') {
        el('spotRank').textContent = '↺ UŽ BYLO';
        el('spotAnswer').textContent = item.rawText ? `„${item.rawText}“` : `(${item.matchedText})`;
        el('spotTyped').textContent = `Již odhaleno na tabuli: ${item.matchedText} • 0 bodů`;
      } else {
        el('spotRank').textContent = 'MIMO';
        el('spotAnswer').textContent = item.rawText ? `„${item.rawText}“` : '— bez odpovědi —';
      if (item.rawText) {
        el('spotTyped').textContent =
          item.missReason && !(item.resolvedByGemini && item.aiReason)
            ? `Mimo tabuli • ${item.missReason}`
            : 'Mimo tabuli • 0 bodů';
      } else {
        el('spotTyped').textContent = 'Nebyla odeslána odpověď • 0 bodů';
      }
      }
      el('spotPoints').textContent = '0 b.';
    } else {
      card.classList.add(step.collision ? 'kind-collision' : 'kind-hit');
      el('spotRank').textContent = `${step.rank}.`;
      el('spotAnswer').textContent = step.text;
      el('spotTyped').textContent = item.rawText ? `Napsal(a): „${item.rawText}“` : '';
      el('spotPoints').textContent = `+${item.points} b.`;
    }

    el('spotPlayers').innerHTML = `
      <div class="spotlight-player-chip" style="--actor-color:${escapeHtml(item.color || '#22d3ee')};">
        <span>Celkové body po tomto pokusu:</span>
        <span class="spotlight-player-gain ${item.points > 0 ? '' : 'zero'}">${item.previewTotalScore} b.</span>
        <span class="spotlight-player-total">(předtím ${item.committedScore} b.)</span>
      </div>`;
  }

  const spotGemCard = el('spotGeminiRejectCard');
  const spotGemText = el('spotGeminiRejectText');
  if (spotGemCard && spotGemText) {
    const gemMiss =
      step.kind === 'misses' && Array.isArray(step.items)
        ? step.items.find((it) => it && it.resolvedByGemini && it.aiReason)
        : null;
    if (gemMiss) {
      spotGemText.textContent = gemMiss.aiReason;
      spotGemCard.classList.remove('hidden');
    } else {
      spotGemCard.classList.add('hidden');
      spotGemText.textContent = '';
    }
  }

  el('spotStepLabel').textContent = `Krok ${stepNum} / ${totalSteps}`;
  el('spotNextBtn').textContent = stepNum >= totalSteps ? 'Shrnutí ▸' : 'Další ▸';
}

function renderHostContinuePills(state) {
  const cv = state && state.continueVote;
  const show = Boolean(cv && cv.active && cv.count > 0);
  const text = show ? `👥 Pokračovat: ${cv.count} / ${cv.needed}` : '';
  for (const id of [
    'hostContinueVotePill',
    'standingsContinueVotePill',
    'gameOverContinueVotePill',
    'stealContinueVotePill',
  ]) {
    const node = el(id);
    if (!node) continue;
    node.classList.toggle('hidden', !show);
    if (show) node.textContent = text;
  }
}

function hideStealEventModal() {
  if (stealModalTimer) {
    clearTimeout(stealModalTimer);
    stealModalTimer = null;
  }
  el('stealEventModal')?.classList.add('hidden');
  if (currentState) syncAutoAdvance(currentState);
}

function dismissStealEventModal() {
  if (tts.speaking) tts.stop();
  hideStealEventModal();
}

function showStealEventModal(action) {
  const modal = el('stealEventModal');
  const card = el('stealEventModalCard');
  if (!modal || !card || !action || !action.text) return;
  const type = action.type || 'info';
  if (type === 'skip') return;

  const badgeMap = {
    buzz: '⚡ ROZSTŘEL',
    false_start: '🚨 PŘEDČASNÝ START',
    hit: '✅ SPRÁVNĚ!',
    strike: '❌ KŘÍŽEK',
    miss: '❌ VEDLE',
    timeout: '⏱ VYPRŠEL ČAS',
    steal_hit: '🚨 KRÁDEŽ ÚSPĚŠNÁ!',
    steal_miss: '🛡️ OBRANA USPĚLA!',
  };
  const kindClass =
    type === 'hit' || type === 'steal_hit'
      ? 'is-hit'
      : type === 'buzz'
        ? 'is-buzz'
        : 'is-miss';

  card.className = `steal-event-modal-card ${kindClass}`;
  const badgeEl = el('stealModalBadge');
  const actorEl = el('stealModalActor');
  const typedEl = el('stealModalTyped');
  const verdictEl = el('stealModalVerdict');

  badgeEl.textContent = badgeMap[type] || '▸ VÝSLEDEK TAHU';
  actorEl.textContent = action.actorLabel || action.teamName || '';
  if (action.rawText) {
    typedEl.textContent = `„${action.rawText}“`;
    typedEl.classList.remove('hidden');
  } else {
    typedEl.textContent = '';
    typedEl.classList.add('hidden');
  }
  verdictEl.textContent = action.text;
  const modalGemEl = el('stealModalGemini');
  const isReject = type === 'miss' || type === 'strike' || type === 'steal_miss';
  const rawGeminiText =
    isReject && action.resolvedByGemini && action.aiReason ? String(action.aiReason).trim() : '';
  const verdictNorm = String(verdictEl.textContent || '').trim();
  const geminiText =
    rawGeminiText && !verdictNorm.includes(rawGeminiText) ? rawGeminiText : '';
  if (modalGemEl) {
    if (geminiText) {
      modalGemEl.innerHTML = `<div class="matonoha-gemini-text">${escapeHtml(geminiText)}</div>`;
      modalGemEl.classList.remove('hidden');
    } else {
      modalGemEl.classList.add('hidden');
      modalGemEl.innerHTML = '';
    }
  }

  modal.classList.remove('hidden');
  if (stealModalTimer) clearTimeout(stealModalTimer);

  const readingMs = computeReadingDurationMs(
    [
      badgeEl.textContent,
      actorEl.textContent,
      typedEl.textContent,
      verdictEl.textContent,
      geminiText,
      action.popupQuip?.text,
    ],
    { baseMs: 2000, charsPerSec: 16, minMs: 4200, maxMs: 22000 }
  );
  const postSpeechTailMs = geminiText
    ? Math.max(3000, Math.round((geminiText.length / 17) * 1000))
    : 1800;
  const openedAt = Date.now();

  if (action.popupQuip?.text && isHostSpeechActive()) {
    const qp = action.popupQuip;
    const parts = Array.isArray(qp.speechParts) && qp.speechParts.length > 0 ? qp.speechParts : [qp.text];
    const armSafetyCap = () => {
      if (stealModalTimer) clearTimeout(stealModalTimer);
      stealModalTimer = setTimeout(() => dismissStealEventModal(), 32000);
    };
    armSafetyCap();
    tts.speakSequence(parts, {
      isMuted: sound.muted,
      onStart: armSafetyCap,
      onPartStart: armSafetyCap,
      onEnd: () => {
        if (stealModalTimer) clearTimeout(stealModalTimer);
        const rem = Math.max(postSpeechTailMs, readingMs - (Date.now() - openedAt));
        stealModalTimer = setTimeout(() => hideStealEventModal(), rem);
      },
    });
  } else {
    stealModalTimer = setTimeout(() => hideStealEventModal(), readingMs);
  }
}

function renderStealPanel(state) {
  const panel = el('stealPanel');
  if (!panel) return;
  const s = state.steal;
  if (!s || !STEAL_PHASES.has(state.phase)) {
    panel.classList.add('hidden');
    hideStealEventModal();
    return;
  }
  panel.classList.remove('hidden');

  // Update 4-step Krádež stepper
  const stepMap = {
    FACEOFF_BUZZ: 'FACEOFF',
    FACEOFF_ANSWER: 'FACEOFF',
    PLAY_OR_PASS: 'DECIDE',
    TEAM_PLAY: 'PLAY',
    STEAL_TEAM_DECIDE: 'PLAY',
    STEAL_ATTEMPT: 'STEAL',
    STEAL_ROUND_END: 'STEAL',
  };
  const stepOrder = ['FACEOFF', 'DECIDE', 'PLAY', 'STEAL'];
  const activeStep = stepMap[state.phase] || 'FACEOFF';
  const activeIdx = stepOrder.indexOf(activeStep);
  el('stealStageStepper')?.querySelectorAll('[data-steal-step]').forEach((node) => {
    const idx = stepOrder.indexOf(node.dataset.stealStep);
    node.classList.toggle('is-active', idx === activeIdx);
    node.classList.toggle('is-done', idx < activeIdx);
  });

  // Sound feedback + modal spotlight on new steal action
  if (s.lastAction && s.lastAction.seq && s.lastAction.seq !== lastStealActionSeq) {
    lastStealActionSeq = s.lastAction.seq;
    const t = s.lastAction.type;
    if (t === 'buzz') {
      sound.stopMusic({ fadeMs: 250 });
      sound.playBuzz();
    } else if (t === 'hit') {
      sound.playFlip();
    } else if (t === 'strike' || t === 'miss' || t === 'timeout' || t === 'false_start') {
      const isThirdStrike = t === 'strike' && s.lastAction.strikes >= (s.maxStrikes || 3);
      if (!(isThirdStrike && sound.playEventMusic('three_strikes'))) {
        sound.playStrike();
      }
    } else if (t === 'steal_hit') {
      if (!sound.playEventMusic('board_cleared')) sound.playStealSuccess();
    } else if (t === 'steal_miss') {
      sound.playStealFail();
      sound.playEventMusic('all_missed');
    }
    showStealEventModal(s.lastAction);
  }

  const [blue, red] = s.teams || [];
  const prevBlue = lastStealScores['team-blue'] ?? 0;
  const prevRed = lastStealScores['team-red'] ?? 0;
  const curBlue = blue?.score ?? 0;
  const curRed = red?.score ?? 0;
  let stealLeadNote = '';
  if (state.phase === 'STEAL_ROUND_END' && s.roundWinnerTeamId) {
    const winId = s.roundWinnerTeamId;
    const wasAhead =
      (winId === 'team-blue' && prevBlue > prevRed) ||
      (winId === 'team-red' && prevRed > prevBlue);
    const isNowAhead =
      (winId === 'team-blue' && curBlue > curRed) ||
      (winId === 'team-red' && curRed > curBlue);
    if (!wasAhead && isNowAhead) {
      stealLeadNote = ` 👑 ${s.roundWinnerTeamName} jdou do vedení!`;
      if (lastStealLeadAnnouncedRound !== state.round.current) {
        lastStealLeadAnnouncedRound = state.round.current;
        sound.playLeadChange();
      }
    }
  } else {
    lastStealScores = { 'team-blue': curBlue, 'team-red': curRed };
  }
  const strikeIcons = Array.from({ length: s.maxStrikes || 3 }, (_, i) =>
    `<span class="steal-strike-x ${i < s.strikes ? 'is-on' : ''}">${i < s.strikes ? '✕' : '·'}</span>`
  ).join('');
  el('stealScoreBar').innerHTML = `
    <div class="steal-team-card ${s.activeTeamId === blue?.id ? 'is-active' : ''}" style="--team-color:${escapeHtml(blue?.color || '#3b82f6')};">
      <div class="steal-team-head">${escapeHtml(blue?.emoji || '🔵')} ${escapeHtml(blue?.name || 'Modří')}</div>
      <div class="steal-team-score">${blue?.score ?? 0} b.</div>
      <div class="steal-team-cap">Kapitán: ${escapeHtml(blue?.captainName || '—')}</div>
    </div>
    <div class="steal-bank-box">
      <div class="steal-bank-label">BANK KOLA</div>
      <div class="steal-bank-val">${s.roundBank} b.</div>
      <div class="steal-strikes" aria-label="Křížky">${strikeIcons}</div>
    </div>
    <div class="steal-team-card ${s.activeTeamId === red?.id ? 'is-active' : ''}" style="--team-color:${escapeHtml(red?.color || '#ef4444')};">
      <div class="steal-team-head">${escapeHtml(red?.emoji || '🔴')} ${escapeHtml(red?.name || 'Červení')}</div>
      <div class="steal-team-score">${red?.score ?? 0} b.</div>
      <div class="steal-team-cap">Kapitán: ${escapeHtml(red?.captainName || '—')}</div>
    </div>
  `;

  const titleEl = el('stealActionTitle');
  const subEl = el('stealActionSub');
  const advBtn = el('stealAdvanceBtn');
  const banner = el('stealActionBanner');

  advBtn?.classList.add('hidden');
  const decideCardsEl = el('stealDecideCards');
  if (decideCardsEl) {
    decideCardsEl.classList.add('hidden');
    decideCardsEl.innerHTML = '';
  }
  banner.className = 'card steal-action-banner';

  if (state.phase === 'FACEOFF_BUZZ') {
    const isGreen = Boolean(s.buzzReady);
    if (s.awaitingSpeech) {
      banner.classList.add('is-wait-green');
      titleEl.textContent = '🎙️ Tomi Paci čte otázku…';
      subEl.textContent = `Rozstřel kapitánů: ${blue?.captainName || '—'} vs ${red?.captainName || '—'}`;
    } else if (isGreen) {
      const greenKey = `${state.round.current}-go`;
      if (greenKey !== lastBuzzGreenKey) {
        lastBuzzGreenKey = greenKey;
        sound.playGo();
      }
      banner.classList.add('is-green-go');
      titleEl.textContent = '🟢 TEĎ! BZUČTE!';
      subEl.textContent = `${blue?.captainName || '—'} vs ${red?.captainName || '—'}`;
    } else {
      banner.classList.add('is-wait-green');
      titleEl.textContent = '🔴 PŘIPRAVIT… ČEKEJTE NA ZELENOU!';
      subEl.textContent = `${blue?.captainName || '—'} vs ${red?.captainName || '—'} — předčasný klik = výhoda soupeře`;
    }
  } else if (state.phase === 'FACEOFF_ANSWER') {
    banner.style.setProperty('--team-color', s.activeTeamColor || '#22d3ee');
    if (s.faceoffStage === 'second_rebuttal' && s.faceoffFirstHit) {
      titleEl.textContent = `${s.activeTeamEmoji || ''} ${s.activeTeamName}: odpovídá ${s.activePlayerName}`;
      subEl.textContent = `Musí překonat #${s.faceoffFirstHit.rank} „${s.faceoffFirstHit.text}“ (${s.faceoffFirstHit.points} b.)!`;
    } else if (s.faceoffStage === 'second_after_miss') {
      titleEl.textContent = `${s.activeTeamEmoji || ''} ${s.activeTeamName}: odpovídá ${s.activePlayerName}`;
      subEl.textContent = 'Soupeř netrefil — stačí jakákoliv odpověď na tabuli!';
    } else if (s.faceoffStage === 'sudden_death') {
      titleEl.textContent = `⚡ NÁHLÁ SMRT (#${s.faceoffAttempt}): ${s.activePlayerName} (${s.activeTeamName})`;
      subEl.textContent = 'Ani jeden tým zatím netrefil — rozhoduje první zásah!';
    } else {
      titleEl.textContent = `${s.activeTeamEmoji || ''} ${s.activeTeamName}: odpovídá ${s.activePlayerName}`;
      subEl.textContent = 'Když trefí #1, vyhrává rozstřel okamžitě!';
    }
  } else if (state.phase === 'PLAY_OR_PASS') {
    const pp = s.playPassSummary;
    titleEl.textContent = `🏆 ${s.faceoffWinnerTeamName} vyhráli rozstřel — HRÁT nebo PŘENECHAT?`;
    subEl.textContent = pp
      ? `Hlasování týmu: 🎯 Hrát (${pp.playCount}) • 🤝 Přenechat (${pp.passCount}) — potřeba ${pp.needed} z ${pp.totalVoters}`
      : 'Rozhodněte se na telefonech!';
    banner.classList.add('is-gold');
  } else if (state.phase === 'TEAM_PLAY') {
    banner.style.setProperty('--team-color', s.activeTeamColor || '#22d3ee');
    if (s.isMultiSubmit) {
      titleEl.textContent = `${s.activeTeamEmoji || ''} ${s.activeTeamName} hrají (${s.submittedCount}/${s.teamMemberCount})`;
      subEl.textContent =
        s.stealAnswerMode === 'captain_pick'
          ? `Finální tip vybírá: ${s.activePlayerName}`
          : 'Týmové hlasování na telefonech';
    } else {
      titleEl.textContent = `${s.activeTeamEmoji || ''} ${s.activeTeamName} hrají — na tahu: ${s.activePlayerName}`;
      subEl.textContent = '';
    }
  } else if (state.phase === 'STEAL_TEAM_DECIDE') {
    const opts = Array.isArray(s.decideOptions) ? s.decideOptions : [];
    titleEl.textContent =
      s.decideMode === 'captain_pick'
        ? `👑 ${s.activeTeamEmoji || ''} ${s.activePlayerName} vybírá odpověď týmu`
        : `🗳 ${s.activeTeamEmoji || ''} ${s.activeTeamName} hlasují o odpovědi`;
    subEl.textContent = opts.length > 0 ? 'Návrhy od týmu:' : 'Vyberte finální odpověď na telefonech!';
    if (decideCardsEl && opts.length > 0) {
      decideCardsEl.innerHTML = opts
        .map(
          (o) => `
          <div class="steal-decide-card">
            <div class="steal-decide-text">„${escapeHtml(o.text)}“</div>
            ${
              s.decideMode === 'vote'
                ? `<div class="steal-decide-meta">${o.votes} hl. • ${o.chancePercent}%</div>`
                : ''
            }
          </div>`
        )
        .join('');
      decideCardsEl.classList.remove('hidden');
    }
    banner.classList.add('is-gold');
  } else if (state.phase === 'STEAL_ATTEMPT') {
    banner.classList.add('is-steal');
    titleEl.textContent = `🚨 ŠANCE NA KRÁDEŽ! ${s.activeTeamEmoji || ''} ${s.activeTeamName}`;
    subEl.textContent = s.isMultiSubmit
      ? `Všichni pošlete tip (${s.submittedCount}/${s.teamMemberCount}) — stačí 1 skrytá odpověď a berete ${s.roundBank} b.!`
      : `Kapitán ${s.activePlayerName} má 1 pokus — stačí jakákoliv skrytá odpověď a berou celý bank ${s.roundBank} b.!`;
  } else if (state.phase === 'STEAL_ROUND_END') {
    if (s.roundOutcome === 'steal_success') {
      banner.classList.add('is-steal');
      titleEl.textContent = `🚨 ${s.roundWinnerTeamEmoji || ''} ${s.roundWinnerTeamName} UKRADLI ${s.roundAwardedPoints} b.!`;
      subEl.textContent = `Druhý tým bere za toto kolo 0 bodů.${stealLeadNote}`;
    } else if (s.roundOutcome === 'steal_failed') {
      banner.classList.add('is-win');
      titleEl.textContent = `🛡️ ${s.roundWinnerTeamEmoji || ''} ${s.roundWinnerTeamName} ubránili ${s.roundAwardedPoints} b.!`;
      subEl.textContent = `Pokus o krádež nevyšel.${stealLeadNote}`;
    } else if (s.roundOutcome === 'skipped') {
      titleEl.textContent = '⏭ Kolo přeskočeno hlasováním';
      subEl.textContent = state.evaluation?.skipRefunded || state.round?.skipRefunded
        ? 'Dostanete náhradní otázku.'
        : 'Žádný tým nezískal body.';
    } else {
      banner.classList.add('is-win');
      titleEl.textContent = `🎉 ${s.roundWinnerTeamEmoji || ''} ${s.roundWinnerTeamName} berou celý bank ${s.roundAwardedPoints} b.!`;
      subEl.textContent = `Tabule odhalena!${stealLeadNote}`;
    }
    advBtn?.classList.remove('hidden');
    if (advBtn) advBtn.textContent = getBaseAdvanceLabel(state);
  }

  const lastBar = el('stealLastActionBar');
  if (state.phase !== 'STEAL_ROUND_END' && s.lastAction && s.lastAction.text) {
    lastBar?.classList.remove('hidden');
    if (el('stealLastActionText')) el('stealLastActionText').textContent = s.lastAction.text;
  } else {
    lastBar?.classList.add('hidden');
  }
}

function renderGame(state) {
  const {
    round,
    question,
    quip,
    skipVote,
    board,
    phase,
    paused,
    players,
    submissionStats,
    teamVotingSummary,
    evaluation,
  } = state;

  const isSteal = state.settings?.mode === 'steal' && STEAL_PHASES.has(phase);
  renderPhaseStepper(phase, state.settings?.mode || 'solo');
  el('gameView').dataset.phase = phase;
  el('gameView').dataset.evalStage = phase === 'EVALUATION' ? (spotlightDone ? 'recap' : 'spotlight') : '';
  el('pauseBanner').classList.toggle('hidden', !paused);
  el('evalLoadingBanner')?.classList.toggle('hidden', !state.evaluatingSemantic);

  if (isSteal && state.steal) {
    el('roundPill').textContent = `Kolo ${round.current} / ${round.total}`;
    el('subRoundPill').textContent = `Bank ${state.steal.roundBank} b. • Křížky ${state.steal.strikes}/${state.steal.maxStrikes}`;
  } else {
    el('roundPill').textContent = `Otázka ${round.current} / ${round.total}`;
    el('subRoundPill').textContent = `Pokus ${round.subRound} / ${round.maxSubRounds} • Odhaleno ${round.revealedCount} / ${round.totalAnswers}`;
  }
  const multPill = el('roundMultPill');
  if (multPill) {
    const mult = Number(round.multiplier) || 1;
    multPill.classList.toggle('hidden', mult <= 1);
    if (mult > 1) multPill.textContent = `🔥 ${mult}× BODY`;
  }
  el('questionText').textContent = question ? question.text : '';
  const qHintEl = el('questionHint');
  if (qHintEl) {
    // Format hint stays only on player phones to keep TV clean and uncluttered
    qHintEl.innerHTML = '';
    qHintEl.classList.add('hidden');
  }

  const srcPill = el('questionSourcePill');
  if (srcPill) {
    if (question) {
      const isAi = question.source === 'ai';
      const isSurvey = Boolean(question.primarySource && question.primarySource.includes('kalibrace'));
      const label = question.primarySource || (isAi ? 'AI otázka' : 'Z databáze');
      const dateStr =
        question.sourceDate && !/\b20\d{2}\b/.test(label) ? ` (${question.sourceDate})` : '';
      const fullLabel = `${label}${dateStr}`;
      srcPill.classList.remove('hidden');
      srcPill.classList.toggle('source-ai', isAi);
      srcPill.classList.toggle('source-db', !isAi);
      srcPill.classList.toggle('source-survey', isSurvey);
      srcPill.textContent = `${isAi ? (isSurvey ? '📊' : '🤖') : '📚'} Zdroj: ${fullLabel}`;
      srcPill.title = fullLabel;
    } else {
      srcPill.classList.add('hidden');
    }
  }

  const skipBanner = el('hostSkipBanner');
  if (skipVote && skipVote.active) {
    skipBanner.classList.remove('hidden');
    const modeLabel =
      skipVote.mode === 'refund'
        ? `↺ ${skipVote.proposerLabel} navrhuje ZRUŠIT otázku (0 b., nepočítá se)`
        : `⏭ ${skipVote.proposerLabel} navrhuje UKONČIT otázku (ponechat body)`;
    el('hostSkipText').textContent = `${modeLabel} — potřeba ${skipVote.needed} z ${skipVote.totalVoters} hlasů`;
    el('hostSkipCount').textContent = `👍 ${skipVote.yesCount} / 👎 ${skipVote.noCount}`;
  } else {
    skipBanner.classList.add('hidden');
  }

  const mCard = el('matonohaCard');
  if (quip && quip.text) {
    mCard.classList.remove('hidden');
    mCard.className = `matonoha-card mood-${quip.mood || 'intro'}`;
    el('matonohaText').textContent = quip.text;
  } else {
    mCard.classList.add('hidden');
  }

  if (phase === 'EVALUATION' && evaluation) {
    el('stealPanel')?.classList.add('hidden');
    ensureSpotlight(state);
    el('gameView').dataset.evalStage = spotlightDone ? 'recap' : 'spotlight';
    if (spotlightDone && state.showingRemaining) {
      const remKey = `${state.round.current}-${state.round.subRound}-rem`;
      if (remKey !== lastSyncedRemainingKey) {
        lastSyncedRemainingKey = remKey;
        emitSpotlightSync(state, null);
      }
    }
    const { board: displayBoard, focusIndex } = getVisibleBoardForSpotlight(board);
    renderBoard(displayBoard, focusIndex);

    el('answeringPanel').classList.add('hidden');
    el('votingPanel').classList.add('hidden');
    el('evaluationPanel').classList.remove('hidden');

    if (!spotlightDone && spotlightSteps.length > 0) {
      el('evalSpotlight').classList.remove('hidden');
      el('evalRecap').classList.add('hidden');
      renderSpotlightCard(
        spotlightSteps[spotlightIndex],
        spotlightIndex + 1,
        spotlightSteps.length,
        evaluation
      );
    } else {
      el('evalSpotlight').classList.add('hidden');
      el('spotGeminiRejectCard')?.classList.add('hidden');
      el('evalRecap').classList.remove('hidden');

      const notice = el('evalNotice');
      if (evaluation.skippedByVote && evaluation.skipRefunded) {
        notice.className = 'eval-notice skip';
        notice.textContent = '⏭ Přeskočeno — všechny odpovědi! Pak dostanete náhradní otázku.';
      } else if (evaluation.skippedByVote) {
        notice.className = 'eval-notice skip';
        notice.textContent = '⏭ Otázka byla přeskočena hlasováním hráčů! Zbytek tabule je odhalen.';
      } else if (evaluation.endedByMaxSubRounds) {
        notice.className = 'eval-notice strike';
        notice.textContent = `⏱ Vyčerpány všechny ${evaluation.maxSubRounds} pokusy — otázka končí!`;
      } else {
        notice.className = 'eval-notice hidden';
      }

      el('recapStrip').innerHTML = evaluation.items
        .map((item) => {
          const stClass =
            item.status === 'hit'
              ? 'status-hit'
              : item.status === 'collision'
              ? 'status-collision'
              : 'status-miss';
          const tag = `${item.jokerUsed ? ' 🃏' : ''}${item.shieldUsed ? ' 🛡️' : ''}`;
          const str = item.streakBonus > 0 ? ` 🔥+${item.streakBonus}` : '';
          return `
          <div class="recap-chip ${stClass}" style="border-left: 6px solid ${escapeHtml(item.color || '#22d3ee')};">
            <span style="display:flex; align-items:center; gap:6px; font-weight:800; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              <span class="actor-dot" style="--actor-color:${escapeHtml(item.color || '#22d3ee')};"></span>
              ${escapeHtml(item.label)}${tag}${str}
            </span>
            <span class="mono" style="font-weight:900;">
              <span style="color:${item.points > 0 ? 'var(--success)' : 'var(--danger)'};">${
            item.points > 0 ? `+${item.points}` : '0'
          }</span>
              <span style="color:var(--muted); font-size:0.85em;"> (${item.previewTotalScore})</span>
            </span>
          </div>`;
        })
        .join('');

      el('miniStandings').innerHTML =
        `<span class="mini-standings-label">▸ POŘADÍ:</span>` +
        (state.leaderboard || [])
          .slice(0, 8)
          .map(
            (row, idx) =>
              `<span class="mini-lb-chip" style="--actor-color:${escapeHtml(row.color || '#22d3ee')};">
                <span style="color:var(--gold); font-family:ui-monospace,Consolas,monospace;">${idx + 1}.</span>
                <span class="actor-dot" style="--actor-color:${escapeHtml(row.color || '#22d3ee')};"></span>
                <span>${escapeHtml(row.name)}</span>
                <span class="mono" style="color:var(--gold);">${row.previewScore}</span>
              </span>`
          )
          .join('');

      el('replaySpotlightBtn')?.classList.toggle('hidden', spotlightSteps.length === 0);
      el('revealRemainingBtn')?.classList.toggle('hidden', state.showingRemaining);

      const advBtn = el('advanceBtn');
      if (evaluation.skipRefunded) {
        el('endQuestionBtn')?.classList.add('hidden');
      } else if (evaluation.questionDone) {
        el('endQuestionBtn')?.classList.add('hidden');
      } else {
        el('endQuestionBtn')?.classList.remove('hidden');
        if (el('endQuestionBtn')) {
          el('endQuestionBtn').textContent = evaluation.hasMoreQuestions
            ? 'Ukončit otázku'
            : 'Ukončit hru';
        }
      }
      advBtn.textContent = getBaseAdvanceLabel(state);
      syncAutoAdvance(state);
    }
    return;
  }

  renderBoard(board);
  el('answeringPanel').classList.toggle('hidden', phase !== 'ANSWERING');
  el('votingPanel').classList.toggle('hidden', phase !== 'TEAM_VOTING');
  el('evaluationPanel').classList.add('hidden');
  renderStealPanel(state);

  if (phase === 'ANSWERING') {
    el('submissionCounter').textContent = `${submissionStats.submitted} / ${submissionStats.total} odevzdalo`;
    el('submissionPills').innerHTML = players
      .filter((p) => p.connected)
      .map(
        (p) =>
          `<span class="sub-pill ${p.submitted ? 'done' : ''}" style="border-left:5px solid ${escapeHtml(p.color || '#22d3ee')};">${p.submitted ? '✓' : '…'} ${escapeHtml(p.name)}${
            p.jokerActive ? ' 🃏' : ''
          }${p.shieldActive ? ' 🛡️' : ''}</span>`
      )
      .join('');
  }

  if (phase === 'TEAM_VOTING' && Array.isArray(teamVotingSummary)) {
    el('votingTeamsGrid').innerHTML = teamVotingSummary
      .map((t) => {
        let body = '';
        if (t.status === 'voting') {
          const parts = [];
          if (t.optionCount >= 2) {
            parts.push(`Hlasuje: <strong>${t.votedCount} / ${t.totalCount}</strong> (${t.optionCount} návrhů)`);
          }
          if (t.pendingPowerUpVotes > 0) {
            parts.push(`<span style="color:var(--gold); font-weight:800;">⚡ Hlasuje o power-upu (${t.pendingPowerUpVotes})</span>`);
          }
          body = `<div>${parts.join(' • ') || 'Hlasování probíhá…'}</div>`;
        } else if (t.status === 'auto') {
          body = `<div style="color: var(--success);">✓ Jednotný návrh (nehlasují)</div>`;
        } else {
          body = `<div style="color: var(--muted);">Žádný návrh</div>`;
        }
        return `
        <div class="team-box" style="--team-color: ${escapeHtml(t.color)};">
          <div class="team-box-header">
            <span>${escapeHtml(t.emoji)} ${escapeHtml(t.name)}</span>
          </div>
          ${body}
        </div>`;
      })
      .join('');
  }
}

function renderGameOver(state) {
  const { leaderboard, quip } = state;
  el('finalMatonoha').textContent =
    quip && quip.text ? `🎙️ „${quip.text}“` : 'Gratulujeme všem hráčům!';

  const top3 = leaderboard.slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const classes = ['first', 'second', 'third'];

  el('podium').innerHTML = top3
    .map(
      (row, idx) => `
    <div class="podium-place ${classes[idx]}">
      <div class="podium-medal">${medals[idx]}</div>
      <div class="podium-name">${escapeHtml(row.emoji)} ${escapeHtml(row.name)}</div>
      <div class="podium-pts">${row.score} b.</div>
    </div>`
    )
    .join('');

  el('finalTableBody').innerHTML = leaderboard
    .map(
      (row, idx) => `
    <tr>
      <td class="mono"><strong>${idx + 1}.</strong></td>
      <td><span class="actor-dot" style="--actor-color:${escapeHtml(row.color || '#22d3ee')}; margin-right:6px;"></span><strong>${escapeHtml(row.name)}</strong></td>
      <td class="mono" style="font-weight:900; color:var(--gold);">${row.score}</td>
      <td>${row.stats.hits}</td>
      <td>${row.stats.collisions}</td>
      <td>${row.stats.streakBonuses || 0}</td>
      <td>${row.stats.misses}</td>
    </tr>`
    )
    .join('');

  if (state.scoreSeries) {
    requestAnimationFrame(() => {
      renderScoreChart(el('scoreChartCanvas'), state.scoreSeries);
    });
  }
}

function handlePhaseTransition(state) {
  if (state.phase === 'LOBBY') {
    const count = state.players.filter((p) => p.connected).length;
    if (lastPhase === 'LOBBY' && count > lastPlayerCount) {
      sound.playJoin();
    }
    lastPlayerCount = count;
  }

  if (state.phase !== lastPhase) {
    clearGameOverOutroTimer();
    const curRound = state.round?.current || 0;
    const totalRounds = state.round?.total || 0;
    const isFinalRound = totalRounds > 1 && curRound === totalRounds;

    if (state.phase === 'LOBBY') {
      sound.stopMusic({ fadeMs: 300 });
    } else if (lastPhase === 'LOBBY' && state.phase !== 'LOBBY') {
      sound.playIntro();
      if (state.phase === 'FACEOFF_BUZZ') {
        sound.playEventMusic('faceoff');
      } else {
        sound.playEventMusic('game_start');
      }
    } else if (state.phase === 'FACEOFF_BUZZ') {
      sound.playEventMusic('faceoff');
    } else if (state.phase === 'STEAL_ATTEMPT') {
      sound.playEventMusic('steal_attempt');
    } else if (state.phase === 'ANSWERING') {
      const board = Array.isArray(state.board) ? state.board : [];
      const revealedCount = board.filter((s) => s.revealed).length;
      const unrevealedCount = board.length - revealedCount;
      const subRound = state.round?.subRound || 1;
      const maxSub = state.round?.maxSubRounds || 3;
      if (subRound === 1 && isFinalRound) {
        sound.playEventMusic('final_round');
      } else if (unrevealedCount === 1 || (subRound === maxSub && subRound > 1 && revealedCount > 0)) {
        sound.playEventMusic('last_chance');
      } else if (curRound > lastRoundNum) {
        sound.playRoundStart();
      }
    } else if (state.phase === 'STANDINGS') {
      if (state.banter?.status === 'asking') {
        sound.playEventMusic('banter');
      } else {
        sound.playEventMusic('standings');
      }
    } else if (state.phase === 'STEAL_ROUND_END' && state.steal?.roundOutcome === 'board_cleared') {
      sound.playEventMusic('board_cleared');
    }
    if (curRound > 0) lastRoundNum = curRound;
    stopAutoAdvance();
    autoAdvancePaused = false;
    autoAdvanceKey = null;
    if (lastPhase === 'EVALUATION') {
      clearSpotlightTimers();
    }
    if (lastPhase === 'FACEOFF_BUZZ') {
      clearFaceoffSpeechSafetyTimer();
    }
    if (state.phase === 'LOBBY') {
      lastRoundNum = 0;
      lastStealScores = { 'team-blue': 0, 'team-red': 0 };
      lastStealLeadAnnouncedRound = null;
      lastSpokenQuestionKey = null;
      lastSpokenBanterAskKey = null;
      lastSpokenBanterReactionKey = null;
      lastSkippedBanterKey = null;
      spotlightKey = null;
      clearFaceoffSpeechSafetyTimer();
      hideMatonohaPopup();
      stopConfetti();
    } else if (state.phase === 'ANSWERING' || state.phase === 'FACEOFF_BUZZ') {
      spotlightKey = null;
      lastStealActionSeq = 0;
      lastBuzzGreenKey = null;
      clearFaceoffSpeechSafetyTimer();
      hideMatonohaPopup();
      stopConfetti();
      if ((state.phase === 'FACEOFF_BUZZ' || state.round.subRound === 1) && state.question) {
        const qKey = `${state.round.current}-${state.question.id}`;
        if (qKey !== lastSpokenQuestionKey) {
          lastSpokenQuestionKey = qKey;
          const includeQuip = state.quip?.speakIntro !== false;
          const quipParts =
            includeQuip && Array.isArray(state.quip?.speechParts) && state.quip.speechParts.length > 0
              ? state.quip.speechParts
              : includeQuip
                ? [state.quip?.text].filter(Boolean)
                : [];
          const parts = [state.question.text, ...quipParts].filter(Boolean);
          if (state.phase === 'FACEOFF_BUZZ') {
            if (isHostSpeechActive()) {
              let doneEmitted = false;
              const emitFaceoffDone = () => {
                if (doneEmitted) return;
                doneEmitted = true;
                clearFaceoffSpeechSafetyTimer();
                if (
                  !IS_SPECTATOR_TV &&
                  currentState?.phase === 'FACEOFF_BUZZ' &&
                  currentState?.steal?.awaitingSpeech
                ) {
                  socket.emit('host:faceoffSpeechDone');
                }
              };
              faceoffSpeechSafetyTimer = setTimeout(emitFaceoffDone, 26000);
              setTimeout(() => {
                if (currentState?.phase === 'FACEOFF_BUZZ' && isHostSpeechActive()) {
                  tts.speakSequence(parts, {
                    isMuted: sound.muted,
                    onEnd: emitFaceoffDone,
                  });
                } else {
                  emitFaceoffDone();
                }
              }, 200);
            } else if (!IS_SPECTATOR_TV && state.steal?.awaitingSpeech) {
              socket.emit('host:faceoffSpeechDone');
            }
          } else {
            setTimeout(() => {
              if (currentState?.phase === 'ANSWERING') {
                tts.speakSequence(parts, { isMuted: sound.muted });
              }
            }, 250);
          }
        }
      }
    } else if (state.phase === 'GAME_OVER') {
      if (!sound.playEventMusic('board_cleared')) sound.playFanfare();
      gameOverOutroTimer = setTimeout(() => {
        if (currentState?.phase === 'GAME_OVER') {
          sound.playEventMusic('game_over');
        }
      }, 11500);
      startConfetti(el('confettiCanvas'));
      if (state.quip?.text) {
        if (tts.enabled && !sound.muted) {
          const qp =
            Array.isArray(state.quip.speechParts) && state.quip.speechParts.length > 0
              ? state.quip.speechParts
              : [state.quip.text];
          tts.prefetch(qp);
        }
        setTimeout(() => {
          if (currentState?.phase === 'GAME_OVER') {
            showMatonohaPopup(state.quip, { speak: true, autoHideMs: 9000 });
          }
        }, 650);
      }
    } else if (state.phase === 'STEAL_ROUND_END' || state.phase === 'STEAL_ATTEMPT') {
      if (
        state.quip?.text &&
        state.quip.speakPhase !== false &&
        tts.enabled &&
        !sound.muted &&
        tts.isSupported()
      ) {
        const qp =
          Array.isArray(state.quip.speechParts) && state.quip.speechParts.length > 0
            ? state.quip.speechParts
            : [state.quip.text];
        tts.speakSequence(qp, { isMuted: sound.muted });
      }
    } else if (state.phase === 'STANDINGS') {
      stopConfetti();
      if (state.banter && state.banter.status === 'asking') {
        const askKey = state.banter.id;
        if (askKey !== lastSpokenBanterAskKey) {
          lastSpokenBanterAskKey = askKey;
          const parts = Array.isArray(state.banter.questionSpeechParts)
            ? state.banter.questionSpeechParts
            : [state.banter.prompt];
          if (tts.enabled && !sound.muted) {
            tts.prefetch(parts);
            setTimeout(() => {
              if (currentState?.phase === 'STANDINGS' && currentState.banter?.status === 'asking') {
                tts.speakSequence(parts, { isMuted: sound.muted });
              }
            }, 250);
          }
        }
      } else if (state.quip?.text) {
        if (tts.enabled && !sound.muted) {
          const qp =
            Array.isArray(state.quip.speechParts) && state.quip.speechParts.length > 0
              ? state.quip.speechParts
              : [state.quip.text];
          tts.prefetch(qp);
        }
        setTimeout(() => {
          if (currentState?.phase === 'STANDINGS' && !currentState.banter) {
            showMatonohaPopup(state.quip, { speak: true, autoHideMs: 8500 });
          }
        }, 350);
      }
    } else {
      hideMatonohaPopup();
      stopConfetti();
    }
    lastPhase = state.phase;
  }
}

function render(state) {
  document.body.dataset.phase = state.phase || 'LOBBY';
  currentState = state;
  handlePhaseTransition(state);

  const isLobby = state.phase === 'LOBBY';
  const isStandings = state.phase === 'STANDINGS';
  const isGameOver = state.phase === 'GAME_OVER';
  const isGame = !isLobby && !isStandings && !isGameOver;
  const canPause =
    state.phase === 'ANSWERING' ||
    state.phase === 'TEAM_VOTING' ||
    STEAL_TIMED_PHASES.has(state.phase);

  el('lobbyView').classList.toggle('hidden', !isLobby);
  el('standingsView').classList.toggle('hidden', !isStandings);
  el('gameView').classList.toggle('hidden', !isGame);
  el('gameOverView').classList.toggle('hidden', !isGameOver);
  el('resetLobbyBtn').classList.toggle('hidden', isLobby || isGameOver);
  el('pauseBtn').classList.toggle('hidden', !canPause);
  el('pauseBtn').textContent = state.paused ? '▶ Pokračovat' : '⏸ Pauza';

  if (isLobby) renderLobby(state);
  else if (isStandings) renderStandings(state);
  else if (isGame) renderGame(state);
  else renderGameOver(state);

  renderHostContinuePills(state);
  syncAutoAdvance(state);
  updateTimerLoop();
}

socket.on('connect', () => {
  if (IS_SPECTATOR_TV) {
    socket.emit('tv:join');
  } else {
    socket.emit('host:join');
    syncHostTtsActive();
  }
});

socket.on('host:state', (state) => {
  render(state);
});

socket.on('host:networkUpdated', () => {
  loadNetworkInfo();
});

socket.on('host:spotlightAction', ({ action } = {}) => {
  if (action === 'closeQuip') {
    dismissMatonohaPopup();
    return;
  }
  if (!currentState || currentState.phase !== 'EVALUATION') return;
  if (action === 'next') advanceSpotlightStep();
  else if (action === 'skip') finishSpotlight();
});
