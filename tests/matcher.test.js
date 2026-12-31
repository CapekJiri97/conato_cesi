'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  matchAnswer,
  matchAnswerDetailed,
  canonicalizeProposal,
  buildGlobalDictionary,
  suggestSpellings,
  normalizeText,
} = require('../server/matcher');

const questionsPath = path.join(__dirname, '..', 'data', 'questions.json');
const questions = JSON.parse(fs.readFileSync(questionsPath, 'utf8'));

test('dataset has 600 valid normalized questions (db=30, ai=570, sum === 100), tags, rich aliases, no collisions, all self-match', () => {
  assert.equal(questions.length, 600);

  const bannedExact = new Set(['nevim', 'zadny', 'zadna', 'zadne', 'nic', 'nicim', 'nemam tv', 'cokoliv']);
  const validTags = new Set(['rodina', 'jidlo', 'zivot', 'zabava', 'party']);
  let totalAliases = 0;
  let totalAnswers = 0;

  const { czechStem } = require('../server/matcher');
  for (const q of questions) {
    assert.ok(q.id >= 1 && q.id <= 625);
    assert.equal(q.source, q.id <= 30 ? 'db' : 'ai', `Q${q.id} wrong source ${q.source}`);
    assert.ok(
      typeof q.primarySource === 'string' && q.primarySource.trim().length >= 5 && q.primarySource.length <= 55,
      `Q${q.id} invalid primarySource: ${q.primarySource}`
    );
    assert.ok(typeof q.question === 'string' && q.question.length > 5);
    assert.ok(Array.isArray(q.tags) && q.tags.length >= 1, `Q${q.id} missing tags`);
    for (const tag of q.tags) {
      assert.ok(validTags.has(tag), `Q${q.id} invalid tag ${tag}`);
    }
    if (q.tags.includes('party')) {
      assert.equal(q.tags.includes('rodina'), false, `Q${q.id} party question must not have rodina`);
    } else {
      assert.equal(q.tags.includes('rodina'), true, `Q${q.id} safe question should have rodina`);
    }

    assert.ok(q.answers.length >= 4 && q.answers.length <= 8, `Q${q.id} count=${q.answers.length}`);

    const sum = q.answers.reduce((acc, a) => acc + a.points, 0);
    assert.equal(sum, 100, `Q${q.id} sum=${sum}, expected 100`);
    assert.ok(q.answers[0].points <= 60, `Q${q.id} top answer too OP: ${q.answers[0].points}`);

    const seenAliases = new Map();
    const seenStems = new Map();
    for (let i = 0; i < q.answers.length; i++) {
      const a = q.answers[i];
      totalAliases += (a.aliases || []).length;
      totalAnswers += 1;
      assert.ok((a.aliases || []).length >= 6, `Q${q.id} A${i} has too few aliases: ${(a.aliases || []).length}`);
      const thisStems = new Set();
      for (const term of [a.text, ...a.text.split('/'), ...(a.aliases || [])]) {
        const nt = normalizeText(term);
        if (!nt) continue;
        const sp = nt.split(' ').map(czechStem).join(' ');
        if (!thisStems.has(sp)) {
          thisStems.add(sp);
          assert.ok(
            !seenStems.has(sp),
            `Q${q.id} stemmed collision [${sp}] between A${seenStems.get(sp)} and A${i}`
          );
          seenStems.set(sp, i);
        }
      }
      assert.ok(a.points >= 5, `Q${q.id} A${i} points (${a.points}) must be >= 5`);
      if (i > 0) {
        assert.ok(
          a.points <= q.answers[i - 1].points,
          `Q${q.id} answers not descending at ${i}: ${a.points} > ${q.answers[i - 1].points}`
        );
      }
      const norm = normalizeText(a.text);
      assert.equal(bannedExact.has(norm), false, `Q${q.id} has banned answer ${a.text}`);
      const slashParts = String(a.text || '').split('/').map((s) => s.trim()).filter(Boolean);
      assert.ok(slashParts.length <= 2, `Q${q.id} A${i} has >2 slash options: ${a.text}`);

      const terms = new Set([a.text, ...a.text.split('/'), ...(a.aliases || [])].map(normalizeText).filter(Boolean));
      for (const t of terms) {
        assert.ok(
          !seenAliases.has(t) || seenAliases.get(t) === i,
          `Q${q.id} alias collision "${t}" between ${seenAliases.get(t)} and ${i}`
        );
        seenAliases.set(t, i);
      }

      const res = matchAnswer(a.text, q.answers);
      assert.ok(res, `Q${q.id} "${a.text}" should match`);
      assert.equal(res.answerIndex, i, `Q${q.id} "${a.text}" matched ${res.answerIndex} instead of ${i}`);
    }
  }

  assert.ok(totalAliases / totalAnswers >= 7.5, `avg aliases/answer too low: ${(totalAliases / totalAnswers).toFixed(1)}`);
  const byId = new Map(questions.map((q) => [q.id, q]));
  assert.ok(byId.get(1).primarySource.includes('30 otazek.txt'));
  assert.ok(byId.get(33).primarySource.includes('Edenred'));
  assert.ok(byId.get(201).primarySource.includes('eMimino'));
  assert.equal(byId.has(232), false, 'Removed niche Reddit question Q232 must stay deleted');
  assert.ok(byId.get(306).primarySource.includes('Familienduell'));
  assert.ok(byId.get(351).primarySource.includes('Vyplňto'));
  assert.ok(byId.get(401).primarySource.includes('r/czech'));
  assert.ok(byId.get(451).primarySource.includes('r/AskEurope'));
  assert.ok(byId.get(501).primarySource.includes('Vyplňto'));
  assert.ok(byId.get(600), 'Expected Q600 in new real survey batch');
});

