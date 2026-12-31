'use strict';

const fs = require('fs');
const path = require('path');

const QUESTIONS_PATH = path.join(__dirname, '..', 'data', 'questions.json');
const questions = JSON.parse(fs.readFileSync(QUESTIONS_PATH, 'utf8'));
const byId = new Map(questions.map((q) => [Number(q.id), q]));

function makeAnswers(list) {
  const total = list.reduce((sum, item) => sum + item.points, 0);
  if (total !== 100) {
    throw new Error(`Points sum to ${total} instead of 100: ${JSON.stringify(list.map((x) => x.text))}`);
  }
  return list.map((item) => ({
    text: item.text,
    points: item.points,
    rawCount: item.points,
    aliases: Array.from(new Set(item.aliases || [])),
  }));
}

function addAliases(q, matchText, extraAliases) {
  const ans = q.answers.find((a) => a.text.toLowerCase().includes(matchText.toLowerCase()));
  if (!ans) return;
  const set = new Set(ans.aliases || []);
  for (const al of extraAliases) set.add(al);
  ans.aliases = Array.from(set);
}

function updateQuestion(id, patch) {
  const q = byId.get(id);
  if (!q) throw new Error(`Question #${id} not found`);
  if (patch.question !== undefined) q.question = patch.question;
  if (patch.answers !== undefined) q.answers = makeAnswers(patch.answers);
  if (patch.answerHint !== undefined) q.answerHint = patch.answerHint;
  if (patch.detailLevel !== undefined) q.detailLevel = patch.detailLevel;
  if (patch.tags !== undefined) q.tags = patch.tags;
  if (patch.primarySource !== undefined) q.primarySource = patch.primarySource;
}

// ===================================================================
// 1. FIX ALL 9 BROKEN ODD QUOTES (plus #231 closing quote)
// ===================================================================
for (const q of questions) {
  for (const a of q.answers) {
    const t = a.text;
    const opens = (t.match(/„/g) || []).length;
    const closes = (t.match(/“/g) || []).length;
    if (opens > closes) {
      a.text = t + '“'.repeat(opens - closes);
    }
  }
}

// ===================================================================
// 2. FIX WORST-RATED PLAYED QUESTIONS (#17, #157, #168, #231, #302, #343, #364, #433, #469, #576)
// ===================================================================

// #17 (Q: 1.67, A: 4.00) — remove overlapping Park/Procházka & Restaurace/Večeře
updateQuestion(17, {
  answers: [
    {
      text: 'Kino',
      points: 30,
      aliases: ['kino', 'do kina', 'film', 'na film', 'letni kino', 'letní kino', 'multikino'],
    },
    {
      text: 'Restaurace / Večeře',
      points: 25,
      aliases: ['restaurace', 'vecere', 'večeře', 'veceri', 'na veceri', 'na večeři', 'jídlo', 'jidlo', 'obed', 'oběd', 'hospoda', 'pizzerie', 'bistro'],
    },
    {
      text: 'Kavárna',
      points: 20,
      aliases: ['kavarna', 'kavárna', 'kafe', 'na kafe', 'kava', 'káva', 'na kavu', 'na kávu', 'cajovna', 'čajovna', 'cukrarna', 'cukrárna'],
    },
    {
      text: 'Park / Procházka',
      points: 12,
      aliases: ['park', 'do parku', 'prochazka', 'procházka', 'na prochazku', 'na procházku', 'priroda', 'příroda', 'naplavka', 'náplavka', 'les', 'zahrada'],
    },
    {
      text: 'Bar / Na drink',
      points: 8,
      aliases: ['bar', 'do baru', 'drink', 'na drink', 'koktejl', 'pivo', 'na pivo', 'vino', 'víno', 'na vino', 'sklenicka', 'sklenička'],
    },
    {
      text: 'Výlet / Vyhlídka',
      points: 5,
      aliases: ['vylet', 'výlet', 'na vylet', 'na výlet', 'vyhlidka', 'vyhlídka', 'rozhledna', 'zoo', 'do zoo', 'piknik', 'hory'],
    },
  ],
  answerHint: 'Konkrétní místo nebo podnik pro první schůzku',
  detailLevel: 3,
});

// #157 (Q: 1.67, A: 3.67) — Co si Češi dávají na topinku?
updateQuestion(157, {
  answers: [
    {
      text: 'Česnek',
      points: 35,
      aliases: ['cesnek', 'česnek', 'potrit cesnekem', 'strouzek cesneku', 'česnekem', 'cesnekem'],
    },
    {
      text: 'Tatarák',
      points: 20,
      aliases: ['tatarak', 'tatarák', 'tatarsky biftek', 'tatarský biftek', 'masova smes tatarak', 'syrove maso', 'tataracek', 'tatarskej'],
    },
    {
      text: 'Sýr',
      points: 14,
      aliases: ['syr', 'sýr', 'syrem', 'sýrem', 'strouhany syr', 'eidam', 'niva', 'hermelin', 'tavenak', 'taveňák'],
    },
    {
      text: 'Vajíčko / Míchaná vejce',
      points: 11,
      aliases: ['vajicko', 'vajíčko', 'vejce', 'michana vajicka', 'míchaná vajíčka', 'michana vejce', 'volske oko', 'volské oko', 'smazenice'],
    },
    {
      text: 'Ďábelská / Masová směs',
      points: 9,
      aliases: ['dabelska smes', 'ďábelská směs', 'masova smes', 'masová směs', 'smes', 'směs', 'katuv sleh', 'katův šleh', 'pikantni smes', 'topinkova smes', 'toustova smes', 'maso'],
    },
    {
      text: 'Kečup / Hořčice',
      points: 6,
      aliases: ['kecup', 'kečup', 'horcice', 'hořčice', 'tatarka', 'majoneza', 'majonéza'],
    },
    {
      text: 'Sádlo / Máslo',
      points: 5,
      aliases: ['sadlo', 'sádlo', 'maslo', 'máslo', 'sul', 'sůl', 'posolit', 'pomazanka', 'pomazánka', 'skvarky', 'škvarky', 'kren', 'křen'],
    },
  ],
  answerHint: 'Konkrétní přísada na teplý osmažený chléb',
  detailLevel: 4,
});

// #168 (Q: 2.00, A: 3.67) — Co na pizzu podle lidí rozhodně nepatří?
updateQuestion(168, {
  answers: [
    {
      text: 'Ananas',
      points: 42,
      aliases: ['ananas', 'hawaii', 'havaj', 'ovocny ananas', 'konzervovany ananas', 'ananas z konzervy', 'pizzu hawaii'],
    },
    {
      text: 'Ryby / Ančovičky',
      points: 14,
      aliases: ['ryby', 'ryba', 'ancovicky', 'ančovičky', 'tunak', 'tuňák', 'sardinky', 'sardele', 'losos', 'morske plody', 'mořské plody'],
    },
    {
      text: 'Kečup',
      points: 12,
      aliases: ['kecup', 'kečup', 'protlak', 'tatarka', 'majoneza', 'majonéza'],
    },
    {
      text: 'Ovoce / Banán',
      points: 10,
      aliases: ['ovoce', 'banan', 'banán', 'jahody', 'broskev', 'broskve', 'jablko', 'hruska', 'hruška', 'kiwi'],
    },
    {
      text: 'Olivy',
      points: 8,
      aliases: ['olivy', 'oliva', 'cerne olivy', 'zelene olivy', 'kapary', 'černé olivy', 'zelené olivy'],
    },
    {
      text: 'Sladké / Čokoláda',
      points: 7,
      aliases: ['sladke', 'sladké', 'cokolada', 'čokoláda', 'nutella', 'marmelada', 'marmeláda', 'cukr', 'bonbony'],
    },
    {
      text: 'Vejce / Špenát',
      points: 7,
      aliases: ['vejce', 'vajicko', 'vajíčko', 'spenat', 'špenát', 'kukurice', 'kukuřice', 'brokolice', 'kysane zeli', 'kysané zelí', 'hrasek', 'hrášek'],
    },
  ],
  answerHint: 'Nevhodná surovina nebo přísada na italské těsto',
  detailLevel: 4,
});

// #231 (Q: 2.00, A: 3.33) — enrich aliases on ojeté auto + quote already fixed above
{
  const q231 = byId.get(231);
  addAliases(q231, 'důchodci', ['po doktorovi', 'po nemci', 'po dedovi', 'z nemecka', 'dovoz nemecko', 'prvy majitel', 'prvni majitel', 'po prvnim majiteli', 'dovoz', 'garazovane', 'garážované', 'nejete v zime', 'nejeté v zimě', 'po nekurakovi', 'nekuřák', 'nekurak']);
  addAliases(q231, 'Top stav', ['top stav', 'bez investic', 'v dobrem stavu', 'dobry stav', 'bez rezu', 'bez koroze', 'nerezave', 'jako nove', 'cerstva stk', 'nova stk', 'stk']);
  addAliases(q231, 'nebourané', ['nebourane', 'nehavarovane', 'nehavarované', 'bez nehody', 'nikdy nebourane', 'neburane']);
  addAliases(q231, 'žena do obchodu', ['jezdila s tim zena', 'po zene', 'pani', 'dama', 'manzelka', 'na nakupy', 'jen po meste']);
  addAliases(q231, 'Poctivé kilometry', ['malo najeto', 'najeto minimalne', 'nizky najezd', 'nízký nájezd', 'serviska', 'servisni knizka', 'po servisu', 'nestocene', 'nestoceno']);
}

