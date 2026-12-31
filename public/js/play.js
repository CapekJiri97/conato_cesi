import { startConfetti, stopConfetti } from './confetti.js';
import { sound } from './sound.js';
import { tts } from './tts.js';
import { enableWakeLock } from './wakeLock.js';

enableWakeLock();

const TOKEN_KEY = 'cntc_token';
const NAME_KEY = 'cntc_name';
const CANT_SEE_TV_KEY = 'cntc_cant_see_tv';
const PHONE_AUDIO_KEY = 'cntc_phone_audio';
const KING_COLLAPSED_KEY = 'cntc_king_collapsed';

const socket = io();
const el = (id) => document.getElementById(id);

let currentState = null;
let timerInterval = null;
let lastSubmittedQuestionKey = null;
let lastWarnedQuestionKey = null;
let lastSkipVoteActive = false;
let lastPowerUpVoteKeys = new Set();
let suggestTimer = null;
let lastPhase = null;
let currentDupWarning = null;
let cantSeeTv = localStorage.getItem(CANT_SEE_TV_KEY) === '1';
let phoneAudioEnabled = localStorage.getItem(PHONE_AUDIO_KEY) === '1';
sound.muted = !phoneAudioEnabled;
tts.enabled = phoneAudioEnabled;
let lastSpokenQuestionKey = null;
let lastSoundedStepKey = null;
let lastSpokenPopupKey = null;
let lastSpokenStandingsKey = null;
let lastSpokenBanterAskKey = null;
let lastSpokenBanterReactionKey = null;
let banterReactionAudioTimer = null;
let lastSpokenGameOverKey = null;
let lastAudioPhase = null;
let lastPhoneTickKey = null;
let kingDockUserPref = localStorage.getItem(KING_COLLAPSED_KEY);
let kingDockCollapsed = kingDockUserPref !== '0';
let kingDockLobbyToggled = false;
let lastKingPhase = null;
let renameFeedbackTimer = null;
let lastVibratedEvalKey = null;
let lastStealActionSeq = 0;
let lastStealTurnKey = null;
let stealSuggestTimer = null;
let buzzGreenTimer = null;
let lastBuzzGreenRoundKey = null;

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
const STEAL_ANSWER_PHASES = new Set([
  'FACEOFF_ANSWER',
  'TEAM_PLAY',
  'STEAL_ATTEMPT',
]);

function normClient(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function checkClientDuplicate(rawText) {
  if (!currentState) return null;
  const key = normClient(rawText);
  if (!key || key.length < 2) return null;

  const revealed = Array.isArray(currentState.revealedAnswers) ? currentState.revealedAnswers : [];
  for (const r of revealed) {
    const parts = [r.text, ...String(r.text || '').split('/')];
    if (parts.some((p) => normClient(p) === key)) {
      return { type: 'revealed', text: r.text };
    }
  }

  const misses = Array.isArray(currentState.triedMisses) ? currentState.triedMisses : [];
  for (const m of misses) {
    if (normClient(m) === key) {
      return { type: 'miss', text: m };
    }
  }
  return null;
}

function applyDupWarningUI(warning) {
  currentDupWarning = warning || null;
  const dupBox = el('dupWarningBox');
  const input = el('answerInput');
  const btn = el('submitAnswerBtn');
  if (warning) {
    dupBox.classList.remove('hidden');
    dupBox.classList.toggle('is-miss', warning.type === 'miss');
    dupBox.textContent =
      warning.type === 'revealed'
        ? warning.source === 'onnx'
          ? `⚠ Podobná odpověď už je na tabuli: „${warning.text}“!`
          : `⚠ Pozor: „${warning.text}“ už je odhaleno na tabuli!`
        : warning.source === 'onnx'
          ? `✕ Podobný tip už se zkoušel a byl mimo tabuli: „${warning.text}“!`
          : `✕ Pozor: „${warning.text}“ už se zkoušelo a bylo mimo tabuli!`;
    input.classList.add('is-dup');
    btn.classList.add('is-dup');
    btn.textContent = '⚠ ODESLAT (UŽ BYLO TIPOVÁNO!)';
  } else {
    dupBox.classList.add('hidden');
    dupBox.textContent = '';
    input.classList.remove('is-dup');
    btn.classList.remove('is-dup');
    btn.textContent = currentState?.player?.submitted
      ? '▸ UPRAVIT'
      : '▸ ODESLAT';
  }
}

function vibrate(pattern) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported vibrate errors
    }
  }
}

const DETAIL_LEVEL_LABELS = {
  1: 'Velmi obecné',
  2: 'Spíš obecné',
  3: 'Střední detail',
  4: 'Konkrétní',
  5: 'Přesný název / značka',
};

function formatQuestionHintHtml(question, mode = 'text') {
  if (!question || mode === 'off') return '';
  const lvl = Math.max(1, Math.min(5, Number(question.detailLevel) || 3));
  const dots = '●'.repeat(lvl) + '○'.repeat(5 - lvl);
  const text = String(question.answerHint || '').trim();
  const scaleHtml = `<span class="question-hint-scale"><span class="detail-dots">${dots}</span> ${lvl}/5</span>`;
  const textHtml = text ? `<span>${escapeHtml(text)}</span>` : '';

  if (mode === 'scale') return scaleHtml;
  if (mode === 'both') {
    if (textHtml) return `${scaleHtml}<span class="question-hint-sep">•</span>${textHtml}`;
    return scaleHtml;
  }
  return textHtml;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showOnly(viewId) {
  for (const id of ['joinView', 'lobbyWaitView', 'standingsView', 'answeringView', 'votingView', 'evalView', 'stealView', 'gameOverView']) {
    el(id).classList.toggle('hidden', id !== viewId);
  }
}

function getSavedToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function getSavedName() {
  return localStorage.getItem(NAME_KEY) || '';
}

const savedName = getSavedName();
if (savedName) {
  el('nameInput').value = savedName;
}

let colorPaletteState = { palette: [], taken: [] };
let selectedJoinColor = '';

function renderColorSwatchGrid(container, selectedColor, myPlayerId = null) {
  if (!container) return;
  const palette = Array.isArray(colorPaletteState.palette) ? colorPaletteState.palette : [];
  const takenMap = new Map();
  for (const t of colorPaletteState.taken || []) {
    if (t && t.color) takenMap.set(String(t.color).toLowerCase(), t);
  }
  container.innerHTML = palette
    .map((c) => {
      const lc = String(c).toLowerCase();
      const holder = takenMap.get(lc);
      const isTakenByOther = Boolean(holder && (!myPlayerId || holder.playerId !== myPlayerId));
      const isSelected = selectedColor && selectedColor.toLowerCase() === lc;
      const title = isTakenByOther
        ? `Zabráno: ${holder.playerName || 'jiný hráč'}`
        : isSelected
          ? 'Vybraná barva'
          : `Vybrat ${c}`;
      return `<button
        type="button"
        class="color-swatch ${isSelected ? 'is-selected' : ''} ${isTakenByOther ? 'is-taken' : ''}"
        style="background:${escapeHtml(c)};"
        data-color="${escapeHtml(lc)}"
        title="${escapeHtml(title)}"
        aria-label="${escapeHtml(title)}"
        ${isTakenByOther ? 'disabled' : ''}
      >${isTakenByOther ? '×' : isSelected ? '✓' : ''}</button>`;
    })
    .join('');
}

async function fetchInitialColorPalette() {
  try {
    const res = await fetch('/api/colors', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && Array.isArray(data.palette)) {
      colorPaletteState = data;
      const takenSet = new Set((data.taken || []).map((t) => String(t.color).toLowerCase()));
      if (!selectedJoinColor || takenSet.has(selectedJoinColor)) {
        selectedJoinColor = data.palette.find((c) => !takenSet.has(c.toLowerCase())) || '';
      }
      renderColorSwatchGrid(el('joinColorPicker'), selectedJoinColor, null);
    }
  } catch {
    // ignore fetch failures
  }
}
fetchInitialColorPalette();

el('joinColorPicker')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-color]');
  if (!btn || btn.disabled) return;
  selectedJoinColor = btn.dataset.color;
  renderColorSwatchGrid(el('joinColorPicker'), selectedJoinColor, null);
  vibrate(10);
});

el('lobbyColorPicker')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-color]');
  if (!btn || btn.disabled) return;
  const fb = el('colorFeedback');
  socket.emit('player:setColor', { color: btn.dataset.color }, (res) => {
    if (res && res.ok) {
      if (fb) fb.textContent = '✓ Barva změněna';
      vibrate(15);
    } else if (fb) {
      fb.textContent = (res && res.error) || 'Barvu se nepodařilo změnit.';
    }
  });
});

socket.on('lobby:colors', (data) => {
  if (!data || !Array.isArray(data.palette)) return;
  colorPaletteState = data;
  const takenSet = new Set((data.taken || []).map((t) => String(t.color).toLowerCase()));
  if (!selectedJoinColor || takenSet.has(selectedJoinColor)) {
    selectedJoinColor = data.palette.find((c) => !takenSet.has(c.toLowerCase())) || '';
  }
  renderColorSwatchGrid(el('joinColorPicker'), selectedJoinColor, null);
  if (currentState && currentState.phase === 'LOBBY') {
    renderColorSwatchGrid(el('lobbyColorPicker'), currentState.player?.color || '', currentState.player?.id || null);
  }
});

function attemptJoin(name, token) {
  socket.emit('player:join', { name, token, color: selectedJoinColor || undefined }, (res) => {
    if (!res || !res.ok) {
      el('joinError').textContent = (res && res.error) || 'Nepodařilo se připojit.';
      el('cantSeeTvBtn')?.classList.add('hidden');
      el('continueVoteWrap')?.classList.add('hidden');
      el('cantSeeTvPanel')?.classList.add('hidden');
      el('kingDock')?.classList.add('hidden');
      el('teamPowerUpVoteWrap')?.classList.add('hidden');
      el('pPauseBanner')?.classList.add('hidden');
      showOnly('joinView');
      return;
    }
    el('joinError').textContent = '';
    localStorage.setItem(TOKEN_KEY, res.token);
    localStorage.setItem(NAME_KEY, res.state.player.name);
    render(res.state);
  });
}

el('joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = el('nameInput').value.trim();
  if (!name) {
    el('joinError').textContent = 'Zadej přezdívku.';
    return;
  }
  attemptJoin(name, getSavedToken());
});

el('lobbyTeamPicker').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-team-id]');
  if (!btn) return;
  socket.emit('player:selectTeam', { teamId: btn.dataset.teamId });
  vibrate(15);
});

el('renameForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = el('renameInput').value.trim();
  const fb = el('renameFeedback');
  if (!name) {
    fb.className = 'rename-feedback is-error';
    fb.textContent = 'Zadej přezdívku.';
    return;
  }
  socket.emit('player:rename', { name }, (res) => {
    clearTimeout(renameFeedbackTimer);
    if (!res || !res.ok) {
      fb.className = 'rename-feedback is-error';
      fb.textContent = (res && res.error) || 'Nepodařilo se změnit přezdívku.';
      return;
    }
    localStorage.setItem(NAME_KEY, res.name);
    fb.className = 'rename-feedback is-ok';
    fb.textContent = `✓ Přezdívka změněna na „${res.name}“!`;
    vibrate(20);
    renameFeedbackTimer = setTimeout(() => {
      fb.textContent = '';
    }, 3000);
  });
});

el('jokerBtn').addEventListener('click', () => {
  socket.emit('player:toggleJoker', (res) => {
    if (res && res.ok) {
      el('answerError').textContent = res.pending
        ? '🗳 Návrh Žolíka odeslán týmu k hlasování!'
        : '';
      vibrate(res.active ? [30, 20, 40] : 15);
    } else if (res && res.error) el('answerError').textContent = res.error;
  });
});

el('hintBtn').addEventListener('click', () => {
  socket.emit('player:useHint', (res) => {
    if (res && res.ok) {
      el('answerError').textContent = res.pending
        ? '🗳 Návrh Nápovědy odeslán týmu k hlasování!'
        : '';
      vibrate([25, 25, 35]);
    } else if (res && res.error) el('answerError').textContent = res.error;
  });
});

el('shieldBtn').addEventListener('click', () => {
  socket.emit('player:toggleShield', (res) => {
    if (res && res.ok) {
      el('answerError').textContent = res.pending
        ? '🗳 Návrh Štítu odeslán týmu k hlasování!'
        : '';
      vibrate(res.active ? [20, 30, 50] : 15);
    } else if (res && res.error) el('answerError').textContent = res.error;
  });
});

function updateCantSeeTvButton() {
  const btn = el('cantSeeTvBtn');
  if (!btn) return;
  btn.classList.toggle('active', cantSeeTv);
  btn.textContent = cantSeeTv ? '📺 TV ✓' : '📺 TV';
}

