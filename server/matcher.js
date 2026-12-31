'use strict';

const FILLER_WORDS = new Set([
  'k', 'ke', 'ku', 'do', 'na', 'v', 've', 'z', 'ze', 's', 'se',
  'u', 'o', 'za', 'po', 'od', 'pro', 'pri', 'nad', 'pod',
  'pred', 'si', 'bych', 'by', 'jsem', 'jsou', 'jsi', 'to', 'a', 'i',
  'asi', 'mozna', 'urcite', 'treba', 'proste',
  'nejaky', 'nejaka', 'nejake', 'nejakou', 'nejak',
  'ten', 'ta', 'ty', 'tu', 'toho', 'taky', 'take',
  'jako', 'kdyz', 'jak', 'uz', 'jen', 'jenom',
  'moc', 'hodne', 'velmi', 'trochu', 'trosku',
  'muj', 'moje', 'svuj', 'svoje', 'sve',
  'je', 'jsme', 'jste', 'byl', 'byla', 'bylo', 'byt',
  'mam', 'maji', 'mit', 'jit', 'jdu', 'jdou',
  'delat', 'delaji', 'davam', 'davat', 'dat',
]);

const DIGIT_WORDS = {
  '0': 'nula',
  '1': 'jeden',
  '2': 'dva',
  '3': 'tri',
  '4': 'ctyri',
  '5': 'pet',
  '6': 'sest',
  '7': 'sedm',
  '8': 'osm',
  '9': 'devet',
  '10': 'deset',
};

// Strictly true synonyms that do NOT collide with separate answers on the same board.
const CONCEPT_GROUPS = [
  ['mobil', 'telefon', 'smartphone', 'iphone'],
  ['kafe', 'kava', 'kaficko', 'espresso'],
  ['pivo', 'pivko', 'pivecko', 'lahvac'],
  ['vino', 'vinko'],
  ['bordel', 'neporadek', 'binec', 'chaos'],
  ['auto', 'automobil', 'vuz'],
  ['lekar', 'doktor'],
  ['spanek', 'spani', 'spat'],
  ['brecet', 'plakat', 'plac'],
  ['prachy', 'penize', 'love'],
  ['obleceni', 'hadry', 'hadriky'],
  ['koupani', 'koupacka'],
  ['brambor', 'brambora', 'zemak'],
  ['hospoda', 'knajpa', 'putika'],
  ['wc', 'zachod', 'toaleta', 'zachodek', 'hajzl', 'hajzlik'],
  ['televize', 'telka', 'tv', 'bedna'],
  ['fotbal', 'kopana'],
  ['smrad', 'zapach', 'puch'],
  ['destnik', 'paraple'],
  ['penezenka', 'portmonka', 'srajtofle'],
  ['chipsy', 'bramburky'],
  ['ponozky', 'fusakle', 'fusekle'],
  ['sluchatka', 'airpody'],
  ['cigareta', 'cigarety', 'cigaro', 'cigo'],
  ['tanga', 'tangace'],
];

const CONCEPT_MAP = new Map();
for (let g = 0; g < CONCEPT_GROUPS.length; g++) {
  const canonical = CONCEPT_GROUPS[g][0];
  for (const word of CONCEPT_GROUPS[g]) {
    CONCEPT_MAP.set(word, canonical);
  }
}

// Ordered longest-first so we strip the most specific inflectional ending.
const CZECH_SUFFIXES = [
  'ovaci', 'ovani', 'ovate', 'ovaly', 'ovali',
  'enka', 'enku', 'enky',
  'acky', 'acku', 'ackou', 'acek',
  'icek', 'icka', 'icko', 'icky',
  'ecek', 'ecka', 'ecko', 'ecky',
  'ejch', 'ejma', 'ujou', 'ovat',
  'stvi', 'nosti', 'nost',
  'ami', 'emi', 'ama', 'ech', 'ich', 'ych', 'ovi', 'ove', 'ovy', 'ova', 'ovo', 'ovu',
  'eho', 'emu', 'ymi', 'imu', 'ejm',
  'uji', 'aji', 'eji',
  'ani', 'eni', 'iny', 'ina', 'inu',
  'ku', 'ka', 'ky', 'ko', 'ce', 'ci', 'cu',
  'ek', 'ec',
  'em', 'ou', 'um', 'im', 'ym', 'es', 'at', 'et', 'it', 'yt', 'ej',
  'a', 'e', 'i', 'o', 'u', 'y',
];

