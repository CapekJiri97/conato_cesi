'use strict';

/**
 * Exports all static interactive A/B/C/D banter phrases from data/moderator_banter.json
 * into tts/colab/banter_phrases.json using the EXACT same phraseHash() as server/tts.js.
 *
 * Completely standalone — does NOT touch tts/colab/phrases.json or tts/colab/comeback_phrases.json!
 *
 * Usage:
 *   node tts/export_banter_phrases.js
 */

const fs = require('fs');
const path = require('path');
const { cleanForSpeech, phraseHash } = require('../server/tts');

const SRC = path.join(__dirname, '..', 'data', 'moderator_banter.json');
const OUT = path.join(__dirname, 'colab', 'banter_phrases.json');

const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const seen = new Set();
const out = [];

function addPhrase(text, category, priority) {
  const cleaned = cleanForSpeech(text);
  if (!cleaned || cleaned.length < 3) return;
  if (cleaned.includes('{') || cleaned.includes('}')) return;
  const id = phraseHash(cleaned);
  if (seen.has(id)) return;
  seen.add(id);
  out.push({
    id,
    category,
    priority,
    text: cleaned,
    file: `${id}.mp3`,
  });
}

// 1) All static banter prompts (50 questions)
for (const q of data.questions || []) {
  if (q && typeof q.prompt === 'string') {
    addPhrase(q.prompt, 'banter_prompt', 'banter');
  }
}

// 2) All static banter reaction punchlines (30 keys x 2 = 60)
for (const [, list] of Object.entries(data.reactions || {})) {
  if (!Array.isArray(list)) continue;
  for (const item of list) {
    if (item && typeof item.punchline === 'string') {
      addPhrase(item.punchline, 'banter_reaction', 'banter');
    }
  }
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');

const prompts = out.filter((p) => p.category === 'banter_prompt').length;
const reactions = out.filter((p) => p.category === 'banter_reaction').length;
console.log(
  `Exported ${out.length} standalone banter phrases (${prompts} prompts + ${reactions} reaction punchlines) -> ${OUT}`
);