// #302 (Q: 4.25, A: 4.75, J: 3.75) — replace riddle completely with relatable Czech survey question
updateQuestion(302, {
  question: 'Která věc v domácnosti se porouchá vždycky v tu nejhorší chvíli?',
  tags: ['rodina', 'zabava'],
  answers: [
    {
      text: 'Pračka',
      points: 28,
      aliases: ['pracka', 'pračka', 'pracku', 'pračku', 'susicka', 'sušička'],
    },
    {
      text: 'Kotel / Topení',
      points: 22,
      aliases: ['kotel', 'topeni', 'topení', 'bojler', 'ohrivac vody', 'radiator', 'radiátor', 'tepla voda', 'plynovy kotel'],
    },
    {
      text: 'Internet / Wi-Fi',
      points: 18,
      aliases: ['internet', 'wifi', 'wi-fi', 'router', 'modem', 'sit', 'síť', 'pripojeni', 'připojení', 'signal', 'signál'],
    },
    {
      text: 'Lednice',
      points: 14,
      aliases: ['lednice', 'lednicka', 'lednička', 'mrazak', 'mrazák', 'chladnicka', 'chladnička'],
    },
    {
      text: 'Myčka',
      points: 10,
      aliases: ['mycka', 'myčka', 'mycka nadobi', 'myčka nádobí', 'umyvacka', 'myčka na nádobí'],
    },
    {
      text: 'Auto / Baterka',
      points: 8,
      aliases: ['auto', 'baterka', 'autobaterie', 'vuz', 'vůz', 'kolo', 'sekacka', 'sekačka', 'zachod', 'záchod', 'splachovac'],
    },
  ],
  answerHint: 'Spotřebič nebo vybavení, bez kterého se doma těžko obejdete',
  detailLevel: 3,
});

// #343 (Q: 3.67, A: 4.33, J: 2.67) — true once-a-year items (no skis/pool/tent)
updateQuestion(343, {
  answers: [
    {
      text: 'Vánoční stromek',
      points: 34,
      aliases: ['stromek', 'vanocni stromek', 'vánoční stromek', 'vanocni strom', 'vánoční strom', 'stromecek', 'stromeček', 'jedlicka', 'smrcek'],
    },
    {
      text: 'Pomlázka',
      points: 22,
      aliases: ['pomlazka', 'pomlázka', 'tatar', 'tatár', 'zilka', 'žilek', 'mrskacka', 'mrskačka', 'kraslice', 'velikonocni pomlazka'],
    },
    {
      text: 'Ohňostroj / Prskavky',
      points: 16,
      aliases: ['ohnostroj', 'ohňostroj', 'prskavky', 'prskavka', 'rachejtle', 'petardy', 'pyrotechnika', 'silvestrovsky ohnostroj'],
    },
    {
      text: 'Vánoční ozdoby / Výzdoba',
      points: 12,
      aliases: ['vanocni ozdoby', 'vánoční ozdoby', 'vanocni vyzdoba', 'vánoční výzdoba', 'ozdoby', 'vyzdoba', 'výzdoba', 'betlem', 'betlém', 'retez na stromek', 'banky', 'baňky', 'formicky', 'formičky', 'stojanek'],
    },
    {
      text: 'Adventní věnec / Kalendář',
      points: 9,
      aliases: ['adventni venec', 'adventní věnec', 'adventni kalendar', 'adventní kalendář', 'venec', 'věnec', 'advent'],
    },
    {
      text: 'Karnevalový kostým / Maska',
      points: 7,
      aliases: ['kostym', 'kostým', 'maska', 'karnevalovy kostym', 'prevlek', 'převlek', 'paruka', 'halloween kostym'],
    },
  ],
  answerHint: 'Předmět spojený s jedním konkrétním svátkem v roce',
  detailLevel: 4,
});

// #364 (Q: 2.00, A: 3.50) — add iconic Czech sweets
updateQuestion(364, {
  answers: [
    {
      text: 'České pivo',
      points: 32,
      aliases: ['pivo', 'ceske pivo', 'české pivo', 'plzen', 'plzeň', 'pilsner', 'prazdroj', 'budvar', 'pivni set'],
    },
    {
      text: 'Becherovka',
      points: 20,
      aliases: ['becherovka', 'becher', 'bylinny liker', 'karlovarska becherovka', 'becherovku', 'beton'],
    },
    {
      text: 'Slivovice',
      points: 16,
      aliases: ['slivovice', 'slivka', 'domaci slivovice', 'domácí pálenka', 'palenka', 'pálenka', 'merunkovice', 'hruskovice'],
    },
    {
      text: 'Lázeňské oplatky',
      points: 13,
      aliases: ['lazenske oplatky', 'lázeňské oplatky', 'oplatky', 'karlovarske oplatky', 'kolonada', 'kolonáda', 'oriskove oplatky'],
    },
    {
      text: 'Sladkosti / Studentská pečeť',
      points: 10,
      aliases: ['sladkosti', 'studentska pecet', 'studentská pečeť', 'cokolada', 'čokoláda', 'fidorka', 'kofila', 'lentilky', 'horalky', 'tatranky', 'pernik', 'perník'],
    },
    {
      text: 'Křišťálové sklo / Granát',
      points: 9,
      aliases: ['kristal', 'křišťál', 'kristalove sklo', 'křišťálové sklo', 'sklo', 'bohemia crystal', 'granat', 'granát', 'cesky granat', 'porcelan', 'porcelán', 'krtecek', 'krteček'],
    },
  ],
  answerHint: 'Tradiční český produkt, nápoj nebo pochoutka',
  detailLevel: 3,
});

// #433 (Q: 2.67, A: 4.33, J: 3.00) — balance negative + positive + richer aliases
updateQuestion(433, {
  answers: [
    {
      text: 'Potřebuji jinou velikost',
      points: 24,
      aliases: ['vetsi cislo', 'větší číslo', 'mensi cislo', 'menší číslo', 'jina velikost', 'jiná velikost', 'jinou velikost', 'je mi to male', 'je to male', 'je to velke', 'mala velikost', 'kratke', 'dlouhe', 'tesne'],
    },
    {
      text: 'To mi nesedí / Vypadá to divně',
      points: 20,
      aliases: ['vypada to divne', 'vypadá to divně', 'nesedi to', 'nesedí to', 'nesedi mi to', 'vypada to blbe', 'vypadá to blbě', 'je to hrozne', 'strasny strih', 'divna barva', 'neslusi mi to', 'hruza'],
    },
    {
      text: 'Je to drahé',
      points: 18,
      aliases: ['je to drahe', 'je to drahé', 'moc drahe', 'drahy', 'cena', 'to je raketa', 'za takove penize', 'nesmyslna cena', 'vazne to potrebuju', 'potrebuju to vubec'],
    },
    {
      text: 'To jsem přibral(a) / Do toho zhubnu',
      points: 16,
      aliases: ['pribral', 'přibral', 'pribrala', 'přibrala', 'jsem tlusty', 'jsem tlusta', 'tlustý', 'tlustá', 'musim zhubnout', 'zhubnu', 'do toho zhubnu', 'mam pupek', 'velke bricho'],
    },
    {
      text: 'Sluší mi to / To beru',
      points: 12,
      aliases: ['slusi mi to', 'sluší mi to', 'to se mi libi', 'to se mi líbí', 'beru to', 'super', 'vypada to skvele', 'konecne neco', 'vypadam dobre', 'dobre to sedi', 'parada'],
    },
    {
      text: 'Špatné světlo / Zrcadlo',
      points: 10,
      aliases: ['spatne svetlo', 'špatné světlo', 'ostre svetlo', 'blbe svetlo', 'zrcadlo', 'zrcadlo pridava', 'osvetleni', 'osvětlení', 'kabinka', 'tady je vedro', 'kde je prodavac', 'kde je prodavač'],
    },
  ],
  answerHint: 'Vnitřní reakce při zkoušení oblečení',
  detailLevel: 1,
});

// #469 (Q: 4.33, A: 4.33, J: 4.00) — reframe from UK/US perspective into Czech perspective
updateQuestion(469, {
  question: 'Který typický český domácí zvyk dodržuje doma skoro každý?',
  tags: ['rodina', 'zabava'],
  answers: [
    {
      text: 'Zouvání bot / Přezůvky',
      points: 36,
      aliases: ['zouvani', 'zouvání', 'zouvani bot', 'zouvání bot', 'prezuvky', 'přezůvky', 'papuce', 'papuče', 'backory', 'bačkory', 'pantofle', 'pantofle pro hosty', 'zout se'],
    },
    {
      text: 'Teplákovka / Oblečení na doma',
      points: 20,
      aliases: ['teplakovka', 'teplákovka', 'teplaky', 'tepláky', 'prevlekani doma', 'převlékání na doma', 'obleceni na doma', 'oblečení na doma', 'domaci ubor', 'domácí úbor', 'triko na doma'],
    },
    {
      text: 'Nedělní oběd / Polévka',
      points: 16,
      aliases: ['nedelni obed', 'nedělní oběd', 'polevka', 'polévka', 'vyvar', 'vývar', 'rizek', 'řízek', 'svickova', 'svíčková', 'obed s rodinou', 'obed ve dvanact'],
    },
    {
      text: 'Větrání ráno / Průvan',
      points: 12,
      aliases: ['vetrani', 'větrání', 'vyvetrat', 'vyvětrat', 'otevrene okno', 'pruvan', 'průvan', 'cerstvy vzduch', 'vetrani v zime'],
    },
    {
      text: 'Třídění odpadu',
      points: 9,
      aliases: ['trideni odpadu', 'třídění odpadu', 'trideni', 'třídění', 'plast a papir', 'pet lahve', 'igelitky', 'taska plna tasek', 'plastovy ubrus'],
    },
    {
      text: 'Káva nebo pivo u televize',
      points: 7,
      aliases: ['kava u televize', 'pivo u televize', 'televize vecer', 'zpravy v sedm', 'vecerni tv', 'kafe po obede', 'pohadka', 'papuce a tv'],
    },
  ],
  answerHint: 'Každodenní rituál nebo pravidlo v české domácnosti',
  detailLevel: 2,
});