el('cantSeeTvBtn').addEventListener('click', () => {
  cantSeeTv = !cantSeeTv;
  localStorage.setItem(CANT_SEE_TV_KEY, cantSeeTv ? '1' : '0');
  updateCantSeeTvButton();
  vibrate(15);
  if (currentState) renderCantSeeTvPanel(currentState);
});
updateCantSeeTvButton();

// Spoiler-free debounced "Mysleli jste?" + instant 0ms duplicate guess warning
el('answerInput').addEventListener('input', () => {
  clearTimeout(suggestTimer);
  const text = el('answerInput').value.trim();
  const wrap = el('spellSuggestWrap');
  if (text.length < 2) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    applyDupWarningUI(null);
    return;
  }

  // Instant 0ms client-side check against already revealed answers & tried misses
  const instantDup = checkClientDuplicate(text);
  applyDupWarningUI(instantDup);

  suggestTimer = setTimeout(() => {
    socket.emit('player:suggest', { text }, (res) => {
      if (el('answerInput').value.trim() !== text) return;
      if (res && res.duplicateWarning) {
        applyDupWarningUI(res.duplicateWarning);
      } else if (!checkClientDuplicate(text)) {
        applyDupWarningUI(null);
      }

      if (!res || !Array.isArray(res.suggestions) || res.suggestions.length === 0) {
        wrap.classList.add('hidden');
        wrap.innerHTML = '';
        return;
      }
      wrap.classList.remove('hidden');
      wrap.innerHTML =
        `<span>💡 Mysleli jste?</span>` +
        res.suggestions
          .map(
            (s) =>
              `<button type="button" class="suggest-chip" data-suggest-word="${escapeHtml(s)}">${escapeHtml(s)}</button>`
          )
          .join('');
    });
  }, 500);
});

el('spellSuggestWrap').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-suggest-word]');
  if (!chip) return;
  el('answerInput').value = chip.dataset.suggestWord;
  el('spellSuggestWrap').classList.add('hidden');
  el('spellSuggestWrap').innerHTML = '';
  applyDupWarningUI(checkClientDuplicate(chip.dataset.suggestWord));
  el('answerInput').focus();
});

el('answerForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el('answerInput').value.trim();
  if (!text) {
    el('answerError').textContent = 'Napiš nějakou odpověď.';
    return;
  }
  if (currentDupWarning || checkClientDuplicate(text)) {
    vibrate([60, 30, 60]);
  }
  el('spellSuggestWrap').classList.add('hidden');
  el('submitAnswerBtn').disabled = true;
  socket.emit('player:submitAnswer', { text }, (res) => {
    el('submitAnswerBtn').disabled = false;
    if (!res || !res.ok) {
      el('answerError').textContent = (res && res.error) || 'Nepodařilo se odeslat.';
      return;
    }
    el('answerError').textContent = '';
    vibrate(25);
  });
});

el('voteOptionsWrap').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-vote-index]');
  if (!btn) return;
  socket.emit('player:submitVote', { optionIndex: Number(btn.dataset.voteIndex) });
  vibrate(20);
});

for (const btnId of [
  'proposeSkipRefundBtnA',
  'proposeSkipKeepBtnA',
  'proposeSkipRefundBtnE',
  'proposeSkipKeepBtnE',
  'proposeSkipRefundBtnS',
  'proposeSkipKeepBtnS',
]) {
  el(btnId)?.addEventListener('click', (e) => {
    const mode = e.currentTarget?.dataset?.skipMode || 'keep_points';
    socket.emit('player:proposeSkip', { mode }, (res) => {
      if (res && !res.ok && res.error) alert(res.error);
    });
  });
}

// ==================== OFFICIAL "KRÁDEŽ" (STEAL) PHONE CONTROLS ====================
el('sBuzzBtn')?.addEventListener('click', () => {
  vibrate([60, 20, 60]);
  socket.emit('player:buzz', (res) => {
    if (res && !res.ok && res.error) {
      el('sLastAction').classList.remove('hidden');
      el('sLastAction').textContent = res.error;
    }
  });
});

el('sPlayBtn')?.addEventListener('click', () => {
  vibrate(25);
  socket.emit('player:playOrPass', { choice: 'play' }, (res) => {
    if (res && !res.ok && res.error) alert(res.error);
  });
});

el('sPassBtn')?.addEventListener('click', () => {
  vibrate(25);
  socket.emit('player:playOrPass', { choice: 'pass' }, (res) => {
    if (res && !res.ok && res.error) alert(res.error);
  });
});

function applyStealDupWarningUI(warning) {
  const dupBox = el('sDupWarningBox');
  const input = el('sAnswerInput');
  const btn = el('sSubmitAnswerBtn');
  if (!dupBox || !input || !btn) return;
  if (warning) {
    dupBox.classList.remove('hidden');
    dupBox.classList.toggle('is-miss', warning.type === 'miss');
    dupBox.textContent =
      warning.type === 'revealed'
        ? `⚠ Pozor: „${warning.text}“ už je odhaleno na tabuli!`
        : `✕ Pozor: „${warning.text}“ už se zkoušelo a bylo mimo!`;
    input.classList.add('is-dup');
    btn.classList.add('is-dup');
  } else {
    dupBox.classList.add('hidden');
    dupBox.textContent = '';
    input.classList.remove('is-dup');
    btn.classList.remove('is-dup');
  }
}

el('sAnswerInput')?.addEventListener('input', () => {
  clearTimeout(stealSuggestTimer);
  const text = el('sAnswerInput').value.trim();
  const wrap = el('sSpellSuggestWrap');
  if (text.length < 2) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    applyStealDupWarningUI(null);
    return;
  }
  applyStealDupWarningUI(checkClientDuplicate(text));
  stealSuggestTimer = setTimeout(() => {
    socket.emit('player:suggest', { text }, (res) => {
      if (el('sAnswerInput').value.trim() !== text) return;
      if (res && res.duplicateWarning) applyStealDupWarningUI(res.duplicateWarning);
      else if (!checkClientDuplicate(text)) applyStealDupWarningUI(null);
      if (!res || !Array.isArray(res.suggestions) || res.suggestions.length === 0) {
        wrap.classList.add('hidden');
        wrap.innerHTML = '';
        return;
      }
      wrap.classList.remove('hidden');
      wrap.innerHTML =
        `<span>💡 Mysleli jste?</span>` +
        res.suggestions
          .map(
            (s) =>
              `<button type="button" class="suggest-chip" data-suggest-word="${escapeHtml(s)}">${escapeHtml(s)}</button>`
          )
          .join('');
    });
  }, 450);
});

el('sSpellSuggestWrap')?.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-suggest-word]');
  if (!chip) return;
  el('sAnswerInput').value = chip.dataset.suggestWord;
  el('sSpellSuggestWrap').classList.add('hidden');
  el('sSpellSuggestWrap').innerHTML = '';
  applyStealDupWarningUI(checkClientDuplicate(chip.dataset.suggestWord));
  el('sAnswerInput').focus();
});

el('sDecideOptionsWrap')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-steal-decide-index]');
  if (!btn || btn.disabled) return;
  vibrate(25);
  socket.emit('player:stealDecide', { optionIndex: Number(btn.dataset.stealDecideIndex) }, (res) => {
    if (res && !res.ok && res.error) alert(res.error);
  });
});

el('sAnswerForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el('sAnswerInput').value.trim();
  if (!text) {
    el('sAnswerError').textContent = 'Napiš nějakou odpověď.';
    return;
  }
  el('sSubmitAnswerBtn').disabled = true;
  el('sSpellSuggestWrap').classList.add('hidden');
  socket.emit('player:submitAnswer', { text }, (res) => {
    el('sSubmitAnswerBtn').disabled = false;
    if (!res || !res.ok) {
      el('sAnswerError').textContent = (res && res.error) || 'Nepodařilo se odeslat.';
      return;
    }
    el('sAnswerError').textContent = '';
    el('sAnswerInput').value = '';
    applyStealDupWarningUI(null);
    vibrate(30);
  });
});

el('questionRatingCard')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-rating-val]');
  if (!btn) return;
  const scale = btn.closest('[data-rating-kind]');
  const kind = scale?.dataset?.ratingKind;
  const val = Number(btn.dataset.ratingVal);
  if (!kind || !Number.isInteger(val)) return;
  socket.emit('player:rateQuestion', { [kind]: val }, (res) => {
    if (res && res.ok) {
      el('questionRatingSaved')?.classList.remove('hidden');
    }
  });
});

el('skipYesBtn').addEventListener('click', () => {
  socket.emit('player:voteSkip', { agree: true });
  vibrate(15);
});

el('skipNoBtn').addEventListener('click', () => {
  socket.emit('player:voteSkip', { agree: false });
  vibrate(15);
});

// Team power-up Ano/Ne voting
el('teamPowerUpVoteWrap').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-pu-vote]');
  if (!btn) return;
  const type = btn.dataset.puType;
  const agree = btn.dataset.puVote === 'yes';
  socket.emit('player:votePowerUp', { type, agree }, (res) => {
    if (res && !res.ok && res.error) alert(res.error);
  });
  vibrate(20);
});

// Universal Vote-to-Continue
el('continueVoteBtn').addEventListener('click', () => {
  socket.emit('player:voteContinue', {}, (res) => {
    if (res && !res.ok && res.error) alert(res.error);
  });
  vibrate(25);
});

function renderTeamPowerUpVotes(state) {
  const wrap = el('teamPowerUpVoteWrap');
  const votes = Array.isArray(state.teamPowerUpVotes) ? state.teamPowerUpVotes : [];
  const nextKeys = new Set(votes.map((v) => `${state.round.current}-${state.round.subRound}-${v.type}`));
  let hasNew = false;
  for (const k of nextKeys) {
    if (!lastPowerUpVoteKeys.has(k)) hasNew = true;
  }
  lastPowerUpVoteKeys = nextKeys;
  if (hasNew) vibrate([35, 25, 35]);

  if (votes.length === 0 || (state.phase !== 'ANSWERING' && state.phase !== 'TEAM_VOTING')) {
    wrap.classList.add('hidden');
    wrap.innerHTML = '';
    return;
  }

  const labelMap = {
    joker: '🃏 Žolík ×2',
    shield: '🛡️ Štít',
    hint: '💡 Nápověda',
  };
  wrap.classList.remove('hidden');
  wrap.innerHTML = votes
    .map(
      (v) => `
    <div class="card team-pu-vote-card">
      <div class="team-pu-vote-title">${escapeHtml(v.proposerName)} navrhuje <strong>${labelMap[v.type] || v.type}</strong></div>
      <div class="team-pu-vote-meta">👍 ${v.yesCount} • 👎 ${v.noCount} (potřeba ${v.needed} z ${v.totalVoters})</div>
      <div class="skip-actions">
        <button type="button" class="btn btn-sm ${v.myVote === true ? 'btn-gold' : 'btn-primary'}" data-pu-type="${escapeHtml(v.type)}" data-pu-vote="yes">✓ Ano</button>
        <button type="button" class="btn btn-sm ${v.myVote === false ? 'btn-danger' : ''}" data-pu-type="${escapeHtml(v.type)}" data-pu-vote="no">✕ Ne</button>
      </div>
    </div>`
    )
    .join('');
}

function renderContinueVote(state) {
  const wrap = el('continueVoteWrap');
  const btn = el('continueVoteBtn');
  const hint = el('continueVoteHint');
  const cv = state.continueVote;
  if (!cv || !cv.active) {
    wrap.classList.add('hidden');
    return;
  }

  const { phase, round, spotlightSync, hostConnected } = state;
  const evalKey = `${round.current}-${round.subRound}`;
  const isSpotlightActive =
    phase === 'EVALUATION' &&
    !round.skippedByVote &&
    hostConnected &&
    (!spotlightSync || spotlightSync.key !== evalKey || !spotlightSync.done);

  const isBanterAsking = phase === 'STANDINGS' && state.banter?.status === 'asking';

  // Never show "Přeskočit animaci" on phones or during active Tomi Paci banter
  if (isSpotlightActive || isBanterAsking) {
    wrap.classList.add('hidden');
    return;
  }

  wrap.classList.remove('hidden');

  let baseLabel = '▶ Pokračovat';
  if (phase === 'STANDINGS') baseLabel = `▶ Další otázka (${round.current}/${round.total})`;
  else if (phase === 'STEAL_ROUND_END') baseLabel = round.hasMoreQuestions ? '▶ Další kolo' : '▶ Finální výsledky';
  else if (phase === 'GAME_OVER') baseLabel = '↺ Nová hra';
  else if (round.skipRefunded) baseLabel = '▶ Náhradní otázka';
  else if (round.questionDone && round.hasMoreQuestions) baseLabel = '▶ Průběžné pořadí';
  else if (round.questionDone) baseLabel = '▶ Finální výsledky';
  else baseLabel = `▶ Další pokus (${round.subRound + 1}/${round.maxSubRounds})`;

  btn.classList.remove('btn-ghost', 'btn-sm');
  btn.classList.add('btn-lg');
  btn.classList.toggle('btn-gold', Boolean(cv.myVote));
  btn.classList.toggle('btn-primary', !cv.myVote);
  btn.classList.toggle('is-ready', Boolean(cv.myVote));
  btn.textContent = cv.myVote
    ? `✓ Připraven (${cv.count}/${cv.needed})`
    : `${baseLabel} (${cv.count}/${cv.needed})`;
  hint.textContent =
    cv.totalVoters <= 1
      ? 'Klikni pro pokračování'
      : cv.myVote
      ? `Čekáme na další — potřeba ${cv.needed} z ${cv.totalVoters} (klepnutím zrušíš)`
      : `Potřeba ${cv.needed} z ${cv.totalVoters} hráčů (víc než 51 %)`;
}

