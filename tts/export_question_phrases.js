'use strict';

/**
 * Exports all 500 static question texts from data/questions.json
 * into tts/colab/questions_only_phrases.json using the EXACT same phraseHash() as server/tts.js.
 *
 * Completely standalone — does NOT touch phrases.json, comeback_phrases.json, or banter_phrases.json!
 *
 * Usage:
 *   node tts/export_question_phrases.js
 */

const fs = require('fs');
const path = require('path');
const { cleanForSpeech, phraseHash } = require('../server/tts');

const SRC = path.join(__dirname, '..', 'data', 'questions.json');
const OUT = path.join(__dirname, 'colab', 'questions_only_phrases.json');

const questions = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const seen = new Set();
const out = [];

for (const q of questions) {
  if (!q || typeof q.question !== 'string') continue;
  const cleaned = cleanForSpeech(q.question);
  if (!cleaned || cleaned.length < 3) continue;
  const id = phraseHash(cleaned);
  if (seen.has(id)) continue;
  seen.add(id);
  out.push({
    id,
    qid: q.id,
    category: q.id <= 300 ? 'question_classic' : 'question_new',
    priority: q.id <= 300 ? 'classic_300' : 'new_200',
    text: cleaned,
    file: `${id}.mp3`,
  });
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');

const classic = out.filter((p) => p.priority === 'classic_300').length;
const added = out.filter((p) => p.priority === 'new_200').length;
console.log(
  `Exported ${out.length} question texts (${classic} classic 1-300 + ${added} new 301-500) -> ${OUT}`
);
