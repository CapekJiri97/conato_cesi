'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeText } = require('../server/matcher');
const { isQuipSpoilerFree } = require('../server/matonoha');

const ROOT = path.join(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');
const QUESTIONS_PATH = path.join(ROOT, 'data', 'questions.json');
const MODEL = process.env.GEMINI_HINT_MODEL || 'gemini-3.5-flash-lite';
const BATCH_SIZE = 25;
const CONCURRENCY = 4;
const MAX_HINT_LEN = 75;

function loadDotEnv(envPath = ENV_PATH) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && !Object.prototype.hasOwnProperty.call(process.env, key)) {
      process.env[key] = val;
    }
  }
}

function getForbiddenTokens(question) {
  const qNorm = normalizeText(question.question || '');
  const qTokens = new Set(qNorm.split(/\s+/).filter(Boolean));
  const forbidden = new Set();

  for (const ans of question.answers || []) {
    const normAns = normalizeText(ans.text || '');
    for (const tok of normAns.split(/\s+/)) {
      if (tok.length >= 4 && !qTokens.has(tok)) {
        forbidden.add(tok);
      }
    }
  }
  return Array.from(forbidden);
}

function validateHint(hint, question) {
  if (typeof hint !== 'string') return { ok: false, reason: 'not a string' };
  const clean = hint.replace(/\s+/g, ' ').trim();
  if (!clean) return { ok: false, reason: 'empty' };
  if (clean.length > MAX_HINT_LEN) return { ok: false, reason: `too long (${clean.length})` };

  if (!isQuipSpoilerFree(clean, question)) {
    return { ok: false, reason: 'failed isQuipSpoilerFree' };
  }

  const normHint = normalizeText(clean);
  const hintTokens = normHint.split(/\s+/).filter(Boolean);
  const forbidden = getForbiddenTokens(question);
  const leaked = [];

  for (const fTok of forbidden) {
    const stem = fTok.length >= 6 ? fTok.slice(0, 5) : fTok;
    for (const hTok of hintTokens) {
      if (hTok === fTok || (stem.length >= 4 && hTok.length >= 4 && hTok.startsWith(stem))) {
        leaked.push(fTok);
        break;
      }
    }
  }

  // Also reject full multi-word or distinctive alias substring matches
  for (const ans of question.answers || []) {
    for (const alias of ans.aliases || []) {
      const na = normalizeText(alias);
      if (na.length >= 5 && normHint.includes(na) && !normalizeText(question.question).includes(na)) {
        leaked.push(na);
      }
    }
  }

  if (leaked.length > 0) {
    return { ok: false, reason: `leaked: ${Array.from(new Set(leaked)).slice(0, 5).join(', ')}` };
  }

  return { ok: true, hint: clean };
}

function buildSafeFallbackHint(question) {
  const answers = question.answers || [];
  const avgWords =
    answers.length > 0
      ? answers.reduce((s, a) => s + String(a.text || '').split('/')[0].trim().split(/\s+/).length, 0) /
        answers.length
      : 1;
  const hasBrandCap = answers.some((a) => {
    const first = String(a.text || '').split('/')[0].trim();
    return /^[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]/.test(first) && /\s/.test(first) === false;
  });
  if (avgWords >= 2.2) return 'Krátký popis činnosti nebo situace';
  if (hasBrandCap) return 'Krátká konkrétní odpověď nebo pojem';
  return 'Obecná kategorie nebo pojem';
}

const SYSTEM_INSTRUCTION = `Jsi redaktor české párty hry „Co na to Češi“.
Pro každou otázku a její seznam odpovědí na tabuli napiš JEDNU ultrakrátkou českou nápovědu formátu a úrovně detailu odpovědi (3–9 slov, max 65 znaků).

ÚČEL: Hráč musí předem vědět, jestli má psát:
- obecnou kategorii / typ (např. „Obecný typ místa (ne konkrétní název)“, „Obecná kategorie výdajů“),
- nebo konkrétní věc / druh (např. „Konkrétní surovina nebo přísada“, „Konkrétní druh zvířete“, „Konkrétní název lihoviny / drinku“),
- nebo značku / vlastní jméno (např. „Konkrétní značka nebo název obchodu“, „Konkrétní pohádková postava“),
- nebo činnost / chování / situaci (např. „Krátká každodenní činnost“, „Konkrétní nešvar nebo chování“).

KRITICKÉ PRAVIDLO — NULOVÝ SPOILER:
- NIKDY nesmíš použít žádné slovo, synonymum, překlad ani slovní kořen (4+ znaky) z odpovědí na tabuli ani z jejich aliasů!
- Nepřidávej příklady odpovědí!
- Neopakuj otázku. Piš jen čistý popis typu/formátu odpovědi bez uvozovek a bez tečky na konci.
- Vrať přesně JSON objekt {"hints": [{"id": <id>, "hint": "<text>"}]}.`;

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    hints: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          hint: { type: 'string' },
        },
        required: ['id', 'hint'],
      },
    },
  },
  required: ['hints'],
};