function updateTimerLoop() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (!currentState) return;
  const isStealTimed = STEAL_TIMED_PHASES.has(currentState.phase);
  if (currentState.phase !== 'ANSWERING' && currentState.phase !== 'TEAM_VOTING' && !isStealTimed) return;

  if (currentState.paused) {
    if (currentState.phase === 'ANSWERING') {
      el('pTimerNum').textContent = `${currentState.pausedRemainingSec}s ⏸`;
    } else if (isStealTimed) {
      el('sTimerNum').textContent = `${currentState.pausedRemainingSec}s ⏸`;
    } else {
      el('vTimerNum').textContent = `⏸ ${currentState.pausedRemainingSec}s`;
    }
    return;
  }

  if (!currentState.timerEndsAt) return;

  const qKey = `${currentState.round.current}-${currentState.round.subRound}-${currentState.phase}`;

  const tick = () => {
    if (!currentState || !currentState.timerEndsAt) return;
    const remainingMs = Math.max(0, currentState.timerEndsAt - Date.now());
    const sec = Math.ceil(remainingMs / 1000);
    const totalMs = Math.max(1000, currentState.timerDurationSec * 1000);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));

    if (sec <= 5 && sec > 0 && lastWarnedQuestionKey !== qKey) {
      lastWarnedQuestionKey = qKey;
      vibrate([60, 40, 60]);
    }
    if (phoneAudioEnabled && sec <= 5 && sec > 0) {
      const tickKey = `${qKey}-${sec}`;
      if (tickKey !== lastPhoneTickKey) {
        lastPhoneTickKey = tickKey;
        sound.playTick();
      }
    }

    if (currentState.phase === 'ANSWERING') {
      const bar = el('pTimerBar');
      const num = el('pTimerNum');
      bar.style.width = `${pct}%`;
      num.textContent = `${sec}s`;
      const urgent = sec <= 5;
      bar.classList.toggle('urgent', urgent);
      num.classList.toggle('urgent', urgent);
    } else if (STEAL_TIMED_PHASES.has(currentState.phase)) {
      const bar = el('sTimerBar');
      const num = el('sTimerNum');
      if (bar && num) {
        bar.style.width = `${pct}%`;
        num.textContent = `${sec}s`;
        const urgent = sec <= 5;
        bar.classList.toggle('urgent', urgent);
        num.classList.toggle('urgent', urgent);
      }
    } else if (currentState.phase === 'TEAM_VOTING') {
      el('vTimerNum').textContent = `⏱ ${sec}s`;
    }
  };
  tick();
  timerInterval = setInterval(tick, 200);
}

function renderStrikesCompact(count, max) {
  const icons = [];
  for (let i = 0; i < max; i++) {
    icons.push(i < count ? '❌' : '○');
  }
  return icons.join(' ');
}

function renderMiniBoardHtml(slots) {
  if (!Array.isArray(slots) || slots.length === 0) return '';
  return `<div class="tv-mini-board">${slots
    .map((s) => {
      const cls = s.unclaimed ? 'is-unclaimed' : s.revealed ? 'is-open' : '';
      return `<div class="tv-mini-slot ${cls}">
        <span><strong>${s.rank}.</strong> ${s.revealed ? escapeHtml(s.text) : '???'}</span>
        <span class="mono">${s.revealed && s.points !== null ? s.points : ''}</span>
      </div>`;
    })
    .join('')}</div>`;
}

function renderMiniLeaderboardHtml(lb, limit = 8) {
  if (!Array.isArray(lb) || lb.length === 0) return '';
  return `<div class="tv-mini-lb">${lb
    .slice(0, limit)
    .map(
      (r) => `<div class="tv-mini-lb-row" style="--actor-color:${escapeHtml(r.color || '#22d3ee')};">
        <span><strong>${r.rank}.</strong> ${escapeHtml(r.name)}${r.streak >= 2 ? ` 🔥${r.streak}` : ''}</span>
        <span class="mono" style="color:var(--gold); font-weight:900;">${r.score} b.</span>
      </div>`
    )
    .join('')}</div>`;
}

function renderCantSeeTvPanel(state) {
  const panel = el('cantSeeTvPanel');
  if (!panel) return;
  if (!cantSeeTv || !state || state.phase === 'LOBBY') {
    panel.classList.add('hidden');
    panel.innerHTML = '';
    return;
  }
  panel.classList.remove('hidden');

  const { phase, boardSlots, quip, submissionStats, leaderboard, spotlightSync, hostConnected } = state;
  const parts = [`<div class="card-title" style="margin-bottom:8px;">📺 OBRAZOVKA NA TELEFONU</div>`];

  if (phase === 'ANSWERING' || phase === 'TEAM_VOTING') {
    if (quip && quip.text) parts.push(`<div class="tv-mini-quip">🎙️ ${escapeHtml(quip.text)}</div>`);
    if (phase === 'ANSWERING' && submissionStats) {
      parts.push(`<div class="pill" style="margin-bottom:8px;">Odevzdalo: ${submissionStats.submitted} / ${submissionStats.total}</div>`);
    }
    parts.push(renderMiniBoardHtml(boardSlots));
    parts.push(renderMiniLeaderboardHtml(leaderboard, 6));
  } else if (phase === 'EVALUATION') {
    const curKey = `${state.round.current}-${state.round.subRound}`;
    const synced =
      spotlightSync && spotlightSync.key === curKey
        ? spotlightSync
        : !hostConnected
        ? { done: true, revealedAnswerIndices: [], revealedActorIds: [], fullBoard: null, quip: null }
        : null;

    if (!synced) {
      parts.push(renderMiniBoardHtml(boardSlots));
    } else {
      if (synced.done && synced.quip && synced.quip.text) {
        parts.push(`<div class="tv-mini-quip">🎙️ ${escapeHtml(synced.quip.text)}</div>`);
      }
      if (synced.done && Array.isArray(synced.fullBoard)) {
        parts.push(renderMiniBoardHtml(synced.fullBoard));
        parts.push(renderMiniLeaderboardHtml(leaderboard, 8));
      } else {
        parts.push(renderMiniBoardHtml(boardSlots));
        parts.push(renderMiniLeaderboardHtml(leaderboard, 6));
      }
    }
  } else if (phase === 'STANDINGS') {
    if (quip && quip.text) parts.push(`<div class="tv-mini-quip">🎙️ ${escapeHtml(quip.text)}</div>`);
    parts.push(renderMiniLeaderboardHtml(leaderboard, 12));
  } else if (STEAL_PHASES.has(phase)) {
    if (quip && quip.text) parts.push(`<div class="tv-mini-quip">🎙️ ${escapeHtml(quip.text)}</div>`);
    parts.push(renderMiniBoardHtml(boardSlots));
    parts.push(renderMiniLeaderboardHtml(leaderboard, 4));
  } else if (phase === 'GAME_OVER') {
    if (quip && quip.text) parts.push(`<div class="tv-mini-quip">🏆 ${escapeHtml(quip.text)}</div>`);
    parts.push(renderMiniLeaderboardHtml(leaderboard, 12));
  }

  panel.innerHTML = parts.join('');
}

