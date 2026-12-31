'use strict';

/**
 * Adds a clean `sourceDate` string to every question in data/questions.json
 * based on its `primarySource` field. Preserves any year already embedded
 * in primarySource (e.g. "2024–2025").
 *
 * Usage: node scripts/addSourceDates.js
 */

const fs = require('fs');
const path = require('path');

const QUESTIONS_PATH = path.join(__dirname, '..', 'data', 'questions.json');
const questions = JSON.parse(fs.readFileSync(QUESTIONS_PATH, 'utf8'));

function inferSourceDate(primarySource) {
  const s = String(primarySource || '').trim();
  if (!s) return '2025–2026';

  // Preserve explicit year or year range already in the source string
  const explicit = s.match(/\b(20\d{2}\s*[–-]\s*20\d{2}|20\d{2})\b/);
  if (explicit) return explicit[1].replace('-', '–');

  // TV / classic board game polls
  if (/30 otazek|co na to češi|5 proti 5|familienduell/i.test(s)) {
    return '2016–2024';
  }
  // Reddit communities
  if (/reddit|r\/czech|r\/slovakia|r\/askeurope|r\/fragreddit/i.test(s)) {
    return '2022–2025';
  }
  // Real Czech surveys / official statistics
  if (/vyplňto|ipsos|stem|cvvm|čsú|edenred|kupi|heureka|besip|slevomat|czechtourism|sazka|dpp|apek|sda|kudy z nudy|foodora|wolt|sauto|policie|gastro ankety|ifpi|gfk|eurobarometr|agrární|čba|air bank|home credit|idc/i.test(s)) {
    return '2023–2025';
  }
  // Czech magazines / discussion portals
  if (/emimino|modrý koník|proženy|žena-in|apetit|toprecepty|seznam médium|idnes|dotyk|lifee|blesk|ireceptář|kutil|dřevostavitel|extra\.cz|aha!|bazoš|diskuze|čsfd/i.test(s)) {
    return '2023–2025';
  }
  // AI editorial
  if (/ai redakce/i.test(s)) {
    return '2025–2026';
  }
  return '2024–2026';
}

const dist = {};
for (const q of questions) {
  const d = inferSourceDate(q.primarySource || q.source);
  q.sourceDate = d;
  dist[d] = (dist[d] || 0) + 1;
}

fs.writeFileSync(QUESTIONS_PATH, JSON.stringify(questions, null, 2) + '\n', 'utf8');
console.log(`Updated ${questions.length} questions with sourceDate.`);
console.log('Distribution:', dist);