// #576 (Q: 3.00, A: 3.67) — clean up merged fairy-tale pairs
updateQuestion(576, {
  answers: [
    {
      text: 'Krteček',
      points: 32,
      aliases: ['krtecek', 'krteček', 'krtek', 'krtka', 'krtkovi', 'maly krtek', 'malý krtek'],
    },
    {
      text: 'Popelka',
      points: 18,
      aliases: ['popelka', 'tri orisky pro popelku', 'tři oříšky pro popelku', 'popelku', 'popelky', 'tri orisky'],
    },
    {
      text: 'Pat a Mat',
      points: 15,
      aliases: ['pat a mat', 'a je to', 'kutilove', 'kutilové', 'pat', 'mat'],
    },
    {
      text: 'Bob a Bobek',
      points: 12,
      aliases: ['bob a bobek', 'kralici z klobouku', 'králíci z klobouku', 'bob', 'bobek', 'boba a bobka'],
    },
    {
      text: 'Rumcajs',
      points: 9,
      aliases: ['rumcajs', 'manka', 'cipisek', 'cipísek', 'loupeznik rumcajs', 'kremilek a vochomurka', 'křemílek a vochomůrka', 'rakosnicek', 'rákosníček'],
    },
    {
      text: 'Večerníček / Maxipes Fík',
      points: 8,
      aliases: ['vecernicek', 'večerníček', 'maxipes fik', 'maxipes fík', 'fik', 'fík', 'spejbl a hurvinek', 'hurvinek', 'hurvínek', 'mach a sebestova'],
    },
    {
      text: 'Červená Karkulka',
      points: 6,
      aliases: ['cervena karkulka', 'červená karkulka', 'karkulka', 'hloupy honza', 'hloupý honza', 'honza', 'pernikova chaloupka'],
    },
  ],
  answerHint: 'Konkrétní známá česká pohádková bytost',
  detailLevel: 5,
});

// ===================================================================
// 3. CZECHIZE & AUDIT ALL 23 UNPLAYED r/AskEurope — Reddit QUESTIONS
// ===================================================================

updateQuestion(451, {
  question: 'Co si Češi nejčastěji naberou na snídani na hotelovém bufetu?',
});

updateQuestion(452, {
  question: 'Které zahraniční jídlo si Češi nejraději dají na dovolené v cizině?',
});

updateQuestion(453, {
  question: 'Jaké pravidlo v sauně nebo na bazénu by měl dodržovat každý?',
});

updateQuestion(454, {
  question: 'Co Čechy nejvíc překvapí nebo štve v restauracích v zahraničí?',
  answers: [
    { text: 'Placená voda', points: 28, aliases: ['placena voda', 'voda za penize', 'draha voda', 'bez kohoutkove vody', 'voda', 'zpoplatnena voda'] },
    { text: 'Vysoké ceny', points: 24, aliases: ['vysoke ceny', 'vysoké ceny', 'draho', 'ceny', 'predrazene', 'předražené', 'drahe jidlo'] },
    { text: 'Povinné / Vysoké spropitné', points: 18, aliases: ['spropitne', 'spropitné', 'dysko', 'dýško', 'povinne dysko', 'couvert', 'service charge', 'tip'] },
    { text: 'Malé porce', points: 12, aliases: ['male porce', 'malé porce', 'malo jidla', 'málo jídla', 'hlad', 'drobne porce'] },
    { text: 'Platba jen hotově / kartou', points: 10, aliases: ['hotovost', 'jen hotove', 'neberou kartu', 'placeni hotove', 'bez karty', 'jen kartou'] },
    { text: 'Jazyková bariéra / Menu', points: 8, aliases: ['jazyk', 'nerozumi', 'cizi jazyk', 'menu bez obrazku', 'jidelni listek', 'dlouhe cekani', 'cekani na ucet', 'pomalá obsluha'] },
  ],
  answerHint: 'Rozdíl nebo nepříjemnost u stolu oproti českým zvyklostem',
  detailLevel: 2,
});

updateQuestion(455, {
  question: 'Podle čeho při návratu z dovolené hned poznáte, že jste zpátky v Česku?',
  answers: [
    { text: 'České nápisy / Jazyk', points: 28, aliases: ['ceske napisy', 'české nápisy', 'cestina', 'čeština', 'jazyk', 'cedule', 'znacky', 'billboardy'] },
    { text: 'Dálnice D1 / Stav silnic', points: 22, aliases: ['d1', 'dalnice', 'dálnice', 'diry na silnici', 'díry', 'stav silnic', 'rozbite silnice', 'kolony', 'kameny na ceste'] },
    { text: 'Hospody a pivo', points: 18, aliases: ['hospody', 'hospoda', 'pivo', 'levne pivo', 'ceske pivo', 'plzen', 'pivnice', 'točené pivo'] },
    { text: 'Paneláky / České vesnice', points: 12, aliases: ['panelaky', 'paneláky', 'vesnice', 'cervene strechy', 'domy', 'sidliste', 'sídliště', 'architektura', 'krajina'] },
    { text: 'Ceny / Koruny', points: 11, aliases: ['koruny', 'ceny', 'levneji', 'ceske koruny', 'kč', 'kc', 'platba v korunach'] },
    { text: 'Zamračené obličeje / Počasí', points: 9, aliases: ['zamracene obliceje', 'zamračené obličeje', 'nalada lidi', 'nálada lidí', 'nevrli lide', 'pocasi', 'počasí', 'zima', 'dest'] },
  ],
  answerHint: 'Typický znak domova hned za hranicemi',
  detailLevel: 2,
});

updateQuestion(456, {
  question: 'Co si Češi nejčastěji koupí k jídlu „do ruky“ na ulici?',
  answers: [
    { text: 'Kebab', points: 30, aliases: ['kebab', 'doner', 'döner', 'durum', 'dürüm', 'kebab v pita', 'gyros'] },
    { text: 'Párek v rohlíku', points: 22, aliases: ['parek v rohliku', 'párek v rohlíku', 'hot dog', 'hotdog', 'parek', 'párek'] },
    { text: 'Pizza do ruky', points: 16, aliases: ['pizza', 'pizza do ruky', 'kousek pizzy', 'slice pizzy', 'pizzu', 'pizza slice'] },
    { text: 'Burger', points: 12, aliases: ['burger', 'hamburger', 'cheeseburger', 'burgr', 'smash burger', 'burgry'] },
    { text: 'Bageta / Chlebíček', points: 11, aliases: ['bageta', 'oblozena bageta', 'sendvic', 'sendvič', 'chlebicek', 'chlebíček', 'rohlik'] },
    { text: 'Langoš / Klobása', points: 9, aliases: ['langos', 'langoš', 'klobasa', 'klobása', 'hranolky', 'bramborak', 'bramborák', 'smazak'] },
  ],
  answerHint: 'Rychlé pouliční jídlo ze stánku nebo okénka',
  detailLevel: 3,
});

updateQuestion(458, {
  question: 'Jaké pečivo nesmí chybět v pořádné české pekárně?',
  answers: [
    { text: 'Rohlík', points: 30, aliases: ['rohlik', 'rohlík', 'rohliky', 'rohlíky', 'tukovy rohlik', 'kruhlik'] },
    { text: 'Chleba', points: 26, aliases: ['chleba', 'chleb', 'chléb', 'bochnik', 'bochník', 'sumava', 'kvaskovy chleba', 'kváskový chléb'] },
    { text: 'Houska', points: 16, aliases: ['houska', 'housky', 'kaiserka', 'bulkova', 'pletýnka', 'pletynka'] },
    { text: 'Koláč / Buchta', points: 12, aliases: ['kolac', 'koláč', 'kolace', 'koláče', 'buchta', 'buchty', 'tvarohovy kolac', 'makovy kolac', 'vanocka', 'vánočka'] },
    { text: 'Kobliha', points: 9, aliases: ['kobliha', 'koblihy', 'koblizek', 'koblížek', 'donut', 's marmeladou'] },
    { text: 'Croissant / Bageta', points: 7, aliases: ['croissant', 'kroasant', 'bageta', 'preclik', 'preclík', 'loupak', 'loupák'] },
  ],
  answerHint: 'Typický slaný nebo sladký kus pečiva z pultu',
  detailLevel: 3,
});

updateQuestion(460, {
  question: 'Co si Češi nejčastěji dávají na palačinky?',
  answers: [
    { text: 'Marmeláda / Džem', points: 30, aliases: ['marmelada', 'marmeláda', 'dzem', 'džem', 'povidla', 'jahodova marmelada', 'merunkova'] },
    { text: 'Nutella / Čokoláda', points: 26, aliases: ['nutella', 'nutela', 'cokolada', 'čokoláda', 'cokopoleva', 'pomazanka'] },
    { text: 'Tvaroh', points: 16, aliases: ['tvaroh', 'tvarohova napln', 'tvarohem', 'oslazeny tvaroh', 'oslazený tvaroh', 'tvarohovy krem'] },
    { text: 'Šlehačka', points: 12, aliases: ['slehacka', 'šlehačka', 'slehackou', 'šlehačkou', 'slehacka ve spreji', 'vyšlehaná smetana'] },
    { text: 'Ovoce / Banán', points: 9, aliases: ['ovoce', 'banan', 'banán', 'jahody', 'maliny', 'boruvky', 'borůvky', 'jablka'] },
    { text: 'Cukr se skořicí / Granko', points: 7, aliases: ['cukr', 'skorice', 'skořice', 'cukr se skorici', 'granko', 'kakao', 'javorovy sirup', 'med', 'zmrzlina'] },
  ],
  answerHint: 'Oblíbený doplněk na horkou tenkou placku',
  detailLevel: 3,
});

updateQuestion(461, {
  question: 'Jaká je největší výhoda cestování vlakem oproti autu?',
});

updateQuestion(463, {
  question: 'Kam Češi nejčastěji vyrazí o státním svátku, když jsou velké obchody zavřené?',
  answers: [
    { text: 'Na výlet / Do přírody', points: 32, aliases: ['vylet', 'výlet', 'priroda', 'příroda', 'do lesa', 'hory', 'prochazka', 'procházka', 'na tury'] },
    { text: 'Na návštěvu k rodině', points: 22, aliases: ['navsteva', 'návštěva', 'rodina', 'babicka', 'babička', 'rodice', 'rodiče', 'na obed'] },
    { text: 'Na chatu / Chalupu', points: 18, aliases: ['chata', 'chalupa', 'na chatu', 'na chalupu', 'zahrada', 'na zahradu'] },
    { text: 'Do hospody / Kavárny', points: 12, aliases: ['hospoda', 'kavarna', 'kavárna', 'restaurace', 'pivo', 'kafe', 'cukrárna', 'cukrarna'] },
    { text: 'Do Vietnamky / Na benzínku', points: 9, aliases: ['vietnamka', 'vecirka', 'večerka', 'benzinka', 'benzínka', 'pumpa', 'maly obchod', 'otevreny obchod'] },
    { text: 'Zůstanou doma u televize', points: 7, aliases: ['doma', 'televize', 'tv', 'gauc', 'gauč', 'nikam', 'odpocinek', 'odpočinek', 'film', 'serial'] },
  ],
  answerHint: 'Místo nebo plán na volný den se zavřenými supermarkety',
  detailLevel: 2,
});