function render(state) {
  currentState = state;
  const {
    phase,
    paused,
    settings,
    player,
    teams,
    round,
    question,
    revealedAnswers,
    voting,
    skipVote,
    canProposeSkip,
    joinedMidRound,
    evaluation,
    summary,
    myActorId,
    spotlightSync,
    hostConnected,
  } = state;

  const evalKey = `${round.current}-${round.subRound}`;
  const hasActiveSync =
    phase === 'EVALUATION' && spotlightSync && spotlightSync.key === evalKey;
  const isRevealedOnTv =
    phase !== 'EVALUATION' ||
    round.skippedByVote ||
    joinedMidRound ||
    !hostConnected ||
    Boolean(
      hasActiveSync &&
        (spotlightSync.done ||
          (Array.isArray(spotlightSync.revealedActorIds) &&
            spotlightSync.revealedActorIds.includes(myActorId)))
    );

  const displayedScore =
    phase === 'EVALUATION' && !isRevealedOnTv ? player.committedScore ?? player.score : summary.score;
  const displayedStreak =
    phase === 'EVALUATION' && !isRevealedOnTv ? player.committedStreak ?? 0 : summary.streak;

  el('pPauseBanner').classList.toggle('hidden', !paused && !state.evaluatingSemantic);
  if (state.evaluatingSemantic) {
    el('pPauseBanner').textContent = '🧠 AI rozhodčí vyhodnocuje odpovědi…';
  } else if (paused) {
    el('pPauseBanner').textContent = '⏸ HRA JE POZASTAVENA HOSTEM';
  }
  el('cantSeeTvBtn')?.classList.toggle('hidden', phase === 'LOBBY');
  el('phoneAudioBtn')?.classList.remove('hidden');
  updatePhoneAudioBtn();

  const scorePill = el('playerScorePill');
  scorePill.classList.remove('hidden');
  scorePill.style.borderColor = player.color || 'var(--cyan)';
  scorePill.textContent =
    (settings.mode === 'teams' || settings.mode === 'steal') && player.teamEmoji
      ? `${player.isKing ? '👑 ' : ''}${player.teamEmoji} ${displayedScore} b.`
      : `${player.isKing ? '👑 ' : ''}${displayedScore} b.`;

  const streakPill = el('playerStreakPill');
  if (phase !== 'LOBBY' && settings.mode !== 'steal') {
    streakPill.classList.remove('hidden');
    if (displayedStreak >= 3) {
      streakPill.textContent = `🔥 ${displayedStreak}× (+5)`;
      streakPill.classList.add('is-hot');
      streakPill.classList.remove('is-charging');
    } else {
      streakPill.textContent = `🔥 ${displayedStreak}/3`;
      streakPill.classList.remove('is-hot');
      streakPill.classList.add('is-charging');
    }
  } else {
    streakPill.classList.add('hidden');
  }

  // Skip-vote card + gentle vibrate when a new skip vote opens
  const skipCard = el('skipVoteCard');
  const skipActive = Boolean(skipVote && skipVote.active);
  if (skipActive && !lastSkipVoteActive) {
    vibrate([40, 30, 40]);
  }
  lastSkipVoteActive = skipActive;

  if (skipActive) {
    skipCard.classList.remove('hidden');
    const modeText =
      skipVote.mode === 'refund'
        ? `↺ ${skipVote.proposerLabel} navrhuje ZRUŠIT otázku (0 b., nepočítá se)`
        : `⏭ ${skipVote.proposerLabel} navrhuje UKONČIT otázku (ponechat body)`;
    el('skipVoteTitle').textContent = modeText;
    el('skipVoteMeta').textContent = `Hlasování: 👍 ${skipVote.yesCount} • 👎 ${skipVote.noCount} (potřeba ${skipVote.needed} z ${skipVote.totalVoters})`;
    el('skipYesBtn').classList.toggle('btn-gold', skipVote.myVote === true);
    el('skipYesBtn').classList.toggle('btn-primary', skipVote.myVote !== true);
    el('skipNoBtn').classList.toggle('btn-danger', skipVote.myVote === false);
  } else {
    skipCard.classList.add('hidden');
  }

  if (state.colorPalette && Array.isArray(state.colorPalette.palette)) {
    colorPaletteState = state.colorPalette;
  }

  if (phase === 'LOBBY') {
    stopConfetti();
    lastVibratedEvalKey = null;
    showOnly('lobbyWaitView');
    el('welcomeTitle').textContent = `Ahoj, ${player.name}!`;
    if (document.activeElement !== el('renameInput')) {
      el('renameInput').value = player.name;
    }
    renderColorSwatchGrid(el('lobbyColorPicker'), player.color || '', player.id);
    const isTeams = settings.mode === 'teams' || settings.mode === 'steal';
    el('lobbyTeamPickerWrap').classList.toggle('hidden', !isTeams);
    el('lobbyWaitSubtitle').textContent = isTeams
      ? settings.mode === 'steal'
        ? 'Režim Krádež (2 týmy) — vyber si svůj tým a počkej na start!'
        : 'Vyber si tým a počkej, až host spustí hru.'
      : 'Čekáme, až host spustí hru…';

    if (isTeams) {
      el('lobbyTeamPicker').innerHTML = teams
        .map(
          (t) => `
        <button
          type="button"
          class="team-btn ${t.id === player.teamId ? 'selected' : ''}"
          style="--team-color: ${escapeHtml(t.color)};"
          data-team-id="${escapeHtml(t.id)}"
        >
          <span>${escapeHtml(t.emoji)}</span>
          <span>${escapeHtml(t.name)} (${t.memberCount})</span>
        </button>`
        )
        .join('');
    }
  } else if (phase === 'STANDINGS') {
    stopConfetti();
    showOnly('standingsView');
    el('psRankTitle').textContent = summary.rank
      ? `${summary.rank}. místo z ${summary.totalActors}`
      : 'Průběžné pořadí';
    el('psScoreBig').textContent = `${summary.score} b.`;
    const psBadges = [];
    if (summary.streak >= 2) psBadges.push(`<span class="streak-badge">🔥 Série ${summary.streak}×</span>`);
    psBadges.push(
      player.jokerAvailable
        ? '<span class="joker-badge">🃏 Žolík připraven</span>'
        : '<span class="pill">🃏 Žolík vyčerpán</span>'
    );
    el('psBadges').innerHTML = psBadges.join('');
    renderBanterPhone(state);
    el('psNextText').textContent =
      state.banter && state.banter.status === 'asking'
        ? state.banter.targetPlayerId === player.id
          ? 'Vyber jednu z možností A–D!'
          : `Čekáme na odpověď hráče ${state.banter.targetPlayerName}…`
        : `Sleduj obrazovku — chystá se otázka ${round.current} / ${round.total}!`;
  } else if (phase === 'ANSWERING') {
    stopConfetti();
    showOnly('answeringView');
    el('pRoundPill').textContent = `Otázka ${round.current}/${round.total} • Pokus ${round.subRound}/${round.maxSubRounds}`;
    const pMultPill = el('pRoundMultPill');
    if (pMultPill) {
      const mult = Number(round.multiplier) || 1;
      pMultPill.classList.toggle('hidden', mult <= 1);
      if (mult > 1) pMultPill.textContent = `🔥 ${mult}× BODY`;
    }
    el('pQuestionText').textContent = question ? question.text : '';
    const pHintEl = el('pQuestionHint');
    if (pHintEl) {
      const hintHtml = formatQuestionHintHtml(question, settings?.detailHintMode || 'text');
      if (hintHtml) {
        pHintEl.innerHTML = hintHtml;
        pHintEl.classList.remove('hidden');
      } else {
        pHintEl.innerHTML = '';
        pHintEl.classList.add('hidden');
      }
    }

    const pSrcPill = el('pQuestionSourcePill');
    if (pSrcPill) {
      if (question) {
        const isAi = question.source === 'ai';
        const isSurvey = Boolean(question.primarySource && question.primarySource.includes('kalibrace'));
        const label = question.primarySource || (isAi ? 'AI' : 'Databáze');
        const dateStr =
          question.sourceDate && !/\b20\d{2}\b/.test(label) ? ` (${question.sourceDate})` : '';
        const fullLabel = `${label}${dateStr}`;
        pSrcPill.classList.remove('hidden');
        pSrcPill.textContent = `${isAi ? (isSurvey ? '📊' : '🤖') : '📚'} ${fullLabel}`;
        pSrcPill.title = fullLabel;
      } else {
        pSrcPill.classList.add('hidden');
      }
    }

    const pendingPuTypes = new Set(
      Array.isArray(state.teamPowerUpVotes) ? state.teamPowerUpVotes.map((v) => v.type) : []
    );
    const powerUpsOn = settings.powerUpsEnabled !== false;
    const singlePuMode = Boolean(settings.singlePowerUpPerTurn);
    const roundMult = Number(round.multiplier) || 1;
    const anyPuUsedThisTurn =
      Boolean(player.jokerActive) ||
      Boolean(player.shieldActive) ||
      Boolean(player.hintUsedThisTurn);

    // Joker ×2 button (additive with round multiplier: 2× + Žolík = ×3, 3× + Žolík = ×4)
    const jBtn = el('jokerBtn');
    const jokerBlockedBySingle =
      singlePuMode && anyPuUsedThisTurn && !player.jokerActive;
    const jokerShow = powerUpsOn && Boolean(player.jokerAvailable || player.jokerActive);
    jBtn.classList.toggle('hidden', !jokerShow);
    jBtn.disabled =
      !powerUpsOn ||
      !player.jokerAvailable ||
      jokerBlockedBySingle ||
      paused;
    jBtn.classList.toggle('active', Boolean(player.jokerActive));
    jBtn.classList.toggle('spent', !player.jokerAvailable);
    if (!player.jokerAvailable) el('jokerState').textContent = 'VYČERPÁN';
    else if (player.jokerActive)
      el('jokerState').textContent =
        roundMult > 1 ? `✓ AKTIVNÍ (→ ×${roundMult + 1})` : '✓ AKTIVNÍ';
    else if (jokerBlockedBySingle) el('jokerState').textContent = 'MAX 1 BONUS';
    else if (pendingPuTypes.has('joker')) el('jokerState').textContent = '🗳 HLASUJE SE';
    else el('jokerState').textContent = roundMult > 1 ? `+1× (→ ×${roundMult + 1})` : '1× ZA HRU';

    // Hint button
    const hBtn = el('hintBtn');
    const hintBlockedBySingle =
      singlePuMode && anyPuUsedThisTurn && !player.hintUsedThisTurn && !player.myHint;
    const hintShow = powerUpsOn && Boolean(player.hintAvailable || player.myHint);
    hBtn.classList.toggle('hidden', !hintShow);
    hBtn.disabled =
      !powerUpsOn || (!player.hintAvailable && !player.myHint) || hintBlockedBySingle || paused;
    hBtn.classList.toggle('active', Boolean(player.myHint));
    hBtn.classList.toggle('spent', !player.hintAvailable && !player.myHint);
    if (player.myHint) el('hintState').textContent = 'ODHALENO';
    else if (!player.hintAvailable) el('hintState').textContent = 'VYČERPÁNO';
    else if (hintBlockedBySingle) el('hintState').textContent = 'MAX 1 BONUS';
    else if (pendingPuTypes.has('hint')) el('hintState').textContent = '🗳 HLASUJE SE';
    else el('hintState').textContent = '1× ZA HRU';

    const hintBanner = el('hintBanner');
    if (player.myHint && player.myHint.maskedText) {
      hintBanner.classList.remove('hidden');
      hintBanner.innerHTML = `<div>💡 Nápověda (pozice ${player.myHint.rank}. • ${player.myHint.points} b.):</div><div class="hint-mask">${escapeHtml(player.myHint.maskedText)}</div>`;
    } else {
      hintBanner.classList.add('hidden');
      hintBanner.innerHTML = '';
    }

    // Shield button
    const sBtn = el('shieldBtn');
    const shieldBlockedBySingle =
      singlePuMode && anyPuUsedThisTurn && !player.shieldActive;
    const shieldShow = powerUpsOn && Boolean(player.shieldAvailable || player.shieldActive);
    sBtn.classList.toggle('hidden', !shieldShow);
    sBtn.disabled =
      !powerUpsOn || !player.shieldAvailable || shieldBlockedBySingle || paused;
    sBtn.classList.toggle('active', Boolean(player.shieldActive));
    sBtn.classList.toggle('spent', !player.shieldAvailable);
    if (!player.shieldAvailable) el('shieldState').textContent = 'VYČERPÁN';
    else if (player.shieldActive) el('shieldState').textContent = '✓ AKTIVNÍ';
    else if (shieldBlockedBySingle) el('shieldState').textContent = 'MAX 1 BONUS';
    else if (pendingPuTypes.has('shield')) el('shieldState').textContent = '🗳 HLASUJE SE';
    else el('shieldState').textContent = '1× ZA HRU';

    const availCount =
      (player.jokerAvailable ? 1 : 0) +
      (player.hintAvailable ? 1 : 0) +
      (player.shieldAvailable ? 1 : 0);
    const activePuTags = [];
    if (player.jokerActive) activePuTags.push('🃏 ×2 AKTIVNÍ');
    if (player.myHint) activePuTags.push('💡 TIP');
    if (player.shieldActive) activePuTags.push('🛡️ ŠTÍT AKTIVNÍ');
    const puDrawer = el('powerupsDrawer');
    if (puDrawer) {
      puDrawer.classList.toggle('hidden', !powerUpsOn || (!jokerShow && !hintShow && !shieldShow));
    }
    const puSummary = el('powerupsSummary');
    if (puSummary) {
      puSummary.textContent =
        activePuTags.length > 0
          ? `⚡ Bonusy • ${activePuTags.join(' • ')}`
          : `⚡ Bonusy (${availCount}/3)`;
    }

    el('answerInput').disabled = Boolean(paused || state.evaluatingSemantic);
    el('submitAnswerBtn').disabled = Boolean(paused || state.evaluatingSemantic);

    const qKey = `${round.current}-${round.subRound}`;
    if (qKey !== lastSubmittedQuestionKey) {
      el('answerInput').value = player.submittedText || '';
      el('spellSuggestWrap').classList.add('hidden');
      el('spellSuggestWrap').innerHTML = '';
      applyDupWarningUI(null);
      lastSubmittedQuestionKey = qKey;
    }

    el('submittedBanner').classList.toggle('hidden', !player.submitted);
    if (player.submitted) {
      el('submittedTextPreview').textContent = `„${player.submittedText}“`;
    }
    if (!currentDupWarning) {
      el('submitAnswerBtn').textContent = player.submitted
        ? '▸ UPRAVIT'
        : '▸ ODESLAT';
    }

    const hasRevealed = Array.isArray(revealedAnswers) && revealedAnswers.length > 0;
    const misses = Array.isArray(state.triedMisses) ? state.triedMisses : [];
    const revCount = hasRevealed ? revealedAnswers.length : 0;
    const missCount = misses.length;
    el('historyAnswersWrap').classList.toggle('hidden', !hasRevealed && missCount === 0);
    const historySummary = el('historySummary');
    if (historySummary) {
      historySummary.textContent = `📋 Odhaleno: ${revCount} • Mimo: ${missCount}`;
    }
    el('revealedWrap').classList.toggle('hidden', !hasRevealed);
    if (hasRevealed) {
      el('revealedChips').innerHTML = revealedAnswers
        .map(
          (r) => `<span class="rev-chip">${r.rank}. ${escapeHtml(r.text)} (${r.points})</span>`
        )
        .join('');
    }

    el('triedMissesWrap').classList.toggle('hidden', missCount === 0);
    if (missCount > 0) {
      el('triedMissesChips').innerHTML = misses
        .map((m) => `<span class="miss-chip">${escapeHtml(m)}</span>`)
        .join('');
    }

    el('skipActionsA')?.classList.toggle('hidden', !canProposeSkip);
  } else if (phase === 'TEAM_VOTING') {
    showOnly('votingView');
    el('vTeamBadge').textContent = `${player.teamEmoji || ''} ${player.teamName || 'Tým'}`;
    if (voting && voting.needed) {
      el('voteOptionsWrap').classList.remove('hidden');
      el('vSubtitle').classList.remove('hidden');
      el('voteAutoMsg').classList.add('hidden');
      el('voteOptionsWrap').innerHTML = voting.options
        .map(
          (opt) => `
        <button
          type="button"
          class="vote-option vote-option-weighted ${voting.myVote === opt.index ? 'selected' : ''}"
          data-vote-index="${opt.index}"
          ${paused ? 'disabled' : ''}
        >
          <span class="vote-option-bar" style="width: ${opt.chancePercent || 0}%;"></span>
          <div class="vote-option-content">
            <div style="font-size: 1.05rem; font-weight: 800;">${escapeHtml(opt.text)}</div>
            <div style="font-size: 0.76rem; color: var(--muted);">Navrhlo: ${opt.proposerCount}×</div>
          </div>
          <span class="pill vote-chance-pill">${opt.votes} hlasů • ${opt.chancePercent || 0} %</span>
        </button>`
        )
        .join('');
    } else {
      el('voteOptionsWrap').classList.add('hidden');
      el('vSubtitle').classList.add('hidden');
      el('voteAutoMsg').classList.remove('hidden');
      el('voteAutoText').textContent =
        voting && voting.autoText ? `Odevzdáváte: „${voting.autoText}“` : 'Nebyla odevzdána žádná odpověď.';
    }
  } else if (phase === 'EVALUATION') {
    showOnly('evalView');
    const banner = el('resultBanner');
    banner.className = 'result-banner';
    const badgesWrap = el('resultBadges');
    const badges = [];

    if (round.skippedByVote) {
      banner.classList.add('repeat');
      el('resultEmoji').textContent = '⏭';
      el('resultTitle').textContent = 'Otázka přeskočena';
      el('resultBig').textContent = '0 b.';
      el('resultDetail').textContent = 'Většina hráčů odhlasovala přeskočení. Podívej se na tabuli!';
    } else if (joinedMidRound || !evaluation) {
      banner.classList.add('repeat');
      el('resultEmoji').textContent = '⏳';
      el('resultTitle').textContent = 'Zapojíš se v dalším pokusu!';
      el('resultBig').textContent = '—';
      el('resultDetail').textContent = 'Připojil jsi se v průběhu vyhodnocení.';
    } else if (!isRevealedOnTv) {
      banner.classList.add('repeat');
      el('resultEmoji').textContent = '🎬';
      el('resultTitle').textContent = 'Probíhá vyhodnocení na obrazovce…';
      el('resultBig').textContent = '???';
      el('resultDetail').textContent = 'Počkej, až se tvoje odpověď odhalí na TV (bez spoilerů!).';
    } else if (evaluation.status === 'hit') {
      banner.classList.add('hit');
      el('resultEmoji').textContent = '🎯';
      el('resultTitle').textContent = 'Zásah na tabuli!';
      el('resultBig').textContent = `+${evaluation.points} b.`;
      el('resultDetail').textContent = `„${evaluation.rawText}“ → ${evaluation.matchedText}`;
    } else if (evaluation.status === 'collision') {
      banner.classList.add('collision');
      el('resultEmoji').textContent = evaluation.shieldSavedCollision ? '🛡️' : '⚡';
      el('resultTitle').textContent = evaluation.shieldSavedCollision
        ? 'ŠTÍT ZACHRÁNIL 100 %!'
        : `SRÁŽKA (${evaluation.collisionPercent || 75} %)`;
      el('resultBig').textContent = `+${evaluation.points} b.`;
      el('resultDetail').textContent = `Stejná odpověď: ${evaluation.matchedText}`;
    } else if (evaluation.status === 'already_revealed') {
      banner.classList.add('repeat');
      el('resultEmoji').textContent = '↺';
      el('resultTitle').textContent = 'Již odhaleno dříve';
      el('resultBig').textContent = '0 b.';
      el('resultDetail').textContent = `${evaluation.matchedText} už bylo na tabuli.`;
    } else {
      banner.classList.add('miss');
      el('resultEmoji').textContent = '💨';
      el('resultTitle').textContent = 'Mimo tabuli';
      el('resultBig').textContent = '0 b.';
      const missExplain = String(evaluation.aiReason || evaluation.missReason || '').trim();
      el('resultDetail').textContent = evaluation.rawText
        ? missExplain
          ? `„${evaluation.rawText}“ — ${/[.!?…]$/.test(missExplain) ? missExplain : `${missExplain}.`}`
          : `„${evaluation.rawText}“ se nedostalo do žebříčku.`
        : 'Nebyla odeslána žádná odpověď.';
    }

    if (evaluation && isRevealedOnTv) {
      if (evaluation.jokerUsed) badges.push('<span class="joker-badge">🃏 ŽOLÍK ×2</span>');
      if (evaluation.shieldSavedCollision) {
        badges.push('<span class="shield-badge">🛡️ ŠTÍT 100 %</span>');
      } else if (evaluation.shieldSavedStreak) {
        badges.push('<span class="shield-badge">🛡️ SÉRIE ZACHRÁNĚNA</span>');
      } else if (evaluation.shieldUsed) {
        badges.push('<span class="shield-badge">🛡️ ŠTÍT</span>');
      }
      if (evaluation.streakBonus > 0) {
        badges.push(`<span class="streak-badge">🔥 Série ${evaluation.streak}× (+${evaluation.streakBonus} b.!)</span>`);
      }
      if (lastVibratedEvalKey !== evalKey) {
        lastVibratedEvalKey = evalKey;
        if (evaluation.streakBonus > 0) vibrate([30, 30, 30, 30, 90]);
        else if (evaluation.status === 'collision') vibrate([80, 40, 80]);
        else if (evaluation.status === 'hit') vibrate([30, 40, 60]);
      }
    }
    badgesWrap.innerHTML = badges.join('');

    const skipBoard = el('skipAnswersBoard');
    if (skipBoard) {
      if (round.skippedByVote && Array.isArray(state.boardSlots) && state.boardSlots.length > 0) {
        skipBoard.classList.remove('hidden');
        skipBoard.innerHTML =
          '<div class="compact-history-label" style="margin-bottom:6px; color:var(--gold);">Všechny odpovědi (10 s):</div>' +
          renderMiniBoardHtml(state.boardSlots);
      } else {
        skipBoard.classList.add('hidden');
        skipBoard.innerHTML = '';
      }
    }

    renderEvalLiveCard(state);

    const isSpotlightRunning =
      !round.skippedByVote &&
      hostConnected &&
      (!hasActiveSync || !spotlightSync.done);
    el('skipActionsE')?.classList.toggle('hidden', !canProposeSkip || isSpotlightRunning);
  } else if (STEAL_PHASES.has(phase)) {
    stopConfetti();
    showOnly('stealView');
    renderStealPhone(state);
  } else if (phase === 'GAME_OVER') {
    showOnly('gameOverView');
    el('finalRankTitle').textContent = summary.rank
      ? `${summary.rank}. místo z ${summary.totalActors}`
      : 'Konec hry!';
    el('finalScoreBig').textContent = `${summary.score} b.`;
    el('finalStatsText').textContent = `Trefy: ${summary.stats.hits} • Srážky: ${summary.stats.collisions} • 🔥 Bonusy: ${summary.stats.streakBonuses || 0} • Mimo: ${summary.stats.misses}`;
    if (lastPhase !== 'GAME_OVER' && summary.rank === 1) {
      startConfetti(el('confettiCanvas'));
    }
  }

  lastPhase = phase;
  renderQuestionRating(state, hasActiveSync);
  renderTeamPowerUpVotes(state);
  renderContinueVote(state);
  renderCantSeeTvPanel(state);
  renderKingDock(state);
  updateTimerLoop();
}