async function callGeminiBatch(ai, batch, extraNotesById = new Map()) {
  const lines = batch.map((q) => {
    const ansList = (q.answers || []).map((a) => a.text).join(' | ');
    const note = extraNotesById.get(q.id);
    return `ID ${q.id}: ${q.question}\n  Tabule: ${ansList}${note ? `\n  POZOR (nesmíš použít): ${note}` : ''}`;
  });

  const prompt = `Vygeneruj pole "hints" pro těchto ${batch.length} otázek:\n\n${lines.join('\n\n')}`;
  const response = await ai.interactions.create({
    model: MODEL,
    store: false,
    system_instruction: SYSTEM_INSTRUCTION,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: RESPONSE_SCHEMA,
    },
    generation_config: {
      thinking_level: 'minimal',
      max_output_tokens: 2048,
    },
  });

  const text = response?.output_text || '';
  if (!text) throw new Error('Empty Gemini output_text');
  const parsed = JSON.parse(text);
  const out = new Map();
  for (const item of parsed.hints || []) {
    if (item && Number.isInteger(item.id) && typeof item.hint === 'string') {
      out.set(item.id, item.hint.replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim());
    }
  }
  return out;
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function chunk(arr, size) {
  const res = [];
  for (let i = 0; i < arr.length; i += size) res.push(arr.slice(i, i + size));
  return res;
}

async function main() {
  loadDotEnv();
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY in .env');
  }

  const mod = await import('@google/genai');
  const ai = new mod.GoogleGenAI({ apiKey });
  const questions = JSON.parse(fs.readFileSync(QUESTIONS_PATH, 'utf8'));
  const byId = new Map(questions.map((q) => [q.id, q]));

  console.log(`Generating spoiler-free answerHint for ${questions.length} questions using ${MODEL}...`);

  const accepted = new Map();
  const retryNotes = new Map();

  // Pass 1
  const batches1 = chunk(questions, BATCH_SIZE);
  let done1 = 0;
  await runPool(batches1, CONCURRENCY, async (batch) => {
    try {
      const got = await callGeminiBatch(ai, batch);
      for (const q of batch) {
        const candidate = got.get(q.id);
        const check = validateHint(candidate, q);
        if (check.ok) {
          accepted.set(q.id, check.hint);
        } else {
          retryNotes.set(q.id, check.reason);
        }
      }
    } catch (err) {
      console.error(`Pass 1 batch error:`, err.message);
      for (const q of batch) {
        retryNotes.set(q.id, 'batch error');
      }
    }
    done1 += 1;
    console.log(`Pass 1: ${done1}/${batches1.length} batches done (accepted ${accepted.size}/${questions.length})`);
  });

  // Pass 2 (strict retry for any failed/missing/spoiler hints)
  const failed1 = questions.filter((q) => !accepted.has(q.id));
  if (failed1.length > 0) {
    console.log(`Pass 2: retrying ${failed1.length} questions with strict forbidden-word notes...`);
    const batches2 = chunk(failed1, Math.min(15, BATCH_SIZE));
    await runPool(batches2, Math.min(3, CONCURRENCY), async (batch) => {
      try {
        const got = await callGeminiBatch(ai, batch, retryNotes);
        for (const q of batch) {
          const candidate = got.get(q.id);
          const check = validateHint(candidate, q);
          if (check.ok) {
            accepted.set(q.id, check.hint);
          } else {
            console.warn(`Still failed after Pass 2 (Q${q.id}): "${candidate}" (${check.reason})`);
          }
        }
      } catch (err) {
        console.error(`Pass 2 batch error:`, err.message);
      }
    });
  }

  let fallbacks = 0;
  for (const q of questions) {
    if (accepted.has(q.id)) {
      q.answerHint = accepted.get(q.id);
    } else {
      q.answerHint = buildSafeFallbackHint(q);
      fallbacks += 1;
    }
  }

  // Final verification across all 575 questions
  let invalidAfterAll = 0;
  for (const q of questions) {
    const check = validateHint(q.answerHint, q);
    if (!check.ok) {
      invalidAfterAll += 1;
      console.error(`FINAL VALIDATION FAIL Q${q.id}: "${q.answerHint}" (${check.reason})`);
      q.answerHint = 'Krátká konkrétní odpověď';
    }
  }

  fs.writeFileSync(QUESTIONS_PATH, JSON.stringify(questions, null, 2) + '\n', 'utf8');
  console.log(
    `Done! Saved ${questions.length} questions with answerHint. Generated=${questions.length - fallbacks}, Fallbacks=${fallbacks}, ForcedSafe=${invalidAfterAll}`
  );

  const sampleIds = [1, 17, 49, 106, 157, 168, 242, 313, 364, 375, 406, 462, 494, 536, 576];
  console.log('\n--- SAMPLE HINTS ---');
  for (const id of sampleIds) {
    const q = byId.get(id);
    if (q) {
      console.log(`Q${id}: ${q.question}`);
      console.log(`   -> ${q.answerHint}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