// Irregular Czech singular <-> plural & declension paradigms (checked first, returns canonical root).
const IRREGULAR_STEMS = [
  [/^(?:ditet\w*|dite|deti|detmi|detma|detem|detech)$/, 'dit'],
  [/^(?:clovek\w*|clovec\w*|lide|lidi|lidem|lidmi|lidma|lidech)$/, 'clovek'],
  [/^(?:pes|psa|psu|psovi|psem|psi|psy|psum|psech|psik\w*|pejsk\w*|pejsek)$/, 'pes'],
  [/^(?:oko|oka|oku|okem|oci|ocim|ocima|ocich)$/, 'oko'],
  [/^(?:ucho|ucha|uchu|uchem|usi|usim|usima|usich)$/, 'ucho'],
  [/^(?:den|dne|dni|dnem|dny|dnu|dnum|dnech)$/, 'den'],
  [/^(?:sen|snu|snem|sny|snech)$/, 'sen'],
  [/^(?:ohen|ohne|ohni|ohnem|ohnu|ohnech)$/, 'ohen'],
  [/^(?:lahev|lahv\w*)$/, 'lahv'],
  [/^(?:mrkev|mrkv\w*)$/, 'mrkv'],
  [/^(?:krev|krv\w*)$/, 'krv'],
  [/^(?:ucet|uct\w*)$/, 'uct'],
  [/^(?:pritel\w*|pratel\w*)$/, 'pritel'],
  [/^(?:kun|kone|koni|konem|konich|konik\w*)$/, 'kon'],
  [/^(?:nuz|noze|nozi|nozem|nozu|nozich|nozik\w*)$/, 'noz'],
  [/^(?:dum|domu|dome|domem|domy|domech)$/, 'dom'],
  [/^(?:stul|stolu|stole|stolem|stoly|stolech)$/, 'stol'],
  [/^(?:sul|soli|solem)$/, 'sol'],
  [/^(?:snih|sneh\w*)$/, 'sneh'],
  [/^(?:vejc\w*|vajec\w*|vajic\w*|vajc\w*)$/, 'vajec'],
  [/^(?:ruka|ruky|ruce|ruku|rukou|rukam|rukama|rukach)$/, 'ruk'],
  // Deliberately exclude "noze" so "nože" (knives) stays mapped to "noz".
  [/^(?:noha|nohy|nohu|nohou|noham|nohama|nohach)$/, 'noh'],
  // Avoid "mam" / "mame" filler collisions.
  [/^(?:matk\w*|matce|mama|mamy|mamu|mamou|mamk\w*|mamink\w*)$/, 'mam'],
  [/^(?:otec|otce|otci|otcem|otcu|tata|taty|tatovi|tatu|tatk\w*|tatink\w*)$/, 'tat'],
  [/^(?:bratr\w*|brach\w*)$/, 'bratr'],
  [/^(?:sestr\w*|segr\w*)$/, 'sestr'],
  [/^(?:muz|muze|muzi|muzem|muzu|chlap|chlapa|chlapi|chlapu|chlapem)$/, 'muz'],
  [/^(?:cist|ctu|cte|ctou|cteni)$/, 'cten'],
  [/^(?:pit|piju|pije|piji|pijou|piti)$/, 'pit'],
  [/^(?:spat|spi|spim|spis|spime|spite|spanek|spanku|spani)$/, 'span'],
];

const ROOT_NORMALIZATIONS = [
  [/^kul$/, 'kol'],
  [/^mlik/, 'mlek'],
  [/^mlek/, 'mlek'],
  [/^kniz/, 'knih'],
  [/^kaf/, 'kav'],
];

const MATCH_THRESHOLD = 0.78;
const SUGGEST_THRESHOLD = 0.48;

const EXTRA_CZECH_DICT = [
  'ahoj', 'alkohol', 'auto', 'autobus', 'babicka', 'bar', 'bazen', 'bota', 'bramborak',
  'brambora', 'bundy', 'caj', 'cesta', 'chleba', 'chlebicky', 'cigarety', 'cokolada',
  'deda', 'deprese', 'dest', 'divadlo', 'doktor', 'dovolená', 'dárky', 'dítě',
  'film', 'fotbal', 'grilování', 'hokej', 'hospoda', 'hory', 'hrbitov', 'hudba',
  'internet', 'jídlo', 'jogurt', 'kabelka', 'kafe', 'kalhotky', 'kavárna', 'kečup',
  'kino', 'klíče', 'klíště', 'knedlík', 'kniha', 'kocovina', 'kolektiv', 'kolona',
  'koncert', 'kostel', 'kouření', 'koupání', 'krádež', 'krev', 'kukuřice', 'kůň',
  'lednice', 'les', 'lékař', 'léto', 'lyže', 'máslo', 'maso', 'matematika', 'město',
  'mléko', 'mobil', 'mraky', 'nemoc', 'nepořádek', 'nevěra', 'notebook', 'nový rok',
  'nůž', 'oblečení', 'oheň', 'opalování', 'oslava', 'ostrov', 'papír', 'park',
  'peněženka', 'peníze', 'pivo', 'plavání', 'ples', 'počítač', 'podprsenka', 'pohádka',
  'pohřeb', 'policie', 'ponožky', 'postel', 'pozdě', 'poznámka', 'práce', 'prášky',
  'procházka', 'propiska', 'průjem', 'rande', 'restaurace', 'rodina', 'ruka', 'rukavice',
  'sníh', 'spánek', 'sport', 'stanování', 'stůl', 'svatba', 'svíčková', 'sýr',
  'škola', 'šikana', 'tanga', 'tasemnice', 'telefon', 'televize', 'tma', 'tsunami',
  'tužka', 'úklid', 'úraz', 'vánoce', 'vařečka', 'večeře', 'vejce', 'víno',
  'voda', 'voják', 'volejbal', 'vražda', 'vývar', 'výpověď', 'záchod', 'zelenina',
  'zima', 'zlozvyk', 'zub', 'zácpa', 'čepice', 'čert', 'česnečka', 'čočka',
  'čokoláda', 'čtení',
];

