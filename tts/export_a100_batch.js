'use strict';

/**
 * Exports ONLY the newly added Comeback / Tomi Paci / Alík.cz-style phrases
 * from data/comeback_quips.json (generic, modular openers/closers, moderator
 * punchlines) that are NOT already in:
 *   1) tts/cache/
 *   2) tts/colab/final_colab_batch.json
 *
 * Output: tts/colab/colab_batch_a100_500.json
 * Schema matches co_na_to_cesi_xtts_colab.ipynb directly:
 *   [{ id, category, priority, text, file }]
 *
 * Usage:
 *   node tts/export_a100_batch.js
 */

const fs = require('fs');
const path = require('path');
const { cleanForSpeech, phraseHash } = require('../server/tts');

const ROOT = path.join(__dirname, '..');
const CACHE_DIR = path.join(__dirname, 'cache');
const PREV_BATCH_PATH = path.join(__dirname, 'colab', 'final_colab_batch.json');
const OUT_PATH = path.join(__dirname, 'colab', 'colab_batch_a100_500.json');
const COMEBACK_SRC = path.join(ROOT, 'data', 'comeback_quips.json');

const excludedIds = new Set();

// 1) Exclude existing disk cache MP3/WAV files
let cacheCount = 0;
if (fs.existsSync(CACHE_DIR)) {
  for (const f of fs.readdirSync(CACHE_DIR)) {
    const m = f.match(/^([a-f0-9]{16})\.(mp3|wav)$/i);
    if (m) {
      excludedIds.add(m[1].toLowerCase());
      cacheCount += 1;
    }
  }
}

// 2) Exclude phrases already in final_colab_batch.json (do NOT duplicate user's active Colab run)
let prevBatchCount = 0;
if (fs.existsSync(PREV_BATCH_PATH)) {
  const prev = JSON.parse(fs.readFileSync(PREV_BATCH_PATH, 'utf8'));
  for (const item of prev) {
    if (item && item.id) {
      excludedIds.add(String(item.id).toLowerCase());
      prevBatchCount += 1;
    }
  }
}

const seen = new Set();
const out = [];

function addPhrase(text, category, priority) {
  const cleaned = cleanForSpeech(text);
  if (!cleaned || cleaned.length < 3) return;
  if (cleaned.includes('{') || cleaned.includes('}')) return;
  const id = phraseHash(cleaned);
  if (seen.has(id) || excludedIds.has(id)) return;
  seen.add(id);
  out.push({
    id,
    category,
    priority,
    text: cleaned,
    file: `${id}.mp3`,
  });
}

const pack = JSON.parse(fs.readFileSync(COMEBACK_SRC, 'utf8'));

// Generic categories (missGeneric, roundEnd, intro, correct*, collision, steal*, etc.)
for (const [cat, lines] of Object.entries(pack.generic || {})) {
  if (!Array.isArray(lines)) continue;
  const prio =
    cat === 'missGeneric'
      ? 'miss_jokes'
      : cat === 'roundEnd'
        ? 'standings'
        : cat === 'collision'
          ? 'collision'
          : 'generic_extra';
  for (const line of lines) addPhrase(line, `cb_generic_${cat}`, prio);
}

// Modular 2-part openers & closers
if (pack.modular) {
  for (const [cat, lines] of Object.entries(pack.modular.openers || {})) {
    if (!Array.isArray(lines)) continue;
    for (const line of lines) addPhrase(line, `cb_mod_opener_${cat}`, `modular_${cat}`);
  }
  for (const [cat, lines] of Object.entries(pack.modular.closers || {})) {
    if (!Array.isArray(lines)) continue;
    for (const line of lines) addPhrase(line, `cb_mod_closer_${cat}`, `modular_${cat}`);
  }
}

// Moderator hybrid static punchlines
for (const [cat, entries] of Object.entries(pack.moderator || {})) {
  if (!Array.isArray(entries)) continue;
  for (const entry of entries) {
    if (entry && typeof entry === 'object' && entry.punchline) {
      addPhrase(entry.punchline, `cb_mod_${cat}`, 'moderator_standings');
    } else if (typeof entry === 'string') {
      addPhrase(entry, `cb_mod_${cat}`, 'moderator_standings');
    }
  }
}

const order = {
  miss_jokes: 1,
  standings: 2,
  moderator_standings: 3,
  modular_miss: 4,
  modular_standings: 5,
  modular_intro: 6,
  modular_hit: 7,
  modular_steal: 8,
  modular_collision: 9,
  collision: 10,
  generic_extra: 11,
};
out.sort((a, b) => (order[a.priority] || 99) - (order[b.priority] || 99));

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + '\n', 'utf8');

const counts = {};
for (const item of out) counts[item.priority] = (counts[item.priority] || 0) + 1;

console.log(`Exported ${out.length} brand-new phrases -> ${OUT_PATH}`);
console.log(`Excluded ${cacheCount} cached files + ${prevBatchCount} items from final_colab_batch.json`);
console.log('By priority:', counts);