function renderQuestionRating(state, hasActiveSync) {
  const ratingCard = el('questionRatingCard');
  if (!ratingCard) return;
  const qr = state.questionRating;
  const { phase, round, spotlightSync, hostConnected } = state;
  const isSpotlightRunning =
    phase === 'EVALUATION' &&
    !round.skippedByVote &&
    hostConnected &&
    (!hasActiveSync || !spotlightSync.done);
  const isBanterAsking = phase === 'STANDINGS' && state.banter?.status === 'asking';
  const showRating = Boolean(qr && qr.enabled && !isSpotlightRunning && !isBanterAsking);
  ratingCard.classList.toggle('hidden', !showRating);
  if (!showRating) return;

  const topicEl = el('questionRatingTopic');
  if (topicEl) {
    if (qr.questionText && (phase === 'STANDINGS' || phase === 'GAME_OVER')) {
      topicEl.textContent = qr.questionText;
      topicEl.classList.remove('hidden');
    } else {
      topicEl.textContent = '';
      topicEl.classList.add('hidden');
    }
  }

  const myR = qr.myRating || {};
  for (const kind of ['questionRating', 'answersRating', 'judgingRating']) {
    const val = myR[kind] || null;
    ratingCard
      .querySelectorAll(`[data-rating-kind="${kind}"] [data-rating-val]`)
      .forEach((b) => {
        b.classList.toggle('is-selected', Number(b.dataset.ratingVal) === val);
      });
  }
  const savedEl = el('questionRatingSaved');
  if (savedEl) {
    const filled =
      (myR.questionRating ? 1 : 0) +
      (myR.answersRating ? 1 : 0) +
      (myR.judgingRating ? 1 : 0);
    if (filled === 3) {
      savedEl.textContent = '✓ Díky, vše uloženo!';
      savedEl.classList.remove('hidden');
    } else if (filled > 0) {
      savedEl.textContent = `✓ Uloženo (${filled}/3) — můžeš ohodnotit i ostatní`;
      savedEl.classList.remove('hidden');
    } else {
      savedEl.classList.add('hidden');
    }
  }
}

function renderEvalLiveCard(state) {
  const card = el('tvLiveCard');
  const statusEl = el('tvLiveStatus');
  const spotEl = el('tvLiveSpotlight');
  const feedEl = el('tvLiveFeed');
  if (!card || !statusEl || !spotEl || !feedEl) return;

  const { round, spotlightSync, hostConnected, settings, player } = state;
  if (round.skippedByVote) {
    card.classList.add('hidden');
    spotEl.innerHTML = '';
    feedEl.innerHTML = '';
    return;
  }

  card.classList.remove('hidden');
  const evalKey = `${round.current}-${round.subRound}`;
  const synced = spotlightSync && spotlightSync.key === evalKey ? spotlightSync : null;
  const actorId =
    state.myActorId || (settings?.mode === 'teams' ? player?.teamId : player?.id);

  if (hostConnected && synced && !synced.done) {
    const stepNum = (synced.stepIndex ?? 0) + 1;
    const total = synced.totalSteps || 1;
    statusEl.textContent = `Krok ${stepNum}/${total}`;
  } else if (synced?.done || !hostConnected) {
    statusEl.textContent = '✓ Odhaleno';
  } else {
    statusEl.textContent = '⏳ Čekám na TV…';
  }

  if (synced && !synced.done && synced.currentStep) {
    const s = synced.currentStep;
    const stepItems = Array.isArray(s.items) ? s.items : [];
    const quipHtml =
      synced.popupQuip && synced.popupQuip.text
        ? `<div class="eval-live-quip">🎙️ ${escapeHtml(synced.popupQuip.text)}</div>`
        : '';

    if (s.kind === 'misses') {
      const allAlready = stepItems.length > 0 && stepItems.every((it) => it.status === 'already_revealed');
      const playersHtml = stepItems
        .map((it) => {
          const selfTag = it.actorId === actorId ? ' <span class="eval-self-tag">(ty)</span>' : '';
          const guess = it.rawText ? `„${escapeHtml(it.rawText)}“` : '—';
          return `<span class="eval-live-player" style="--actor-color:${escapeHtml(it.color || '#f43f5e')};"><strong>${escapeHtml(it.label)}</strong>${selfTag}: ${guess}</span>`;
        })
        .join('');
      spotEl.className = 'eval-live-spotlight is-miss';
      spotEl.innerHTML = `
        <div class="eval-live-spot-top">
          <span class="eval-live-spot-title">${allAlready ? '↺ Už bylo na tabuli' : '✕ Mimo tabuli'}</span>
          <span class="eval-live-spot-pts">0 b.</span>
        </div>
        <div class="eval-live-spot-players">${playersHtml}</div>
        ${quipHtml}
      `;
    } else {
      const playersHtml = stepItems
        .map((it) => {
          const selfTag = it.actorId === actorId ? ' <span class="eval-self-tag">(ty)</span>' : '';
          const shieldTag = it.shieldSavedCollision ? ' 🛡️' : '';
          return `<span class="eval-live-player" style="--actor-color:${escapeHtml(it.color || '#22d3ee')};"><strong>${escapeHtml(it.label)}</strong>${selfTag} <span class="mono">+${it.points}${shieldTag}</span></span>`;
        })
        .join('');
      spotEl.className = `eval-live-spotlight ${s.collision ? 'is-collision' : 'is-hit'}`;
      spotEl.innerHTML = `
        <div class="eval-live-spot-top">
          <span class="eval-live-spot-title"><strong>${s.rank}.</strong> ${escapeHtml(s.text || '')}${s.collision ? ' ⚡' : ''}</span>
          <span class="eval-live-spot-pts mono">${s.boardPoints} b.</span>
        </div>
        <div class="eval-live-spot-players">${playersHtml}</div>
        ${quipHtml}
      `;
    }
    spotEl.classList.remove('hidden');
  } else if (!synced && hostConnected) {
    spotEl.className = 'eval-live-spotlight is-wait';
    spotEl.innerHTML = '<div class="eval-live-wait">🎬 Sleduj TV — spouští se vyhodnocení…</div>';
    spotEl.classList.remove('hidden');
  } else {
    spotEl.innerHTML = '';
    spotEl.classList.add('hidden');
  }

  const rawRevealed = Array.isArray(synced?.revealedItems) ? synced.revealedItems : [];
  const otherItems = rawRevealed.filter((it) => it && it.actorId !== actorId);
  const feedItems = otherItems.length > 0 ? otherItems : rawRevealed.filter(Boolean);

  if (feedItems.length === 0) {
    feedEl.innerHTML = '';
    feedEl.classList.add('hidden');
  } else {
    feedEl.classList.remove('hidden');
    feedEl.innerHTML = feedItems
      .map((it) => {
        const isHit = it.status === 'hit' || it.status === 'collision';
        const isRepeat = it.status === 'already_revealed';
        const selfTag = it.actorId === actorId ? ' <span class="eval-self-tag">(ty)</span>' : '';
        const guess = it.rawText ? `„${escapeHtml(it.rawText)}“` : '—';
        let outcomeHtml = '';
        if (isHit) {
          const icon = it.shieldSavedCollision ? '🛡️ ' : it.status === 'collision' ? '⚡ ' : '';
          outcomeHtml = `<span class="eval-live-match">→ ${escapeHtml(it.matchedText || '')}</span><span class="eval-live-pts is-hit mono">${icon}+${it.points}</span>`;
        } else if (isRepeat) {
          outcomeHtml = `<span class="eval-live-match is-miss">→ ↺ už bylo</span><span class="eval-live-pts is-miss mono">0</span>`;
        } else {
          outcomeHtml = `<span class="eval-live-match is-miss">→ ✕ mimo</span><span class="eval-live-pts is-miss mono">0</span>`;
        }
        return `<div class="eval-live-row ${isHit ? 'is-hit' : 'is-miss'}" style="--actor-color:${escapeHtml(it.color || '#22d3ee')};">
          <span class="eval-live-dot"></span>
          <span class="eval-live-name">${escapeHtml(it.label)}${selfTag}</span>
          <span class="eval-live-guess">${guess}</span>
          ${outcomeHtml}
        </div>`;
      })
      .join('');
  }
}