updateQuestion(464, {
  question: 'Jakou drobnost nesou Češi hostiteli, když přijdou na návštěvu?',
});

updateQuestion(466, {
  question: 'Který jedlý nebo pitný suvenýr si Češi nejčastěji vozí z dovolené v cizině?',
});

updateQuestion(467, {
  question: 'Co turisté nejčastěji dělají u slavné památky, aby měli „ideální fotku“?',
});

updateQuestion(470, {
  question: 'Který kuchyňský spotřebič nebo pomocníka používají Češi skoro každý den?',
  answers: [
    { text: 'Rychlovarná konvice', points: 32, aliases: ['konvice', 'rychlovarna konvice', 'rychlovarná konvice', 'varná konvice', 'varna konvice', 'varnik'] },
    { text: 'Lednice', points: 20, aliases: ['lednice', 'lednicka', 'lednička', 'chladnicka', 'chladnička', 'mrazak'] },
    { text: 'Kávovar', points: 16, aliases: ['kavovar', 'kávovar', 'presovac', 'přesovač', 'espresso', 'kavovy automat', 'kafe stroj'] },
    { text: 'Mikrovlnka', points: 14, aliases: ['mikrovlnka', 'mikrovlnna trouba', 'mikrovlnná trouba', 'mikrovlna', 'mikrovlnku', 'mw'] },
    { text: 'Sporák / Trouba', points: 10, aliases: ['sporak', 'sporák', 'trouba', 'varna deska', 'varná deska', 'indukce', 'plynak'] },
    { text: 'Myčka', points: 8, aliases: ['mycka', 'myčka', 'mycka nadobi', 'myčka nádobí', 'toustovac', 'toustovač', 'topinkovac', 'mixer'] },
  ],
  answerHint: 'Elektrický přístroj, který stojí v skoro každé kuchyni',
  detailLevel: 3,
});

updateQuestion(472, {
  question: 'Které zahraniční město v Evropě patří mezi nejoblíbenější cíle Čechů na víkend?',
});

updateQuestion(474, {
  question: 'Jaký zákusek nebo dort si Češi nejčastěji dají v cukrárně či kavárně?',
  answers: [
    { text: 'Větrník', points: 28, aliases: ['vetrnik', 'větrník', 'karamelovy vetrnik', 'venecek', 'věneček', 'vetrniky'] },
    { text: 'Cheesecake', points: 20, aliases: ['cheesecake', 'chizkejk', 'cizkejk', 'tvarohovy dort', 'tvarohový dort', 'cheesecaky'] },
    { text: 'Tiramisu', points: 16, aliases: ['tiramisu', 'tirami su', 'tiramissu', 'italsky dezert', 'kávový dezert', 'tiramisu dort'] },
    { text: 'Medovník', points: 14, aliases: ['medovnik', 'medovník', 'marlenka', 'medovy dort', 'medový dort', 'medovnikovy dort'] },
    { text: 'Jablečný štrúdl', points: 12, aliases: ['strudl', 'štrúdl', 'jablecny strudl', 'jablečný štrúdl', 'zavin', 'závin', 'jablecny zavin'] },
    { text: 'Indiánek / Rakvička', points: 10, aliases: ['indianek', 'indiánek', 'rakvicka', 'rakvička', 'spicka', 'špička', 'kremrole', 'sachr', 'sacher', 'punčák', 'puncak'] },
  ],
  answerHint: 'Oblíbený sladký kousek z vitríny',
  detailLevel: 3,
});

updateQuestion(475, {
  question: 'Co si Češi nejčastěji spletou nebo špatně odhadnou na dovolené v cizině?',
});

// ===================================================================
// 4. AUDIT & CZECHIZE UNPLAYED Familienduell DE QUESTIONS (NO "Jmenujte něco...")
// ===================================================================

// #301 — replace riddle "něco, co se dá natáhnout nebo napnout" with fresh non-duplicate Czech survey question
updateQuestion(301, {
  question: 'Co lidé nejčastěji udělají hned první den po výplatě?',
  tags: ['rodina', 'zabava'],
  answers: [
    { text: 'Zaplatí účty / Nájem', points: 32, aliases: ['ucty', 'účty', 'najem', 'nájem', 'slozenky', 'složenky', 'hypoteka', 'hypotéka', 'inkaso', 'poplatky', 'zaplatit bydleni'] },
    { text: 'Udělají velký nákup', points: 22, aliases: ['nakup', 'nákup', 'velky nakup', 'velký nákup', 'jidlo', 'jídlo', 'do obchodu', 'zasoby', 'zásoby', 'plna lednice'] },
    { text: 'Koupí si něco pro radost', points: 18, aliases: ['radost', 'pro radost', 'obleceni', 'oblečení', 'odmena', 'odměna', 'darek sobe', 'neco pekneho', 'eshop', 'boty'] },
    { text: 'Jdou na dobré jídlo / Do hospody', points: 12, aliases: ['restaurace', 'hospoda', 'pivo', 'na pivo', 'vecere', 'večeře', 'dobre jidlo', 'dobré jídlo', 'oslava', 'drink'] },
    { text: 'Pošlou část na spoření', points: 10, aliases: ['sporeni', 'spoření', 'uspory', 'úspory', 'odlozi', 'odloží', 'investice', 'sporici ucet', 'na horsi casy', 'usetri'] },
    { text: 'Splácí dluhy / Kreditku', points: 6, aliases: ['dluhy', 'kreditka', 'pujcka', 'půjčka', 'kontokorent', 'splatka', 'splátka', 'vrati penize'] },
  ],
  answerHint: 'První rozhodnutí s novými financemi na začátku měsíce',
  detailLevel: 2,
});

updateQuestion(303, { question: 'Jaké kulaté jídlo nebo ovoce vás napadne jako první?' });
updateQuestion(305, { question: 'Co musíte před použitím vždycky dobře protřepat?' });
updateQuestion(306, { question: 'Co se bez problémů smí pít, i když sedíte za volantem?' });
updateQuestion(308, {
  question: 'Co v domácnosti nebo kolem vás může snadno prasknout?',
  answers: [
    { text: 'Balónek', points: 31, aliases: ['balonek', 'balónek', 'balonky', 'nafukovaci balonek', 'balón', 'balon'] },
    { text: 'Žárovka', points: 20, aliases: ['zarovka', 'žárovka', 'zarovky', 'svetlo', 'lampa', 'světlo'] },
    { text: 'Pneumatika / Duše', points: 16, aliases: ['pneumatika', 'pneu', 'guma', 'kolo', 'duse', 'duše', 'pichnuti'] },
    { text: 'Sklenička / Sklo', points: 12, aliases: ['sklenicka', 'sklenička', 'sklo', 'talir', 'talíř', 'hrnek', 'vaza', 'váza', 'okno'] },
    { text: 'Bublina', points: 11, aliases: ['bublina', 'bublifuk', 'mydlova bublina', 'zvykacka', 'žvýkačka', 'bubliny'] },
    { text: 'Potrubí / Nervy', points: 10, aliases: ['potrubi', 'potrubí', 'trubka', 'hadice', 'nervy', 'kalhoty', 'svy', 'švy', 'zip'] },
  ],
});
updateQuestion(309, { question: 'Z čeho má pes největší radost?' });
updateQuestion(310, { question: 'Jaké ovoce nebo zeleninu musíte před jídlem vždy oloupat?' });
updateQuestion(311, { question: 'Kterou část těla má člověk ve dvou kusech?' });
updateQuestion(314, { question: 'Co najdete skoro v každém hotelovém pokoji?' });
updateQuestion(315, {
  question: 'Co lidé nejčastěji nosí na krku?',
  answers: [
    { text: 'Šála', points: 32, aliases: ['sala', 'šála', 'salu', 'šálu', 'nakrcnik', 'nákrčník', 'satek', 'šátek'] },
    { text: 'Řetízek', points: 25, aliases: ['retizek', 'řetízek', 'retez', 'řetěz', 'privesek', 'přívěsek', 'zlaty retizek'] },
    { text: 'Kravata', points: 19, aliases: ['kravata', 'kravatu', 'vazanka', 'vázanka', 'kravaty', 'k obleku'] },
    { text: 'Náhrdelník', points: 11, aliases: ['nahrdelnik', 'náhrdelník', 'korale', 'korále', 'perly', 'náhrdelníky'] },
    { text: 'Motýlek', points: 7, aliases: ['motylek', 'motýlek', 'motylka', 'motýlka', 'motylek ke košili', 'motyl'] },
    { text: 'Sluchátka / Visačka', points: 6, aliases: ['sluchatka', 'sluchátka', 'bryle', 'brýle', 'snurka', 'šňůrka', 'visacka', 'visačka', 'karticka', 'karta', 'klice'] },
  ],
});
updateQuestion(317, { question: 'Co si lidé nejčastěji schovávají na památku z dětství?' });
updateQuestion(318, { question: 'Co lidé nejčastěji dělají v noci na diskotéce nebo v klubu?' });
updateQuestion(319, { question: 'Co si lidé nejčastěji kupují z prodejního automatu?' });
updateQuestion(321, { question: 'Co má typicky žlutou barvu (kromě ovoce)?' });
updateQuestion(322, {
  question: 'Co lidé nejčastěji křičí při jízdě na horské dráze?',
  answers: [
    { text: 'Pomoc!', points: 28, aliases: ['pomoc', 'pomoooc', 'pomozte', 'zachrante me', 'zastavte to', 'chci dolu'] },
    { text: 'Ááá! / Křik', points: 22, aliases: ['aaa', 'ááá', 'krik', 'křik', 'jev', 'juchů', 'juchu', 'wau', 'wow', 'jeee'] },
    { text: 'Maminko! / Mami!', points: 18, aliases: ['maminko', 'mami', 'mama', 'máma', 'tatinku', 'tati'] },
    { text: 'Sakra! / Nadávky', points: 14, aliases: ['sakra', 'kurva', 'do prdele', 'ty vole', 'kurnik', 'sakra prace', 'nadavky', 'nadávky', 'doprčic'] },
    { text: 'Ježíši! / Bože!', points: 10, aliases: ['jezisi', 'ježíši', 'jezis', 'ježíš', 'boze', 'bože', 'pane boze', 'omfg', 'jezismarja'] },
    { text: 'Super! / Ještě jednou!', points: 8, aliases: ['super', 'parada', 'paráda', 'uzasne', 'úžasné', 'jeste jednou', 'ještě jednou', 'znova', 'jo', 'bomba'] },
  ],
});
updateQuestion(323, { question: 'Kterou věc lidé během dne otevírají skoro každou chvíli?' });
updateQuestion(324, { question: 'Co má zaručeně po ruce nebo v kapse správný kouzelník?' });
updateQuestion(325, {
  question: 'Jaké jídlo se v Česku nejčastěji jí rukama?',
  answers: [
    { text: 'Pizza', points: 33, aliases: ['pizza', 'pizzu', 'kousek pizzy', 'slice', 'pizzy', 'margherita'] },
    { text: 'Hamburger', points: 25, aliases: ['hamburger', 'burger', 'cheeseburger', 'burgr', 'burgry', 'hamburgery'] },
    { text: 'Kuře / Křidélka', points: 14, aliases: ['kure', 'kuře', 'kridelka', 'křidélka', 'kureci stehno', 'palicky'] },
    { text: 'Hranolky', points: 11, aliases: ['hranolky', 'hranolek', 'bramburky', 'chipsy', 'hrancle', 'fritky'] },
    { text: 'Chleba / Rohlík', points: 10, aliases: ['chleba', 'rohlik', 'rohlík', 'pecivo', 'pečivo', 'chlebicek', 'topinka', 'toust', 'bageta'] },
    { text: 'Párek v rohlíku / Langoš', points: 7, aliases: ['parek v rohliku', 'párek v rohlíku', 'hot dog', 'hotdog', 'langos', 'langoš', 'kebab', 'rizecky', 'řízečky', 'řízek'] },
  ],
});
updateQuestion(326, { question: 'Jaké slovo zaručeně uslyšíte od komentátora fotbalu?' });
// De-duplicate #328 from #457 (souvenirs from hotel)
updateQuestion(328, {
  question: 'Co lidé nejčastěji zapomenou na hotelovém pokoji při odjezdu?',
  answers: [
    { text: 'Nabíječka', points: 34, aliases: ['nabijecka', 'nabíječka', 'kabel', 'nabijecku', 'nabíječku', 'adaptér', 'adapter'] },
    { text: 'Zubní kartáček / Pasta', points: 20, aliases: ['kartacek', 'kartáček', 'zubni kartacek', 'pasta', 'zubni pasta', 'hreben', 'kosmetika'] },
    { text: 'Ponožky / Spodní prádlo', points: 16, aliases: ['ponozky', 'ponožky', 'pradlo', 'prádlo', 'spodni pradlo', 'trenky', 'kalhotky', 'obleceni'] },
    { text: 'Pyžamo / Tričko', points: 12, aliases: ['pyzamo', 'pyžamo', 'tricko', 'tričko', 'kosile', 'svetr', 'bunda'] },
    { text: 'Brýle / Sluchátka', points: 10, aliases: ['bryle', 'brýle', 'slunecni bryle', 'sluchatka', 'sluchátka', 'hodinky', 'sperky', 'sperk'] },
    { text: 'Doklady / Pas', points: 8, aliases: ['doklady', 'pas', 'obcanka', 'občanka', 'penezenka', 'peněženka', 'klice', 'klíče', 'kniha', 'karta'] },
  ],
  answerHint: 'Osobní věc, kterou si člověk nevšimne při balení kufru',
  detailLevel: 3,
});
updateQuestion(329, { question: 'Jaký motiv si lidé nejčastěji nechávají vytetovat?' });
updateQuestion(330, { question: 'Co krásně voní, i když se to vůbec nedá jíst?' });

