'use strict';

/**
 * Exports EVERY static phrase (questions + Comeback generic/Krádež/alternatives +
 * modular 2-part openers/closers + moderator punchlines + banter) that does NOT
 * already have a pre-generated .mp3 or .wav in tts/cache/.
 *
 * Output: tts/colab/final_colab_batch.json
 * Schema matches co_na_to_cesi_xtts_colab.ipynb directly: [{ id, category, priority, text, file }]
 *
 * Usage:
 *   node tts/export_missing_colab.js
 */

const fs = require('fs');
const path = require('path');
const { cleanForSpeech, phraseHash } = require('../server/tts');

const ROOT = path.join(__dirname, '..');
const CACHE_DIR = path.join(__dirname, 'cache');
const OUT = path.join(__dirname, 'colab', 'final_colab_batch.json');

const QUESTIONS_SRC = path.join(ROOT, 'data', 'questions.json');
const COMEBACK_SRC = path.join(ROOT, 'data', 'comeback_quips.json');
const BANTER_SRC = path.join(ROOT, 'data', 'moderator_banter.json');

const cachedIds = new Set();
if (fs.existsSync(CACHE_DIR)) {
  for (const f of fs.readdirSync(CACHE_DIR)) {
    const m = f.match(/^([a-f0-9]{16})\.(mp3|wav)$/i);
    if (m) cachedIds.add(m[1].toLowerCase());
  }
}

const seen = new Set();
const out = [];

function addPhrase(text, category, priority) {
  const cleaned = cleanForSpeech(text);
  if (!cleaned || cleaned.length < 3) return;
  if (cleaned.includes('{') || cleaned.includes('}')) return;
  const id = phraseHash(cleaned);
  if (seen.has(id) || cachedIds.has(id)) return;
  seen.add(id);
  out.push({
    id,
    category,
    priority,
    text: cleaned,
    file: `${id}.mp3`,
  });
}

// 1) Missing question texts (including newly added Q601-625 and any uncached Q501-600)
const questions = JSON.parse(fs.readFileSync(QUESTIONS_SRC, 'utf8'));
for (const q of questions) {
  if (q && typeof q.question === 'string') {
    addPhrase(q.question, `question_q${q.id}`, q.id > 600 ? 'questions_new_25' : 'questions_missing');
  }
}

// 2) Comeback pack (generic incl. Krádež & fresh alternatives, modular openers/closers, moderator, answers, off-board)
const pack = JSON.parse(fs.readFileSync(COMEBACK_SRC, 'utf8'));
for (const [cat, lines] of Object.entries(pack.generic || {})) {
  if (!Array.isArray(lines)) continue;
  const prio = cat.startsWith('steal') ? 'steal' : 'core_new';
  for (const line of lines) addPhrase(line, `cb_generic_${cat}`, prio);
}

if (pack.modular) {
  for (const [cat, lines] of Object.entries(pack.modular.openers || {})) {
    if (!Array.isArray(lines)) continue;
    for (const line of lines) addPhrase(line, `cb_mod_opener_${cat}`, 'modular');
  }
  for (const [cat, lines] of Object.entries(pack.modular.closers || {})) {
    if (!Array.isArray(lines)) continue;
    for (const line of lines) addPhrase(line, `cb_mod_closer_${cat}`, 'modular');
  }
}

for (const [cat, entries] of Object.entries(pack.moderator || {})) {
  if (!Array.isArray(entries)) continue;
  for (const entry of entries) {
    if (entry && typeof entry === 'object' && entry.punchline) {
      addPhrase(entry.punchline, `cb_mod_${cat}`, 'core_new');
    } else if (typeof entry === 'string') {
      addPhrase(entry, `cb_mod_${cat}`, 'core_new');
    }
  }
}

for (const [key, line] of Object.entries(pack.answerQuips || {})) {
  addPhrase(line, `cb_ans_${key}`, 'answer');
}
for (const theme of pack.offBoardThemeQuips || []) {
  for (const line of theme.quips || []) {
    addPhrase(line, `cb_theme_${theme.theme}`, 'offboard_theme');
  }
}
for (const [qId, entries] of Object.entries(pack.questionOffBoard || {})) {
  for (const e of entries || []) {
    addPhrase(e.quip, `cb_offboard_q${qId}`, 'offboard_question');
  }
}

// 3) Banter prompts & punchlines
if (fs.existsSync(BANTER_SRC)) {
  const banter = JSON.parse(fs.readFileSync(BANTER_SRC, 'utf8'));
  for (const q of banter.questions || []) {
    addPhrase(q.prompt, `cb_banter_q_${q.id}`, 'banter');
  }
  for (const [rId, entries] of Object.entries(banter.reactions || {})) {
    for (const e of entries || []) {
      if (e && e.punchline) addPhrase(e.punchline, `cb_banter_r_${rId}`, 'banter');
    }
  }
}

// Sort so highest-impact items (steal, modular, core_new, questions_new_25) appear first
const order = {
  steal: 1,
  modular: 2,
  core_new: 3,
  questions_new_25: 4,
  questions_missing: 5,
  answer: 6,
  offboard_theme: 7,
  offboard_question: 8,
  banter: 9,
};
out.sort((a, b) => (order[a.priority] || 99) - (order[b.priority] || 99));

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');

const counts = {};
for (const item of out) counts[item.priority] = (counts[item.priority] || 0) + 1;
console.log(`Exported ${out.length} missing phrases -> ${OUT}`);
console.log(`Skipped ${cachedIds.size} phrases already present in tts/cache/`);
console.log('By priority:', counts);