function applyKingDockCollapse() {
  const dock = el('kingDock');
  const toggle = el('kingDockToggle');
  const chevron = el('kingDockChevron');
  const buttons = el('kingDockButtons');
  if (!dock || !toggle || !chevron || !buttons) return;
  dock.classList.toggle('is-collapsed', kingDockCollapsed);
  buttons.classList.toggle('hidden', kingDockCollapsed);
  toggle.setAttribute('aria-expanded', String(!kingDockCollapsed));
  chevron.textContent = kingDockCollapsed ? '▸ Zobrazit' : '▾ Skrýt';
}

el('kingDockToggle')?.addEventListener('click', () => {
  kingDockCollapsed = !kingDockCollapsed;
  if (currentState?.phase === 'LOBBY') {
    kingDockLobbyToggled = true;
  } else {
    kingDockUserPref = kingDockCollapsed ? '1' : '0';
    localStorage.setItem(KING_COLLAPSED_KEY, kingDockUserPref);
  }
  applyKingDockCollapse();
  vibrate(12);
});

el('kingDockButtons')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-king-cmd]');
  if (!btn) return;
  const cmd = btn.dataset.kingCmd;
  vibrate(25);
  if (cmd === 'spotNext') {
    socket.emit('king:spotlightAction', { action: 'next' });
  } else if (cmd === 'spotSkip') {
    socket.emit('king:spotlightAction', { action: 'skip' });
  } else if (cmd === 'closeQuip') {
    socket.emit('king:spotlightAction', { action: 'closeQuip' });
  } else if (cmd === 'skipBanter') {
    socket.emit('king:skipBanter');
  } else if (cmd === 'resetLobby') {
    if (confirm('Vrátit všechny hráče do lobby?')) socket.emit('king:resetLobby');
  } else {
    socket.emit(`king:${cmd}`, (res) => {
      if (res && !res.ok && res.error) alert(res.error);
    });
  }
});

function renderKingDock(state) {
  const dock = el('kingDock');
  if (!dock) return;
  if (!state.player || !state.player.isKing) {
    dock.classList.add('hidden');
    return;
  }
  dock.classList.remove('hidden');
  const { phase, paused, round, spotlightSync, hostConnected } = state;
  const buttons = [];

  if (phase === 'LOBBY') {
    if (lastKingPhase !== 'LOBBY') {
      kingDockLobbyToggled = false;
    }
    if (!kingDockLobbyToggled) {
      kingDockCollapsed = false;
    }
    buttons.push('<button type="button" class="btn btn-gold span-2" data-king-cmd="startGame">★ Spustit hru ▸</button>');
  } else {
    if (lastKingPhase === 'LOBBY') {
      kingDockCollapsed = kingDockUserPref !== '0';
    }
    if (phase === 'STANDINGS') {
      if (state.banter?.status === 'asking') {
        buttons.push('<button type="button" class="btn btn-primary btn-sm span-2" data-king-cmd="skipBanter">⏭ Přeskočit otázku Tomiho</button>');
      }
      buttons.push(`<button type="button" class="btn btn-gold span-2" data-king-cmd="advance">★ Další otázka (${round.current} / ${round.total}) ▸</button>`);
      buttons.push('<button type="button" class="btn btn-danger btn-sm span-2" data-king-cmd="resetLobby">↺ Lobby</button>');
    } else if (STEAL_TIMED_PHASES.has(phase)) {
      buttons.push(`<button type="button" class="btn" data-king-cmd="togglePause">${paused ? '▶ Pokračovat' : '⏸ Pauza'}</button>`);
      buttons.push('<button type="button" class="btn btn-primary" data-king-cmd="forceEndPhase">⏭ Další krok</button>');
      buttons.push('<button type="button" class="btn btn-danger btn-sm span-2" data-king-cmd="resetLobby">↺ Lobby</button>');
    } else if (phase === 'STEAL_ROUND_END') {
      const lbl = round.hasMoreQuestions ? '★ Další kolo ▸' : '★ Finální výsledky ▸';
      buttons.push(`<button type="button" class="btn btn-gold span-2" data-king-cmd="advance">${lbl}</button>`);
      buttons.push('<button type="button" class="btn btn-danger btn-sm span-2" data-king-cmd="resetLobby">↺ Lobby</button>');
    } else if (phase === 'ANSWERING' || phase === 'TEAM_VOTING') {
      buttons.push(`<button type="button" class="btn" data-king-cmd="togglePause">${paused ? '▶ Pokračovat' : '⏸ Pauza'}</button>`);
      buttons.push('<button type="button" class="btn btn-primary" data-king-cmd="forceEndPhase">⏭ Ukončit čas</button>');
    } else if (phase === 'EVALUATION') {
      const evalKey = `${round.current}-${round.subRound}`;
      const hasSync = Boolean(spotlightSync && spotlightSync.key === evalKey);
      const spotlightDone =
        Boolean(round.skippedByVote) ||
        !hostConnected ||
        Boolean(hasSync && spotlightSync.done);

      if (!spotlightDone) {
        buttons.push('<button type="button" class="btn btn-primary btn-sm span-2" data-king-cmd="spotNext">▸ Další hráč</button>');
        if (hasSync && spotlightSync.popupQuip && spotlightSync.popupQuip.text) {
          buttons.push('<button type="button" class="btn btn-sm span-2" data-king-cmd="closeQuip">✕ Zavřít hlášku</button>');
        }
      } else {
        let nextLabel = `★ Další tipování (${round.subRound + 1} / ${round.maxSubRounds}) ▸`;
        if (round.skipRefunded) nextLabel = '★ Náhradní otázka ▸';
        else if (round.questionDone && !round.showingRemaining && !round.allRevealed) nextLabel = '👁 Odhalit zbylé odpovědi ▸';
        else if (round.questionDone && round.hasMoreQuestions) nextLabel = '★ Průběžné pořadí ▸';
        else if (round.questionDone) nextLabel = '★ Finální výsledky ▸';

        buttons.push(`<button type="button" class="btn btn-gold span-2" data-king-cmd="advance">${nextLabel}</button>`);
        if (!round.questionDone && !round.skipRefunded) {
          buttons.push('<button type="button" class="btn btn-sm btn-danger span-2" data-king-cmd="endQuestion">⏭ Ukončit otázku</button>');
        }
      }
    } else if (phase === 'GAME_OVER') {
      buttons.push('<button type="button" class="btn btn-gold span-2" data-king-cmd="resetLobby">↺ Nová hra (do lobby)</button>');
    }
  }
  lastKingPhase = phase;

  el('kingDockButtons').innerHTML = buttons.join('');
  applyKingDockCollapse();
}

function applyBuzzLightState(mode) {
  const btn = el('sBuzzBtn');
  if (!btn) return;
  const normalized = mode === true ? 'green' : mode === false ? 'red' : mode;
  btn.classList.toggle('is-green', normalized === 'green');
  btn.classList.toggle('is-waiting', normalized === 'red');
  btn.classList.toggle('is-speech', normalized === 'speech');
  if (normalized === 'speech') {
    btn.disabled = true;
    btn.innerHTML =
      '<span>🎙️ POSLOUCHEJ…</span><span class="buzz-btn-sub">Bzučák se odemkne, až Tomi Paci dočte otázku</span>';
  } else if (normalized === 'green') {
    btn.innerHTML =
      '<span>🟢 TEĎ! BZUČ!</span><span class="buzz-btn-sub">Zmáčkni co nejrychleji!</span>';
  } else {
    btn.innerHTML =
      '<span>🔴 PŘIPRAV SE…</span><span class="buzz-btn-sub">Čekej na zelenou! (Předčasný klik = výhoda soupeře)</span>';
  }
}

function clearBuzzGreenTimer() {
  if (buzzGreenTimer) {
    clearTimeout(buzzGreenTimer);
    buzzGreenTimer = null;
  }
}