// ===================================================================
// 5. POLISH 5 proti 5 SK/CZ (#333, #341) & r/FragReddit DE (#479, #486, #497, #500)
// ===================================================================
updateQuestion(333, { question: 'Jaké zvíře nejčastěji uvidíte na české farmě nebo statku?' });
updateQuestion(341, { question: 'Co zaručeně najdete na stadionu při velkém zápase?' });

updateQuestion(479, { question: 'Jakou věc lidé nejčastěji prodávají nebo loví na bazaru či bleším trhu?' });
{
  const q486 = byId.get(486);
  addAliases(q486, 'Chipsy', ['slane', 'slané', 'bramburky', 'brambůrky', 'tycinky', 'tyčinky', 'orisky', 'oříšky', 'kreker']);
  const q497 = byId.get(497);
  addAliases(q497, 'Ubrousky', ['papir', 'papírové ubrousky', 'toaletni papir', 'vlhcene ubrousky']);
  const q500 = byId.get(500);
  if (q500) {
    const champ = q500.answers.find((a) => /Šampaňské/i.test(a.text));
    if (champ) {
      champ.text = 'Šampaňské / Sekt';
      addAliases(q500, 'Šampaňské', ['sekt', 'bohemia sekt', 'bohemka', 'sampus', 'šampus', 'sumpus']);
      champ.aliases = champ.aliases.filter((al) => !/šumiv|sumiv/i.test(al));
    }
  }
}

// ===================================================================
// 5b. TRANSFORM RIDDLE-LIKE Familienduell DE (8 Qs) & r/FragReddit DE (17 Qs)
// ===================================================================

// --- A. Familienduell DE riddles -> natural Czech "Co podle Čechů...?" ---
updateQuestion(303, {
  question: 'Jakou sladkou snídani si Češi nejraději dají o víkendu?',
  tags: ['rodina', 'jidlo'],
  answers: [
    { text: 'Palačinky / Lívance', points: 30, aliases: ['palacinky', 'palačinky', 'livance', 'lívance', 'palacinka', 'palačinka', 'livanec'] },
    { text: 'Vánočka s máslem', points: 22, aliases: ['vanocka', 'vánočka', 'vanocku', 'vánočku', 'mazanec', 'vanocka s marmeladou', 'vanocka s kakaem'] },
    { text: 'Koláč / Buchta', points: 16, aliases: ['kolac', 'koláč', 'buchta', 'buchty', 'kolace', 'koláče', 'babovka', 'bábovka', 'strudl', 'štrúdl'] },
    { text: 'Ovesná kaše / Müsli', points: 13, aliases: ['ovesna kase', 'ovesná kaše', 'kase', 'kaše', 'musli', 'müsli', 'granola', 'cerealie', 'cereálie', 'krupicova kase'] },
    { text: 'Croissant / Loupák', points: 11, aliases: ['croissant', 'kroasant', 'loupak', 'loupák', 'rohlik s maslem', 'rohlik s marmeladou', 'makovka', 'sladke pecivo'] },
    { text: 'Kobliha / Donut', points: 8, aliases: ['kobliha', 'koblihy', 'donut', 'donuty', 'koblizek', 'koblížek', 'vafle', 'waffle'] },
  ],
  answerHint: 'Sladký ranní pokrm na volný den',
  detailLevel: 3,
});

updateQuestion(305, {
  question: 'Jakou studenou omáčku nebo dochucovadlo mají Češi v lednici skoro vždycky?',
  tags: ['rodina', 'jidlo'],
  answers: [
    { text: 'Hořčice', points: 30, aliases: ['horcice', 'hořčice', 'plnotucna horcice', 'kremzska', 'kremžská', 'dijonska', 'plnotucna'] },
    { text: 'Kečup', points: 28, aliases: ['kecup', 'kečup', 'sladky kecup', 'ostry kecup', 'heinz', 'otma'] },
    { text: 'Tatarská omáčka', points: 20, aliases: ['tatarka', 'tatarska omacka', 'tatarská omáčka', 'tatarskou', 'hellmanns', 'boneco'] },
    { text: 'Majonéza', points: 10, aliases: ['majoneza', 'majonéza', 'majolka', 'majonezu', 'majonézu', 'salad dressing'] },
    { text: 'Sójová omáčka / Maggi', points: 6, aliases: ['sojovka', 'sojova omacka', 'sójová omáčka', 'maggi', 'worcester', 'tekute koreni', 'sojovku'] },
    { text: 'Chilli / BBQ omáčka', points: 6, aliases: ['chilli', 'sriracha', 'bbq', 'barbecue', 'grilovaci omacka', 'tabasco', 'pálivá omáčka', 'paliva omacka'] },
  ],
  answerHint: 'Běžná láhev nebo sklenička ve dveřích chladničky',
  detailLevel: 4,
});

updateQuestion(308, {
  question: 'Kvůli čemu Čechům doma nebo v práci nejčastěji rupnou nervy?',
  tags: ['rodina', 'zivot'],
  answers: [
    { text: 'Pomalý internet / Počítač', points: 26, aliases: ['internet', 'pomaly internet', 'wifi', 'pocitac', 'počítač', 'pc', 'sekani', 'sekání', 'vypadek', 'výpadek', 'tiskarna'] },
    { text: 'Hluční sousedi / Děti', points: 22, aliases: ['sousedi', 'hlucni sousedi', 'hluční sousedi', 'deti', 'děti', 'hluk', 'kraval', 'kravál', 'vrtani', 'vrtání', 'stekani'] },
    { text: 'Nepořádek / Špinavé nádobí', points: 18, aliases: ['neporadek', 'nepořádek', 'bordel', 'nadobi', 'nádobí', 'spinave nadobi', 'uklid', 'úklid', 'pohazene veci'] },
    { text: 'Šéf / Kolegové', points: 14, aliases: ['sef', 'šéf', 'kolegove', 'kolegové', 'kolega', 'prace', 'práce', 'meeting', 'porada', 'zakaznik', 'zákazník'] },
    { text: 'Dopravní zácpa / Řidiči', points: 12, aliases: ['kolona', 'zacpa', 'zácpa', 'dopravni zacpa', 'ridici', 'řidiči', 'doprava', 'silnice', 'd1', 'parkovani'] },
    { text: 'Zdražování / Účty', points: 8, aliases: ['zdrazovani', 'zdražování', 'ceny', 'ucty', 'účty', 'penize', 'peníze', 'slozenky', 'složenky', 'inflace', 'dane'] },
  ],
  answerHint: 'Každodenní zdroj stresu a podráždění',
  detailLevel: 2,
});