test('matcher handles diacritics, stretched letters, typos, Czech declensions, i/y and multi-word typos', () => {
  const q1 = questions.find((q) => q.id === 1).answers;
  assert.equal(matchAnswer('brambork', q1)?.answerIndex, 0);
  assert.equal(matchAnswer('BRAMBORÁK!!!', q1)?.answerIndex, 0);

  const q2 = questions.find((q) => q.id === 2).answers;
  assert.equal(matchAnswer('pivoooo', q2)?.answerIndex, 0);
  assert.equal(matchAnswer('pvio', q2)?.answerIndex, 0);

  const q6 = questions.find((q) => q.id === 6).answers;
  assert.equal(matchAnswer('nožem', q6)?.answerIndex, 0);
  assert.equal(matchAnswer('vařečkou', q6)?.answerIndex, 1);

  const q7 = questions.find((q) => q.id === 7).answers;
  assert.equal(matchAnswer('3 oříšky pro Popelku', q7)?.answerIndex, 0);
  assert.equal(matchAnswer('Popelka', q7)?.answerIndex, 0);
  assert.equal(matchAnswer('pelysky', q7)?.answerIndex, 2); // i/y phonetic swap

  const q8 = questions.find((q) => q.id === 8).answers;
  assert.equal(matchAnswer('k nevěře', q8)?.answerIndex, 0);
  assert.equal(matchAnswer('ke krádeži', q8)?.answerIndex, 1);

  const q9 = questions.find((q) => q.id === 9).answers;
  assert.equal(matchAnswer('kousani netů', q9)?.answerIndex, 0); // multi-word fuzzy

  const q11 = questions.find((q) => q.id === 11).answers;
  assert.equal(matchAnswer('teple oblecni', q11)?.answerIndex, 1); // multi-word fuzzy

  const q13 = questions.find((q) => q.id === 13).answers;
  assert.equal(matchAnswer('slepé střebo', q13)?.answerIndex, 1); // multi-word fuzzy

  const q14 = questions.find((q) => q.id === 14).answers;
  assert.equal(matchAnswer('poprsenka', q14)?.answerIndex, 2);

  const q15 = questions.find((q) => q.id === 15).answers;
  assert.equal(matchAnswer('čerta', q15)?.answerIndex, 0);
  assert.equal(matchAnswer('bubáků', q15)?.answerIndex, 1);

  const q17 = questions.find((q) => q.id === 17).answers;
  assert.equal(matchAnswer('do kina', q17)?.answerIndex, 0);

  const q26 = questions.find((q) => q.id === 26).answers;
  assert.equal(matchAnswer('čočku', q26)?.answerIndex, 0);
  assert.equal(matchAnswer('čočková polévka', q26)?.answerIndex, 1);

  // Concept synonym groups (new Q32/Q49)
  const q32 = questions.find((q) => q.id === 32).answers;
  assert.equal(matchAnswer('smartphone', q32)?.answerIndex, 1);

  const q49 = questions.find((q) => q.id === 49).answers;
  assert.equal(matchAnswer('kafe', q49)?.answerIndex, 2);
});