function renderStealPhone(state) {
  const s = state.steal;
  if (!s) return;
  const { phase, paused, round, question, revealedAnswers, canProposeSkip, evaluatingSemantic } = state;

  el('sRoundPill').textContent = `Kolo ${round.current}/${round.total}`;
  el('sBankPill').textContent = `Bank ${s.roundBank} b.`;
  el('sStrikesPill').textContent = Array.from({ length: s.maxStrikes || 3 }, (_, i) =>
    i < s.strikes ? '❌' : '○'
  ).join(' ');
  el('sQuestionText').textContent = question ? question.text : '';
  const sHintEl = el('sQuestionHint');
  if (sHintEl) {
    const hintHtml = formatQuestionHintHtml(question, state.settings?.detailHintMode || 'text');
    if (hintHtml) {
      sHintEl.innerHTML = hintHtml;
      sHintEl.classList.remove('hidden');
    } else {
      sHintEl.innerHTML = '';
      sHintEl.classList.add('hidden');
    }
  }
  el('sTimerWrap').classList.toggle('hidden', !STEAL_TIMED_PHASES.has(phase));

  const lastEl = el('sLastAction');
  if (s.lastAction && s.lastAction.text) {
    lastEl.className = `steal-phone-banner is-${s.lastAction.type || 'info'}`;
    lastEl.textContent = s.lastAction.text;
    if (s.lastAction.seq && s.lastAction.seq !== lastStealActionSeq) {
      lastStealActionSeq = s.lastAction.seq;
      if (s.lastAction.type === 'hit' || s.lastAction.type === 'steal_hit') vibrate([30, 30, 60]);
      else if (s.lastAction.type === 'strike' || s.lastAction.type === 'miss' || s.lastAction.type === 'false_start') vibrate([80, 40, 80]);
      else if (s.lastAction.type === 'buzz') vibrate(40);
    }
  } else {
    lastEl.className = 'steal-phone-banner hidden';
    lastEl.textContent = '';
  }

  // Toggle phase panels
  el('sBuzzPanel').classList.toggle('hidden', phase !== 'FACEOFF_BUZZ');
  el('sAnswerPanel').classList.toggle('hidden', !STEAL_ANSWER_PHASES.has(phase));
  el('sPlayPassPanel').classList.toggle('hidden', phase !== 'PLAY_OR_PASS');
  el('sDecidePanel')?.classList.toggle('hidden', phase !== 'STEAL_TEAM_DECIDE');
  el('sRoundEndPanel').classList.toggle('hidden', phase !== 'STEAL_ROUND_END');

  const turnKey = `${round.current}-${phase}-${s.activePlayerId || ''}-${s.faceoffAttempt}`;
  if (turnKey !== lastStealTurnKey) {
    lastStealTurnKey = turnKey;
    if (s.isMyBuzzTurn || s.isMyAnswerTurn) vibrate([50, 30, 50]);
    if (s.isMyAnswerTurn) {
      el('sAnswerInput').value = '';
      el('sSpellSuggestWrap').classList.add('hidden');
      applyStealDupWarningUI(null);
      el('sAnswerError').textContent = '';
    }
  }

  if (phase === 'FACEOFF_BUZZ') {
    const canBuzz = Boolean(s.isMyBuzzTurn);
    el('sBuzzBtn').classList.toggle('hidden', !canBuzz);
    el('sBuzzBtn').disabled = Boolean(paused);
    clearBuzzGreenTimer();

    if (canBuzz) {
      if (s.awaitingSpeech) {
        applyBuzzLightState('speech');
      } else {
        const remainingMs =
          s.buzzReadyAt && s.serverNow ? Math.max(0, s.buzzReadyAt - s.serverNow) : 0;
        const roundKey = `${round.current}-buzz`;
        if (remainingMs <= 0 || s.buzzReady) {
          applyBuzzLightState('green');
          if (lastBuzzGreenRoundKey !== roundKey) {
            lastBuzzGreenRoundKey = roundKey;
            vibrate(30);
          }
        } else {
          applyBuzzLightState('red');
          if (!paused) {
            buzzGreenTimer = setTimeout(() => {
              buzzGreenTimer = null;
              applyBuzzLightState('green');
              if (lastBuzzGreenRoundKey !== roundKey) {
                lastBuzzGreenRoundKey = roundKey;
                vibrate(30);
              }
            }, remainingMs);
          }
        }
      }
    }

    const waitCard = el('sBuzzWaitCard');
    waitCard.classList.toggle('hidden', canBuzz);
    if (!canBuzz) {
      const [blue, red] = s.teams || [];
      waitCard.innerHTML = s.awaitingSpeech
        ? '<strong>🎙️ Tomi Paci čte otázku…</strong><div style="color:var(--muted); margin-top:4px;">Rozstřel kapitánů odstartuje po dočtení</div>'
        : s.buzzReady
          ? `<strong>🟢 ZELENÁ! Rozstřel kapitánů</strong><div style="color:var(--muted); margin-top:4px;">${escapeHtml(blue?.emoji || '')} ${escapeHtml(blue?.captainName || '—')} vs ${escapeHtml(red?.emoji || '')} ${escapeHtml(red?.captainName || '—')}</div>`
          : `<strong>🔴 Připravit… Rozstřel kapitánů</strong><div style="color:var(--muted); margin-top:4px;">${escapeHtml(blue?.emoji || '')} ${escapeHtml(blue?.captainName || '—')} vs ${escapeHtml(red?.emoji || '')} ${escapeHtml(red?.captainName || '—')}</div>`;
    }
  } else {
    clearBuzzGreenTimer();
  }
  if (STEAL_ANSWER_PHASES.has(phase)) {
    const turnBadge = el('sTurnBadge');
    turnBadge.className = `steal-role-card ${phase === 'STEAL_ATTEMPT' ? 'is-steal' : ''}`;
    let sub = '';
    if (phase === 'FACEOFF_ANSWER') {
      if (s.faceoffStage === 'second_rebuttal' && s.faceoffFirstHit) {
        sub = `Musíš překonat #${s.faceoffFirstHit.rank} „${escapeHtml(s.faceoffFirstHit.text)}“ (${s.faceoffFirstHit.points} b.)!`;
      } else if (s.faceoffStage === 'second_after_miss') {
        sub = 'Soupeř netrefil — stačí jakákoliv trefa na tabuli!';
      } else if (s.faceoffStage === 'sudden_death') {
        sub = `Náhlá smrt (#${s.faceoffAttempt}) — první trefa vyhrává rozstřel!`;
      } else {
        sub = 'Tref #1 pro okamžitou výhru rozstřelu!';
      }
    } else if (phase === 'TEAM_PLAY') {
      sub = `Křížky: ${s.strikes}/${s.maxStrikes} — poraďte se s týmem!`;
    } else if (phase === 'STEAL_ATTEMPT') {
      sub = `🚨 KRÁDEŽ! Stačí 1 správná odpověď a berete ${s.roundBank} b.!`;
    }

    const isMyTurn = Boolean(s.isMyAnswerTurn);
    if (s.isMultiSubmit) {
      const mySub = s.mySubmittedText ? `✓ Odesláno: „${escapeHtml(s.mySubmittedText)}“` : '';
      turnBadge.innerHTML = isMyTurn
        ? `<strong>${phase === 'STEAL_ATTEMPT' ? '🚨 TÝMOVÁ KRÁDEŽ — NAPIŠ SVŮJ TIP!' : '💬 TÝMOVÝ NÁVRH'}</strong><div style="color:var(--muted); font-size:0.86rem; margin-top:4px;">Odevzdalo: ${s.submittedCount}/${s.teamMemberCount}${mySub ? ` • ${mySub}` : ''}</div>`
        : `<strong>${escapeHtml(s.activeTeamEmoji || '')} ${escapeHtml(s.activeTeamName || '')} píší návrhy (${s.submittedCount}/${s.teamMemberCount})</strong><div style="color:var(--muted); font-size:0.86rem; margin-top:4px;">${sub}</div>`;
    } else {
      turnBadge.innerHTML = isMyTurn
        ? `<strong>${phase === 'STEAL_ATTEMPT' ? '🚨 TVŮJ POKUS O KRÁDEŽ!' : '🎤 TVŮJ TAH!'}</strong><div style="color:var(--muted); font-size:0.86rem; margin-top:4px;">${sub}</div>`
        : `<strong>${escapeHtml(s.activeTeamEmoji || '')} Na tahu: ${escapeHtml(s.activePlayerName || s.activeTeamName || '—')}</strong><div style="color:var(--muted); font-size:0.86rem; margin-top:4px;">${sub}</div>`;
    }

    el('sAnswerForm').classList.toggle('hidden', !isMyTurn);
    el('sAnswerInput').disabled = Boolean(paused || evaluatingSemantic);
    el('sSubmitAnswerBtn').disabled = Boolean(paused || evaluatingSemantic);
    el('sSubmitAnswerBtn').textContent = s.mySubmittedText ? '▸ UPRAVIT TIP' : '▸ ODESLAT ODPOVĚĎ';

    const waitCard = el('sWaitTurnCard');
    waitCard.classList.toggle('hidden', isMyTurn);
    if (!isMyTurn) {
      waitCard.innerHTML =
        state.player.teamId === s.activeTeamId
          ? '💬 Poraďte spoluhráčovi dobrou odpověď!'
          : '⏳ Sleduj obrazovku — odpovídá soupeřův tým.';
    }
  } else if (phase === 'STEAL_TEAM_DECIDE') {
    const titleEl = el('sDecideTitle');
    const wrapEl = el('sDecideOptionsWrap');
    const waitEl = el('sDecideWait');
    const opts = Array.isArray(s.decideOptions) ? s.decideOptions : [];
    const canAct = Boolean(s.canDecideVote || s.canCaptainPick);
    if (s.decideMode === 'captain_pick') {
      titleEl.innerHTML = s.canCaptainPick
        ? '<strong>👑 Vyber finální odpověď týmu!</strong>'
        : `<strong>👑 Finální odpověď vybírá ${escapeHtml(s.activePlayerName || 'hráč na tahu')}</strong>`;
    } else {
      titleEl.innerHTML = s.canDecideVote
        ? '<strong>🗳 Hlasujte o finální odpovědi týmu!</strong><div style="color:var(--muted); font-size:0.82rem; margin-top:4px;">Čím víc hlasů, tím vyšší % šance při losování.</div>'
        : `<strong>🗳 Tým ${escapeHtml(s.activeTeamName || '')} hlasuje o odpovědi…</strong>`;
    }
    if (canAct) {
      wrapEl.classList.remove('hidden');
      wrapEl.innerHTML = opts
        .map(
          (opt) => `
        <button
          type="button"
          class="vote-option vote-option-weighted ${s.myDecideVote === opt.index ? 'selected' : ''}"
          data-steal-decide-index="${opt.index}"
          ${paused ? 'disabled' : ''}
        >
          <span class="vote-option-bar" style="width: ${s.decideMode === 'vote' ? opt.chancePercent || 0 : 100}%;"></span>
          <div class="vote-option-content">
            <div style="font-size: 1.05rem; font-weight: 800;">${escapeHtml(opt.text)}</div>
            <div style="font-size: 0.76rem; color: var(--muted);">${escapeHtml((opt.proposers || []).join(', '))}</div>
          </div>
          ${s.decideMode === 'vote' ? `<span class="pill vote-chance-pill">${opt.votes} hl. • ${opt.chancePercent || 0}%</span>` : '<span class="pill">Vybrat ▸</span>'}
        </button>`
        )
        .join('');
      waitEl.classList.add('hidden');
    } else {
      wrapEl.classList.add('hidden');
      wrapEl.innerHTML = '';
      waitEl.classList.remove('hidden');
      waitEl.innerHTML =
        opts.length > 0
          ? `Návrhy: ${opts.map((o) => `<strong>${escapeHtml(o.text)}</strong>`).join(' • ')}`
          : 'Čekáme na výběr odpovědi…';
    }
  } else if (phase === 'PLAY_OR_PASS') {
    const pp = s.playPassSummary || { playCount: 0, passCount: 0, needed: 1, totalVoters: 1, myVote: null };
    el('sPlayPassTitle').className = 'steal-role-card is-win';
    el('sPlayPassTitle').innerHTML = `<strong>🏆 ${escapeHtml(s.faceoffWinnerTeamName || '')} vyhráli rozstřel!</strong><div style="color:var(--muted); font-size:0.85rem; margin-top:4px;">Rozhodněte se: HRÁT sami, nebo PŘENECHAT soupeři (potřeba ${pp.needed}/${pp.totalVoters})</div>`;
    el('sPlayPassButtons').classList.toggle('hidden', !s.canVotePlayPass);
    el('sPlayBtn').classList.toggle('selected', pp.myVote === 'play');
    el('sPassBtn').classList.toggle('selected', pp.myVote === 'pass');
    el('sPlayBtn').disabled = Boolean(paused);
    el('sPassBtn').disabled = Boolean(paused);
    el('sPlayVoteCount').textContent = `${pp.playCount} hlasů`;
    el('sPassVoteCount').textContent = `${pp.passCount} hlasů`;

    const waitEl = el('sPlayPassWait');
    waitEl.classList.toggle('hidden', Boolean(s.canVotePlayPass));
    waitEl.textContent = `Čekáme na rozhodnutí týmu ${s.faceoffWinnerTeamName || ''}…`;
  } else if (phase === 'STEAL_ROUND_END') {
    const endCard = el('sRoundEndCard');
    endCard.className = `steal-role-card ${s.roundOutcome === 'steal_success' ? 'is-steal' : s.roundWinnerTeamId ? 'is-win' : ''}`;
    if (s.roundOutcome === 'steal_success') {
      endCard.innerHTML = `<strong style="font-size:1.15rem;">🚨 ${escapeHtml(s.roundWinnerTeamEmoji || '')} ${escapeHtml(s.roundWinnerTeamName)} UKRADLI ${s.roundAwardedPoints} b.!</strong><div style="color:var(--muted); font-size:0.85rem; margin-top:4px;">Druhý tým bere za toto kolo 0 b.</div>`;
    } else if (s.roundOutcome === 'steal_failed') {
      endCard.innerHTML = `<strong style="font-size:1.15rem;">🛡️ ${escapeHtml(s.roundWinnerTeamEmoji || '')} ${escapeHtml(s.roundWinnerTeamName)} ubránili ${s.roundAwardedPoints} b.!</strong><div style="color:var(--muted); font-size:0.85rem; margin-top:4px;">Pokus o krádež nevyšel.</div>`;
    } else if (s.roundOutcome === 'skipped') {
      endCard.innerHTML = '<strong>⏭ Kolo přeskočeno hlasováním</strong>';
    } else {
      endCard.innerHTML = `<strong style="font-size:1.15rem;">🎉 ${escapeHtml(s.roundWinnerTeamEmoji || '')} ${escapeHtml(s.roundWinnerTeamName)} berou ${s.roundAwardedPoints} b.!</strong>`;
    }
    el('sRoundEndBoard').innerHTML = renderMiniBoardHtml(state.boardSlots || []);
  }

  // Revealed & missed history
  const hasRev = Array.isArray(revealedAnswers) && revealedAnswers.length > 0;
  const misses = Array.isArray(state.triedMisses) ? state.triedMisses : [];
  el('sHistoryWrap').classList.toggle('hidden', phase === 'STEAL_ROUND_END' || (!hasRev && misses.length === 0));
  el('sHistorySummary').textContent = `📋 Odhaleno: ${hasRev ? revealedAnswers.length : 0} • Mimo: ${misses.length}`;
  el('sRevealedWrap').classList.toggle('hidden', !hasRev);
  if (hasRev) {
    el('sRevealedChips').innerHTML = revealedAnswers
      .map((r) => `<span class="rev-chip">${r.rank}. ${escapeHtml(r.text)} (${r.points})</span>`)
      .join('');
  }
  el('sMissesWrap').classList.toggle('hidden', misses.length === 0);
  if (misses.length > 0) {
    el('sMissesChips').innerHTML = misses
      .map((m) => `<span class="miss-chip">${escapeHtml(m)}</span>`)
      .join('');
  }

  el('skipActionsS')?.classList.toggle('hidden', !canProposeSkip || phase === 'STEAL_ROUND_END');
}