updateQuestion(310, {
  question: 'Který domácí spotřebič podle průzkumů spotřebuje v české domácnosti nejvíc elektřiny?',
  primarySource: 'ČEZ / Vyplňto.cz',
  tags: ['rodina', 'zivot'],
  answers: [
    { text: 'Lednice / Mrazák', points: 28, aliases: ['lednice', 'lednicka', 'lednička', 'mrazak', 'mrazák', 'chladnicka', 'chladnička', 'mraznička'] },
    { text: 'Bojler / Ohřev vody', points: 22, aliases: ['bojler', 'ohrivac vody', 'ohřívač vody', 'ohrev vody', 'ohřev vody', 'tepla voda', 'elektricky bojler'] },
    { text: 'Pračka / Sušička', points: 18, aliases: ['pracka', 'pračka', 'susicka', 'sušička', 'pracka se susickou', 'automaticka pracka', 'sušička prádla'] },
    { text: 'Trouba / Sporák', points: 13, aliases: ['trouba', 'sporak', 'sporák', 'indukce', 'varna deska', 'varná deska', 'elektricka trouba', 'sklokeramika'] },
    { text: 'Myčka', points: 10, aliases: ['mycka', 'myčka', 'mycka nadobi', 'myčka nádobí', 'umyvacka', 'myčka na nádobí'] },
    { text: 'Televize / Počítač', points: 9, aliases: ['televize', 'tv', 'pocitac', 'počítač', 'pc', 'konvice', 'rychlovarna konvice', 'klimatizace', 'topeni'] },
  ],
  answerHint: 'Běžný elektrický pomocník zapojený doma do zásuvky',
  detailLevel: 3,
});

updateQuestion(311, {
  question: 'Která část těla Čechy po třicítce bolí úplně nejčastěji?',
  tags: ['rodina', 'zivot'],
  answers: [
    { text: 'Záda / Bedra', points: 38, aliases: ['zada', 'záda', 'bedra', 'krice', 'kříže', 'pater', 'páteř', 'houser', 'spodni zada', 'lumbago'] },
    { text: 'Kolena', points: 20, aliases: ['kolena', 'koleno', 'v kolenou', 'meniskus', 'kloub v koleni', 'klouby kolena'] },
    { text: 'Hlava', points: 15, aliases: ['hlava', 'migrena', 'migréna', 'bolest hlavy', 'hlavy', 'hlavou'] },
    { text: 'Krční páteř / Šíje', points: 12, aliases: ['krcni pater', 'krční páteř', 'krk', 'sije', 'šíje', 'zablokovany krk', 'zatuhly krk'] },
    { text: 'Ramena / Klouby', points: 9, aliases: ['ramena', 'rameno', 'klouby', 'kycle', 'kyčle', 'loket', 'zapesti', 'zápěstí'] },
    { text: 'Nohy / Chodidla', points: 6, aliases: ['nohy', 'noha', 'chodidla', 'kotnik', 'kotník', 'lytka', 'lýtka', 'paty', 'zuby'] },
  ],
  answerHint: 'Místo na lidském těle spojené s věkem a sezením',
  detailLevel: 4,
});

updateQuestion(321, {
  question: 'Jaký sýr si Češi nejčastěji kupují domů na chleba nebo k vínu?',
  tags: ['rodina', 'jidlo'],
  answers: [
    { text: 'Eidam', points: 34, aliases: ['eidam', 'edam', 'cihla', 'platkovy eidam', 'eidam 30', 'eidam 45', 'třicítka'] },
    { text: 'Hermelín', points: 22, aliases: ['hermelin', 'hermelín', 'camembert', 'nakladany hermelin', 'sedlcansky', 'kral syru', 'král sýrů'] },
    { text: 'Niva', points: 15, aliases: ['niva', 'modry syr', 'modrý sýr', 'plisnovy syr', 'plísňový sýr', 'roquefort', 'zlatá niva'] },
    { text: 'Gouda', points: 12, aliases: ['gouda', 'gauda', 'hollandsky syr', 'holandský sýr', 'emental', 'ementál', 'čedar', 'cedar'] },
    { text: 'Taveňák / Tvarůžky', points: 10, aliases: ['tavenak', 'taveňák', 'taveny syr', 'tavený sýr', 'apetito', 'bambino', 'tvaruzky', 'tvarůžky', 'syrecky', 'syrečky', 'olomoucke tvaruzky', 'lucina', 'vesela krava'] },
    { text: 'Mozzarella', points: 7, aliases: ['mozzarella', 'mozarela', 'mozzarela', 'parmazan', 'parmazán', 'parmezan', 'feta', 'balkansky syr'] },
  ],
  answerHint: 'Konkrétní mléčný výrobek z chladicího pultu',
  detailLevel: 5,
});

updateQuestion(324, {
  question: 'Co podle Čechů nesmí chybět v kufru auta pro případ nouze?',
  tags: ['rodina', 'zivot'],
  answers: [
    { text: 'Lékárnička', points: 32, aliases: ['lekarnicka', 'lékárnička', 'lekarnicku', 'lékárničku', 'prvni pomoc', 'autolekarnicka', 'obvaz'] },
    { text: 'Rezerva / Lepicí sada', points: 22, aliases: ['rezerva', 'nahradni kolo', 'náhradní kolo', 'lepici sada', 'lepicí sada', 'hever', 'zvedak', 'kompresor', 'dojezdove kolo'] },
    { text: 'Reflexní vesta', points: 17, aliases: ['vesta', 'reflexni vesta', 'reflexní vesta', 'zluta vesta', 'žlutá vesta', 'oranzova vesta', 'reflexni'] },
    { text: 'Výstražný trojúhelník', points: 13, aliases: ['trojuhelnik', 'trojúhelník', 'vystrazny trojuhelnik', 'výstražný trojúhelník', 'reflexni trojuhelnik', 'cerveny trojuhelnik'] },
    { text: 'Startovací kabely', points: 9, aliases: ['kabely', 'startovaci kabely', 'startovací kabely', 'tazne lano', 'tažné lano', 'lano', 'baterka', 'svitilna'] },
    { text: 'Škrabka / Smetáček', points: 7, aliases: ['skrabka', 'škrabka', 'smetacek', 'smetáček', 'dečka', 'deka', 'voda', 'kanystr', 'naradi', 'nářadí', 'hasici pristroj'] },
  ],
  answerHint: 'Povinná nebo praktická součást výbavy vozidla',
  detailLevel: 4,
});

updateQuestion(330, {
  question: 'Která vůně Čechům okamžitě připomene domov nebo dětství?',
  tags: ['rodina', 'zivot'],
  answers: [
    { text: 'Čerstvé pečivo / Buchty', points: 30, aliases: ['buchty', 'pecivo', 'pečivo', 'cerstvy chleba', 'čerstvý chléb', 'kolac', 'koláč', 'babovka', 'bábovka', 'skorice', 'skořice', 'vanilka'] },
    { text: 'Káva', points: 20, aliases: ['kava', 'káva', 'kafe', 'cerstva kava', 'čerstvá káva', 'turek', 'espresso'] },
    { text: 'Vánoční jehličí / Cukroví', points: 18, aliases: ['jehlici', 'jehličí', 'cukrovi', 'cukroví', 'vanocni stromek', 'vánoční stromek', 'vanoce', 'vánoce', 'frantisek', 'františek', 'svicka', 'svíčka'] },
    { text: 'Posekaná tráva', points: 13, aliases: ['trava', 'tráva', 'posekana trava', 'posekaná tráva', 'seno', 'cerstve posekana', 'zahrada', 'dest', 'déšť'] },
    { text: 'Nedělní vývar / Svíčková', points: 11, aliases: ['vyvar', 'vývar', 'polevka', 'polévka', 'svickova', 'svíčková', 'rizek', 'řízek', 'vareni', 'obed u babicky', 'pecene maso'] },
    { text: 'Čisté prádlo / Aviváž', points: 8, aliases: ['pradlo', 'prádlo', 'avivaz', 'aviváž', 'ciste pradlo', 'čisté prádlo', 'mydlo', 'mýdlo', 'parfem', 'parfém', 'kvetiny', 'květiny'] },
  ],
  answerHint: 'Příjemný pach spojený se vzpomínkami na rodinu',
  detailLevel: 3,
});

// --- B. r/FragReddit DE -> authentic Czech "Co podle Čechů...?" framing ---
updateQuestion(476, {
  question: 'Co Čechy nejvíc vytočí při placení u pokladny v supermarketu?',
  answers: [
    { text: 'Hledání drobných / Pomalé placení', points: 26, aliases: ['drobne', 'drobné', 'hledani drobnych', 'hledání drobných', 'drobaky', 'drobáky', 'pomale placeni', 'mince', 'pocitani minci', 'duchodce'] },
    { text: 'Zavřené pokladny / Dlouhá fronta', points: 22, aliases: ['fronta', 'dlouha fronta', 'dlouhá fronta', 'zavrene pokladny', 'zavřené pokladny', 'malo pokladen', 'otevrete dalsi pokladnu', 'cekani', 'čekání'] },
    { text: 'Chybějící cenovka / Jiná cena', points: 18, aliases: ['chybi cenovka', 'chybí cenovka', 'jina cena', 'jiná cena', 'spatna cena', 'cena nesedi', 'bez kodu', 'carovy kod', 'cárový kód', 'nefunguje kod'] },
    { text: 'Předbíhání', points: 14, aliases: ['predbihani', 'předbíhání', 'predbiha', 'předbíhá', 'predbehnout', 'fronta predbehnuti', 'tlačeni'] },
    { text: 'Pomalé balení nákupu', points: 11, aliases: ['pomale baleni', 'pomalé balení', 'zdrzuje', 'zdržuje', 'dlouho bali', 'pomala pokladni', 'pomalý zákazník'] },
    { text: 'Žádný oddělovač / Zapomenuté zboží', points: 9, aliases: ['oddelovac', 'oddělovač', 'zadny oddelovac', 'zapomenute zbozi', 'zapomenuté zboží', 'odbíhání', 'odběhne pro něco', 'storno', 'bez peněženky'] },
  ],
  answerHint: 'Konkrétní zádrhel nebo frustrace při čekání v obchodě',
  detailLevel: 3,
});