function stripDiacritics(str) {
  if (typeof str !== 'string') return '';
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeText(str) {
  if (typeof str !== 'string') return '';
  return stripDiacritics(str)
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/([a-z])\1{2,}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function phoneticNormalize(str) {
  if (!str) return '';
  return str
    .split(' ')
    .map((tok) => {
      if (tok.length <= 3) return tok;
      return tok
        .replace(/ph/g, 'f')
        .replace(/w/g, 'v')
        .replace(/y/g, 'i')
        .replace(/([bcdfghjklmnpqrstvwxz])\1+/g, '$1');
    })
    .join(' ');
}

function applyConceptMap(tokens) {
  return tokens.map((tok) => {
    if (CONCEPT_MAP.has(tok)) return CONCEPT_MAP.get(tok);
    const stem = czechStem(tok);
    if (CONCEPT_MAP.has(stem)) return CONCEPT_MAP.get(stem);
    return tok;
  });
}

function digitsToWords(normStr) {
  if (!normStr) return '';
  return normStr
    .split(' ')
    .map((tok) => (Object.prototype.hasOwnProperty.call(DIGIT_WORDS, tok) ? DIGIT_WORDS[tok] : tok))
    .join(' ');
}

function stripFillers(normStr) {
  if (!normStr) return '';
  const tokens = normStr.split(' ').filter(Boolean);
  const filtered = tokens.filter((tok) => !FILLER_WORDS.has(tok));
  return filtered.length > 0 ? filtered.join(' ') : tokens.join(' ');
}

function czechStem(word) {
  if (!word) return '';
  let w = normalizeText(word).replace(/\s+/g, '');
  if (!w) return '';

  // Distinct Czech words/diminutives that must NOT collapse onto a different noun's stem
  const DISTINCT_STEMS = [
    [/^kartacek$|^kartack[yaueio]|^kartac/, 'kartacek'],
    [/^kartick[aeyiuo]|^karticek$/, 'karticka'],
    [/^kalhotk[yaeiou]|^kalhotek$/, 'kalhotk'],
    [/^tenisk[yaeiou]|^tenisek$/, 'tenisk'],
    [/^kolicek$|^kolick[yaueio]/, 'kolick'],
    [/^tatark[aeyiuo]|^tatarek$/, 'tatark'],
    [/^bramborak|^bramboracek|^bramborack/, 'bramborak'],
    [/^tatarak|^tataracek|^tatarack/, 'tatarak'],
    [/^vajecnak/, 'vajecnak'],
    [/^vecere$|^vecer[ií]$|^vecerem$|^vecerich$|^veceru$/, 'vecere'],
    [/^gumick[aeyiuo]|^gumicek$/, 'gumick'],
    [/^sklick[oaeyiu]|^sklicek$/, 'sklick'],
    [/^balet/, 'balet'],
    [/^kokosk[aeyiuo]|^kokosek$/, 'kokosk'],
    [/^bazenek$|^bazenk[uaeyio]/, 'bazenek'],
    [/^pojistk[aeyiuo]|^pojistek$/, 'pojistk'],
    [/^skolk[aeyiuo]|^skolek$|^skolce$/, 'skolk'],
    [/^vybavick[aeyiuo]|^vybavicek$/, 'vybavick'],
    [/^plavk[yaeiou]|^plavek$/, 'plavk'],
    [/^plavan[ií]|^plavat$|^plavu$|^plave/, 'plavan'],
    [/^cervenec$|^cervenc/, 'cervenec'],
  ];
  for (const [pattern, replacement] of DISTINCT_STEMS) {
    if (pattern.test(w)) {
      return replacement;
    }
  }

  for (const [pattern, replacement] of IRREGULAR_STEMS) {
    if (pattern.test(w)) {
      return replacement;
    }
  }

  for (const [pattern, replacement] of ROOT_NORMALIZATIONS) {
    if (pattern.test(w)) {
      if (w.length <= 4) return replacement;
      break;
    }
  }

  if (w.length <= 3) return w;

  for (const suffix of CZECH_SUFFIXES) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }

  if (w === 'nuz') return 'noz';
  if (w === 'kun') return 'kon';
  return w;
}

// Also register stemmed concept entries (len >= 4) when unambiguous across groups.
const CONCEPT_STEM_CONFLICTS = new Set();
for (let g = 0; g < CONCEPT_GROUPS.length; g++) {
  const canonical = CONCEPT_GROUPS[g][0];
  for (const word of CONCEPT_GROUPS[g]) {
    if (word.length < 4) continue;
    const stem = czechStem(word);
    if (stem.length < 3) continue;
    if (CONCEPT_MAP.has(stem) && CONCEPT_MAP.get(stem) !== canonical) {
      CONCEPT_STEM_CONFLICTS.add(stem);
    }
  }
}
for (let g = 0; g < CONCEPT_GROUPS.length; g++) {
  const canonical = CONCEPT_GROUPS[g][0];
  for (const word of CONCEPT_GROUPS[g]) {
    if (word.length < 4) continue;
    const stem = czechStem(word);
    if (stem.length >= 3 && !CONCEPT_MAP.has(stem) && !CONCEPT_STEM_CONFLICTS.has(stem)) {
      CONCEPT_MAP.set(stem, canonical);
    }
  }
}

function damerauLevenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function analyzePhrase(raw) {
  const norm = normalizeText(raw);
  const core = stripFillers(norm);
  const altNorm = digitsToWords(norm);
  const altCore = stripFillers(altNorm);
  const tokens = core ? core.split(' ') : [];
  const concepts = applyConceptMap(tokens);
  const conceptPhrase = concepts.join(' ');
  const phon = phoneticNormalize(core);
  const stems = tokens.map(czechStem);
  const phonStems = stems.map((s) => (s.length <= 3 ? s : phoneticNormalize(s)));
  return {
    norm,
    core,
    altNorm,
    altCore,
    tokens,
    concepts,
    conceptPhrase,
    phon,
    stems,
    phonStems,
  };
}

function extractCandidates(answer) {
  const rawSet = new Set();
  if (answer.text) {
    rawSet.add(answer.text);
    for (const part of answer.text.split('/')) {
      const trimmed = part.trim();
      if (trimmed) rawSet.add(trimmed);
    }
  }
  if (Array.isArray(answer.aliases)) {
    for (const alias of answer.aliases) {
      if (alias && typeof alias === 'string') rawSet.add(alias);
    }
  }
  return Array.from(rawSet).map(analyzePhrase).filter((c) => c.norm.length > 0);
}

function fuzzyScore(a, b) {
  if (!a || !b) return 0;
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  if (minLen <= 3) return a === b ? 1.0 : 0;

  const dist = damerauLevenshtein(a, b);
  if (dist === 0) return 1.0;

  const similarity = 1 - dist / maxLen;
  if (maxLen <= 5) {
    return dist <= 1 ? 0.85 - dist * 0.005 : 0;
  }
  if (maxLen <= 9) {
    return dist <= 2 && similarity >= 0.7 ? 0.82 - dist * 0.005 : 0;
  }
  return dist <= 3 && similarity >= 0.78 ? 0.80 - dist * 0.005 : 0;
}

function tokenPairMatches(iTok, iStem, iPhonStem, cTok, cStem, cPhonStem) {
  if (iTok === cTok || iStem === cStem) return true;
  if (Math.abs(iTok.length - cTok.length) > 2) return false;
  const minLen = Math.min(iTok.length, cTok.length);
  if (minLen >= 4) {
    if (iPhonStem === cPhonStem) return true;
    const dist = damerauLevenshtein(iTok, cTok);
    const maxLen = Math.max(iTok.length, cTok.length);
    if (maxLen <= 6 && dist <= 1) return true;
    if (maxLen >= 7 && dist <= 2 && 1 - dist / maxLen >= 0.72) return true;
  }
  return false;
}

function scoreCandidate(input, cand) {
  // 1. Exact normalized match
  if (input.norm === cand.norm || input.altNorm === cand.altNorm) {
    return { score: 1.0, matchType: 'exact' };
  }

  // 2. Exact filler-stripped match
  if (input.core === cand.core || input.altCore === cand.altCore) {
    return { score: 0.98, matchType: 'normalized' };
  }

  // 3. Phonetic match (handles Czech i/y, w/v, double consonants on len >= 4)
  if (input.phon && input.phon === cand.phon) {
    return { score: 0.96, matchType: 'phonetic' };
  }

  // 4. Exact concept synonym phrase match
  if (input.conceptPhrase && input.conceptPhrase === cand.conceptPhrase) {
    return { score: 0.95, matchType: 'synonym' };
  }

  // 5. Exact stemmed phrase match (including phonetic stems for len >= 4)
  const inputStemPhrase = input.stems.join(' ');
  const candStemPhrase = cand.stems.join(' ');
  if (inputStemPhrase && inputStemPhrase === candStemPhrase) {
    return { score: 0.94, matchType: 'stem' };
  }
  const inputPhonStem = input.phonStems.join(' ');
  const candPhonStem = cand.phonStems.join(' ');
  if (inputPhonStem && inputPhonStem === candPhonStem) {
    return { score: 0.92, matchType: 'phonetic_stem' };
  }

  // 6. Multi-word per-token fuzzy match (same token count >= 2, order-independent)
  if (input.tokens.length >= 2 && input.tokens.length === cand.tokens.length) {
    const used = new Array(input.tokens.length).fill(false);
    const allTokensFuzzy = cand.tokens.every((cTok, cIdx) => {
      for (let iIdx = 0; iIdx < input.tokens.length; iIdx++) {
        if (used[iIdx]) continue;
        if (
          tokenPairMatches(
            input.tokens[iIdx],
            input.stems[iIdx],
            input.phonStems[iIdx],
            cTok,
            cand.stems[cIdx],
            cand.phonStems[cIdx]
          ) ||
          input.concepts[iIdx] === cand.concepts[cIdx]
        ) {
          used[iIdx] = true;
          return true;
        }
      }
      return false;
    });
    if (allTokensFuzzy) {
      return { score: 0.88, matchType: 'token_fuzzy' };
    }
  }

  // 7. Multi-word token containment (exact/stem/concept + fuzzy-token fallback)
  let bestContainment = 0;
  if (input.tokens.length > 0 && cand.tokens.length > 0) {
    if (input.tokens.length > cand.tokens.length) {
      let allMatchedExact = true;
      let allMatchedFuzzy = true;
      let hasDistinctive = false;
      for (let i = 0; i < cand.tokens.length; i++) {
        const cTok = cand.tokens[i];
        const cStem = cand.stems[i];
        const cPhonStem = cand.phonStems[i];
        const cConcept = cand.concepts[i];
        const foundExact = input.tokens.some(
          (iTok, idx) =>
            iTok === cTok || input.stems[idx] === cStem || input.concepts[idx] === cConcept
        );
        if (!foundExact) {
          allMatchedExact = false;
          const foundFuzzy = input.tokens.some((iTok, idx) =>
            tokenPairMatches(
              iTok,
              input.stems[idx],
              input.phonStems[idx],
              cTok,
              cStem,
              cPhonStem
            )
          );
          if (!foundFuzzy) {
            allMatchedFuzzy = false;
            break;
          }
        }
        if (cTok.length >= 4) hasDistinctive = true;
      }
      if (allMatchedExact && (hasDistinctive || cand.tokens.length >= 2)) {
        const coverage = cand.tokens.length / input.tokens.length;
        bestContainment = 0.84 + coverage * 0.06;
      } else if (allMatchedFuzzy && (hasDistinctive || cand.tokens.length >= 2)) {
        const coverage = cand.tokens.length / input.tokens.length;
        bestContainment = 0.81 + coverage * 0.05;
      }
    }

    if (
      input.tokens.length >= 2 &&
      cand.tokens.length > input.tokens.length &&
      input.core.length >= 6
    ) {
      const allInCand = input.tokens.every(
        (iTok, idx) =>
          cand.tokens.includes(iTok) ||
          cand.stems.includes(input.stems[idx]) ||
          cand.concepts.includes(input.concepts[idx])
      );
      if (allInCand) {
        const coverage = input.tokens.length / cand.tokens.length;
        const s = 0.80 + coverage * 0.05;
        if (s > bestContainment) bestContainment = s;
      }
    }
  }

  // 8. Fuzzy Damerau-Levenshtein match on core/norm/phon strings
  const f1 = fuzzyScore(input.core, cand.core);
  const f2 = fuzzyScore(input.altCore, cand.altCore);
  const f3 = fuzzyScore(input.norm, cand.norm);
  const f4 = fuzzyScore(input.phon, cand.phon);
  const bestFuzzy = Math.max(f1, f2, f3, f4);

  if (bestContainment > 0 && bestContainment >= bestFuzzy) {
    return { score: bestContainment, matchType: 'contains' };
  }
  if (bestFuzzy > 0) {
    return { score: bestFuzzy, matchType: 'fuzzy' };
  }
  return null;
}

function softSimilarity(input, cand) {
  if (!input.core || !cand.core) return 0;
  const maxLen = Math.max(input.core.length, cand.core.length);
  const dist = damerauLevenshtein(input.core, cand.core);
  const phonDist = damerauLevenshtein(input.phon, cand.phon);
  const bestDist = Math.min(dist, phonDist);
  let sim = 1 - bestDist / Math.max(1, maxLen);

  // Boost partial token/prefix overlap for host suggestions
  if (input.core.length >= 3 && (cand.core.startsWith(input.core) || input.core.startsWith(cand.core))) {
    const ratio = Math.min(input.core.length, cand.core.length) / maxLen;
    sim = Math.max(sim, 0.45 + ratio * 0.35);
  }
  if (input.tokens.length > 0 && cand.tokens.length > 0) {
    let shared = 0;
    for (let i = 0; i < input.tokens.length; i++) {
      if (
        cand.tokens.includes(input.tokens[i]) ||
        cand.stems.includes(input.stems[i]) ||
        (input.tokens[i].length >= 4 &&
          cand.tokens.some((ct) => ct.startsWith(input.tokens[i].slice(0, 4))))
      ) {
        shared += 1;
      }
    }
    if (shared > 0) {
      const overlap = shared / Math.max(input.tokens.length, cand.tokens.length);
      sim = Math.max(sim, 0.48 + overlap * 0.28);
    }
  }
  return sim;
}

const NEGATION_CUE_RE = /\b(bez|nikdy|nikam|nesnasim|nenavidim|odmitam|nechci|nejim|nepiju|nedelam|nechodim|nekoukam|nespim|nebudu|zadny|zadna|zadne|nic)\b/i;

function hasNegationCue(inputText, targetText = '') {
  const normIn = normalizeText(inputText);
  if (!normIn) return false;
  const match = normIn.match(NEGATION_CUE_RE);
  if (!match) return false;
  // Allow if the board answer itself contains that same negation word (e.g. "Nejde proud", "Bez vody")
  const normTarget = normalizeText(targetText);
  if (normTarget && new RegExp(`\\b${match[1]}\\b`, 'i').test(normTarget)) {
    return false;
  }
  return true;
}

const CERTAIN_MATCH_TYPES = new Set([
  'exact',
  'normalized',
  'synonym',
  'stem',
]);

function matchAnswerDetailed(inputText, answers, options = {}) {
  if (!inputText || typeof inputText !== 'string' || !Array.isArray(answers)) {
    return { match: null, suggestions: [], confidence: 'none', needsVerification: false };
  }
  const input = analyzePhrase(inputText);
  if (!input.norm) {
    return { match: null, suggestions: [], confidence: 'none', needsVerification: false };
  }

  let best = null;
  let secondBestScore = 0;
  const bestByAnswer = new Map();
  const nearScores = new Map(); // answerIndex -> best soft score

  for (let answerIndex = 0; answerIndex < answers.length; answerIndex++) {
    const candidates = extractCandidates(answers[answerIndex]);
    for (const cand of candidates) {
      const result = scoreCandidate(input, cand);
      if (result && result.score >= MATCH_THRESHOLD) {
        const prevAns = bestByAnswer.get(answerIndex);
        if (!prevAns || result.score > prevAns.score) {
          bestByAnswer.set(answerIndex, {
            answerIndex,
            score: result.score,
            matchType: result.matchType,
            candLen: cand.core.length,
          });
        }
        const candLen = cand.core.length;
        const isBetter =
          !best ||
          result.score > best.score + 1e-6 ||
          (Math.abs(result.score - best.score) <= 1e-6 && candLen > best.candLen) ||
          (Math.abs(result.score - best.score) <= 1e-6 &&
            candLen === best.candLen &&
            answerIndex < best.answerIndex);

        if (isBetter) {
          best = {
            answerIndex,
            score: result.score,
            matchType: result.matchType,
            candLen,
          };
        }
      } else {
        const soft = softSimilarity(input, cand);
        if (soft >= SUGGEST_THRESHOLD) {
          const prev = nearScores.get(answerIndex) || 0;
          if (soft > prev) nearScores.set(answerIndex, soft);
        }
      }
    }
  }

  // Unambiguous single-word shorthand for multi-word board answers
  // e.g. "babička" -> "Dají děti na hlídání babičce" (ONLY when exactly 1 board answer contains that distinctive stem!)
  if (!best && input.tokens.length === 1 && input.core.length >= 4) {
    const qTextNorm = options.questionText ? normalizeText(options.questionText) : '';
    const qStems = new Set(
      qTextNorm
        .split(' ')
        .filter((w) => w.length >= 3)
        .map(czechStem)
    );
    const tok = input.tokens[0];
    const stem = input.stems[0];
    const concept = input.concepts[0];

    // Never allow a word from the question itself to act as a shorthand match
    if (stem.length >= 3 && !qStems.has(stem)) {
      const matchedAnswerIndices = [];
      for (let answerIndex = 0; answerIndex < answers.length; answerIndex++) {
        const candidates = extractCandidates(answers[answerIndex]);
        const hitsThisAnswer = candidates.some(
          (cand) =>
            cand.tokens.length >= 2 &&
            cand.tokens.some(
              (cTok, idx) =>
                cTok === tok || cand.stems[idx] === stem || cand.concepts[idx] === concept
            )
        );
        if (hitsThisAnswer) matchedAnswerIndices.push(answerIndex);
      }
      if (matchedAnswerIndices.length === 1) {
        best = {
          answerIndex: matchedAnswerIndices[0],
          score: 0.80,
          matchType: 'shorthand',
          candLen: input.core.length,
        };
      }
    }
  }

  // Anti-shotgun: if input contains explicit alternative/list separators ("nebo", ",", ";", "/")
  // never allow loose `contains` to auto-match a single board item (let Layer 3 judge it).
  const hasShotgunSeparator = /\bnebo\b|[,;/]/i.test(normalizeText(inputText)) || /[,;/]/.test(inputText);

  if (best) {
    for (const [ansIdx, info] of bestByAnswer.entries()) {
      if (ansIdx !== best.answerIndex && info.score > secondBestScore) {
        secondBestScore = info.score;
      }
    }
    const hitsMultipleBoardAnswers = bestByAnswer.size >= 2 && input.tokens.length >= 2;
    const matchedAnswerText = answers[best.answerIndex]?.text || '';
    const negatedLooseMatch =
      !CERTAIN_MATCH_TYPES.has(best.matchType) && hasNegationCue(inputText, matchedAnswerText);
    if (
      (hitsMultipleBoardAnswers && !CERTAIN_MATCH_TYPES.has(best.matchType)) ||
      (hasShotgunSeparator && best.matchType === 'contains') ||
      negatedLooseMatch
    ) {
      return {
        match: null,
        suggestions: [],
        confidence: 'none',
        needsVerification: true,
        multiAnswerSuspected: hitsMultipleBoardAnswers || hasShotgunSeparator,
        negationSuspected: negatedLooseMatch,
      };
    }

    const margin = best.score - secondBestScore;
    const isCertainType = CERTAIN_MATCH_TYPES.has(best.matchType);
    const isCertain = isCertainType && secondBestScore < 0.78 && margin >= 0.08;
    const confidence = isCertain ? 'certain' : 'borderline';

    return {
      match: {
        answerIndex: best.answerIndex,
        score: Number(best.score.toFixed(4)),
        matchType: best.matchType,
        confidence,
      },
      suggestions: [],
      confidence,
      needsVerification: !isCertain,
    };
  }

  const suggestions = Array.from(nearScores.entries())
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 2)
    .map(([answerIndex, score]) => ({
      answerIndex,
      text: answers[answerIndex].text,
      points: answers[answerIndex].points,
      score: Number(score.toFixed(2)),
    }));

  return { match: null, suggestions, confidence: 'none', needsVerification: true };
}