test('matcher preserves multi-word specificity (Prima Cool vs Prima, Nova 2 vs Nova)', () => {
  const q29 = questions.find((q) => q.id === 29).answers;
  assert.equal(matchAnswer('Nova', q29)?.answerIndex, 0);
  assert.equal(matchAnswer('Prima Cool', q29)?.answerIndex, 1);
  assert.equal(matchAnswer('Prima', q29)?.answerIndex, 2);
  assert.equal(matchAnswer('Prima Comedy Central', q29)?.answerIndex, 3);
  assert.equal(matchAnswer('Nova 2', q29)?.answerIndex, 5);
  assert.equal(matchAnswer('ČT Sport', q29)?.answerIndex, 6);
});

test('matcher avoids fuzzy false positives on short words', () => {
  const q3 = questions.find((q) => q.id === 3).answers;
  assert.equal(matchAnswer('syk', q3), null);
  assert.equal(matchAnswer('syr', q3)?.answerIndex, 5);

  const q13 = questions.find((q) => q.id === 13).answers;
  assert.equal(matchAnswer('dub', q13), null);
  assert.equal(matchAnswer('zub', q13)?.answerIndex, 6);

  const q30 = questions.find((q) => q.id === 30).answers;
  assert.equal(matchAnswer('pes', q30), null);
  assert.equal(matchAnswer('car', q30), null);
});

test('matchAnswerDetailed returns near-miss suggestions for Host arbiter', () => {
  const q1 = questions.find((q) => q.id === 1).answers;
  const detailed = matchAnswerDetailed('bramx', q1);
  assert.equal(detailed.match, null);
  assert.ok(detailed.suggestions.length > 0);
  assert.ok(detailed.suggestions.some((s) => s.text === 'Bramborák' || s.text === 'Brambora'));
});

test('spoiler-free global dictionary suggestSpellings fixes typos', () => {
  const dict = buildGlobalDictionary(questions);
  assert.ok(dict.length > 200);

  const s1 = suggestSpellings('brambork', dict, 5);
  assert.ok(s1.some((w) => normalizeText(w) === 'bramborak'), `got ${JSON.stringify(s1)}`);

  const s2 = suggestSpellings('restaurcae', dict, 3);
  assert.ok(s2.some((w) => normalizeText(w) === 'restaurace'), `got ${JSON.stringify(s2)}`);

  // Exact known word returns no warning chips
  assert.deepEqual(suggestSpellings('pivo', dict, 3), []);
});

test('canonicalizeProposal groups diacritic, case, and synonym variants', () => {
  assert.equal(canonicalizeProposal('Do kina!'), canonicalizeProposal('kino'));
  assert.equal(canonicalizeProposal('Čočku'), canonicalizeProposal('cocka'));
  assert.equal(canonicalizeProposal('mobil'), canonicalizeProposal('telefon'));
});

test('all 300 QUESTION_QUIPS exist and contain no answer spoilers; fallback INTRO_QUIPs safe for all 500', () => {
  const { QUESTION_QUIPS, isQuipSpoilerFree, getMatonohaQuip } = require('../server/matonoha');
  for (const q of questions) {
    if (q.id <= 300) {
      const quip = QUESTION_QUIPS[q.id];
      assert.ok(typeof quip === 'string' && quip.length > 10, `Q${q.id} missing QUESTION_QUIP`);
      assert.equal(
        isQuipSpoilerFree(quip, q),
        true,
        `Q${q.id} quip fails deep spoiler check: ${quip}`
      );
      const nq = normalizeText(quip);
      const nQuestion = normalizeText(q.question);
      const qWords = new Set(nQuestion.split(' ').filter((w) => w.length >= 4));
      for (const a of q.answers) {
        const terms = [a.text, ...a.text.split('/')].map(normalizeText).filter((w) => w.length >= 4);
        for (const term of terms) {
          if (qWords.has(term) || nQuestion.includes(term)) continue;
          assert.equal(
            nq.includes(term),
            false,
            `Q${q.id} quip spoils "${a.text}" via "${term}": ${quip}`
          );
        }
      }
    }
    const fallbackQuip = getMatonohaQuip({
      phase: 'ANSWERING',
      questionId: q.id,
      question: q,
      usedQuips: q.id <= 300 ? new Set([QUESTION_QUIPS[q.id]]) : new Set(),
      rng: () => 0.1,
    });
    assert.equal(
      isQuipSpoilerFree(fallbackQuip.text, q),
      true,
      `Q${q.id} fallback INTRO_QUIP fails deep spoiler check: ${fallbackQuip.text}`
    );
  }
});