updateQuestion(478, {
  question: 'Co české řidiče nejvíc vytočí při hledání parkování ve městě?',
});
{
  const q478 = byId.get(478);
  const priceSlot = q478.answers.find((a) => /Drahé parkovné/i.test(a.text));
  if (priceSlot) {
    priceSlot.aliases = priceSlot.aliases.filter((al) => !/modr/i.test(al));
    addAliases(q478, 'Drahé parkovné', ['drahe', 'vysoka cena']);
  }
  const slot = q478.answers.find((a) => /rezident/i.test(a.text));
  if (slot) {
    slot.text = 'Modré zóny / Rezidenti';
    addAliases(q478, 'Modré zóny', ['modre zony', 'modré zóny', 'rezidentni zony', 'zakaz zastaveni', 'fialova zona', 'placena zona']);
  }
}

updateQuestion(479, {
  question: 'Co Češi nejčastěji prodávají nebo kupují z druhé ruky (Vinted, Bazoš, Marketplace)?',
  answers: [
    { text: 'Oblečení / Boty', points: 32, aliases: ['obleceni', 'oblečení', 'hadry', 'boty', 'obuv', 'bundy', 'saty', 'šaty', 'moda', 'móda'] },
    { text: 'Dětské věci / Kočárek', points: 20, aliases: ['kocarek', 'kočárek', 'detske veci', 'dětské věci', 'hracky pro deti', 'obleceni pro deti', 'autosedacka', 'postylka'] },
    { text: 'Elektronika / Mobil', points: 18, aliases: ['elektronika', 'mobil', 'telefon', 'iphone', 'notebook', 'pc', 'pocitac', 'televize', 'tv', 'sluchatka', 'konzole'] },
    { text: 'Nábytek', points: 12, aliases: ['nabytek', 'nábytek', 'stul', 'stůl', 'zidle', 'židle', 'gauc', 'gauč', 'skrin', 'skříň', 'postel', 'komoda'] },
    { text: 'Knihy / Hračky', points: 10, aliases: ['knihy', 'kniha', 'knizky', 'knížky', 'hracky', 'hračky', 'deskovky', 'vinyl', 'desky', 'starozitnosti', 'obrazy', 'nadobi', 'auto'] },
    { text: 'Kolo / Sportovní vybavení', points: 8, aliases: ['kolo', 'jizdni kolo', 'lyze', 'lyže', 'sport', 'sportovni vybaveni', 'brusle', 'kolobezka', 'cinky'] },
  ],
  answerHint: 'Typické použité zboží z online inzerátů',
  detailLevel: 2,
});

updateQuestion(480, {
  question: 'Co podle Čechů nejlíp pomáhá, když v létě udeří třicítky?',
  answers: [
    { text: 'Jít k vodě / Koupaliště', points: 28, aliases: ['voda', 'k vode', 'k vodě', 'koupaliste', 'koupaliště', 'bazen', 'bazén', 'rybnik', 'rybník', 'jezero', 'plavani', 'prehrada'] },
    { text: 'Klimatizace / Ventilátor', points: 24, aliases: ['klimatizace', 'klima', 'ventilator', 'ventilátor', 'vetrak', 'větrák', 'chladit', 'ac'] },
    { text: 'Studené pivo / Drink', points: 18, aliases: ['pivo', 'studene pivo', 'studené pivo', 'ledovy napoj', 'ledový nápoj', 'drink', 'voda s ledem', 'limonada', 'limonáda', 'kofola', 'pit'] },
    { text: 'Zatažené žaluzie', points: 12, aliases: ['zaluzie', 'žaluzie', 'zatahnout zaluzie', 'rolety', 'zavesy', 'závěsy', 'tma doma', 'stin', 'stín', 'nevetrat'] },
    { text: 'Studená sprcha', points: 10, aliases: ['sprcha', 'studena sprcha', 'studená sprcha', 'vlazna sprcha', 'ledova sprcha', 'ochladit se'] },
    { text: 'Zmrzlina', points: 8, aliases: ['zmrzlina', 'zmrzka', 'nanuk', 'sorbet', 'tocena zmrzlina', 'ledova kava'] },
  ],
  answerHint: 'Osvědčený způsob, jak přežít letní vedra',
  detailLevel: 1,
});

updateQuestion(482, {
  question: 'Co podle Čechů nesmí chybět v pořádném zapečeném toustu?',
  answers: [
    { text: 'Sýr', points: 34, aliases: ['syr', 'sýr', 'eidam', 'gouda', 'cheddar', 'cedar', 'tavenak', 'platkovy syr', 'mozarella'] },
    { text: 'Šunka / Salám', points: 26, aliases: ['sunka', 'šunka', 'salam', 'salám', 'vysocina', 'vysočina', 'slanina', 'uzene', 'uzenina', 'kuřecí šunka'] },
    { text: 'Kečup', points: 16, aliases: ['kecup', 'kečup', 'sladky kecup', 'ostry kecup', 'protlak', 'omacka', 'bbq'] },
    { text: 'Máslo', points: 10, aliases: ['maslo', 'máslo', 'rama', 'perla', 'margarín', 'margarin', 'pomazankove maslo'] },
    { text: 'Koření / Oregano', points: 8, aliases: ['koreni', 'koření', 'oregano', 'bylinky', 'pizza koreni', 'grilovaci koreni', 'pepr', 'pepř', 'sul', 'sůl', 'cesnek'] },
    { text: 'Rajče / Okurka', points: 6, aliases: ['rajce', 'rajče', 'okurka', 'kysela okurka', 'cibule', 'paprika', 'zelenina', 'salat', 'kukurice', 'horcice'] },
  ],
  answerHint: 'Konkrétní vrstva uvnitř zapečeného pečiva',
  detailLevel: 4,
});

updateQuestion(483, { question: 'Co Čechy nejvíc vytáčí na eskalátorech v metru nebo obchoďáku?' });
updateQuestion(485, { question: 'Co Čechy nejvíc vytočí na hostech u vedlejšího stolu v hospodě nebo restauraci?' });

updateQuestion(486, {
  question: 'Co Češi nejčastěji přinesou jako pozornost na domácí párty ke kamarádům?',
  answers: [
    { text: 'Víno', points: 28, aliases: ['vino', 'víno', 'lahev vina', 'láhev vína', 'bile vino', 'cervene vino', 'prosecco', 'sekt'] },
    { text: 'Pivo', points: 22, aliases: ['pivo', 'piva', 'basu piva', 'sixpack', 'plzen', 'plzeň', 'plechovky', 'lahvac', 'lahváč'] },
    { text: 'Chipsy / Slané', points: 18, aliases: ['chipsy', 'bramburky', 'brambůrky', 'slane', 'slané', 'tycinky', 'tyčinky', 'orisky', 'oříšky', 'kreker', 'popcorn'] },
    { text: 'Chlebíčky / Jednohubky', points: 14, aliases: ['chlebicky', 'chlebíčky', 'jednohubky', 'kanapky', 'oblozena misa', 'pomazanka', 'tapas', 'syry'] },
    { text: 'Tvrdý alkohol / Panáky', points: 10, aliases: ['alkohol', 'tvrdy', 'tvrdý', 'panaky', 'panáky', 'slivovice', 'rum', 'bozkov', 'vodka', 'whisky', 'jager', 'becherovka'] },
    { text: 'Domácí koláč / Sladké', points: 8, aliases: ['kolac', 'koláč', 'buchta', 'dezert', 'cokolada', 'čokoláda', 'sladkosti', 'bonboniera', 'nealko', 'cola', 'kofola'] },
  ],
  answerHint: 'Konkrétní pití nebo pochutina do ruky na oslavu',
  detailLevel: 4,
});

updateQuestion(487, {
  question: 'Jaké nepsané pravidlo podle Čechů platí při nakupování v supermarketu?',
  answers: [
    { text: 'Dát oddělovač na pás', points: 30, aliases: ['oddelovac', 'oddělovač', 'zarazka', 'zarážka', 'prepinacka', 'oddelit nakup', 'oddelovac na pas'] },
    { text: 'Vracet nákupní vozík', points: 24, aliases: ['vratit vozik', 'vrátit vozík', 'vozik', 'vozík', 'nakupni vozik', 'nákupní vozík', 'odvest vozik', 'vratit kosik'] },
    { text: 'Nepředbíhat ve frontě', points: 16, aliases: ['nepredbihat', 'nepředbíhat', 'respektovat frontu', 'pockat si', 'stat ve fronte', 'pustit lidi'] },
    { text: 'Nešahat na pečivo bez kleští', points: 12, aliases: ['kleste', 'kleště', 'sacek', 'sáček', 'rukavice', 'nesahat rukou', 'neohmatavat', 'neochytavat pecivo', 'pecivo'] },
    { text: 'Těžké dolů / Křehké nahoru', points: 10, aliases: ['tezke dolu', 'těžké dopředu', 'krehke nahoru', 'křehké nakonec', 'nepomackat', 'srovnat nakup', 'baleni'] },
    { text: 'Nezaclánět vozíkem v uličce', points: 8, aliases: ['nezaclanet', 'nezaclánět', 'neblokovat ulicku', 'uhnout', 'nevykecavat se', 'misto v ulicce', 'kodem nahoru', 'nedavat kosik'] },
  ],
  answerHint: 'Slušné chování nebo zvyklost mezi regály a u pokladny',
  detailLevel: 2,
});

updateQuestion(488, { question: 'Co Češi nejčastěji nechtěně zničí nebo pokazí při domácím kutilství?' });
updateQuestion(490, { question: 'Co si Češi nejraději dají u stánku na fotbale, hokeji nebo festivalu?' });

