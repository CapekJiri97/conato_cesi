'use strict';

/**
 * Exports all static Comeback / Tomi Paci phrases from data/comeback_quips.json
 * into tts/colab/comeback_phrases.json using the EXACT same phraseHash() as server/tts.js.
 *
 * Does NOT touch tts/colab/phrases.json (safe while a Colab run is in progress!).
 *
 * Usage:
 *   node tts/export_comeback_phrases.js
 */

const fs = require('fs');
const path = require('path');
const { cleanForSpeech, phraseHash } = require('../server/tts');

const SRC = path.join(__dirname, '..', 'data', 'comeback_quips.json');
const EXISTING_PHRASES = path.join(__dirname, 'colab', 'phrases.json');
const OUT = path.join(__dirname, 'colab', 'comeback_phrases.json');

const pack = JSON.parse(fs.readFileSync(SRC, 'utf8'));

// Skip phrases already exported in tts/colab/phrases.json so Colab doesn't redo them!
const existingIds = new Set();
if (fs.existsSync(EXISTING_PHRASES)) {
  try {
    const prev = JSON.parse(fs.readFileSync(EXISTING_PHRASES, 'utf8'));
    for (const p of prev) {
      if (p && p.id) existingIds.add(p.id);
    }
  } catch {
    // ignore malformed existing list
  }
}

const seen = new Set();
const out = [];

function addPhrase(text, category, priority) {
  const cleaned = cleanForSpeech(text);
  if (!cleaned || cleaned.length < 3) return;
  if (cleaned.includes('{') || cleaned.includes('}')) return; // dynamic lead-ins go to Piper Jirka!
  const id = phraseHash(cleaned);
  if (seen.has(id) || existingIds.has(id)) return;
  seen.add(id);
  out.push({
    id,
    category,
    priority,
    text: cleaned,
    file: `${id}.mp3`,
  });
}

// 1) Core Comeback generic lines (highest priority!)
for (const [cat, lines] of Object.entries(pack.generic || {})) {
  if (!Array.isArray(lines)) continue;
  for (const line of lines) addPhrase(line, `cb_generic_${cat}`, 'core');
}

// 1b) Modular 2-part openers & closers (combinable at runtime into 256+ combos!)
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

// 2) Hybrid moderator STATIC punchlines (lead-in with {player}/{misses} is read by Piper Jirka!)
for (const [cat, entries] of Object.entries(pack.moderator || {})) {
  if (!Array.isArray(entries)) continue;
  for (const entry of entries) {
    if (entry && typeof entry === 'object' && entry.punchline) {
      addPhrase(entry.punchline, `cb_mod_${cat}`, 'core');
    } else if (typeof entry === 'string') {
      addPhrase(entry, `cb_mod_${cat}`, 'core');
    }
  }
}

// 3) Answer-specific Comeback quips
for (const [key, line] of Object.entries(pack.answerQuips || {})) {
  addPhrase(line, `cb_ans_${key}`, 'answer');
}

// 4) Theme-based off-board Comeback roasts
for (const theme of pack.offBoardThemeQuips || []) {
  for (const line of theme.quips || []) {
    addPhrase(line, `cb_theme_${theme.theme}`, 'offboard_theme');
  }
}

// 5) Question-specific off-board Comeback roasts (900 entries across Q1-300)
for (const [qId, entries] of Object.entries(pack.questionOffBoard || {})) {
  for (const e of entries || []) {
    addPhrase(e.quip, `cb_offboard_q${qId}`, 'offboard_question');
  }
}

// 6) Interactive A/B/C/D moderator banter (50 prompts + 60 reusable reaction punchlines)
const BANTER_SRC = path.join(__dirname, '..', 'data', 'moderator_banter.json');
if (fs.existsSync(BANTER_SRC)) {
  try {
    const banter = JSON.parse(fs.readFileSync(BANTER_SRC, 'utf8'));
    for (const q of banter.questions || []) {
      addPhrase(q.prompt, `cb_banter_q_${q.id}`, 'banter');
    }
    for (const [rId, entries] of Object.entries(banter.reactions || {})) {
      for (const e of entries || []) {
        if (e && e.punchline) addPhrase(e.punchline, `cb_banter_r_${rId}`, 'banter');
      }
    }
  } catch {
    // ignore malformed banter file
  }
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');

const counts = {};
for (const item of out) {
  counts[item.priority] = (counts[item.priority] || 0) + 1;
}
console.log(`Exported ${out.length} unique new Comeback phrases to ${OUT}`);
console.log('By priority:', counts);
console.log(`Skipped ${existingIds.size} IDs already in phrases.json`);