test('tuned generalizer handles fillers, swapped word order, colloquial -ej, stemmed synonyms, and fuzzy containment', () => {
  const q1 = questions.find((q) => q.id === 1).answers;
  assert.equal(matchAnswer('možná bramborák', q1)?.answerIndex, 0);

  const q2 = questions.find((q) => q.id === 2).answers;
  assert.equal(matchAnswer('asi pivo', q2)?.answerIndex, 0);
  assert.equal(matchAnswer('piju plzenske pvio', q2)?.answerIndex, 0);

  // Distinct Czech stems (no false collisions)
  const { czechStem } = require('../server/matcher');
  assert.notEqual(czechStem('kartáček'), czechStem('kartička'));
  assert.notEqual(czechStem('kartáček'), czechStem('karta'));
  assert.notEqual(czechStem('kalhotky'), czechStem('kalhoty'));
  assert.notEqual(czechStem('tenisky'), czechStem('tenis'));
  assert.notEqual(czechStem('tatarka'), czechStem('tatarák'));
  assert.notEqual(czechStem('bramboráček'), czechStem('brambora'));
  assert.notEqual(czechStem('večeře'), czechStem('večer'));
  assert.notEqual(czechStem('vaječňák'), czechStem('vejce'));

  const q3 = questions.find((q) => q.id === 3).answers;
  assert.equal(matchAnswer('určitě máslo', q3)?.answerIndex, 0);

  const q40 = questions.find((q) => q.id === 40).answers;
  assert.equal(matchAnswer('salát bramborový', q40)?.answerIndex, 0);

  const q63 = questions.find((q) => q.id === 63).answers;
  assert.equal(matchAnswer('nádobí špinavé', q63)?.answerIndex, 1);

  const q32 = questions.find((q) => q.id === 32).answers;
  assert.equal(matchAnswer('mobilu', q32)?.answerIndex, 1);

  const q49 = questions.find((q) => q.id === 49).answers;
  assert.equal(matchAnswer('kafíčka', q49)?.answerIndex, 2);
  assert.equal(matchAnswer('záchodě', q49)?.answerIndex, 1);
  assert.equal(matchAnswer('teplej kafe', q49)?.answerIndex, 2);
});

test('matcher handles Czech irregular singular/plural, fleeting -e-, and calibrated survey questions', () => {
  const pairs = [
    ['dítě', 'děti'], ['dítěte', 'děti'], ['dětmi', 'děti'], ['dětma', 'děti'],
    ['člověk', 'lidé'], ['člověka', 'lidi'], ['lidmi', 'člověk'],
    ['dárek', 'dárky'], ['řízek', 'řízky'], ['párek', 'párky'], ['hrnek', 'hrnky'],
    ['lístek', 'lístky'], ['utopenec', 'utopenci'], ['opilec', 'opilci'],
    ['pes', 'psa'], ['pes', 'psi'], ['pes', 'psem'],
    ['oko', 'oči'], ['ucho', 'uši'], ['nohy', 'nohama'],
    ['přítel', 'přátelé'], ['oheň', 'ohněm'], ['láhev', 'lahve'], ['mrkev', 'mrkve'],
    ['svátek', 'svátky'], ['účet', 'účty'], ['krev', 'krve'], ['den', 'dny'],
    ['rodič', 'rodiče'], ['sýr', 'sýry'], ['věc', 'věci'], ['myš', 'myši'],
  ];
  for (const [a, b] of pairs) {
    assert.ok(matchAnswer(a, [{ text: b, aliases: [] }]), `Expected "${a}" -> "${b}"`);
    assert.ok(matchAnswer(b, [{ text: a, aliases: [] }]), `Expected "${b}" -> "${a}"`);
  }

  // Calibrated survey questions check
  const q38 = questions.find((q) => q.id === 38).answers;
  assert.equal(matchAnswer('mobil za volantem', q38)?.answerIndex, 5);
  const q78 = questions.find((q) => q.id === 78).answers;
  assert.equal(q78[2].text, 'Telefon za volantem');
});