updateQuestion(491, {
  question: 'Kterou párty hru vytáhnou Češi, když chtějí rozjet večer?',
  answers: [
    { text: 'Aktivity', points: 28, aliases: ['aktivity', 'activity', 'pantomima', 'kresleni', 'kreslení', 'popisovani'] },
    { text: 'Krycí jména', points: 20, aliases: ['kryci jmena', 'krycí jména', 'codenames', 'code names', 'slovicka', 'slovní hra', 'spioni'] },
    { text: 'Karty / Prší', points: 18, aliases: ['karty', 'prsi', 'prší', 'marias', 'mariáš', 'uno', 'poker', 'bang', 'faraon', 'zoliky'] },
    { text: 'Pravda nebo úkol', points: 14, aliases: ['pravda nebo ukol', 'pravda nebo úkol', 'truth or dare', 'flasku', 'flaška', 'flaska', 'otazky a ukoly'] },
    { text: 'Nikdy jsem', points: 11, aliases: ['nikdy jsem', 'never have i ever', 'pijacka hra', 'pijácká hra', 'beer pong', 'drinking game'] },
    { text: 'Kvíz / AZ-kvíz', points: 9, aliases: ['kviz', 'kvíz', 'az kviz', 'az-kvíz', 'co na to cesi', 'karaoke', 'alias', 'dixit', 'clovece', 'člověče'] },
  ],
  answerHint: 'Oblíbená společenská zábava pro větší skupinu',
  detailLevel: 4,
});

updateQuestion(493, { question: 'Jakou výmluvu použijí Češi, když je na ulici zastaví prodejce nebo anketář?' });

updateQuestion(496, {
  question: 'Který důvod podle Čechů nejčastěji zkazí společné hraní deskovek?',
  answers: [
    { text: 'Někdo neumí prohrávat', points: 30, aliases: ['neumi prohravat', 'neumí prohrávat', 'spatny porazeny', 'vztekani', 'vztekání', 'urazi se', 'urazí se', 'spatna nalada', 'nasteve se'] },
    { text: 'Podvádění', points: 22, aliases: ['podvadeni', 'podvádění', 'podvod', 'fixlovani', 'fixlování', 'podvadi', 'podvádí', 'kradez penez', 'falešná hra'] },
    { text: 'Nuda / Moc dlouhá hra', points: 18, aliases: ['nuda', 'dlouha hra', 'moc dlouhe', 'moc dlouhá', 'zdlouhave', 'nekonecne', 'taha se to', 'nepochopeni', 'nikdo nevi'] },
    { text: 'Hádka o pravidla', points: 12, aliases: ['hadka', 'hádka', 'hadky', 'hádky', 'spor', 'vyklad pravidel', 'hadani', 'hádání', 'konflikt'] },
    { text: 'Dlouhé přemýšlení u tahu', points: 10, aliases: ['dlouhy tah', 'pomaly hrac', 'pomalý hráč', 'premysleni', 'přemýšlení', 'zdrzovani', 'zdržování', 'cekani na tah', 'koukani do mobilu'] },
    { text: 'Ztracená kostka / Figurka', points: 8, aliases: ['chybi kostka', 'ztracena figurka', 'chybi soucastka', 'rozlitý drink', 'kocour na desce', 'deti', 'nekompletni hra', 'rozbita hra'] },
  ],
  answerHint: 'Situace nebo chování u stolu, kvůli kterému hra skončí předčasně',
  detailLevel: 2,
});

updateQuestion(497, {
  question: 'Co Češi na grilovačce skoro pokaždé zapomenou vzít nebo koupit?',
  answers: [
    { text: 'Otvírák / Vývrtka', points: 28, aliases: ['otvirak', 'otvírák', 'vyvrtka', 'vývrtka', 'na pivo', 'na vino', 'otevirak'] },
    { text: 'Ubrousky / Utěrky', points: 22, aliases: ['ubrousky', 'ubrousek', 'uterky', 'utěrky', 'kuchynske uterky', 'papir', 'toaletni papir', 'vlhcene ubrousky'] },
    { text: 'Hořčice / Kečup', points: 18, aliases: ['horcice', 'hořčice', 'kecup', 'kečup', 'omacky', 'omáčky', 'tatarka', 'dipy', 'chleb', 'pecivo'] },
    { text: 'Sůl / Koření', points: 12, aliases: ['sul', 'sůl', 'koreni', 'koření', 'pepr', 'pepř', 'marinada', 'olej', 'grilovaci koreni'] },
    { text: 'Zapalovač / Podpalovač', points: 11, aliases: ['zapalovac', 'zapalovač', 'sirky', 'podpalovac', 'podpalovač', 'uhli', 'uhlí', 'brikety', 'zapalky', 'zápalky'] },
    { text: 'Talíře / Příbory', points: 9, aliases: ['talire', 'talíře', 'pribory', 'příbory', 'kelimky', 'kelímky', 'nuz', 'nůž', 'kleste', 'kleště', 'tacka', 'tácky', 'alobal'] },
  ],
  answerHint: 'Drobnost potřebná k přípravě nebo servírování venku',
  detailLevel: 2,
});

updateQuestion(498, {
  question: 'Jakou hudbu si Češi nejčastěji pustí v autě na dlouhou cestu?',
  answers: [
    { text: 'České hity / Kabát', points: 28, aliases: ['ceske hity', 'české hity', 'ceska hudba', 'česká hudba', 'kabat', 'kabát', 'chinaski', 'lucie', 'krystof', 'kryštof', 'tři sestry'] },
    { text: 'Devadesátky / Oldies', points: 22, aliases: ['devadesatky', 'devadesátky', '90s', '80s', 'oldies', 'retro', 'osmdesatky', 'osmdesátky', 'disco', 'klasika'] },
    { text: 'Rádio', points: 18, aliases: ['radio', 'rádio', 'impuls', 'evropa 2', 'radiozurnal', 'blanik', 'frekvence 1', 'cesky rozhlas'] },
    { text: 'Rock', points: 13, aliases: ['rock', 'rockova', 'metal', 'punk', 'acdc', 'queen', 'hard rock', 'kytarovka'] },
    { text: 'Pop', points: 11, aliases: ['pop', 'popik', 'popík', 'soucasne hity', 'mainstream', 'letni hity', 'tanecni', 'rap', 'hip hop'] },
    { text: 'Podcast / Audiokniha', points: 8, aliases: ['podcast', 'podcasty', 'audiokniha', 'audioknihy', 'mluvene slovo', 'rozhovory', 'zpravy', 'ticho', 'spotify', 'playlist'] },
  ],
  answerHint: 'Žánr nebo typ poslechu za volantem',
  detailLevel: 3,
});

updateQuestion(500, {
  question: 'Čím si Češi nejčastěji připíjejí o půlnoci na Silvestra?',
});

// ===================================================================
// 5c. ASSIGN PROPER CZECH SURVEY SOURCES TO REPLACED/RE-ANCHORED QUESTIONS
// ===================================================================
const UPDATED_SOURCES = {
  301: 'Vyplňto.cz — veřejné průzkumy',
  302: 'Vyplňto.cz — veřejné průzkumy',
  303: 'Apetit / TopRecepty (AI)',
  305: 'Kupi.cz / Vyplňto.cz',
  308: 'Vyplňto.cz — veřejné průzkumy',
  310: 'ČEZ / Vyplňto.cz',
  311: 'Vyplňto.cz — veřejné průzkumy',
  321: 'Kupi.cz / Vyplňto.cz',
  324: 'BESIP / Vyplňto.cz',
  328: 'Vyplňto.cz — veřejné průzkumy',
  330: 'Vyplňto.cz — veřejné průzkumy',
  454: 'Vyplňto.cz — veřejné průzkumy',
  455: 'r/czech — Reddit ankety',
  463: 'Vyplňto.cz — veřejné průzkumy',
  469: 'Vyplňto.cz — veřejné průzkumy',
  470: 'Heureka / Vyplňto.cz',
  479: 'Bazoš / Vyplňto.cz',
  496: 'r/czech — Reddit ankety',
};
for (const [idStr, src] of Object.entries(UPDATED_SOURCES)) {
  updateQuestion(Number(idStr), { primarySource: src });
}

// ===================================================================
// 5d. FIX 3 INTERNAL BOARD OVERLAPS (#167, #194, #211)
// ===================================================================
{
  const q167 = byId.get(167);
  if (q167) {
    q167.answers[4].aliases = (q167.answers[4].aliases || []).filter((al) => !/filtrov/i.test(al));
    q167.answers[6] = {
      text: 'Bezkofeinová / Filtrovaná káva',
      points: q167.answers[6].points,
      rawCount: q167.answers[6].points,
      aliases: ['bezkofeinova', 'bezkofeinová', 'decaf', 'filtrovana', 'filtrovaná', 'batch brew', 'v60', 'bez kofeinu', 'karamelova'],
    };
  }
  const q194 = byId.get(194);
  if (q194) {
    q194.answers[0].aliases = (q194.answers[0].aliases || []).filter((al) => !/^koled/i.test(al));
    q194.answers[5] = {
      text: 'Řehtačky / Koleda',
      points: q194.answers[5].points,
      rawCount: q194.answers[5].points,
      aliases: ['rehtacky', 'řehtačky', 'klapacky', 'klapačky', 'koleda', 'koledovani', 'koledování', 'zeleny ctvrtek', 'kostel'],
    };
  }
  const q211 = byId.get(211);
  if (q211) {
    q211.answers[1] = {
      text: 'Málo míst / Nepřijetí',
      points: q211.answers[1].points,
      rawCount: q211.answers[1].points,
      aliases: ['malo mist', 'málo míst', 'neprijeti', 'nepřijetí', 'plna kapacita', 'kapacita', 'nedostatek mist', 'vzali nas az', 'zadne misto'],
    };
  }
}

// ===================================================================
// 6. VALIDATE & WRITE
// ===================================================================
const seenQ = new Set();
for (const q of questions) {
  const sum = q.answers.reduce((s, a) => s + a.points, 0);
  if (sum !== 100) throw new Error(`Q#${q.id} sum=${sum}`);
  const normQ = q.question.trim().toLowerCase();
  if (seenQ.has(normQ)) throw new Error(`Duplicate question text at #${q.id}: ${q.question}`);
  seenQ.add(normQ);
  for (const a of q.answers) {
    const opens = (a.text.match(/„/g) || []).length;
    const closes = (a.text.match(/“/g) || []).length;
    if (opens !== closes) throw new Error(`Unbalanced quotes at #${q.id}: ${a.text}`);
  }
}

fs.writeFileSync(QUESTIONS_PATH, JSON.stringify(questions, null, 2) + '\n', 'utf8');
console.log(`SUCCESS: updated and validated ${questions.length} questions.`);
