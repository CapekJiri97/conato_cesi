'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { cleanForSpeech, phraseHash } = require(path.join(ROOT, 'server', 'tts.js'));
const matonoha = require(path.join(ROOT, 'server', 'matonoha.js'));
const questions = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'questions.json'), 'utf8'));

const OUT_DIR = path.join(__dirname, 'colab');
const OUT_FILE = path.join(OUT_DIR, 'phrases.json');

const entries = [];
const seenHashes = new Set();

function addPhrase(category, rawText, priority) {
  if (typeof rawText !== 'string') return;
  // Skip dynamic templates containing placeholders like {leader}, {winner}, {names}
  if (/\{[a-zA-Z0-9_]+\}/.test(rawText)) return;
  const text = cleanForSpeech(rawText);
  if (!text) return;
  const hash = phraseHash(text);
  if (seenHashes.has(hash)) return;
  seenHashes.add(hash);
  entries.push({
    id: hash,
    category,
    priority, // 'core' | 'question_quip' | 'question'
    text,
    file: `${hash}.mp3`,
  });
}

// Core reactions & popups first (highest replay value)
for (const line of matonoha.INTRO_QUIPS || []) {
  addPhrase('intro_quip', line, 'core');
}
for (const [group, list] of Object.entries(matonoha.EVENT_QUIPS || {})) {
  for (const line of list || []) {
    addPhrase(`event_${group}`, line, 'core');
  }
}
for (const [group, list] of Object.entries(matonoha.POPUP_FALLBACK_QUIPS || {})) {
  for (const line of list || []) {
    addPhrase(`popup_${group}`, line, 'core');
  }
}
for (const line of Object.values(matonoha.ANSWER_QUIPS || {})) {
  addPhrase('answer_quip', line, 'core');
}

// Question-specific quips
for (const [qid, line] of Object.entries(matonoha.QUESTION_QUIPS || {})) {
  addPhrase('question_quip', line, 'question_quip');
}

// Questions themselves (played via tts.speakSequence([question.text, quip.text]))
for (const q of questions) {
  addPhrase('question', q.question, 'question');
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(entries, null, 2) + '\n', 'utf8');

const counts = { total: entries.length, core: 0, question_quip: 0, question: 0 };
for (const e of entries) {
  counts[e.priority] = (counts[e.priority] || 0) + 1;
}

console.log(`Exported ${OUT_FILE}`);
console.log(
  `Counts: total=${counts.total} (core=${counts.core}, question_quip=${counts.question_quip}, question=${counts.question})`
);