function renderBanterPhone(state) {
  const card = el('banterCard');
  if (!card) return;
  const optsEl = el('banterPhoneOptions');
  const b = state.banter;
  if (!b || b.status === 'skipped') {
    if (optsEl) {
      optsEl.innerHTML = '';
      delete optsEl.dataset.banterId;
    }
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');
  const isTarget = b.targetPlayerId === state.player.id;
  const titleEl = el('banterPhoneTitle');
  const promptEl = el('banterPhonePrompt');
  const reactEl = el('banterPhoneReaction');

  if (b.status === 'asking') {
    reactEl.classList.add('hidden');
    if (isTarget) {
      titleEl.textContent = '🎤 TVOJE CHVÍLE! TOMI PACI SE PTÁ:';
      promptEl.textContent = b.prompt;
      optsEl.classList.remove('hidden');
      if (optsEl.dataset.banterId !== b.id) {
        optsEl.dataset.banterId = b.id;
        optsEl.innerHTML = (b.options || [])
          .map(
            (opt) => `<button type="button" class="btn banter-opt-btn" data-banter-key="${escapeHtml(opt.key)}">
              <span class="banter-key">${escapeHtml(opt.key)}</span>
              <span class="banter-label">${escapeHtml(opt.label)}</span>
            </button>`
          )
          .join('');
      }
    } else {
      titleEl.textContent = `🎤 TOMI PACI ZPOVÍDÁ: ${b.targetPlayerName.toUpperCase()}`;
      promptEl.textContent = b.prompt;
      optsEl.classList.add('hidden');
      optsEl.innerHTML = '';
      delete optsEl.dataset.banterId;
    }
  } else if (b.status === 'answered') {
    titleEl.textContent = `🎤 ${b.targetPlayerName} → ${b.chosenKey}: ${b.chosenLabel}`;
    promptEl.textContent = b.prompt;
    optsEl.classList.add('hidden');
    optsEl.innerHTML = '';
    delete optsEl.dataset.banterId;
    if (b.reaction?.text) {
      reactEl.classList.remove('hidden');
      reactEl.textContent = b.reaction.text;
    } else {
      reactEl.classList.add('hidden');
    }
  }
}

el('banterPhoneOptions')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-banter-key]');
  if (!btn || btn.disabled) return;
  vibrate(25);
  e.currentTarget.querySelectorAll('[data-banter-key]').forEach((b) => {
    b.disabled = true;
  });
  socket.emit('player:answerBanter', { key: btn.dataset.banterKey });
});

function updatePhoneAudioBtn() {
  const btn = el('phoneAudioBtn');
  if (!btn) return;
  btn.textContent = phoneAudioEnabled ? '🔊' : '🔇';
  btn.classList.toggle('btn-gold', phoneAudioEnabled);
  btn.setAttribute('aria-pressed', String(phoneAudioEnabled));
}

function speakQuipOnPhone(quip) {
  if (!phoneAudioEnabled || !quip || !quip.text) return;
  const parts =
    Array.isArray(quip.speechParts) && quip.speechParts.length > 0
      ? quip.speechParts
      : [quip.text];
  tts.enabled = true;
  tts.speakSequence(parts, { isMuted: false });
}

function syncPhoneAudio(state) {
  const { phase, round, question, quip, spotlightSync } = state;
  sound.muted = !phoneAudioEnabled;
  tts.enabled = phoneAudioEnabled;

  if (!phoneAudioEnabled) {
    lastAudioPhase = phase;
    return;
  }

  if (phase !== lastAudioPhase) {
    if (banterReactionAudioTimer) {
      clearTimeout(banterReactionAudioTimer);
      banterReactionAudioTimer = null;
    }
    tts.stop();
    if (phase === 'LOBBY') {
      lastSpokenQuestionKey = null;
      lastSoundedStepKey = null;
      lastSpokenPopupKey = null;
      lastSpokenStandingsKey = null;
      lastSpokenBanterAskKey = null;
      lastSpokenBanterReactionKey = null;
      lastSpokenGameOverKey = null;
    } else if (lastAudioPhase === 'EVALUATION' && phase !== 'EVALUATION') {
      lastSoundedStepKey = null;
      lastSpokenPopupKey = null;
    }
    lastAudioPhase = phase;
  }

  if (phase === 'ANSWERING' && round.subRound === 1 && question) {
    const qKey = `${round.current}-${question.id}`;
    if (qKey !== lastSpokenQuestionKey) {
      lastSpokenQuestionKey = qKey;
      const includeQuip = quip?.speakIntro !== false;
      const quipParts =
        includeQuip && Array.isArray(quip?.speechParts) && quip.speechParts.length > 0
          ? quip.speechParts
          : includeQuip
            ? [quip?.text].filter(Boolean)
            : [];
      const parts = [question.text, ...quipParts].filter(Boolean);
      tts.speakSequence(parts, { isMuted: false });
    }
  } else if (phase === 'EVALUATION') {
    const evalKey = `${round.current}-${round.subRound}`;
    if (spotlightSync && spotlightSync.key === evalKey && !spotlightSync.done && spotlightSync.currentStep) {
      const stepKey = `${evalKey}-${spotlightSync.stepIndex}`;
      if (stepKey !== lastSoundedStepKey) {
        lastSoundedStepKey = stepKey;
        const step = spotlightSync.currentStep;
        if (step.kind === 'misses') sound.playMiss();
        else if (step.collision) sound.playCollision();
        else if (Array.isArray(step.items) && step.items.some((i) => i.streakBonus > 0)) sound.playStreak();
        else sound.playFlip();
      }
      if (spotlightSync.popupQuip && spotlightSync.popupQuip.text) {
        const popKey = `${stepKey}-${spotlightSync.popupQuip.text}`;
        if (popKey !== lastSpokenPopupKey) {
          lastSpokenPopupKey = popKey;
          speakQuipOnPhone(spotlightSync.popupQuip);
        }
      }
    }
  } else if (phase === 'STANDINGS') {
    if (state.banter && state.banter.status !== 'skipped') {
      if (state.banter.status === 'asking' && state.banter.id !== lastSpokenBanterAskKey) {
        lastSpokenBanterAskKey = state.banter.id;
        const parts = Array.isArray(state.banter.questionSpeechParts)
          ? state.banter.questionSpeechParts
          : [state.banter.prompt];
        tts.speakSequence(parts, { isMuted: false });
      } else if (
        state.banter.status === 'answered' &&
        state.banter.reaction?.text &&
        state.banter.id !== lastSpokenBanterReactionKey
      ) {
        const reactKey = state.banter.id;
        const reaction = state.banter.reaction;
        lastSpokenBanterReactionKey = reactKey;
        const parts =
          Array.isArray(reaction.speechParts) && reaction.speechParts.length > 0
            ? reaction.speechParts
            : [reaction.text];
        tts.prefetch(parts);
        if (banterReactionAudioTimer) clearTimeout(banterReactionAudioTimer);
        banterReactionAudioTimer = setTimeout(() => {
          banterReactionAudioTimer = null;
          if (
            phoneAudioEnabled &&
            currentState?.phase === 'STANDINGS' &&
            currentState?.banter?.id === reactKey &&
            currentState?.banter?.status === 'answered'
          ) {
            speakQuipOnPhone(reaction);
          }
        }, 3000);
      }
    } else {
      const stKey = `${round.current}`;
      if (stKey !== lastSpokenStandingsKey && quip?.text) {
        lastSpokenStandingsKey = stKey;
        speakQuipOnPhone(quip);
      }
    }
  } else if (phase === 'FACEOFF_BUZZ' && question) {
    const qKey = `${round.current}-${question.id}`;
    if (qKey !== lastSpokenQuestionKey) {
      lastSpokenQuestionKey = qKey;
      tts.speakSequence([question.text], { isMuted: false });
    }
  } else if (phase === 'GAME_OVER') {
    const goKey = `${round.total}-${state.summary?.score || 0}`;
    if (goKey !== lastSpokenGameOverKey) {
      lastSpokenGameOverKey = goKey;
      sound.playFanfare();
      if (quip?.text) speakQuipOnPhone(quip);
    }
  }
}

el('phoneAudioBtn')?.addEventListener('click', () => {
  phoneAudioEnabled = !phoneAudioEnabled;
  localStorage.setItem(PHONE_AUDIO_KEY, phoneAudioEnabled ? '1' : '0');
  sound.muted = !phoneAudioEnabled;
  tts.enabled = phoneAudioEnabled;
  updatePhoneAudioBtn();
  vibrate(15);
  if (phoneAudioEnabled) {
    sound.ensureContext();
    sound.playJoin();
    const ctx = tts.getAudioContext();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (!tts.piperAvailable) tts.checkPiperStatus();
  } else {
    if (banterReactionAudioTimer) {
      clearTimeout(banterReactionAudioTimer);
      banterReactionAudioTimer = null;
    }
    tts.stop();
  }
});

// Resume mobile AudioContext on first user gesture if phone audio was previously enabled
window.addEventListener(
  'pointerdown',
  () => {
    if (!phoneAudioEnabled) return;
    sound.ensureContext();
    const ctx = tts.getAudioContext();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  },
  { once: true, passive: true }
);

updatePhoneAudioBtn();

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
      // fall through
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

el('pCopyResultsBtn')?.addEventListener('click', async () => {
  const lb = currentState?.leaderboard || [];
  if (lb.length === 0) return;
  const ok = await copyTextSafe(formatLeaderboardText(lb));
  const btn = el('pCopyResultsBtn');
  if (!btn) return;
  btn.textContent = ok ? '✓ Zkopírováno!' : '✕ Nepodařilo se';
  setTimeout(() => {
    btn.textContent = '📋 Kopírovat výsledky';
  }, 2000);
});

socket.on('disconnect', () => {
  el('pDisconnectBanner')?.classList.remove('hidden');
});

socket.on('connect', () => {
  el('pDisconnectBanner')?.classList.add('hidden');
  const token = getSavedToken();
  const name = getSavedName();
  if (token) {
    attemptJoin(name, token);
  }
});

socket.on('player:state', (state) => {
  el('pDisconnectBanner')?.classList.add('hidden');
  render(state);
  syncPhoneAudio(state);
});

socket.on('player:spotlightSync', ({ spotlightSync, hostConnected } = {}) => {
  if (!currentState) return;
  currentState.spotlightSync = spotlightSync || null;
  if (typeof hostConnected === 'boolean') currentState.hostConnected = hostConnected;
  render(currentState);
  syncPhoneAudio(currentState);
});

socket.on('player:kicked', () => {
  localStorage.removeItem(TOKEN_KEY);
  currentState = null;
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (suggestTimer) {
    clearTimeout(suggestTimer);
    suggestTimer = null;
  }
  if (stealSuggestTimer) {
    clearTimeout(stealSuggestTimer);
    stealSuggestTimer = null;
  }
  clearBuzzGreenTimer();
  lastBuzzGreenRoundKey = null;
  currentDupWarning = null;
  lastPhase = null;
  lastAudioPhase = null;
  lastSpokenQuestionKey = null;
  lastSoundedStepKey = null;
  lastSpokenPopupKey = null;
  lastSpokenStandingsKey = null;
  lastSpokenBanterAskKey = null;
  lastSpokenBanterReactionKey = null;
  lastSpokenGameOverKey = null;
  lastSubmittedQuestionKey = null;
  lastWarnedQuestionKey = null;
  lastVibratedEvalKey = null;
  lastSkipVoteActive = false;
  lastPowerUpVoteKeys = new Set();
  lastKingPhase = null;
  lastPhoneTickKey = null;
  stopConfetti();
  if (banterReactionAudioTimer) {
    clearTimeout(banterReactionAudioTimer);
    banterReactionAudioTimer = null;
  }
  tts.stop();
  el('cantSeeTvBtn')?.classList.add('hidden');
  el('phoneAudioBtn')?.classList.add('hidden');
  el('playerScorePill').classList.add('hidden');
  el('playerStreakPill').classList.add('hidden');
  el('skipVoteCard').classList.add('hidden');
  el('questionRatingCard')?.classList.add('hidden');
  el('continueVoteWrap')?.classList.add('hidden');
  el('cantSeeTvPanel')?.classList.add('hidden');
  el('kingDock')?.classList.add('hidden');
  el('teamPowerUpVoteWrap')?.classList.add('hidden');
  el('pPauseBanner')?.classList.add('hidden');
  el('joinError').textContent = 'Host tě odebral ze hry.';
  showOnly('joinView');
});