function matchAnswer(inputText, answers) {
  return matchAnswerDetailed(inputText, answers).match;
}

function canonicalizeProposal(text) {
  const analyzed = analyzePhrase(text);
  if (!analyzed.stems.length) return analyzed.core || analyzed.norm;
  return analyzed.concepts.length > 0 && analyzed.concepts.join(' ') !== analyzed.tokens.join(' ')
    ? analyzed.concepts.map(czechStem).join(' ')
    : analyzed.stems.join(' ');
}

function buildGlobalDictionary(questions) {
  const byNorm = new Map(); // norm -> { display, norm, phon }
  const addWord = (raw) => {
    if (!raw || typeof raw !== 'string') return;
    const display = raw.trim().replace(/^[^a-zA-ZÀ-ž0-9]+|[^a-zA-ZÀ-ž0-9]+$/g, '');
    const norm = normalizeText(display);
    if (!norm || norm.length < 3) return;
    if (!byNorm.has(norm)) {
      byNorm.set(norm, {
        display,
        norm,
        phon: phoneticNormalize(norm),
      });
    }
  };

  for (const w of EXTRA_CZECH_DICT) addWord(w);

  if (Array.isArray(questions)) {
    for (const q of questions) {
      if (!q || !Array.isArray(q.answers)) continue;
      for (const a of q.answers) {
        if (!a || !a.text) continue;
        for (const part of a.text.split('/')) {
          addWord(part);
          // Also index individual words (>= 4 chars) stripped of punctuation so multi-word typo repair stays clean
          for (const rawTok of part.trim().split(/\s+/)) {
            const tok = rawTok.replace(/^[^a-zA-ZÀ-ž0-9]+|[^a-zA-ZÀ-ž0-9]+$/g, '');
            if (tok.length >= 4) addWord(tok);
          }
        }
      }
    }
  }

  return Array.from(byNorm.values());
}

function findBestWordFix(wordNorm, wordPhon, singleWordEntries) {
  if (wordNorm.length < 4) return null;
  let best = null;
  for (const entry of singleWordEntries) {
    if (entry.norm === wordNorm) return null; // exact word already valid
    const maxLen = Math.max(wordNorm.length, entry.norm.length);
    if (Math.abs(wordNorm.length - entry.norm.length) > 2) continue;
    const dist = damerauLevenshtein(wordNorm, entry.norm);
    const phonDist = damerauLevenshtein(wordPhon, entry.phon);
    const bestDist = Math.min(dist, phonDist);
    const sim = 1 - bestDist / Math.max(1, maxLen);

    let score = 0;
    if (entry.phon === wordPhon) {
      score = 0.96;
    } else if (bestDist === 1 && maxLen >= 4) {
      score = 0.92;
    } else if (bestDist === 2 && maxLen >= 6 && sim >= 0.72) {
      score = 0.82 + sim * 0.08;
    }

    if (score > 0 && (!best || score > best.score || (score === best.score && bestDist < best.dist))) {
      best = { display: entry.display.toLowerCase(), score, dist: bestDist };
    }
  }
  return best;
}

function suggestSpellings(inputText, dictionary, limit = 3) {
  if (!inputText || typeof inputText !== 'string' || !Array.isArray(dictionary)) {
    return [];
  }
  const norm = normalizeText(inputText);
  if (norm.length < 3) return [];
  const phon = phoneticNormalize(norm);

  // If the user already typed an exact word/phrase from the dictionary, no typo warning needed.
  if (dictionary.some((entry) => entry.norm === norm)) {
    return [];
  }

  const scored = [];
  for (const entry of dictionary) {
    const maxLen = Math.max(norm.length, entry.norm.length);
    const minLen = Math.min(norm.length, entry.norm.length);
    if (minLen <= 3 && entry.norm !== norm) {
      // Allow prefix match only if user typed >= 4 chars
      if (!(norm.length >= 4 && entry.norm.startsWith(norm))) continue;
    }
    const dist = damerauLevenshtein(norm, entry.norm);
    const phonDist = damerauLevenshtein(phon, entry.phon);
    const bestDist = Math.min(dist, phonDist);
    const sim = 1 - bestDist / Math.max(1, maxLen);

    let score = 0;
    if (entry.phon === phon && entry.norm !== norm) {
      score = 0.96;
    } else if (bestDist === 1 && maxLen >= 4) {
      score = 0.92;
    } else if (bestDist === 2 && maxLen >= 6 && sim >= 0.65) {
      score = 0.80 + sim * 0.1;
    } else if (norm.length >= 4 && entry.norm.startsWith(norm) && entry.norm.length - norm.length <= 5) {
      score = 0.72 + (norm.length / entry.norm.length) * 0.1;
    }

    if (score > 0) {
      scored.push({ display: entry.display, score, dist: bestDist });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.dist - b.dist || a.display.length - b.display.length);
  const results = scored.slice(0, limit).map((s) => s.display);

  // Multi-word per-token typo repair (e.g. "teple oblecni" -> "teple oblečení")
  const rawTokens = inputText.trim().split(/\s+/).filter(Boolean);
  if (rawTokens.length >= 2 && results.length < limit) {
    const singleWordEntries = dictionary.filter((e) => !e.norm.includes(' '));
    const singleWordSet = new Set(singleWordEntries.map((e) => e.norm));
    let anyFixed = false;
    const repaired = rawTokens.map((tok) => {
      const tn = normalizeText(tok);
      if (tn.length < 4 || FILLER_WORDS.has(tn) || singleWordSet.has(tn)) return tok;
      const fix = findBestWordFix(tn, phoneticNormalize(tn), singleWordEntries);
      if (fix) {
        anyFixed = true;
        return fix.display;
      }
      return tok;
    });
    if (anyFixed) {
      const joined = repaired.join(' ');
      if (!results.some((r) => normalizeText(r) === normalizeText(joined))) {
        results.unshift(joined);
      }
    }
  }

  return results.slice(0, limit);
}

module.exports = {
  stripDiacritics,
  normalizeText,
  phoneticNormalize,
  digitsToWords,
  stripFillers,
  czechStem,
  damerauLevenshtein,
  matchAnswer,
  matchAnswerDetailed,
  hasNegationCue,
  canonicalizeProposal,
  buildGlobalDictionary,
  suggestSpellings,
  MATCH_THRESHOLD,
};
