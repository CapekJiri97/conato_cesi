'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeText, czechStem } = require('./matcher');

const COMEBACK_PACK_PATH = path.join(__dirname, '..', 'data', 'comeback_quips.json');
let COMEBACK_PACK = {
  generic: {},
  modular: null,
  moderator: {},
  answerQuips: {},
  offBoardThemeQuips: [],
  questionOffBoard: {},
};
try {
  if (fs.existsSync(COMEBACK_PACK_PATH)) {
    const raw = JSON.parse(fs.readFileSync(COMEBACK_PACK_PATH, 'utf8'));
    if (raw && typeof raw === 'object') {
      COMEBACK_PACK = {
        generic: raw.generic || {},
        modular: raw.modular || null,
        moderator: raw.moderator || {},
        answerQuips: raw.answerQuips || {},
        offBoardThemeQuips: Array.isArray(raw.offBoardThemeQuips) ? raw.offBoardThemeQuips : [],
        questionOffBoard: raw.questionOffBoard || {},
      };
    }
  }
} catch {
  // fall back cleanly to built-in quips if pack cannot be loaded
}

const MODERATOR_BANTER_PATH = path.join(__dirname, '..', 'data', 'moderator_banter.json');
let MODERATOR_BANTER = {
  reactions: {},
  questions: [],
  questionMap: {},
};
try {
  if (fs.existsSync(MODERATOR_BANTER_PATH)) {
    const raw = JSON.parse(fs.readFileSync(MODERATOR_BANTER_PATH, 'utf8'));
    if (raw && typeof raw === 'object') {
      MODERATOR_BANTER = {
        reactions: raw.reactions || {},
        questions: Array.isArray(raw.questions) ? raw.questions : [],
        questionMap: raw.questionMap && typeof raw.questionMap === 'object' ? raw.questionMap : {},
      };
    }
  }
} catch {
  // fall back cleanly if banter pack is unavailable
}

const COMEBACK_PREFERENCE_WEIGHT = 0.8; // 80% Comeback pack, 20% classic Tomi Paci lines
const RECENT_TEXT_WINDOW = 16;
const MODERATOR_CATEGORY_COOLDOWN = 3;

// Tomi Paci (Tomáš Pacovský / Comeback) + Ozzák + cheeky party-show repertoire.
// Keep lines punchy, rhythmic, and great when read aloud by Czech TTS!
const QUESTION_QUIPS = {
  1: 'Vošouch! Zní to jak můj zapomenutý letní hit z osmdesátýho osmýho — ale radši vám nenapovím, co si o tom Češi myslí!',
  2: 'Tenhle slavnej kout! Ozzák tady má úsměv od ucha k uchu — já mlčím jak hrob!',
  3: 'Nahlídneme do český lednice. Hořčice z roku devatenáct set devadesát osm, podezřelá sklenice vzadu… a jedna fotka Tomiho Paciho pro štěstí.',
  4: 'Děti před spaním… to je větší peklo než zpívat na playback před unaveným publikem na okresní pouti.',
  5: 'Deprese! Když na člověka padne splín, Tomi Paci si pustí vlastní zlatou desku a modlí se, ať to zabere.',
  6: 'Když chybí vývrtka, končí slušnost a začíná čistá česká improvizace. Doufám, že jste nezapomněli na bezpečnost práce!',
  7: 'Vánoce bez těhle klasik by skončily stejně smutně jako Tomiho pokus o comeback v roce dva tisíce tři.',
  8: 'Přiznání! Kdo v týhle místnosti má čistý svědomí… a kdo se teď trochu nervózně ošívá na židli?',
  9: 'Nejhorší zlozvyk? Samozřejmě tady všichni sedíme jak andílci a předstíráme, že jsme naprostá dokonalost.',
  10: 'Léto v Česku — dva týdny hic, pět dní průtrž a zbytek řešíme, proč nám pořád utíká dovolená.',
  11: 'Hory v zimě! Fouká, je mínus deset a Tomi Paci má na sobě stejně hlavně svoje ego a trvalou.',
  12: 'Dovolená snů, nebo noční můra? Hlavně ať není moc dotěrný soused vedle a letadlo neodletí bez vás.',
  13: 'Pozor, tohle je otázka po desátý večer. Doktoři by mohli vyprávět… a Tomi Paci to radši zpívat nebude.',
  14: 'Spodní prádlo! Konečně úroveň! Dámy, Tomi Paci je sice profesionál, ale pánové už se nám tu červenají.',
  15: 'Čeho se bojí malý děti? No, rozhodně míň než já ticha po konci písničky a svojí bývalý manželky.',
  16: 'Služební odznak! Kdo tohle netrefí, tak už ztratil koncentraci jak Lexa v první lavici.',
  17: 'První rande! Klasika: sladký řeči, „ukážu ti sbírku elpíček“… a pak rychlej ústup do noci.',
  18: 'Ohnivá disciplína! Z týhle otázky skoro tečou slzy. Přesně jak u mojí lásky z osmdesátek!',
  19: 'Co je bílé? Zní to nevinně… ale já vám do hlavy radši nevidím, bando hříšníků.',
  20: 'Ošemetná otázka o romantice! U Tomiho Paciho stačilo vytáhnout bílé sako a lehce přimhouřit oko.',
  21: 'Pustý ostrov! Tomi Paci by se modlil, ať tam aspoň funguje magneťák na kazetu s mým hitem.',
  22: 'Výpověď v práci — někdy stačí jedna porada s blbcem, co ti řekne, že zlatá deska není pracovní zkušenost.',
  23: 'Školní poznámky! Tomi Paci měl samý jedničky ze zpěvu… a poznámku za to, že mrkal na paní učitelku.',
  24: 'Džíny! V kulturáku tě pustí i v roztrhaným triku, jinde tě vyhodí i se zlatou kartou Tomiho Paciho.',
  25: 'Pracovní stůl je zrcadlem duše. U mě: tři trsátka, rozmačkaný noty a účet z hospody bez podpisu.',
  26: 'Nový rok! Čas velkých předsevzetí… která většina národa poruší ještě před koncem prvního týdne.',
  27: 'Za odměnu si udělej radost! Jak známo, Češi si umí vyhodit z kopýtka — každej po svým.',
  28: 'Kocovina! Ten slavnej moment, kdy ti i vlastní dech připomíná špatnej večírek v Ústí.',
  29: 'Program na večer! U čeho se nejlíp usíná s otevřenou pusou a prázdnou skleničkou na břiše?',
  30: 'Kam byste nikdy nešli sami? Já bych teda nešel sám na třídní sraz bez předchozí morální přípravy.',
  31: 'Česká svatba! Tam se budoucnost pozná podle toho, kdy strýc začne zpívat „Vsákneš se do mě jako déšť“.',
  32: 'Odchod z domu! Ten věčnej sprint ze schodů a nepříjemnej pocit, že jste něco zásadního nechali na stole.',
  33: 'Klasika ze stolu! Žádná dietní legrace — poctivá porce a pak důstojný poležení na gauči.',
  34: 'Upřímnost! Tam za zavřenými dveřmi je poslední místo na zemi, kde se nikdo neptá, co tam děláš tak dlouho.',
  35: 'Když jdeš po funuse! Tomi Paci se usměje na fanynku. Profíci vymyslí příběh, na kterej se šéf bojí zeptat.',
  36: 'Hospoda! Tady je Ozzák ve svým živlu. Křígl cinknul, tak teď ukažte, co k tomu patří!',
  37: 'Překvapení pod stromkem — ten umělej úsměv, kdy uvnitř plánuješ, komu tu hrůzu pošleš dál.',
  38: 'Auto-psychologie! Češi jsou klidní beránci… dokud neotočí klíčkem a nevstoupí do provozu.',
  39: 'Domácí mazlíček! Jedinej tvor, kterej tě miluje, i když se vrátíš ve čtyři ráno a zpíváš falešně.',
  40: 'Štědrovečerní stůl! Hlavně nezačínat moc zostra, ať na tu slavnostní tabuli ještě dobře vidíte.',
  41: 'Česká pohádka — generace na tom vyrostly a každej zná tu klasickou sestavu, co nesmí chybět!',
  42: 'Vypadla Wi-Fi! A najednou je doma podezřelý ticho, jak kdyby někdo právě řekl nevhodnej vtip.',
  43: 'Dámská kabelka — portál do jiný galaxie. Nikdo z pánů tam nesáhl a nevrátil se bez traumatu.',
  44: 'Sport u televize! Jediné místo, kde má padesátiletý strejda z gauče lepší taktiku než celej nároďák.',
  45: 'Koupaliště! Vůně chlóru, spálený ramena a ten chlap, co si myslí, že je pořád hvězda sezóny.',
  46: 'Výmluva na oslavu! Když nechceš poslouchat řeči o hypotékách, vytáhni tu svoji nesmrtelnou klasiku.',
  47: 'Chleba! Srdce český kuchyně — hlavně v půlnoci, když se tiše plížíš kuchyní kolem spící domácnosti.',
  48: 'Česká města! Turisti se fotí, platí nekřesťanský peníze a my si říkáme, proč tam vůbec lezeme.',
  49: 'Ráno po probuzení! Těžká realita, kdy zjistíš, že včerejší geniální nápady nestály za nic.',
  50: 'Zvuk ve tři ráno! Buď se vám zdá noční můra, nebo se děje něco, kvůli čemu vylítnete z peřin.',
  51: 'Grilování! Každý Čech se u roštu tváří jak největší mág světa a rozdává rady všem okolo.',
  52: 'Za co Češi nejvíc utrácí? Peněženka brečí každej měsíc a bankovní účet zpívá smutnou baladu.',
  53: 'Kolona na D1! Ideální čas přemýšlet o smyslu života a trénovat slovník cizích slov.',
  54: 'Školní předmět! U čeho se i po třiceti letech budíš propocenej?',
  55: 'Pod gaučem! Archeologický naleziště každýho českýho bytu. Nikdy nevíš, co z minulýho roku vykoukne.',
  56: 'Hospodská slova! Tady nemusíte moc přemýšlet — tenhle slovník máme všichni v rodným listě.',
  57: 'Sami doma! Konečně je byt jen váš a sousedi můžou jen hádat, co se za dveřmi děje.',
  58: 'Dětský sny o povolání — já chtěl být rocková hvězda, skončil jsem jako popová legenda v obýváku.',
  59: 'Do čaje! Buď se tváříš zdravě jako ze žurnálu, nebo přestaneš lhát a dopřeješ si něco silnějšího.',
  60: 'Oblíbený svátek! Asi víme, kdy se v Česku nejmíň maká a nejvíc slaví.',
  61: 'Chalupa! Pátek odpoledne, auto narvaný po strop a výprava za českým klidem v přírodě.',
  62: 'Jak zkazit první rande? Tomi Paci to zvládnul jednou větou: „A víš, že mám kazetu z osmdesátýho osmýho?“',
  63: 'Návštěva je za rohem! Pětiminutovej sprint, kdy celý byt prochází zázračnou rekonstrukcí před zvonkem.',
  64: 'Zmizelo bez stopy… přesně takhle mi Ozzák před deseti lety „půjčil“ čestný slovo i trsátko.',
  65: 'Sousedé přes zeď! Panelákovej rozhlas funguje zadarmo a nikdo se vás neptal na souhlas.',
  66: 'Dovoz jídla! Vrchol český gastronomie, když se stydíš otevřít kurýrovi v děravých teplákách.',
  67: 'Věta od partnera, co nevěstí nic dobrého! V tu chvíli se i Ozzák začíná modlit a couvá k východu.',
  68: 'Kufr českýho auta — černá díra, do který se vejde půl domácnosti a stejně tam nikdy nic nenajdeš.',
  69: 'Cesta MHD! Každodenní zkouška trpělivosti, nervů a důvěry v lidstvo.',
  70: 'Co nikdy nekoupit z druhý ruky? Některý věci si fakt nechcete pořizovat po cizím člověku. Ani za půlku!',
  71: 'Narozeninová oslava! To trapný ticho, než někdo začne falešně zpívat „Hodně štěstí, zdraví“.',
  72: 'Česká klasika v televizi! Máme toho natočenýho spoustu — tak schválně, co napadne celý národ jako první!',
  73: 'Pozdě v noci na Googlu… tady končí slušná společnost a začíná čistá česká zvědavost!',
  74: 'Nejnenáviděnější domácí práce! U mě je to jakákoliv činnost, která nemá refrén a není za ni potlesk.',
  75: 'Suvenýr z dovolený! Z každý cesty se vrátíš o něco těžší, i když sis říkal, že nic nekoupíš.',
  76: 'Tři ráno a spánek nikde! Ten kouzelnej čas, kdy mozek odmítá spolupracovat a tělo se nudí.',
  77: 'Domácí lékárnička — půlka věcí po expiraci a stejně ji otevíráš až ve chvíli největší krize.',
  78: 'Pokuty! Stát nám rád připomene, že i chvátání nebo nedbalost mají svoje tarifní pásmo.',
  79: 'Párty nehody! Druhý den ráno se sčítají ztráty a člověk doufá, že škody jsou jen malý.',
  80: 'Noční hlad po návratu domů! Tam končí všechny diety a začíná tajná výprava do tichý kuchyně.',
  81: 'Nedělní odpoledne! Ten pomalej čas, kdy se ti už nechce dělat vůbec nic a pondělí ti dýchá na záda.',
  82: 'České polévky! Základ každýho poctivýho oběda — horký, voňavý a babička by se urazila, kdybys nedojedl.',
  83: 'Drobné dospělácké lži! Každý z nás je někdy použil a tvářil se u toho naprosto nevinně.',
  84: 'Slevy v supermarketu! Ten okamžik, kdy český národ vyrazí do boje s nákupním vozíkem v přední linii.',
  85: 'ZUŠka! Odpolední koncerty z vedlejšího pokoje, které prověří pevnost nervů všech rodičů i sousedů.',
  86: 'Babiččina kabelka — tam se schovává celá rodinná historie i záchrana pro každou situaci.',
  87: 'Firemní večírek! Jednou za rok se všichni uvolní a v pondělí ráno se o tom radši nemluví.',
  88: 'Příloha k obědu! Bez toho by se v Česku půlka jídel ani nepočítala jako pořádný jídlo.',
  89: 'Věci, co se doma záhadně vypařují! Možná u vás bydlí malý skřítek, možná jste jen roztržití.',
  90: 'Kolega v práci! Stačí pár detailů a klidná směna se změní v tichý boj o přežití.',
  91: 'Víkend venku! Čerstvý vzduch, sluníčko a ten slastný pocit, že si zasloužíte odměnu na konci.',
  92: 'Nealko v restauraci! Pro ty, co dneska řídí — nebo pro ty, co si zatím ještě nevybrali to silnější.',
  93: 'Plány „od pondělí“! Nejoblíbenější český termín hned po „někdy na to mrknu“.',
  94: 'Trapas na veřejnosti! Moment, kdy bys se nejradši okamžitě přemístil na jinou planetu.',
  95: 'Rodinné večery u stolu! Tam se pozná, kdo umí prohrávat a kdo rozhazuje hrací plochu po obýváku.',
  96: 'Čekárna u doktora! Čas se tam záhadně zpomaluje a každá minuta trvá jak celý týden.',
  97: 'Něco sladkého ke kávě! Malá radost, která dokáže zachránit i hodně dlouhý odpoledne.',
  98: 'Rozlučka se svobodou! Poslední velká jízda před velkým dnem — hlavně ať jsou ráno všichni naživu!',
  99: 'Balení k moři! Zápas se zipem u kufru a věčná otázka, jestli se to všechno vůbec vejde.',
  100: 'Odměna po náročném dni! Zavřeš dveře od práce a celý svět ti konečně může být ukradený.',
  101: 'Domácí fronta! I v těch nejlepších vztazích občas lítají jiskry kvůli naprostým maličkostem.',
  102: 'Dámy, teď máte slovo! Společné zrcadlo prověří lásku víc než společná hypotéka.',
  103: 'Pánové, konečně se můžete vypovídat! Ranní soužití za zavřenými dveřmi je tvrdý chleba.',
  104: 'Romantika po letech! Kde se poděla ta jiskra z prvního léta, kdy jsme ještě neřešili složenky?',
  105: 'Tichá domácnost — český národní sport, kde vyhrává ten, kdo vydrží nejdýl nemluvit.',
  106: 'Vícegenerační soužití! Dobrý nápad na papíře, adrenalinová show v praxi.',
  107: 'Když partner zmizí pod tekoucí vodou, nastává pět minut absolutní svobody… nebo detektivky!',
  108: 'Pozor, minové pole! Tahle jedna věta dokáže zchladit atmosféru líp než mrazák na balkóně.',
  109: 'Kuchyně je srdcem domova — a očividně v ní vzniká mnohem víc věcí než jen nedělní oběd.',
  110: 'Společné nákupy! Největší vztahová zkouška hned po stavbě a výběru dovolené.',
  111: 'Pomocníci do bytu! Některé stroje šetří nervy i celé manželství víc než párový terapeut.',
  112: 'Výchova! Každý rodič ví, že se vždycky najde něco, v čem se ta druhá půlka absolutně netrefila.',
  113: 'Záhadná slepota! Polovina populace nevidí ani věc, která na ni doslova kouká z police.',
  114: 'Posvátný okamžik večera! Konečně je po pohádkách a dospělí mají svoji hodinku slávy.',
  115: 'Nevhodný dárek od partnera! Pánové, tady si pište poznámky, ať příště neskončíte na gauči.',
  116: 'Rodinné návštěvy! Srdce vám přeje všechno dobrý, ale nervy občas prosí o rychlou záchranu.',
  117: 'První dojem na schůzce! Oči jedou jak skener a první chybička se nezapomíná.',
  118: 'Dámský noční stolek! Základna tajných zbraní, bez kterých se nejde ani probudit.',
  119: 'Pánský noční stolek! Minimalismus, chaos, nebo obojí dohromady?',
  120: 'Konec vztahu! Bohužel se stává i v těch nejlepších párech — co je ta pověstná poslední kapka?',
  121: 'Výprava za novým outfitem! Příprava je polovina úspěchu a občas i celá hodina před zrcadlem.',
  122: 'Víkendová záchrana! Každej z nás má svůj tajnej recept, jak přežít pracovní týden.',
  123: 'Moderní konflikty! Místo kříku dneska lítají písmenka a napětí při čekání na odpověď.',
  124: 'Domácí zákony! Všichni je znají, všichni s nimi souhlasí… a nikdo je nedodržuje.',
  125: 'Oáza klidu! Místo, kde si člověk zaslouží cítit se jak v pětihvězdičkovým hotelu.',
  126: 'Postav dům, zasaď strom… a pak pět let říkej „tohle jsme měli vymyslet úplně jinak“!',
  127: 'Český kutil! Nástroj do ruky a žádný řemeslník nemá šanci — snad až do první nehody.',
  128: 'Válka o úrodu! Každý zahrádkář ví, kdo mu ničí radost ze slunného odpoledne.',
  129: '„Nezahoď to, ještě se to bude hodit!“ — české heslo zapsané v každé kůlně i bytě.',
  130: 'Zázračné české opravy! Stačí jedna šikovná věc a drží to líp než původní výrobek.',
  131: 'Domácí pěstování! Není nad to sklidit si vlastní radost s trochou trpělivosti a sluníčka.',
  132: 'Severský hlavolam! Celá neděle v háji, papír hlavou dolů a napětí by se dalo krájet.',
  133: 'Klíče v kapse a nový začátek! Čím se český majitel vrhne do boje jako první?',
  134: 'Moudrost našich babiček! Levný triky, který porážejí půlku drahý drogerie.',
  135: 'Praskání tepla v chladným večeru! Co u Čechů mizí v ohni nejčastěji?',
  136: 'Přestavba v bytě! Odhodlání na začátku velký, realita po týdnu ještě větší.',
  137: 'Letní pohoda venku! Koutek, kde se z půlhodiny snadno stane celý odpoledne.',
  138: 'Zákon schválnosti! Něco doma začne zlobit zásadně v neděli večer nebo před svátkama.',
  139: 'Chrám pro kutily! Místo, kam jdeš pro jednu věc a odcházíš s plným vozíkem a prázdnou kartou.',
  140: 'Vesnická idylka! Ráno místo budíku hraje hlasitá symfonie z celýho okolí.',
  141: 'Velké plány, nulové využití! Co doma vypadá skvěle v katalogu, ale v praxi na to padá prach?',
  142: 'Zlaté české ručičky! Na pozemku kolem domu si Čech nejradši postaví vlastní dílo.',
  143: 'Nerozbitné a nepovolitelné! Boj s fyzikou, ve kterém občas prohraje i největší silák.',
  144: 'Najednou je tma jak v pytli! Co je první instinkt, když zmizí proud?',
  145: 'Kousek přírody do bytu! Co přežije i u těch největších zapomnětlivců bez zálivky?',
  146: 'Malý kousek venkova uprostřed města! Co všechno se na těch dvou metrech vejde?',
  147: 'Zákon schválnosti na čtyřech kolech! Přijde to přesně ve chvíli, kdy už je pozdě.',
  148: 'Sousedská výpomoc! Když doma něco chybí, stačí zazvonit o dveře vedle.',
  149: 'První jarní výjezd! Po zimě je všechno zatuhlé a chce to zase přivést k životu.',
  150: 'Opraváři by mohli vyprávět! Věta, po který i klidný chlap v montérkách protočí oči.',
  151: 'Základní výbava každé plotny! Bez tohohle by české vaření nemělo vůbec žádnou chuť.',
  152: 'Kuchyňská katastrofa! Stačí na vteřinu odběhnout a oběd má najednou novou barvu.',
  153: 'Nouzový plán! Když je v kuchyni průvan a hlad klepe na dveře.',
  154: 'Start do nového dne! Co u nás patří na stůl dřív, než vyběhneš ven?',
  155: 'Vánoční bojiště! Každá rodina má ten „jediný správný“ recept a ostatní jsou kacíři.',
  156: 'Vzpomínky na tácek v řadě! Některá jídla z dětství se vryjí do paměti navždy.',
  157: 'Chřoupavá česká klasika z pánve! Stačí už jen správná obloha navrch.',
  158: 'Podzim v lese s košíkem! Tiché nadšení, když konečně vykoukne ten správnej úlovek.',
  159: 'Žádné plýtvání! Starší pečivo dostává u nás vždycky druhou šanci.',
  160: 'Studená kuchyně a rychlá večeře! Na oslavu i na večer, když se nikomu nechce vařit.',
  161: 'Sladká léta na talíři! Co u nás mizí z mísy rychleji, než to stihnete umýt?',
  162: 'Když bacil zaklepe na dveře! Domácí arzenál, který vytahuje celá republika.',
  163: 'Oběd v kanceláři! U mikrovlnky se v poledne ukáže, kdo doma skutečně vaří.',
  164: 'Zkažený večer venku! Stačí málo a do toho podniku už vás nikdo nedostane.',
  165: 'Léto v kornoutu! Před stánkem se stojí fronta a všichni stejně sáhnou po klasice.',
  166: 'Adventní poklad na tácu! Z některých kousků zbývají do Štědrého večera jen drobky.',
  167: 'Chvilka u stolečku! Který teplý nápoj vede u nás na celé čáře?',
  168: 'Italská kulinářská debata! Tady se rozdělují přátelství na dva nesmiřitelné tábory.',
  169: 'Návštěva, ze které se neodchází hladový! Co voní z trouby, sotva zazvoníte?',
  170: 'Večer před velkým plátnem! Bez chroupání by to nebyl ten správný zážitek.',
  171: 'Letní osvěžení na zahradě! Slunce svítí, led cinká a dobrá nálada roste.',
  172: 'Základ českého hrnce! Bez tohohle se neobejde skoro žádný pořádný recept.',
  173: 'Murphyho zákon při vaření! Všechno je připravené — kromě té jedné zásadní suroviny.',
  174: 'Když se vám nechce zapínat mikrovlnka! Některá jídla chutnají přímo z chladna ještě líp.',
  175: 'Pořádná česká klasika se lžící a talířem! Tady se musí správně vytřít dno.',
  176: 'Česká stopa po celém světě! Poznávací znamení, která jsou slavnější než vlajka.',
  177: 'Kulový stůl odborníků na všechno! O čem se u stolu diskutuje s největším zápalem?',
  178: 'První teplé paprsky! Celý národ se najednou probouzí a chystá do akce.',
  179: 'Parket je plný a refrén zpívá i obsluha! Která hvězda nesmí na české akci chybět?',
  180: 'Zázrak jménem volný den! Najednou je ticho a rodiče neví, co dřív.',
  181: 'Česká škola hospodárnosti! Kde se dají ušetřit nějaké ty koruny navíc?',
  182: 'Peklo na displeji! Padesát lidí v jedný skupině a totální chaos během vteřiny.',
  183: '„Podívám se jen na jedno krátké…“ — a najednou jsou dvě ráno!',
  184: 'Nevratný zub času! Malý znamení, že divoká dvacítka už je v nenávratnu.',
  185: 'Bydlení v patrech! Má to svý kouzlo, ale taky pár věcí, co berou dech.',
  186: 'Nálada na konci víkendu! Ten zvláštní stesk, když si uvědomíš, co tě čeká ráno.',
  187: 'Noční život se chýlí ke konci! Signály, že je čas zvednout kotvy a jít domů.',
  188: 'Domácí lékařství! Každej Čech si občas hraje na primáře v obýváku.',
  189: 'Poslední minuta před odjezdem! Kufr je zavřený, ale hlava hlasí, že něco důležitýho chybí.',
  190: 'Český sen o vlnách a slunci! Kam vyráží kolony aut každé léto?',
  191: 'Všichni se těšili a pak to přišlo! Jak se dá dokonale zkazit volný den?',
  192: 'Sportovní ambice doma! Krásnej nákup, na kterej po měsíci jen odkládáš věci.',
  193: 'Život v napětí u dveří! Zásilka má dorazit „během dne“ a začíná boj s časem.',
  194: 'Svátky z kraje roku! Zvyky, nad kterými cizinci jen nechápavě kroutí hlavou.',
  195: 'Nová vizáž! Ten vteřinovej test upřímnosti, sotva projdeš dveřmi.',
  196: 'Paměť hlásí plno! Čeho se lidé zbavují jako první oběti?',
  197: 'Konečně konec směny! Ta maličkost, která dokáže okamžitě spravit náladu.',
  198: 'Práce pod tlakem! Některý profese vyžadujou fakt železný nervy každej den.',
  199: 'Návrat zvenku! Automatický pohyb, který uděláme skoro poslepu.',
  200: 'Umění odůvodnit si skleničku! Češi jsou v tomhle opravdoví mistři slova.',
  201: 'Rodičovská předsevzetí! Všechno zní tak snadno, než to malé začne mluvit a mít vlastní názor.',
  202: 'Klasická diskuzní poradna na internetu! Tam stačí napsat půl věty a do pěti minut máte radikální řešení života.',
  203: 'Nepřetržitá šichta bez dovolené! Co dokáže během dne vyšťavit úplně nejvíc?',
  204: 'Domácí ekonomie! Každý pár má vlastní finanční systém — a občas je to čistá alchymie.',
  205: 'Radosti online bazárků! Stačí dát něco na prodej a hned poznáte celou pestrost lidské komunikace.',
  206: 'Tajná koalice prarodičů a vnoučat! Jakmile rodiče otočí hlavu, platí úplně jiný zákony.',
  207: 'Rodinné bouře kvůli drobnostem! Stačí maličkost a celá kuchyně je na nohou.',
  208: 'Archeologie pod kuchyňskou linkou! Každý český byt tam skrývá stejný posvátný poklad.',
  209: 'Kouzlo nákupů na dálku! V katalogu to vypadá skvěle, ale realita po rozbalení občas bolí.',
  210: 'Sladké oslovení zamilovaných! Co ještě zní roztomile doma a co už děsí celý autobus?',
  211: 'Ranní odevzdávání nejmenších! Každý rodič má v zásobě nejméně pět věčných stížností.',
  212: 'Sváteční večer! Měl by být plný klidu a míru… dokud někdo neotevře tu nesprávnou debatu.',
  213: 'Lov na vlastní střechu nad hlavou! V Česku je to dneska větší adrenalin než skok padákem.',
  214: 'Klasická česká olympiáda! Zhluboka dýchat, obrnit se trpělivostí a doufat v zázrak.',
  215: 'Sousedskej dialog v baráku! Tam se ukáže, jak moc se mají lidé v domě opravdu rádi.',
  216: 'Přepadovka u prarodičů! Dveře chladničky se otevřou a člověk si připadá jak v jiným století.',
  217: 'Zlatý fond rodičovských hlášek! Jako děti jsme to nesnášeli… a teď to sami opakujeme!',
  218: 'Ztracené dětské poklady! Každý konec týdne znamená novou výpravu do koše zapomenutých věcí.',
  219: 'Po prvním dni mimo domov! Nikdy nevíte, co za překvapení projde odpoledne dveřmi.',
  220: 'Chutě v očekávání! V dvě ráno dokáže hlava vymyslet kombinaci, ze které kuchaři šedivějí.',
  221: 'Velké životní rozhodnutí! Ten malý papírek na matrice změní někomu celý život.',
  222: 'Studijní a tvůrčí zóna juniora! Jak tohle vůbec může držet pohromadě a nezbortit se?',
  223: 'Operace ticho! Každej rodič zná tajnou strategii, jak ukrást pět minut jen pro sebe.',
  224: 'Účty za potomstvo! Láska je zadarmo, ale všechno kolem má pěkně ostrou cenovku.',
  225: 'Loučení u prarodičů! Dveře už jsou otevřený, ale odchod trvá ještě minimálně dvacet minut.',
  226: 'Základní škola! Místo, kde se legendy předávají z generace na generaci beze změny.',
  227: 'Společné cvaknutí na památku! Dokonalý snímek existuje asi jen na pohlednicích.',
  228: 'Týden bez dozoru rodičů! Ráj na zemi, odkud se žádnému malému dobrodruhovi nechce zpátky.',
  229: 'Nepsaná ústava našich maminek! Každý ji zná nazpaměť, i když jsme proti ní rebelovali.',
  230: 'Nástěnka české domácnosti! Stačí se podívat na dvířka a přečtete celý životopis bytu.',
  231: 'Klasické bazarové pohádky! V popisu všechno září novotou, než se na to podíváte zblízka.',
  232: 'Český internetový klub! Kdyby za každé opakované vlákno padala koruna, jsme miliardáři.',
  233: 'Legendy z klávesnice! Jak vypadá tenhle moderní hrdina očima zbytku internetu?',
  234: 'Náborová poezie! Některé věty z pracovních nabídek by si zasloužily překladač do češtiny.',
  235: 'Komentáře pod články! Divoký západ české duše, kde má každej patent na všechno.',
  236: 'Moderní boj se strojem! Chtěli jste jen rychle zaplatit a najednou prosíte o lidskou pomoc.',
  237: 'Konec měsíce se blíží! Čas kulinářského minimalismu a kreativního hospodaření.',
  238: 'Kancelářské umění vypadat zaneprázdněně! Zatímco šéf kráčí kolem, myš jede na plný obrátky.',
  239: 'Dobrodružství po kolejích! Nikdy přesně nevíte, kdy dojedete a co všechno zažijete.',
  240: 'Kouzelný jazyk velkých firem! Polovina lidí mluví cizí zkratkou a druhá jen vážně přikyvuje.',
  241: 'Displej každého Čecha! Bez téhle ikony by polovina národa ztratila orientaci v čase i prostoru.',
  242: 'Nečekaný hovor od neznámého! Jaká je první česká obranná reakce?',
  243: 'Dálniční elita! Všichni mají dojem, že právě oni mají na silnici přednostní právo.',
  244: 'Moderní randění přes displej! Někdy to připomíná spíš pracovní konkurz než romantiku.',
  245: 'Lovecký instinkt v obchodě! Jakmile se objeví velké lákadlo, rozum jde stranou.',
  246: 'Balíček z daleka za pár korun! Otevřeš ho a realita občas pobaví víc než popis.',
  247: 'Národní sportovní odborníci! U obrazovky i na tribuně každý přesně ví, kde byla chyba.',
  248: 'Studentský život mimo domov! Škola svobody, kreativity a lehkého domácího chaosu.',
  249: 'Rychlý odchod z nákupu! Sáhnete do kapsy a najednou zjistíte, že tam něco zásadního zůstalo.',
  250: 'Tajemství práce z obýváku! Kolegové vidí jen košili nad pasem a zbytek je čistá záhada.',
  251: 'Městský adrenalin na dvou kolech! Procházka centrem občas připomíná akční film.',
  252: 'Digitální pomsta zákazníka! Jakmile to nevyjde, hned padá jedna hvězdička a pořádná slohovka.',
  253: 'Tichý odtok financí! Každý měsíc něco zmizí a člověk to stejně pořád odkládá.',
  254: 'Nejtěžší týdny na vysoké! Krev, pot a obrovská snaha dohnat celý semestr v posledních hodinách.',
  255: 'Barvitá česká mluva! Naše lidová přirovnání jsou malý umělecký kousky.',
  256: 'Čekání v terminálu! Čas tam plyne zvláštně rychle i nekonečně pomalu zároveň.',
  257: 'První velká láska na čtyřech kolech! Sotva jsou klíče v ruce, už se vymýšlí vylepšení.',
  258: 'Plánování letního úniku! Každý chce ráj na zemi — ideálně tak, aby to nezruinovalo účet.',
  259: 'Slovník nové generace! Občas stačí jedna věta a člověk si připadá jak návštěvník z muzea.',
  260: 'Jednodenní výprava za humna! Český turista je vždycky připravený skoro na cokoliv.',
  261: 'Tichý tanec cestujících! Všichni vedle sebe, ale každý ve vlastním vesmíru.',
  262: 'První prázdné zdi a holá podlaha! Co se musí nastěhovat úplně nejdřív?',
  263: 'Zkouška pevnosti nervů ve společném bytě! Někteří lidé jsou dárek… jen ne ten, co chcete.',
  264: 'Klasický kancelářský trapas! Tlačítko Odeslat má rychlost světla, ale hlava občas zaspí.',
  265: 'Student v úzkých! Kdyby za kreativitu při výmluvách dávali zápočet, všichni mají áčko.',
  266: 'Velká písmena a vykřičníky! Český tisk ví, jak z drobnosti vyrobit událost století.',
  267: 'Televizní zrcadlo národa! Všichni tvrdí, že na to nekoukají… a pak znají všechny účastníky.',
  268: 'Kultovní televizní experiment! Po pár minutách víte, že realita je divočejší než scénář.',
  269: 'Kuchařské klání pod kamerami! Někdy vyhraje recept, jindy čirá dramatičnost u stolu.',
  270: 'Víkendová kolona za hranice! Češi znají přesnou mapu sousedů líp než vlastní PSČ.',
  271: 'Stará dobrá tajemná znamení! Racionalita stranou, když jde o vlastní klid.',
  272: 'Nesmrtelná éra televizního prodeje! Zavolejte hned a dostanete druhej zázrak úplně zdarma!',
  273: 'Zasloužený odpočinek po letech práce! Někdy je to větší kolotoč než plný úvazek.',
  274: 'Lákadlo na jeden klik! I když víte, že je to past, prst stejně občas nevydrží.',
  275: 'Zvuky z obrazovky, které nejde dostat z hlavy! Po desátým přehrání už lezou na nervy.',
  276: 'Časová kapsle nad stropem! Stačí vylézt po žebříku a jste zpátky v minulým století.',
  277: 'Zázračné návody na lehčí život! Každý rok přijde nový módní hit, co má všechno vyřešit.',
  278: 'Setkání po letech! Chvíle zdvořilosti, zvědavosti a tichého srovnávání osudů.',
  279: 'Cesta k vodě na hranicích! Čekání, kdy se čas vleče a trpělivost dostává zabrat.',
  280: 'Oheň praská, jiskry lítají a celý kemp začíná notovat. Co nesmí v repertoáru chybět?',
  281: 'Minimalismus v mobilní komunikaci! Proč psát větu, když stačí jedno gesto nebo slabika?',
  282: 'Okamžik pravdy při kontrole! Najednou z každého vylítne oscarový herecký výkon.',
  283: 'Národní horečka na jaře! Na pár týdnů se celá země spojí v jednom velkém fandění.',
  284: 'Prosincová klasika na náměstí! Chladný vzduch, vůně a sváteční nálada všude kolem.',
  285: 'Léto pod otevřeným nebem! Tři dny hluku, svobody a vzpomínek, co se těžko vysvětlují.',
  286: 'Sladké snění o pohádkovém tiketu! Kdyby to konečně cinklo, jaký by byl první tah?',
  287: 'Dokonalé rozmazlování! Čas vypnout hlavu a nechat tělo konečně vydechnout.',
  288: 'První dubnový den! Nikomu nevěřte a mějte oči na stopkách celý den.',
  289: 'Poslední noc v roce! Velká očekávání… a někdy ještě větší ranní překvapení.',
  290: 'Rituál u pásu! Otázky, které už prodávající i nakupující umí recitovat ze spaní.',
  291: 'Když se Češi seřadí do zástupu! Někdy stačí malý podnět a stojí půlka města.',
  292: 'Stačí jedna věta u dortu a celá místnost se okamžitě promění v diskuzní studio!',
  293: 'Nedělní pohled na horu textilu! Věčný vnitřní boj mezi svědomím a pohodlím.',
  294: 'Sotva v cizině řeknete, odkud jste, hned přilítne klasická reakce!',
  295: 'Digitální nástěnka přátel! Některé příspěvky nás nutí tiše dát tlačítko skrýt.',
  296: 'Tajný koutek optimismu v šatníku! Věci, co čekají na svůj velký návrat už roky.',
  297: 'Sváteční hostina bez hlavních hvězd! Co dalšího patří na sváteční tabuli?',
  298: 'Česká recyklace z přesvědčení! Prázdný kelímek u nás nikdy nekončí hned po dojedení.',
  299: 'Nedělní večer u obrazovky! Emocionální houpačka pro celou domácnost.',
  300: 'Velká filozofická otázka každého budíku! Co člověka nakonec vytáhne zpod peřiny?',
};

const INTRO_QUIPS = [
  'Tomi Paci je zpátky na scéně! Tak se ukažte, vy moji šoumeni.',
  'Vsákneš se do mě jako déšť… a teď radši odpovídejte, než vám uteče čas!',
  'Tomi Paci nedělá chyby. Tomi Paci dělá umělecký pauzy! Teď jste na řadě vy.',
  'Přemýšlejte jako průměrnej Čech v pátek po desátý — to vám půjde samo!',
  'Ozzák se právě napil a čeká, jestli někdo konečně řekne něco chytrýho.',
  'V osmdesátým osmým v kulturáku v Pardubicích by tohle vyprodalo sál! Tak pište!',
  'Marcelka říká, že jste skvělí… ale já tomu uvěřím, až uvidím vaše odpovědi!',
  'Iva by se za ty vaše nápady styděla, ale Lexa by tleskal. Jedeme dál!',
  'Hlavně bez stresu. Kdo se bojí, nesmí na pódium ani do první řady!',
  'Dámy a pánové, tady se láme chleba… a možná i pár tajných sympatií.',
  'Nalaďte si mozek na českou frekvenci a pošlete tam něco šťavnatýho!',
  'Čas nečeká na nikoho — ani na zpěváka s trvalou, ani na vás!',
  'Zkuste myslet jako celej národ — první myšlenka bývá ta nejsilnější!',
  'Tady se nerozhoduje o Nobelovce, ale o cti a potlesku v sále!',
  'Když nevíte, napište to, co by napadlo vašeho strejdu po dlouhým dnu!',
  'Bílé sako je připravený, světla svítí — ukažte, co v těch hlavách máte!',
  'Pozor, žádné opisování od souseda… tedy pokud se nechcete srazit!',
  'Zhluboka se nadechněte a tipujte jako praví Češi!',
  'Než stihnu mrknout na kameru, chci vidět pořádný český odpovědi!',
  'Kdo tohle trefí, dostane ode mě virtuální autogram na tričko!',
  'Mozky na plnej výkon! Tady se teď hraje o slávu i o respekt v místnosti!',
  'Žádné složitosti — první nápad bývá u Čechů ten nejsilnější!',
  'Ticho v sále, prsty na klávesnici… ať to lítá jak noty na koncertě!',
  'Kdo tipne úplně mimo, tomu Ozzák pošle smutnej pohled přes půllitr.',
  'Odhoďte zábrany! Tohle je průzkum český duše, ne písemka ze slušnosti.',
  'Soustřeďte se! I moje bývalá manažerka říká, že někdy stačí selskej rozum.',
  'Dobrej tah pro odvahu a jedna chytrá myšlenka — víc nepotřebujete!',
  'Už vám tikají hodiny! Nechte tu duši promluvit jako v karaoke baru o půlnoci.',
  'Tohle je otázka pro opravdový znalce českýho života. Ukažte se!',
  'Hlavně neposílejte odpovědi, za který by se styděl i náš soused z třetího.',
  'Máte před sebou tabuli plnou český pravdy. Kdo jí přijde na kloub?',
  'Kdyby se za tohle rozdávaly ceny Anděl, už bych měl plnej sklep.',
  'Nešpekulujte jak právník na schůzce! První poctivej tip většinou bere body.',
  'Ozzák se sází o škopek, že tohle většina z vás trefí hned napoprvé!',
  'Rozjeďte to naplno a pusťte do éteru tu nejčeskejši odpověď!',
  'Tady nejde o to být nejchytřejší, ale myslet stejně jako půlka republiky.',
  'I moje paruka z osmdesátýho šestýho napětím praská ve švech!',
  'Připravit, pozor, tipovat! Ať to na tabuli pěkně cinká!',
];

const ANSWER_QUIPS = {
  'bramborak': 'Bramborák! Zlatý, mastný a smrdí po česneku — přesně Tomiho recept na sobotní ráno!',
  'uchyl': 'Úchyl! No konečně někdo řekl nahlas, co si tu půlka lidí potichu šušká!',
  'pivo': 'Pivo! Jediná odpověď, u který by Ozzák ronil zlatý slzy a hned objednal další rundu!',
  'tanga': 'Tanga! Aha! Právě jsme oficiálně přepnuli do nočního vysílání pro dospělý!',
  'kalhotky': 'Kalhotky! No teda… vidím, že se tady dneska nikdo nečervená. Tomi Paci schvaluje!',
  'podprsenka': 'Podprsenka — vynález, kterej sklízí největší potlesk přesně ve chvíli, kdy jde dolů!',
  'slepe strevo': 'Slepé střevo! Radši na stole u doktora než na rande po třetím vínu.',
  'bordel': 'Bordel! Tomu se v šoubyznysu říká „tvůrčí ateliér Tomiho Paciho“!',
  'bordel neporadek': 'Bordel! U Ozzáka doma se tomu říká „organizovaná svoboda“.',
  'kousani nehtu': 'Kousání nehtů! Hlavně neokousávejte mobily, Tomi Paci vám nový nezaplatí!',
  'dloubani v nose': 'Dloubání v nose! Na červenou v autě to dělá každej — a kdo říká že ne, kecá!',
  'cert': 'Čert! Chlupatý, smrdí po síře a tahá tě do pekla… připomíná mi to jedno rande na Žižkově.',
  'cesnecka': 'Česnečka! Česká první pomoc — zvedne tě z márnice a odradí i moc dotěrnou tchyni.',
  'plac': 'Pláč! Zdravá strategie: nejdřív se vybrečet, pak otevřít flašku a pustit si mýho ploužáka.',
  'ponozky': 'Ponožky! V deseti letech trauma, ve třiceti vrchol erotiky pod peřinou.',
  'svickova': 'Svíčková se šesti! Jediná věc, kvůli který by i Tomi Paci odložil mikrofon.',
  'utopenec': 'Utopenec! Vypadá jak špatný rozhodnutí, chutná jak ráj. Přesně můj styl!',
  'mobil': 'Mobil na záchodě! Jediný místo, kde se člověk ještě v klidu zasměje.',
  'd1': 'D1 — parkoviště, kde si člověk stihne poslechnout celý album Tomiho Paciho třikrát dokola.',
  'nazdravi': 'Na zdraví! Kdyby se za tohle dávala zlatá deska, má ji celá republika!',
  'nevera': 'Nevěra! Právě v týhle místnosti stoupla teplota o pět stupňů. Kdo kouká do stolu?',
  'vrazda': 'Vražda?! No tedy, vy jste veselá parta. Tomi Paci radši zůstane u tichý domácnosti.',
  'policie': 'Policie! Blikačka, odznak… a to sladký „pane řidiči, dýchněte mi do přístroje“.',
  'policista': 'Policista! Ruce na volant, nevinný úsměv… a tvářit se, že ty dvě piva byla nealko.',
  'divadlo': 'Do divadla v džínách? To je horší než zpívat „Vsákneš se do mě“ na pohřbu!',
  'cocka': 'Čočka! Ať jsou peníze… jen druhej den radši nikomu nepodávat sirky.',
  'klice': 'Klíče! Věčně zmizelý hned vedle důstojnosti a pravý ponožky.',
  'sam doma': 'Sám doma! Kevin řeší zloděje líp než manažer Tomiho Paciho smlouvy.',
  'tri orisky pro popelku': 'Popelka! Bez ní by v Česku ani nezačal Štědrý večer.',
  'kapr': 'Kapr! Jediná ryba, co má na Vánoce lepší ubytování ve vaně než půlka sídliště.',
  'matematika': 'Matematika! Kdo proboha napadlo cpát písmena do počítání?!',
  'pomali ridici': 'Pomalí řidiči v levým pruhu — okamžitá ztráta slušnýho vychování.',
  'chrapani': 'Chrápání! Nejspolehlivější antikoncepce, co kdy příroda vymyslela.',
  'praha': 'Praha! Zlatá matička… a pivo za osmdesát pět? Čistej terorismus!',
  'brno': 'Brno! Hlavní město škopků a orloje ve tvaru… no, každý ví, co to připomíná!',
  'tampon': 'Tampon! No prosím, medicínská romantika přímo k pátečnímu pivu!',
  'tasemnice': 'Tasemnice! Dieta pro odvážné — žereš bůček a stejně se vejdeš do upnutých džínů!',
  'kliste': 'Klíště! Přisaje se, vysaje tě a nic nedá zpátky. Skoro jako jedna moje bývalka.',
  'grilovani': 'Grilování! Pět minut u uhlí, dvě hodiny filozofování s pivem a kleštěma v ruce.',
  'vanoce': 'Vánoce! Svátek klidu, lásky a tichého řevu nad bramborovým salátem.',
  'rum': 'Rum v čaji! Tradiční český vitamín od rýmy po zlé myšlenky.',
  'med': 'Med! Sladkej, lepkavej… ale radši ho nekomentuju dál, mám tu i slušnou část publika.',
  'pes': 'Pes! Jedinej, kdo ti neodmlouvá, když přijdeš opilej ve tři ráno a zpíváš falešně.',
  'kocka': 'Kočka! Drzá, nezávislá a dívá se na tebe s pohrdáním. Čistá divá!',
  'maslo': 'Máslo! Dneska tak drahý, že si ho mažou jen rockové hvězdy.',
  'mleko': 'Mléko! Ne, Ozzák to opravdu nepije. Říká, že to kazí chuť na dvanáctku.',
  'lyze': 'Lyže! Po třetím svařáku je i dětský vlek adrenalin jak sjezd na Kitzbühelu!',
  'snih': 'Sníh! Děti jásají, řidiči brečí a silničáři o něm prvně slyší v televizi.',
  'vino': 'Víno! Někdy bílý, někdy červený… hlavně když po něm holkám chutná Tomi Paci!',
  'nuz': 'Otevírat víno nožem? Česká vysoká škola — buď se pije, nebo se jede na šití!',
  'varecka': 'Vařečka! Důkaz, že s kuchyní od babičky dobudeš i láhev chardonnay.',
  'kava': 'Káva! Legální droga, bez který bych ráno zvládl jen bručet jak Ozzák.',
  'prasky': 'Ibalgin! Růžová pilulka odpuštění po páteční „jedné malý“.',
  'ibalgin': 'Ibalgin! Zázrak, co zachránil víc nedělních obědů než svěcená voda.',
  'fazole': 'Fazole! Romantickej večer zaručen… pokud má každej vlastní ložnici.',
  'koureni': 'Kouření! Platíš za to, aby ti smrděla kožená bunda. Hrůza!',
  'zlobi': 'Děti zlobí? Vždycky mají žízeň, hlad a pět životních otázek přesně po zhasnutí!',
  'spanek': 'Spánek! Nejlevnější terapie, když život nemá dobrý refrén.',
  'jidlo': 'Jídlo! Správná odpověď na smutek, kocovinu i nudnou poradu.',
  'flirtuji': 'Flirtování! Pohledy, úsměv… a někdy trapný ticho po mým nejlepším balicím vtipu.',
  'svlekaji se': 'Svlékají se! Konečně taktika bez zbytečnýho chození kolem horký kaše!',
  'striptyz': 'Striptýz! No tak tohle by na odpoledním koncertě neprošlo. Tady naštěstí jo!',
  'sexy pradlo': 'Sexy prádlo! Kdo z vás právě pod stolem dostal inspiraci na dnešní noc?',
  'kurva sakra': 'Kurva, sakra! Přesně tak zní česká poezie po druhým pivu a prohraným hokeji!',
  'nahy': 'Chodit doma nahej? Jen zatáhni žaluzie, ať sousedka nedostane infarkt… nebo nevyfotí!',
  'chodi nazi ve spodnim pradle': 'Chodit doma bez kalhot — nejvyšší stupeň pohody! Tomi Paci to dělá jen při skládání hitů.',
  'prujem': 'Průjem na dovolený! Faraonova pomsta — poznáš všechna WC v okruhu dvou kilometrů.',
  'kocovina': 'Kocovina! Tučná faktura za večer, ze kterýho si půlku nepamatuješ.',
  'vyprostovak': 'Vyprošťovák! Klín se klínem vytlouká, říkal Ozzák a vždycky měl pravdu!',
  'vrtani': 'Vrtání v sobotu ráno! To je česká hymna rekonstrukce a důvod k rozvodu sousedů.',
  'porno': 'Porno?! Děkuji za upřímnost, konečně jsme přestali hrát na slušňáky!',
  'obsah 18': 'Obsah pro dospělé! Vidím, že historie prohlížeče tu má dneska hodně zajímavých kapitol.',
  'mluvenim o ex': 'Mluvení o ex! Nejrychlejší způsob, jak proměnit romantickou večeři v rychlej sprint na tramvaj.',
  'musime si promluvit': 'Musíme si promluvit! Čtyři slova, po kterých i otrlému chlapovi zbělají vlasy.',
  'nic mi neni': '„Nic mi není!“ — český překlad: právě jsi v průšvihu na následující tři dny.',
  'delej si co chces': '„Dělej si, co chceš!“ — past, do který se chytí jen naprostej začátečník!',
  'sex': 'Sex přes zeď! Tak to je buď hodně dobrá noc, nebo hodně tenká cihla!',
  'stenani': 'Sténání od sousedů! Ozzák by si myslel, že tam někdo stěhuje těžkou skříň.',
  'eroticke hracky': 'Erotické hračky! Hlavně ať to nezazvoní z kabelky, když jde babička pro brýle!',
  'zapalovac': 'Zapalovač! Černá díra na hospodských stolech — zmizí rychleji než můj honorář.',
  'propiska': 'Propiska! Nikdy nefunguje, když ji potřebuješ, a do týdne je u jinýho majitele.',
  'kebab': 'Kebab ve dvě ráno! Jediný jídlo, co tě zachrání před jistou smrtí na zastávce.',
  'pizza': 'Pizza! Zdravý jídlo, vždyť jsou na ní rajčata… a někdy i ananas pro kacíře.',
  'burger': 'Burger! Velkej tak, že si vykloubíš čelist, ale stejně si ho dáš s hranolkama.',
  'comeback': 'Comeback! Zlatá éra český televize! Tomi Paci se dojemně klaní a Ozzák otevírá pivko!',
  'pelisky': 'Pelíšky! Kdo neví, kde udělali soudruzi z NDR chybu, není Čech!',
  'slunce seno': 'Slunce, seno! Hoštice jsou náš národní poklad — i s babičkou na posteli.',
  'magnetku na lednici': 'Magnetka na lednici! Důkaz, že jsi fakt byl u moře, i když ses vrátil bílej jak stěna.',
  'magnetka': 'Magnetka! Povinné mýtné z každý dovolený, aby sousedi viděli.',
  'naplast': 'Náplast! Když nepomůže na prst, přelep si s ní aspoň špatný svědomí.',
  'rychla jizda': 'Rychlá jízda! Český národní sport — hlavně když bliká modrá a už se nedá brzdit.',
  'spatne parkovani': 'Špatné parkování! Botička jako módní doplněk od městský policie.',
  'dustojnost': 'Ztracená důstojnost na párty! Ta se většinou najde až v pondělí odpoledne pod postelí.',
  'pamet': 'Ztracená paměť! Tomu se v našich kruzích říká „ekologický režim po páteční noci“.',
  'zehleni': 'Žehlení! Nejhorší vynález hned po pondělním budíku a teplým pivu.',
  'myti oken': 'Mytí oken! Jakmile je umyješ, zaručeně do hodiny začne pršet.',
  'revizor': 'Revizor! Zázračný okamžik, kdy se z půlky vagónu stanou sprinteři na olympijské úrovni.',
  'prijede moje mama': 'Přijede tchyně! Ozzák už balí stan a Tomi Paci se stěhuje do šatny.',
  'dort': 'Dort! Hlavně ať při sfoukávání svíček nikdo neprská do krému.',
  'vyvar': 'Vývar! Tekutý zlato českých babiček — vyléčí rýmu, smutek i sobotní ráno.',
  'kulajda': 'Kulajda! S vajíčkem a koprem — poezie, kterou cizinci nikdy nepochopí.',
  'bramboracka': 'Bramboračka! Pořádně hustá, aby v ní stála lžíce jak Tomi Paci u mikrofonu.',
  'hranolky': 'Hranolky! Oficiální zelenina všech unavených pánů a dětí do osmdesáti let.',
  'ryze': 'Rýže! Bezpečná příloha pro všechny, kdo už dneska měli moc knedlíků.',
  'klavir': 'Klavír! Romantika na venek, nekonečný dril pro rodiče v obýváku.',
  'kytara': 'Kytara! Jakmile ji někdo vytáhne u ohně, začíná bitva o to, kdo zná víc akordů.',
  'fletna': 'Flétna! Nástroj, po kterém rodiče tajně sní o zvukovém těsnění na zdi.',
  'kapesnik': 'Kapesník! Základní zbraň každý český babičky — vytáhne ho dřív, než stihneš kýchnout.',
  'bonbony': 'Bonbóny! Hašlerky v kabelce, tajnej poklad každý nedělní návštěvy.',
  'opilec': 'Opilec na firemním večírku! Ráno si nic nepamatuje, ale firma si to pamatuje deset let.',
  'vlezlec': 'Podlézač šéfovi! Ten se směje i vtipům, u kterých i kopírka radši ztichne.',
  'hubnuti': 'Hubnutí od pondělí! Nejoblíbenější český sport, hraje se zásadně v neděli večer u lednice.',
  'dieta': 'Dieta! Krátké období mezi večeří a noční návštěvou spíže.',
  'cviceni': 'Cvičení! Permice do fitka jako drahej talisman v peněžence.',
  'prsi': 'Prší! Klasika, u který se rozpadla nejedna rodinná dovolená kvůli sedmě.',
  'clovece nezlob se': 'Člověče, nezlob se! Nejsmutnější název v dějinách — všichni se u toho stejně zlobí!',
  'dostihy a sazky': 'Dostihy a sázky! Tam se ukázalo, kdo z rodiny má duši bezohlednýho kapitalisty.',
  'babovka': 'Bábovka! Buď je nadýchaná jak obláček, nebo funguje jako spolehlivej betonovej blok.',
  'kofola': 'Kofola! Národní poklad — když ji miluješ, není co řešit!',
  'plavky': 'Plavky! Důkaz, že léto je oficiálně tady a výmluvy na zimu skončily.',
  'opalovaci krem': 'Opalovací krém! Kdo na něj zapomene, bude večer svítit jak semafór na D1.',
  'prd': 'Prd na veřejnosti! Hned se všichni začnou tvářit, že to byl zvuk podrážky o linoleum.',
  'pad': 'Pád na veřejnosti! První reflex není zkontrolovat koleno, ale tvářit se, že jsi to měl v plánu.',
  'sprcha': 'Horká sprcha! Místo, kde vyhraješ všechny hádky, co se staly před třemi hodinami.',
  'vana': 'Plná vana! Královský lázně, kde i největší drsňák ztichne jak pěna.',
  'toaletni papir': 'Toaletní papír v akci! Kdyby měl burzu, Češi by už dávno byli multimilionáři.',
  'zakusek': 'Zákusek ke kafi! Větrník, špička a najednou je hned lepší den.',
  'bramborovy salat': 'Bramborový salát! Recept, kvůli kterýmu se o Vánocích hádá půlka rodin.',
  'smazeny syr': 'Smažák s tatarkou! Jediná bezmasá věc, kterou uznává i Ozzák.',
  'rizek': 'Řízek! S chlebem do alobalu a můžete klidně vyrazit na Jadran.',
  'gulas': 'Guláš! Pořádně tmavej a hustej — nejlepší výživa pro rockery i řidiče kamionu.',
  'tatarak': 'Tatarák! Syrový maso, hodně česneku a pak tři dny romantika s odstupem dvou metrů.',
  'nakladany hermelin': 'Nakládaný hermelín! Čím dýl leží v oleji, tím víc připomíná mýho souseda.',
  'hokej': 'Hokej! Jediný dva týdny v roce, kdy je každej Čech z gauče reprezentačním trenérem.',
  'fotbal': 'Fotbal! Devadesát minut běhání a v hospodě deset hodin rozebírání ofsajdu.',
  'biatlon': 'Biatlon! Jedinej sport, kde se dýchá jak po schodech a pak se ještě střílí.',
  'sprchovy gel': 'Sprchový gel k Vánocům! Diskrétní vzkaz od rodiny, že už by to chtělo změnu.',
  'kosmetika': 'Sada kosmetiky! Pětkrát se usměješ, poděkuješ a v lednu ji pošleš dál bratranci.',
  'trenky': 'Trenky pod stromečkem! Klasika, která nikdy nezklame — ani když už jsou těsný.',
  'svetr': 'Pletenej svetr! Kousavej tak, že tě to udrží vzhůru i na půlnoční mši.',
  'ovladac': 'Ovladač od televize! Největší symbol moci v každý český domácnosti.',
  'router': 'Restartovat router! Český IT řešení na všechno od výpadku netu po krizi středního věku.',
  'lepeni se na zadek': 'Lepení se na zadek! Kdyby měli víc místa, tak si sednou přímo na zadní sedačku.',
  'nedani blinkru': 'Nedání blinkru! Šetření žárovkou na úrovni mistrovství republiky.',
  'cykliste': 'Cyklisti na silnici! V neděli peloton, v autě nekonečná zkouška dobrýho vychování.',
  'chata': 'Chata! Místo, kam jedeš odpočívat a skončíš s lopatou v ruce u plotu.',
  'chalupa': 'Chalupa! Česká letní olympiáda v sekání trávy a hledání ztracených klíčů.',
  'bazen': 'Bazén na zahradě! Pět hodin chemie a filtrace na deset minut koupání.',
  'kolo': 'Kolo! Buď vyrazíš na výlet do přírody, nebo si jen koupíš hezkou přilbu do skříně.',
  'turistika': 'Turistika! Šest kilometrů do kopce jen proto, aby nahoře chutnalo pivo dvakrát líp.',
  'koupani': 'Koupání! Voda má čtrnáct stupňů, ale Čech do ní stejně vleze a tvrdí, že je to osvěžující.',
  'behani': 'Běhání! Jediná aktivita, kde se po kilometru ptáš sám sebe, komu chceš co dokázat.',
  'cokolada': 'Čokoláda! Zázrak, co zmizí z lednice dřív, než stihneš říct „to je na pečení“.',
  'susenky': 'Sušenky ke kafi! Dáš si jednu a zničehonic držíš v ruce prázdnej obal.',
  'kolac': 'Koláč od babičky! Nejlepší lék na zlomený srdce i prázdný konto.',
  'buchta': 'Buchta na neděli! Vůně, kvůli který by i Ozzák vstal před polednem.',
  'testoviny': 'Těstoviny! Studentská klasika, která drží českou ekonomiku nad vodou.',
  'brambory': 'Brambory! Skromná legenda, která utáhla půlku českejch dějin.',
  'knedliky': 'Knedlíky! Jediná příloha na světě, co umí nasát omáčku i všechny životní starosti.',
  'syr': 'Sýr! Čech dá eidam skoro na všechno — kdyby to šlo, tak i do kafe.',
  'sunka': 'Šunka na chleba! Hlavně vybrat tu s nejvyšším procentem masa, ať je klid v duši.',
  'pastika': 'Paštika! Legendární cestovní měna každý český dovolený u moře.',
  'housle': 'Housle! První dva roky zní jak sténání kocoura na střeše.',
  'bici': 'Bicí! Nejlepší dárek pro dítě… pokud ho chcete věnovat nejhoršímu nepříteli.',
  'trubka': 'Trubka! Sousedé ji milují obzvlášť v sobotu ráno o sedmý.',
  'sachy': 'Šachy! Tiché bojiště, kde se i dědeček mění v bezohlednýho stratéga.',
  'pexeso': 'Pexeso! Krutá připomínka, že pětiletý dítě má lepší paměť než ty.',
  'marias': 'Mariáš! Hospodská vysoká škola psychologie, blafování a pevných nervů.',
  'wellness': 'Wellness! Dvě hodiny v bublinkách a pak účet, ze kterýho ti zase ztuhnou záda.',
  'zpozdeni': 'Zpoždění! České dráhy a autobusy učí náš národ zenovému klidu už sto let.',
  'tlacenice': 'Tlačenice v MHD! Víc těsný kontakt než na prvním ploužáku v devadesátkách.',
  'zubni kartacek': 'Zubní kartáček z bazaru?! To už chce opravdu hodně silný žaludek.',
  'matrace': 'Matrace z druhé ruky! Radši ani nechtěj vědět, kolik snů a nočních můr zažila.',
  'boty': 'Boty! Buď tlačí, nebo jsou v nich díry — ale stejně se v nich chodí.',
  'destnik': 'Deštník! Jediná věc, která spolehlivě zmizí vždycky první den podzimního deště.',
  'kradez': 'Krádež! Doufám, že tady zrovna nikdo nepřiznává něco, na co by přišla kriminálka.',
  'telefon za volantem': 'Telefon za volantem! Dvě vteřiny na displeji a účet za pokutu na celej měsíc.',
  'mobil za volantem': 'Mobil za volantem! Za tohle dneska body lítají rychleji než piva na baru.',
  'utirani prachu': 'Utírání prachu! Jediná práce, kde po pěti minutách nepoznáš, že jsi začal.',
  'bez pasu': 'Jízda bez pásu! Drahý způsob, jak ukázat, že máš moc důvěry ve své brzdy.',
  'izolepa': 'Izolepa! Česká inženýrská škola — když se to hýbe a nemá, použij pásku!',
  'slimaci': 'Slimáci! Jediná armáda, která dokáže zničit zahradu rychleji než stavební firma.',
  'rotoped': 'Rotoped! Nejdražší věšák na mokrý ručníky a starý mikiny v českým obýváku.',
  'sandaly s ponozkami': 'Ponožky v sandálech! Národní módní poklad, co děsí turisty od Makarský po Tokio.',
  'ponozky v sandalech': 'Ponožky v sandálech! Jestli tohle někdo obhajuje, Ozzák mu osobně schová boty.',
  'chorvatsko': 'Chorvatsko! Druhej českej kraj — na pláži slyšíš víc češtiny než v Brně.',
  'koprovka': 'Koprovka! Buď ji miluješ jak první lásku, nebo utíkáš oknem jak ze školní jídelny.',
  'kabat': 'Kabát! Jakmile zazní první akord, i tichý účetní začne řvát na celý sál.',
  'karel gott': 'Karel Gott! Božský Kája — jediná konkurence, kterou Tomi Paci kdy uznal!',
  'mycka': 'Myčka nádobí! Vynález, co zachránil víc manželství než všechny psychologický knížky.',
  'susicka': 'Sušička prádla! Konec šňůr v obýváku a začátek hledání záhadně sražených svetrů.',
  'vterinove lepidlo': 'Vteřinový lepidlo! Opraví hrnek i přilepí dva prsty na celý odpoledne.',
  'ocet': 'Ocet! Český elixír od vodního kamene po křivý pohled tchyně.',
  'kaktus': 'Kaktus! Jediná rostlina, co tě nepustí k tělu — skoro jak jedna moje bývalá.',
  'pergola': 'Pergola! Místo, kde se v neděli plánuje rekonstrukce a stejně se jen pije pivo.',
  'sroubovak': 'Šroubovák! Základní zbraň proti viklavým židlím a nábytku ze Švédska.',
  'kladivo': 'Kladivo! Když nepomůže rozumná domluva, přichází česká diplomacie.',
  'rajcata': 'Rajčata! Vlastní z balkonu chutnaj vždycky jak medaile, i když jich vyrostou tři.',
  'jahody': 'Jahody! Sníš půl košíku dřív, než je vůbec doneseš do kuchyně.',
  'meloun': 'Meloun! Léto na talíři a půlka trička mokrá až po pupík.',
  'ananas': 'Ananas na pizze! Právě jsme otevřeli třetí světovou válku v kuchyni.',
  'popcorn': 'Popcorn! Půlka zmizí ještě během reklam a zbytek najdeš druhej den v kapse.',
  'pomlazka': 'Pomlázka! Tradice, při které si půlka Evropy klepe na čelo a my se skvěle bavíme.',
  'cappuccino': 'Cappuccino! S pěnou přes půl hrnku a povinnou fotkou před prvním lokem.',
  'slivovice': 'Slivovice! Moravský lék na všechno od rýmy po ztrátu iluzí.',
  'hrib': 'Pravák! Jediná věc, kvůli který Čech dobrovolně vstává v neděli v pět ráno.',
  'vanilkove rohlicky': 'Vanilkové rohlíčky! Zmizí z krabice ještě před Štědrým dnem, nikdo neví jak.',
  'spenat': 'Špenát ze školní jídelny! Trauma, kvůli kterýmu se i dospělí chlapi budí s křikem.',
  'teplaky': 'Tepláky! Oficiální domácí kroj naší republiky.',
  'dudlik': 'Dudlík! Zázračný tlačítko na ticho — dokud nespadne pod gauč.',
  'rozvod': 'Rozvod! Rada číslo jedna na internetu i když ti jen nevynesl koš.',
  'igelitka': 'Taška plná igelitek! Český národní poklad schovaný pod každým dřezem.',
  'taska plna igelitek': 'Taška plná igelitek! Kdyby ji zdanili, státní rozpočet by byl v plusu.',
  'aktualni': '„Je to ještě aktuální?“ — a pak už nikdy žádná odpověď. Klasika!',
  'cerna kocka': 'Černá kočka přes cestu! Radši třikrát plivnout přes rameno, i když je to jen sousedova Míca.',
  'kominik': 'Kominík! Chytit se za knoflík — hlavně ne u cizího člověka v autobuse.',
  'octavia': 'Škoda Octavia v TDI! Oficiální vládce levého pruhu všech českých dálnic.',
  'alza': 'Alzák! Zelený mimozemšťan, kterej křičí z televize hlasitěji než sousedova vrtačka.',
  'vymena manzelek': 'Výměna manželek! Deset dní, jedna kamera a nový životní standardy pro celou republiku.',
  'prostreno': 'Prostřeno! Kde se hodnotí hlavně to, jestli jste si našli v bytě správnej prach.',
  'svarak': 'Svařák na trzích! Zahřeje ruce, zvedne náladu a vyčistí peněženku.',
  'trdelnik': 'Trdelník! Staročeská tradice, která vznikla minulý úterý za stovku.',
  'cringe': 'Cringe! Ten kouzelnej pocit, když se stydíš i za někoho jinýho.',
  'flexit': 'Flexit! Ukázat všem, jak se máš skvěle — hlavně aby to viděla bývalá.',
  'ghosting': 'Ghosting! Zmizet jak pára nad hrncem a tvářit se, že mobil neexistuje.',
  'priloha': 'Zapomenutá příloha! Nejrychlejší způsob, jak poslat dva maily za pět vteřin.',
  'asap': 'ASAP! Překlad: šéf si na to vzpomněl před minutou a chce to včera.',
  'stravenky': 'Stravenky! Druhá neoficiální česká měna hned po lahváčích.',
  'home office': 'Home office! Ráno košile na kameru, dole tepláky a v mezičase běží pračka.',
  'ok': '„Ok.“ — dvě písmenka, která dokážou vyvolat víc napětí než detektivka.',
  'palec nahoru': 'Palec nahoru! Nejtišší způsob, jak ukončit konverzaci bez zbytečných slov.',
  'patek trinacteho': 'Pátek třináctého! Radši nevylézat z postele a nevětrat peněženku.',
  'kosmodisk': 'Kosmodisk! Legendární klenot nočního teleshoppingu z devadesátek.',
  'dovolena': 'Dovolená! Týden klidu a dva týdny dohánění e-mailů v práci.',
  'sazka': 'Sportka! Každou neděli na chvíli milionářem… do večerního losování.',
  'duchodce': '„Po důchodci z Německa!“ — nejslavnější pohádka českých autobazarů.',
  'vifon': 'Vifonka! Studentská svíčková za pár korun a pět minut nadějí.',
  'krabicka': 'Prázdná krabička od pomazánky! Základní nádoba na jídlo i na šroubky.',
  'zviratka': 'Zvířátka na internetu! Jediná věc, kvůli který se ještě svět úplně nezbláznil.',
  'tkanicka': '„Máš rozvázanou tkaničku!“ — nestárnoucí aprílová klasika od roku padesát.',
  'virivka': 'Vířivka! Bublinky, klid a pocit, že svět mimo vodu neexistuje.',
  'sauna': 'Sauna! Dobrovolné pečení za vlastní peníze — ale potom je člověku jak v ráji.',
  'masaz': 'Masáž! Když ti konečně někdo vrátí záda do původního tvaru.',
  'slevy': 'Slevy v letácích! Česká verze nedělní literatury.',
};

const POPUP_FALLBACK_QUIPS = {
  topHit: [
    'První příčka! Tomi Paci by vám za tohle věnoval autogram i mrknutí!',
    'Bum! Jednička na tabuli — na tohle se pije až do rána!',
    'Čistej zásah přímo na špičku! Takhle přesně vypadal můj singl z osmdesátýho devátýho.',
    'Královská jednička! Váš mozek právě naladil stejnou vlnu jako deset milionů Čechů.',
    'Přesně na střed! Takhle se to hraje na vyprodaným stadionu!',
    'Nejčastější odpověď padla! Zvedněte půllitry a užijte si slávu.',
    'Zlatá medaile na tabuli! Ani babička z Moravy by to neřekla líp.',
    'Špička ledovce! Kdo tohle trefil, zná českej lid skrz naskrz.',
    'Jasná jednička! Tomu se říká číst myšlenky celýmu národu.',
    'Rána přímo do čela tabule! Ostatní už jen tiše koukají.',
    'Největší hit průzkumu je venku! Dj Tomi Paci dává plnou hlasitost!',
    'Tohle byla sázka na jistotu — a vyšla na sto procent!',
  ],
  collision: [
    'Srážka! Dva mozky na stejný vlně — ale body jsme zmírnili, ať nebrečíte!',
    'Au, kolize! Skoro jak dva rivalové v jedný šatně — ale pořád hezký body!',
    'Stejná myšlenka! Aspoň víte, že k sobě patříte… no, skoro.',
    'Duet na tabuli! Tomi Paci by to zazpíval dvojhlasně, vy si aspoň dělíte body.',
    'Pozor, nehoda v myšlení! Hlavně že ne volanty, tady berete solidní podíl.',
    'Telepatie! Až moc blízká — příště zkuste každej trochu jinej kout mozku.',
    'Tuhle odpověď si opsali i bez nahlížení! Dělíme, ale nebojte, bolí to jen trošku.',
    'Máte to sladěný jak moje doprovodná kapela po třetím pivu! Srážka!',
    'Dvojitá porce jedný myšlenky! Aspoň vám to vyšlo na férovku.',
    'Synchronizovaná trefa! Naštěstí u nás se nesráží úplně na nulu.',
    'Kdo se směje naposled, ten nepsal to stejný co soused!',
    'Kolektivní mozek zafungoval! Body se jemně rozdělí.',
  ],
  streak: [
    'Hoří to! Série tří tref v řadě — Tomi Paci tasí zlatou desku i pět bodů bonus!',
    'Někdo je v laufu jak já v Pardubicích! Tři zásahy za sebou!',
    'Hat-trick! Kdo ho zastaví?! Pět bonusových bodů letí rovnou na účet!',
    'Nezastavitelná mašina! Tři trefy po sobě a z publika lítají podprsenky!',
    'Série jak hrom! Zbytek stolu by se měl trochu probrat!',
    'Tohle už není náhoda, to je čistej talent! Další pětka navrch!',
    'Zlatá řada! Tři zásahy za sebou — Ozzák už dolévá oslavnou dvanáctku.',
    'Rozjetej vlak bez brzd! Bonus pět bodů naprosto zaslouženě.',
    'Trojnásobná trefa! Tomi Paci by vám za tohle udělal soukromou šňůru.',
    'Tři v řadě bez jedinýho zakolísání! Kdo to dneska vůbec zastaví?',
    'Plnej plyn! Bonusová pětka letí přímo na vaši hromádku.',
    'Tady hoří guma! Nádherná série tří přesných ran.',
  ],
  rareHit: [
    'Tak tohle vytáhli z úplnýho dna! Jako zapomenutou pásku pod sedačkou!',
    'Malá, ale šikovná odpověď! Skoro nikdo ji nečekal!',
    'Černý kůň tabule! Vytáhnout tohle chtělo pořádně divokou fantazii.',
    'Odvážnej zásah ze samýho sklepa průzkumu! Tleskáme!',
    'Tohle by nenašel ani Sherlock Holmes po třech pivech — a vy jo!',
    'Vzácná jak poctivej politik! Gratulace k bodům.',
    'Nenápadná trefa zezadu — přesně tak se vyhrávají turnaje.',
    'Skrytý klenot! Dneska lovíte v hlubinách český duše.',
    'Tuhle odpověď napsal asi jen jeden člověk v republice… a vy ho trefili!',
    'Krásnej úlovek z úplnýho rohu tabule! Tleskám za odvahu.',
    'Divoká karta prošla! Body sice menší, ale styl obrovskej.',
    'Vzácná trefa jak plná sklenička na konci párty!',
  ],
  genericHit: [
    'Je to tam! Tomi Paci dává palec nahoru i lehký mrknutí.',
    'Dobrá trefa! Ozzák zvedá škopek na vaši počest.',
    'Pěkná práce — takhle se roztáčí šoubyznys!',
    'Krása! Dneska vám to šlape líp než moje kapela po dvou pivech.',
    'Připsáno! Další kousek skládačky odhalen.',
    'Jo! Tohle přesně sedlo jak pivo na rozpáleným koupališti.',
    'Slušná práce! Body cinkají jak drobáky v automatu.',
    'Čistá trefa! Bez křečí, bez zbytečnýho divadla.',
    'Dobrej nos! V hospodě byste měli respekt celýho stolu.',
    'Paráda! Tady je vidět životní zkušenost i špetka štěstí.',
    'To sedlo jak zadek na hrnec! Tleskám ve stoje.',
    'Jo, přesně! Dneska byste v televizní soutěži brali novou kuchyň.',
    'Krásnej zásah! Ani Iva by na tom nenašla chybu.',
    'Výborně! Tohle by mi v osmdesátkách vyšlo i na zadní straně kazety.',
    'Čistá práce! Další kostka domina na tabuli spadla.',
    'Přesně! Ozzák už si vás připisuje na seznam oblíbenců.',
    'Pěkná trefa do černýho! Takhle se hraje správná párty hra.',
    'Jede to jak po másle! Body zaslouženě doma.',
  ],
};

const EVENT_QUIPS = {
  topHit: [
    'Trefa přímo do černýho! Celý Česko teď kýve hlavou u televize.',
    'Jednička odhalena! Dneska čtete národu myšlenky jak Tomi Paci ženským duším.',
    'Bum! Nejobvyklejší odpověď je venku — potlesk i lok piva!',
    'Vrchol tabule padl! Tohle byla absolutní jistota.',
    'Přesně to první, co napadne každýho v hospodě i v tramvaji!',
    'Královský zásah na první místo! Skvěle přečtená otázka.',
    'Jednička svítí! Zbytek tabule už se jen krčí ve stínu.',
    'Zlatá trefa! V osmdesátým devátým by z tohohle byl letní hit.',
    'Výborně, hlavní odpověď je venku — a pořád zbývají body pro ostatní!',
    'Tohle byla jasná tutovka a padla jak z učebnice.',
    'Nejsilnější karta na stole je otočená! Dobrá práce.',
    'Střela přesně do šibenice českýho vkusu!',
    'Nejčastější odpověď padla! Zbytek tabule má teď co dohánět.',
    'Absolutní trefa! Takhle přesně bije srdce českýho průzkumu.',
    'Jednička je doma! Tomi Paci vytahuje kapesník dojetím.',
    'Bum a jednička je venku! Krásně odhadnutá otázka.',
    'Tohle by uhodla i moje babička — a vy taky!',
    'Velký zásah na vrchol! Počítadlo bodů jen poskočilo.',
  ],
  collision: [
    'Au! Srážka na tabuli! Ale jsme hodní — body se dělí mírněji!',
    'Kolize! Dva zásahy do stejnýho místa. Tomi Paci tomu říká „duet“!',
    'Dvě hlavy, jedna odpověď! Aspoň si nemusíte závidět.',
    'Kdo od koho opisoval?! Stejná odpověď, ale dělení je letos milosrdný!',
    'Trefili jste se do stejnýho terče! Aspoň ušetříte za párovou terapii.',
    'Srážka na místě činu! Příště to chce trochu originálnější myšlenku.',
    'Hromadná trefa! Tabule se jen jednou otočila a hned se dělí kořist.',
    'Společná vlna! Zkrátili jsme vás jen lehce, ať nekazíme atmosféru.',
    'Skupinový zásah! Tomi Paci dává palec nahoru za synchronizaci.',
    'Stejný nápad ve stejnou sekundu — tohle chce přípitek!',
    'Dvojhlas na scéně! Škoda plných bodů, ale pořád je to pěkná porce.',
    'Přesně stejná odpověď! Naštěstí u nás za srážky nedáváme pokuty.',
    'Náraz! Ale žádnej plech nevyklepáváme, body zůstanou hezký.',
    'Dva zásahy na stejný místo! Telepatie tady pracuje přesčas.',
    'Stejná myšlenka, společná tabule! Příště zkuste být trochu vyčůranější.',
    'Kolize jak na kruháči v pátek odpoledne! Přesto slušná porce bodů.',
    'Dali jste si rande na stejným řádku! Gratuluju k duetu.',
    'Jedna odpověď pro víc hlav — aspoň víte, že jste na stejný vlně.',
  ],
  streak: [
    'Hoří nám tabule! Třetí trefa v řadě a bonus pět bodů padá na konto!',
    'Nezastavitelná série tří tref — dejte jim zlatou desku nebo panáka!',
    'Hat-trick jako víno! Pět bodů bonus za čistou konzistenci!',
    'Tři zásahy po sobě! Tady někdo očividně čte scénář dopředu.',
    'Plameny šlehají! Bonusová pětka je doma, kdo to rozbije?!',
    'Tahle forma by se dala prodávat v lahvi! Další série dokončena.',
    'Trojkombinace! Zbytek místnosti jen tiše závidí.',
    'Série tří tref — to už je na podpis na koženou bundu!',
    'Neskutečný lauf! Kdo se tady napil živý vody?',
    'Jistota za jistotou! Pět bodů navíc za krásnou sérii.',
    'Tři z tří! Ozzák práská šampaňským… teda spíš plechovkou.',
    'Horká šňůra pokračuje! Bonus přistál přímo na bodovém kontě.',
    'Máme tu rozjetou legendu! Další pětka navíc za tři trefy.',
    'Třetí trefa bez škrábance! Ostatní by se měli začít bát.',
    'Čistej hat-trick! Tomi Paci dává standing ovation.',
    'Série jako z učebnice! Pět bonusových bodů se počítá.',
    'Někdo dneska nevysadil ze sedla! Další krásná trojka.',
    'Pětka navrch za parádní tah! Tady někdo umí.',
  ],
  strike1: [
    'Vedle jak ta jedle! Tohle by neprošlo ani na vesnickým bále. Zkuste další pokus!',
    'Mimo! Ozzák jen nevěřícně kroutí hlavou a dopíjí pivo.',
    'Prázdná! Češi na tohle asi zrovna nemysleli. Hlavu vzhůru!',
    'Ticho jako v kostele po sprostým vtipu. Další šance přichází!',
    'Nic! Ani jednoho respondenta jste netrefili. Zkuste přemýšlet jednodušeji!',
    'Mimo terč! Nevadí, ještě máte dost prostoru to zachránit.',
    'Tohle prolítlo daleko vedle tabule! Zkuste něco klasičtějšího.',
    'Prázdnej pokus! Ani babička z dotazníku na tohle nemyslela.',
    'Nula bodů! Tomi Paci to radši zahraje do autu.',
    'Vedle! Nebojte, ještě není konec a karta se může obrátit.',
    'Tady žádný cinknutí neuslyšíme. Příště to chce větší jistotu!',
    'Mimo mísu! Z hluboka se nadechněte a zkuste další rundu.',
  ],
  strike2: [
    'Zase prázdno! Máte poslední třetí pokus — teď už to musí cinknout!',
    'Ticho po pěšině! Poslední šance na záchranu cti!',
    'Druhý prázdný pokus! Třetí a poslední šance se blíží.',
    'Žádná trefa! Pošlete tam teď něco, co napadne fakt každýho.',
    'Zase nic! Nebojte, finální pokus ještě dokáže všechno zvrátit.',
    'Tabule zůstala zamčená! Teď už jde do tuhého.',
    'Druhá nula v řadě! Třetí pokus musí být přímo do černýho.',
    'Opět prázdno! Češi jsou dneska záhadnější než konec mýho vztahu.',
    'Ani teď nic! Poslední kolo rozhodne, kdo má čuch.',
    'Tabule se ani nepohnula! Teď už se hraje o všechno.',
    'Zase mimo! Přepněte mozek do českýho režimu, poslední pokus čeká.',
    'Druhej zásah do tmy — ale i poslední výstřel může trefit zlatou.',
  ],
  maxRounds: [
    'Tři pokusy jsou pryč — i Tomi Paci ví, kdy opustit pódium! Jdeme dál.',
    'Stop! Po třech pokusech otáčíme list a mrkneme na pořadí.',
    'Konec pokusů! Mrkneme, co na tabuli ještě zůstalo schovanýho.',
    'Třetí pokus odbil! Odhalíme zbytek a jdeme se podívat na body.',
    'Čas na tuhle otázku vypršel! Pojďme si prohlídnout tajemství tabule.',
    'Finální gong zazněl! Po třech kolech tahle otázka končí.',
    'Všechny tři pokusy vyčerpány — tak schválně, co jste přehlídli!',
    'Třikrát a dost! Odhalujeme neuhodnuté perly z českýho průzkumu.',
    'Zvonec zazvonil! Mrkneme na zbytek odpovědí a jdeme dál.',
    'Poslední pokus je za námi — čas podívat se pravdě do očí.',
    'Konec tipování! Teď se ukáže, co jste nechali ležet na stole.',
    'Opona padá nad touhle otázkou! Odhalujeme, co tam ještě bylo.',
  ],
  standings: [
    'Na čele se drží {leader}! Ale opilý štěstí je vratký — další otázka může všechno otočit.',
    'Tabulka nelže: {leader} zatím vládne. Ostatní, vyhrnout rukávy a dolít odvahu!',
    'Průběžný stav: {leader} má náskok jak Tomi Paci v hitparádě v osmdesátým osmým! Ale ještě nekončíme!',
    'Pozor, hlášení z pódia: {leader} vede a už si češe ofinu na titulku Brava!',
    '{leader} je v čele! Zbytek pole, chcete se jen dívat, nebo s tím něco uděláte?!',
    'Na trůnu sedí {leader}! Otázka zní, jestli se tam udrží i po další rundě.',
    'Pohled do výsledků: {leader} právě rozdává autogramy, ale konec je ještě daleko!',
    'Mezisoučet je na světě — {leader} vede peloton! Tak kdo skočí do útoku?',
    '{leader} má našlápnuto na titul! Ostatní by si měli otevřít druhý dech… nebo pivo.',
    'Zatím jasně dominuje {leader}! Ale jedna dobrá trefa s Žolíkem dokáže divy.',
    'Čelo tabulky hlásí jméno {leader}. Nezapomeňte, že štěstí je vrtkavá fanynka!',
    'Průběžně první je {leader}! Dneska to má slušný grády.',
    'Tady se nám rýsuje šampion: {leader}! Ale žádný usínání na vavřínech!',
    'Aktualizace z bojiště: {leader} je vepředu a ostatní mu koukají na záda.',
    'Zatím to má pevně v rukou {leader} — kdo sebere odvahu na velký obrat?',
    'První příčku si hlídá {leader}! Ale v týhle hře stačí jedno špatný kolo.',
    'Hlásí se vrchol tabulky: {leader}! Všichni ostatní, čas přidat plyn!',
    'Kdo porazí {leader}? Zatím se na to všichni jen smutně koukají!',
    'Pořadí je na stole: {leader} se usmívá od ucha k uchu, ale nic ještě není hotový!',
    'Zprávu ze studia vede {leader}! Ostatní, nezapomeňte, že zázraky se dějí.',
    'Takhle vypadá náskok v podání {leader}! Kdo z vás rozbije tenhle monopol?',
    'Na nejvyšším schodě stojí {leader}. Zbytek, teď je chvíle zatnout zuby!',
    'Skóre mluví jasně — {leader} velí pelotonu. Tak ukažte, co umíte!',
    'Tomi Paci zvedá klobouk před {leader}, ale pořád fandí i těm vzadu!',
    'Kdo si myslí, že už je rozhodnuto? {leader} možná vede, ale další otázka čeká!',
    'Zatím to má krásně rozehraný {leader} — jen neusnout uprostřed koncertu!',
    'Stupně vítězů právě obsazuje {leader}! Ostatní, máte pořád šanci.',
    'Náš průběžnej šéf je {leader}! Kdo mu tuhle korunu zkusí sebrat?',
  ],
  jokerReminder: [
    'Hej {names}! Ten Žolík krát dva si do hrobu nevezmete! Pošlete ho tam, než Tomi Paci sbalí koženou bundu!',
    '{names}, vy toho Žolíka pořád syslíte jak Ozzák poslední lahváč za gaučem! Tak ho konečně použijte!',
    'Pozor, hlášení ze šatny: {names} mají pořád schovanýho Žolíka krát dva! Čekáte snad na jinej pořad?!',
    'Haló {names}! Nezapomeňte na Žolíka krát dva — jinak skončí nevyužitej jak kondom v kapse ze střední!',
    '{names}, ten Žolík krát dva se vám v kapse nerozmnoží! Vytáhněte ho, dokud je čas!',
    'Upozornění od režie: {names} pořád sedí na Žolíkovi jak slepice na vejcích! Zkuste ho konečně odpálit!',
    'Nezapomeňte, {names}! Máte pořád v rukávu Žolíka krát dva — jedna dobrá trefa může otočit celou hru!',
    '{names}, na konci hry se Žolíci nevracejí do banky! Použijte tu kartu, než zazní poslední gong!',
    'Tajná rada Tomiho Paciho pro {names}: zapněte Žolíka krát dva, ať ty body mají pořádnej refrén!',
    'Ještě pořád máte náboj v zásobníku, {names}! Ten Žolík krát dva si přímo říká o akci!',
  ],
  skipPassed: [
    'Demokracie zvítězila! Otázka letí ze scény, mrkneme aspoň, co tam Češi nacpali.',
    'Přeskočeno! Radši pryč od téhle šlamastyky.',
    'Lid rozhodl! Tahle otázka se nezapočítává do naší slávy — nebo aspoň mizí pryč!',
    'Odhlasováno! Posíláme tuhle otázku do archivu a jedeme dál.',
  ],
  rareHit: [
    'Odvážnej zásah z úplnýho dna tabule! To chtělo buď genialitu, nebo dvě promile.',
    'Vzácná odpověď! Skoro nikdo ji nevěděl, a stejně padla!',
    'Klobouk dolů! Vytáhnout tohle zezadu tabule, to se jen tak nevidí.',
    'Nečekaný zásah! Skrytá odpověď je odhalená.',
    'Z úplnýho okraje průzkumu rovnou na tabuli! Pěkná trefa.',
    'Tuhle by si většina lidí ani nevzpomněla — a přece tam byla!',
    'Tichá voda břehy mele — a malá odpověď body nese!',
    'Specialitka pro znalce! Ozzák uznale přikyvuje.',
    'Rarita odhalena! Dneska máte přehled jako stará drbna z náměstí.',
    'Tohle nikdo nečekal, ale přece jen to tam Češi řekli!',
    'Nenápadná perlička z konce tabule! Klobouk dolů za tenhle tip.',
    'Tak tohle chce pořádnýho detektiva! Krásnej vzácnej úlovek.',
    'Skoro neviditelná odpověď a stejně se našla! Paráda.',
    'Odvaha se vyplácí — dno tabule právě vydalo svý zlato.',
    'Vzácný nález jak klíče pod sedačkou po třech měsících!',
    'Tohle byla rána z voleje do úplnýho koutu průzkumu!',
  ],
  genericHit: [
    'Výborně, tabule se otáčí! Body připsány.',
    'Je to tam! Dneska máte lepší nos než já na hity z osmdesátek.',
    'Hezky! Pěkně to sype, jedeme dál!',
    'Další správná trefa! Místnost se nám pěkně rozjíždí.',
    'Slušný výkon! Body míří do správných kapes.',
    'Zasloužené body! Češi s vámi souhlasí.',
    'Přesně takhle se to má hrát! Jen tak dál.',
    'Tabule se usmívá a počítadlo se točí!',
    'Výborná práce! Tady dneska nikdo nejede na půl plynu.',
    'Pěkné! Tomi Paci by vám za tohle zazpíval aspoň sloku.',
    'Čistej zásah do středu tabule!',
    'Tohle byla trefa jak od zkušenýho hráče!',
    'Správně! Další perlička z průzkumu je na světle.',
    'Ano! Přesně takhle přemýšlí průměrný Čech.',
    'Cink! Body jsou připsaný, tabule se raduje.',
    'Skvělý tah! Takhle se postupuje nahoru v žebříčku.',
    'Máte na to čuch jak Ozzák na otevřenej sud!',
    'Bezchybná trefa! Tady někdo opravdu zná českou náturu.',
    'Další hezkej přírůstek na konto! Jen tak dál.',
    'Tohle tam prostě muselo být! Dobře zahraný.',
    'Pěkná rána! Publikum doma by teď tleskalo vestoje.',
    'A přesně o tom tahle hra je! Zasloužený body.',
  ],
  gameOver: [
    'A je to tady! {winner} bere titul šampiona českýho rozumu! Na bar a nalévat!',
    'Tleskáme! {winner} dneska vyprodal celou tabuli. Ostatní platí první rundu!',
    'Konec šou! {winner} přesně ví, co na to Češi. Tomi Paci se klaní!',
    'Máme vítěze! {winner} vyhrává zlatou desku, slávu i úctu celýho stolu!',
    'Opona padá a na vrcholu stojí {winner}! Gratulace, byla to jízda!',
    'Závěrečný potlesk pro {winner}! Dneska to byla naprostá dominance!',
    'Šampus stříká! {winner} porazil celý Česko na jejich vlastním hřišti!',
    'A je dobojováno! {winner} si odnáší korunu krále hospody i tabule!',
    'Vítězná fanfára pro {winner}! Dneska vám to pálilo jako nikdy.',
    'Titul putuje do rukou {winner}! Tomi Paci by vám hned napsal oslavnou píseň.',
    'Poslední gong odbil a jasným vítězem je {winner}! Na zdraví!',
    'Zlatá deska za čtení českých myšlenek patří {winner}! Gratulace!',
  ],
};

// Clean fallback lines when "Rodinný režim" (familyOnly) is ON
const FAMILY_SAFE = {
  intro: [
    'Tak se ukažte! Češi už odpověděli, teď jste na řadě vy.',
    'Přemýšlejte jako průměrný Čech — to vám půjde samo!',
    'Hlavně v klidu, čas běží a tabule čeká!',
  ],
  topHit: ['Výborně, první příčka odhalena! Skvělá trefa!'],
  collision: ['Srážka na tabuli! Dva hráči na stejné odpovědi — ale dostanou pěkný podíl bodů!'],
  streak: ['Skvělá série tří tref v řadě! Bonus pět bodů letí na konto!'],
  strike1: ['Au, prázdný pokus! Zkuste to v dalším kole.'],
  strike2: ['Zase bez trefy — teď je poslední třetí pokus!'],
  rareHit: ['Odvážná a vzácná odpověď! Body se počítají!'],
  genericHit: ['Výborně, tabule se otáčí! Body připsány!'],
  standings: ['Na čele se drží {leader}! Ale další otázka může pořadí pěkně zamíchat.'],
  jokerReminder: ['Hej {names}! Nezapomeňte, že máte pořád k dispozici Žolíka krát dva!'],
  gameOver: ['A je rozhodnuto! {winner} vítězí v Co na to Češi! Gratulujeme!'],
};

function pick(list, rng = Math.random) {
  if (!Array.isArray(list) || list.length === 0) return '';
  return list[Math.floor(rng() * list.length)];
}

function createQuipHistory() {
  return {
    used: new Set(),
    bags: new Map(),
    lastByPool: new Map(),
    recentTexts: [],
    recentModeratorCats: [],
    lastRoastedActorId: null,
    mentionCounts: new Map(),
    usedBanterIds: new Set(),
  };
}

function getMentionCount(history, actorId) {
  if (!history || !actorId || !(history.mentionCounts instanceof Map)) return 0;
  return history.mentionCounts.get(actorId) || 0;
}

function recordMention(history, actorId) {
  if (!history || !actorId || !(history.mentionCounts instanceof Map)) return;
  history.mentionCounts.set(actorId, (history.mentionCounts.get(actorId) || 0) + 1);
  history.lastRoastedActorId = actorId;
}

function pickFairestActor(actors, history, rng = Math.random) {
  const list = Array.isArray(actors) ? actors.filter(Boolean) : [];
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  let minCount = Infinity;
  for (const a of list) {
    const cnt = getMentionCount(history, a.id);
    if (cnt < minCount) minCount = cnt;
  }
  let tied = list.filter((a) => getMentionCount(history, a.id) === minCount);
  const lastId = history && !(history instanceof Set) ? history.lastRoastedActorId : null;
  if (tied.length > 1 && lastId) {
    const notLast = tied.filter((a) => a.id !== lastId);
    if (notLast.length > 0) tied = notLast;
  }
  return tied[Math.floor(rng() * tied.length)];
}

const QUESTION_TAG_TO_BANTER_TOPICS = {
  jidlo: ['jidlo', 'hospoda'],
  party: ['party', 'hospoda', 'hudba'],
  rodina: ['rodina', 'domov', 'vztahy'],
  zabava: ['hudba', 'cestovani', 'party', 'hospoda'],
  zivot: ['prace', 'domov', 'penize', 'vztahy', 'skola', 'obecne'],
};

function hasDirectBanterMatch(questionId) {
  if (questionId === null || questionId === undefined) return false;
  const list = MODERATOR_BANTER.questionMap?.[String(questionId)];
  return Array.isArray(list) && list.length > 0;
}

function pickBanterQuestion({
  questionId = null,
  question = null,
  topics = [],
  strictDirect = false,
  history = null,
  rng = Math.random,
} = {}) {
  const all = Array.isArray(MODERATOR_BANTER.questions) ? MODERATOR_BANTER.questions : [];
  if (all.length === 0) return null;
  const used =
    history && history.usedBanterIds instanceof Set ? history.usedBanterIds : null;

  const resolvedId = questionId ?? question?.id ?? null;

  // When a specific question is given (or strictDirect is set), ONLY use pre-mapped banters — never guess or map dynamically!
  if (strictDirect || (resolvedId !== null && resolvedId !== undefined)) {
    if (resolvedId === null || resolvedId === undefined) return null;
    const mappedIds = MODERATOR_BANTER.questionMap?.[String(resolvedId)];
    if (!Array.isArray(mappedIds) || mappedIds.length === 0) return null;
    const idSet = new Set(mappedIds);
    const directUnused = all.filter((b) => idSet.has(b.id) && (!used || !used.has(b.id)));
    if (directUnused.length === 0) return null;
    const chosen = directUnused[Math.floor(rng() * directUnused.length)];
    if (used && chosen) used.add(chosen.id);
    return chosen;
  }

  // Fallback only for direct topic-only calls (e.g. manual/test invocation without a questionId)
  let unused = used ? all.filter((q) => !used.has(q.id)) : all.slice();
  if (unused.length === 0) {
    if (used) used.clear();
    unused = all.slice();
  }

  const topicSet = new Set();
  for (const rawTopic of Array.isArray(topics) ? topics : []) {
    const t = String(rawTopic || '').toLowerCase();
    if (!t) continue;
    topicSet.add(t);
    const expanded = QUESTION_TAG_TO_BANTER_TOPICS[t];
    if (Array.isArray(expanded)) {
      for (const et of expanded) topicSet.add(et);
    }
  }
  const matched =
    topicSet.size > 0
      ? unused.filter(
          (q) =>
            Array.isArray(q.topics) &&
            q.topics.some((t) => topicSet.has(String(t || '').toLowerCase()))
        )
      : [];
  const pool = matched.length > 0 ? matched : unused;

  const chosen = pool[Math.floor(rng() * pool.length)];
  if (used && chosen) used.add(chosen.id);
  return chosen;
}

function getBanterReaction({
  reactionId,
  playerName = 'Hráč',
  choiceLabel = '',
  history = null,
  rng = Math.random,
} = {}) {
  const pool = MODERATOR_BANTER.reactions?.[reactionId];
  if (!Array.isArray(pool) || pool.length === 0) {
    const text = `${playerName} volí ${choiceLabel}. Zajímavá volba!`;
    return { text, speechParts: [text], mood: 'hit', reactionId };
  }
  const strings = pool.map((e) => (typeof e === 'string' ? e : e.punchline));
  const chosenPunch = pickFromBag(strings, `banter_react:${reactionId}`, history, rng);
  const chosenEntry =
    pool.find((e) => (typeof e === 'string' ? e : e.punchline) === chosenPunch) || pool[0];
  return {
    ...buildHybridResult(
      chosenEntry,
      { player: playerName, choice: choiceLabel },
      'hit',
      `banter:${reactionId}`
    ),
    reactionId,
  };
}

function recordRecentText(history, text) {
  if (!history || !text) return;
  if (history instanceof Set) {
    history.add(text);
    return;
  }
  history.used.add(text);
  history.recentTexts.push(text);
  if (history.recentTexts.length > RECENT_TEXT_WINDOW) {
    history.recentTexts.shift();
  }
}

function shuffleInPlace(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickFromBag(list, poolKey, history, rng = Math.random) {
  if (!Array.isArray(list) || list.length === 0) return '';
  if (!history || history instanceof Set) {
    return pickUnique(list, history, rng);
  }
  const key = poolKey || list.slice(0, 2).join('|');
  const lastPicked = history.lastByPool.get(key) || null;
  const recentSet = new Set(history.recentTexts);

  let bag = history.bags.get(key);
  if (!Array.isArray(bag) || bag.length === 0) {
    bag = shuffleInPlace(list.slice(), rng);
    // Avoid immediate back-to-back repeat right across a bag reset!
    if (bag.length > 1 && lastPicked && bag[bag.length - 1] === lastPicked) {
      const swapIdx = Math.floor(rng() * (bag.length - 1));
      [bag[bag.length - 1], bag[swapIdx]] = [bag[swapIdx], bag[bag.length - 1]];
    }
    history.bags.set(key, bag);
  }

  // Prefer items not seen recently in global ring buffer
  let chosenIdx = -1;
  for (let i = bag.length - 1; i >= 0; i--) {
    const candidate = bag[i];
    if (candidate !== lastPicked && !recentSet.has(candidate)) {
      chosenIdx = i;
      break;
    }
  }
  if (chosenIdx === -1) {
    for (let i = bag.length - 1; i >= 0; i--) {
      if (bag[i] !== lastPicked) {
        chosenIdx = i;
        break;
      }
    }
  }
  if (chosenIdx === -1) chosenIdx = bag.length - 1;

  const [chosen] = bag.splice(chosenIdx, 1);
  history.lastByPool.set(key, chosen);
  recordRecentText(history, chosen);
  return chosen;
}

function pickWeightedPool(comebackPool, classicPool, poolKey, history, rng = Math.random, filterFn = null) {
  const applyFilter = (arr) => {
    if (!Array.isArray(arr) || arr.length === 0) return [];
    return typeof filterFn === 'function' ? arr.filter(filterFn) : arr;
  };
  const cb = applyFilter(comebackPool);
  const cl = applyFilter(classicPool);
  if (cb.length > 0 && cl.length > 0) {
    const useComeback = rng() < COMEBACK_PREFERENCE_WEIGHT;
    return pickFromBag(useComeback ? cb : cl, `${poolKey}:${useComeback ? 'cb' : 'cl'}`, history, rng);
  }
  if (cb.length > 0) return pickFromBag(cb, `${poolKey}:cb`, history, rng);
  if (cl.length > 0) return pickFromBag(cl, `${poolKey}:cl`, history, rng);
  return '';
}

function pickUnique(list, usedSet, rng = Math.random) {
  if (!Array.isArray(list) || list.length === 0) return '';
  if (usedSet && !(usedSet instanceof Set) && usedSet.bags instanceof Map) {
    return pickFromBag(list, '', usedSet, rng);
  }
  if (!(usedSet instanceof Set)) return pick(list, rng);
  let unused = list.filter((line) => !usedSet.has(line));
  if (unused.length === 0) {
    for (const line of list) usedSet.delete(line);
    unused = list;
  }
  const chosen = unused[Math.floor(rng() * unused.length)];
  usedSet.add(chosen);
  return chosen;
}

function formatTemplate(tpl, vars = {}) {
  return String(tpl || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) => {
    const v = vars[k];
    return v === undefined || v === null ? '' : String(v);
  }).replace(/\s+/g, ' ').trim();
}

function lookupAnswerQuip(answerText) {
  const candidates = [answerText, ...String(answerText || '').split('/')];
  for (const part of candidates) {
    const key = normalizeQuipKey(part);
    if (!key) continue;
    // Prefer fresh Comeback answer quips first, then classic Matonoha quips
    if (COMEBACK_PACK.answerQuips[key]) {
      return { text: COMEBACK_PACK.answerQuips[key], source: 'comeback' };
    }
    if (ANSWER_QUIPS[key]) {
      return { text: ANSWER_QUIPS[key], source: 'classic' };
    }
  }
  return null;
}

function isTextUsed(history, text) {
  if (!history) return false;
  if (history instanceof Set) return history.has(text);
  return history.used.has(text) || history.recentTexts.includes(text);
}

function isModeratorCatReady(history, category) {
  if (!history || history instanceof Set) return true;
  return !history.recentModeratorCats.includes(category);
}

function markModeratorCat(history, category, actorId = null) {
  if (!history || history instanceof Set) return;
  history.recentModeratorCats.push(category);
  if (history.recentModeratorCats.length > MODERATOR_CATEGORY_COOLDOWN) {
    history.recentModeratorCats.shift();
  }
  if (actorId) history.lastRoastedActorId = actorId;
}

function buildHybridResult(entry, vars, mood, category, actorId = null) {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const text = formatTemplate(entry, vars);
    return { text, speechParts: [text], mood, category, actorId };
  }
  const lead = formatTemplate(entry.lead, vars);
  const punchline = String(entry.punchline || '').trim();
  const fullText = [lead, punchline].filter(Boolean).join(' ').trim();
  const speechParts = [lead, punchline].filter(Boolean);
  return {
    text: fullText,
    speechParts,
    mood,
    category,
    actorId,
    isHybrid: speechParts.length > 1,
    isJokerReminder: category === 'jokerReminder',
  };
}

function getOffBoardQuip({
  questionId,
  guessText,
  familyOnly = false,
  history = null,
  rng = Math.random,
} = {}) {
  if (familyOnly || !guessText) return null;
  const norm = normalizeQuipKey(guessText);
  if (!norm || norm.length < 2) return null;
  const normTokens = new Set(norm.split(' ').filter((t) => t.length >= 2));

  // 1) Question-specific off-board roasts (highest priority!)
  const qEntries = COMEBACK_PACK.questionOffBoard[String(questionId)] || [];
  for (const entry of qEntries) {
    const aliases = Array.isArray(entry.aliases) ? entry.aliases : [];
    const hit = aliases.some((al) => {
      const na = normalizeQuipKey(al);
      if (!na) return false;
      if (norm === na) return true;
      if (na.includes(' ')) return norm.includes(na);
      if (norm.length >= 4 && na.length >= 4) {
        return normTokens.has(na) || czechStem(norm) === czechStem(na);
      }
      return normTokens.has(na);
    });
    if (hit && entry.quip && !isTextUsed(history, entry.quip)) {
      recordRecentText(history, entry.quip);
      return {
        text: entry.quip,
        speechParts: [entry.quip],
        mood: 'strike',
        label: entry.label,
        source: 'question_offboard',
      };
    }
  }

  // 2) Theme-based Comeback off-board roasts (40 themes, 1,224 keywords)
  for (const theme of COMEBACK_PACK.offBoardThemeQuips) {
    const keywords = Array.isArray(theme.keywords) ? theme.keywords : [];
    const hit = keywords.some((kw) => {
      const nkw = normalizeQuipKey(kw);
      if (!nkw) return false;
      if (nkw.includes(' ')) return norm.includes(nkw);
      return normTokens.has(nkw) || (nkw.length >= 4 && norm.includes(nkw));
    });
    if (hit && Array.isArray(theme.quips) && theme.quips.length > 0) {
      const line = pickFromBag(theme.quips, `offtheme:${theme.theme}`, history, rng);
      if (line) {
        return {
          text: line,
          speechParts: [line],
          mood: 'strike',
          theme: theme.theme,
          source: 'theme_offboard',
        };
      }
    }
  }

  return null;
}

function getModeratorQuip({
  stats = {},
  phase = 'STANDINGS',
  familyOnly = false,
  history = null,
  rng = Math.random,
} = {}) {
  if (familyOnly) return null;
  const mod = COMEBACK_PACK.moderator || {};
  const lastActorId = history && !(history instanceof Set) ? history.lastRoastedActorId : null;

  const pickMod = (category, vars, mood, actorId = null) => {
    const pool = mod[category];
    if (!Array.isArray(pool) || pool.length === 0) return null;
    const bagKey = `mod:${category}`;
    const strings = pool.map((e) => (typeof e === 'string' ? e : e.punchline));
    const chosenPunch = pickFromBag(strings, bagKey, history, rng);
    const chosenEntry =
      pool.find((e) => (typeof e === 'string' ? e : e.punchline) === chosenPunch) || pool[0];
    markModeratorCat(history, category, actorId);
    return buildHybridResult(chosenEntry, vars, mood, category, actorId);
  };

  // Build eligible candidates sorted by entertainment value
  const candidates = [];

  if (phase === 'EVALUATION') {
    if (stats.allSameCollision) {
      candidates.push({ cat: 'allSameCollision', vars: {}, mood: 'collision', prio: 5 });
    }
    if (stats.zeroRound) {
      candidates.push({ cat: 'zeroRound', vars: {}, mood: 'strike', prio: 5 });
    }
    if (stats.everyoneHit) {
      candidates.push({ cat: 'everyoneHit', vars: {}, mood: 'hit', prio: 4 });
    }
    if (stats.firstBloodPlayer) {
      candidates.push({
        cat: 'firstBlood',
        vars: { player: stats.firstBloodPlayer.name },
        mood: 'hit',
        actorId: stats.firstBloodPlayer.id,
        prio: 4,
      });
    }
  }

  if (stats.coldPlayer && stats.coldPlayer.coldStreak >= 2) {
    const boost = stats.coldPlayer.id !== lastActorId ? 5 : 2;
    candidates.push({
      cat: 'coldStreakRoast',
      vars: { player: stats.coldPlayer.name, misses: stats.coldPlayer.coldStreak },
      mood: 'strike',
      actorId: stats.coldPlayer.id,
      prio: boost,
    });
  }

  if (stats.hotPlayer && stats.hotPlayer.streak >= 2) {
    candidates.push({
      cat: 'hotStreakHype',
      vars: { player: stats.hotPlayer.name, streak: stats.hotPlayer.streak },
      mood: 'streak',
      actorId: stats.hotPlayer.id,
      prio: 4,
    });
  }

  if (stats.comebackPlayer && stats.comebackPlayer.points >= 25) {
    candidates.push({
      cat: 'comebackJump',
      vars: { player: stats.comebackPlayer.name, points: stats.comebackPlayer.points },
      mood: 'streak',
      actorId: stats.comebackPlayer.id,
      prio: 4,
    });
  }

  if (phase === 'STANDINGS') {
    if (stats.tiedPlayers && stats.tiedPlayers.length >= 2) {
      candidates.push({
        cat: 'tieDrama',
        vars: { players: stats.tiedPlayers.slice(0, 2).join(' a '), score: stats.tieScore || 0 },
        mood: 'streak',
        prio: 4,
      });
    }
    if (stats.questionsLeft > 0 && stats.questionsLeft <= 2) {
      candidates.push({
        cat: 'lateGameHype',
        vars: { remaining: stats.questionsLeft },
        mood: 'streak',
        prio: 4,
      });
    }
    if (stats.narrowGap && stats.leader && stats.runnerUp) {
      candidates.push({
        cat: 'narrowGap',
        vars: { leader: stats.leader.name, runnerUp: stats.runnerUp.name, gap: stats.gap },
        mood: 'streak',
        prio: 4,
      });
    }
    if (stats.bigLead && stats.leader && stats.runnerUp) {
      candidates.push({
        cat: 'bigLead',
        vars: { leader: stats.leader.name, runnerUp: stats.runnerUp.name, gap: stats.gap },
        mood: 'intro',
        prio: 4,
      });
    }
    if (stats.lastPlace && stats.lastPlace.id !== lastActorId && stats.gapToLeader > 0) {
      candidates.push({
        cat: 'lastPlaceRoast',
        vars: {
          player: stats.lastPlace.name,
          score: stats.lastPlace.score,
          gap: stats.gapToLeader,
        },
        mood: 'strike',
        actorId: stats.lastPlace.id,
        prio: 4,
      });
    }
    if (stats.leader) {
      candidates.push({
        cat: 'leaderTaunt',
        vars: { leader: stats.leader.name, score: stats.leader.score },
        mood: 'intro',
        actorId: stats.leader.id,
        prio: 3,
      });
    }
  }

  if (stats.fastPlayer) {
    candidates.push({
      cat: 'fastAnswerer',
      vars: { player: stats.fastPlayer.name },
      mood: 'hit',
      actorId: stats.fastPlayer.id,
      prio: 2,
    });
  }
  if (stats.slowPlayer) {
    candidates.push({
      cat: 'slowAnswerer',
      vars: { player: stats.slowPlayer.name },
      mood: 'intro',
      actorId: stats.slowPlayer.id,
      prio: 2,
    });
  }

  if (candidates.length === 0) return null;

  // Enforce category cooldown first; fall back to any eligible candidate only if all are cooling down
  const cooled = candidates.filter((c) => isModeratorCatReady(history, c.cat));
  const pool = cooled.length > 0 ? cooled : candidates;
  const scoreCandidate = (c) =>
    c.prio - (c.actorId ? getMentionCount(history, c.actorId) * 1.5 : 0);
  const maxScore = Math.max(...pool.map(scoreCandidate));
  const top = pool.filter((c) => scoreCandidate(c) >= maxScore - 1.0);
  const chosen = top[Math.floor(rng() * top.length)];
  if (chosen.actorId) {
    recordMention(history, chosen.actorId);
  }
  return pickMod(chosen.cat, chosen.vars, chosen.mood, chosen.actorId || null);
}

function normalizeQuipKey(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SPOILER_STOP_WORDS = new Set([
  'jako','jsou','jsem','jsme','jste','bude','bylo','byla','byli','byl','bych','byly',
  'neni','nebo','kdyz','ktery','ktera','ktere','kterou','kterym','kdo','kde','kam',
  'jaky','jaka','jake','jeho','jeji','jejich','jeste','jenom','taky','tady','tam',
  'toto','tohle','tento','tato','tyto','vsechno','vsechny','vsichni','kazdy','kazda',
  'kazde','nikdo','nikdy','neco','nejak','nejaky','hodne','malo','vice','mene','velmi',
  'moc','pak','potom','pred','pres','proti','podle','kolem','mezi','bez','nad','pod',
  'pri','pro','jiny','jina','jine','sami','sama','samo','svuj','svoje','svou','moje',
  'tvoje','nase','vase','lide','lidi','lidem','clovek','cesi','cesky','ceska','ceske',
  'cesku','cesko','ceskych','doma','domu','dny','roku','roce','casu','veci','rano',
  'vecer','noci','dnes','porad','stale','vzdy','vzdycky','hned','tak','ale','jen',
  'ani','aby','nez','proto','protoze','kdy','kolik','proc','treba','aspon','spis',
  'radeji','radsi','nejvic','nejcasteji','prvni','druhy','treti','posledni','velky',
  'velka','velke','maly','mala','male','novy','nova','nove','stary','stara','stare',
  'dobry','dobra','dobre','spatny','spatna','spatne','lepsi','horsi','nejlepsi',
  'nejhorsi','celou','cely','cela','cele','jeden','jedna','jedno','ctyri','deset',
  'tisic','hodin','hodiny','minut','sekund','tyden','mesic','delsi','kratky','dlouhy',
  'dlouho','rychle','pomalu','dost','skoro','uplne','fakt','proste','delat','dela',
  'delaji','delam','udelat','dava','davaji','maji','mame','chce','chteji','chci',
  'musi','musis','muze','muzou','jdou','prijde','prijit','vidi','videt','slysi',
  'slyset','rika','rikaji','rict','vedi','vedet','mysli','myslet','bere','berou',
  'brat','nema','nemaji','nejde','nechce','nebude','hraj','zivot','zivota','zivote',
  'svet','sveta','svete','misto','mista','cesta','cesty','cestu','prace','praci',
  'ruka','ruky','ruce','hlava','hlavy','hlavu','hlave','srdce','telo','tela','slovo',
  'slova','veta','vety','strana','strany','cast','casti','konec','konce','zacatek',
  'chvili','chvile','doba','doby','dobu','zpusob','duvod','otazka','odpoved','problem',
  'muzu','zadny','zadna','zadne','kdyby','byste','mate','mela','meli','melo','snad',
  'jiz','ten','tahle','tenhle','tomu','tim','tech','teto','tyhle','tohoto','jednu',
  'jedny','dvou','dva','dve','tri','pet','sest','sedm','osm','devet','pul','dne',
  'dni','dnem','rok','roky','let','leta','minul','celkem','vubec','samozrejme','hlavne',
  'obcas','nekdy','ostatni','spolecne','spolecny','spolecna','domaci','domacnost',
  'domacnosti','rodina','rodiny','rodinu','rodice','rodicu','rodic','deti','dite',
  'ditem','lidsky','svoji','svojim','vlastni','druhe','dalsi','stejne','stejny',
  'stejna','stejnou','ruzne','ruzny','rychly','rychla','dlouha','dlouhej','kratka',
  'kratke','mali','prave','pravdy','pravda','zcela','skutecne','vypada','vypadaji',
  'zacal','zacne','zacit','konci','zustat','zustane','ziskat','dostat','dostane',
  'vzit','vezme','najit','najde','pustit','podivat','koukat','kouka','cekat','ceka',
  'hodit','pouzit','pouziva','dokaze','zkusi','znat','zna','chybi','chybet','patri',
  'vratit','pridat','vybrat','vybere','samo','sama','nakonec','zpatky','venku',
  'uvnitr','nahore','dole','vedle','okolo','mimo','minuta','minuty','sekunda','sekundy',
  'hodina','tydny','mesice','vek','zdravi','nalada','naladu','pohoda','pohodu','nervy',
  'chyba','zkouska','profese','poradna','poradny','debatu','debata','scenar',
  'recyklace','kombinace','kombinaci','pamatku','pamatka','suvenyr','pracovni',
  'pracovnich','pracovisti','zazrak','zazracne','zazracna','nakup','nakupu','nakupem',
  'nakupy','nakupnich','clanky','clanku',
]);

const SPOILER_STOP_STEMS = new Set([...SPOILER_STOP_WORDS].map((w) => czechStem(w)));

function quipTokens(s) {
  return normalizeText(s).split(/\s+/).filter(Boolean);
}

function isQuipSpoilerFree(quipText, question, revealedIndices = null) {
  if (!quipText || !question || !Array.isArray(question.answers)) return true;
  const qTokens = new Set();
  for (const t of quipTokens(question.question || '')) {
    qTokens.add(t);
    qTokens.add(czechStem(t));
    if (t.length >= 4) qTokens.add(t.slice(0, 4));
  }
  const qEntries = quipTokens(quipText)
    .filter((t) => t.length >= 4 && !SPOILER_STOP_WORDS.has(t) && !SPOILER_STOP_STEMS.has(czechStem(t)))
    .map((t) => ({ raw: t, st: czechStem(t) }));
  if (qEntries.length === 0) return true;

  for (let i = 0; i < question.answers.length; i++) {
    if (revealedIndices instanceof Set && revealedIndices.has(i)) continue;
    const a = question.answers[i];
    if (!a) continue;
    const terms = [a.text, ...String(a.text || '').split('/'), ...(a.aliases || [])];
    const checked = new Set();
    for (const term of terms) {
      for (const tok of quipTokens(term)) {
        if (tok.length < 4 || checked.has(tok) || SPOILER_STOP_WORDS.has(tok)) continue;
        checked.add(tok);
        const st = czechStem(tok);
        if (st.length < 3 || SPOILER_STOP_STEMS.has(st)) continue;
        if (qTokens.has(tok) || qTokens.has(st) || (tok.length >= 4 && qTokens.has(tok.slice(0, 4)))) continue;
        for (const qe of qEntries) {
          const sameStem = qe.raw === tok || qe.st === st;
          const sharedPrefix = tok.length >= 5 && qe.raw.length >= 5 && tok.slice(0, 5) === qe.raw.slice(0, 5);
          if (sameStem || sharedPrefix) return false;
        }
      }
    }
  }
  return true;
}

const CACHED_COMBO_OPENERS = {
  hit: [
    'Vrchol tabule padl! Tohle byla absolutní jistota.',
    'Nejsilnější karta na stole je otočená! Dobrá práce.',
    'Bum a jednička je venku! Krásně odhadnutá otázka.',
  ],
  miss: [
    'Na počasí se vymlouvají jen silničáři a já, když se mi zničí ofina v dešti!',
  ],
};

function pickModularCombo(kind, history = null, rng = Math.random) {
  const mod = COMEBACK_PACK.modular;
  if (!mod || !mod.openers || !mod.closers) return null;
  const openers = mod.openers[kind];
  const closers = mod.closers[kind];
  if (!Array.isArray(openers) || openers.length === 0 || !Array.isArray(closers) || closers.length === 0) {
    return null;
  }
  const op = pickFromBag(openers, `mod_op:${kind}`, history, rng);
  const cl = pickFromBag(closers, `mod_cl:${kind}`, history, rng);
  if (!op || !cl) return null;
  const mood =
    kind === 'miss' || kind === 'steal'
      ? 'strike'
      : kind === 'collision'
        ? 'collision'
        : kind === 'hit'
          ? 'hit'
          : 'intro';
  return {
    text: `${op} ${cl}`,
    speechParts: [op, cl],
    mood,
    isModularCombo: true,
  };
}

function getMatonohaQuip({
  phase,
  questionId,
  question = null,
  evaluation,
  board = [],
  skippedByVote = false,
  emptySubRounds = 0,
  familyOnly = false,
  unusedJokerNames = [],
  allowJokerReminder = false,
  questionsLeft = 99,
  currentQuestionNum = 1,
  leaderName = '',
  winnerName = '',
  stealOutcome = null,
  stealWinnerName = '',
  stealBank = 0,
  moderatorStats = null,
  usedQuips = null,
  rng = Math.random,
} = {}) {
  const history = usedQuips;
  const cbGen = COMEBACK_PACK.generic || {};
  const choose = (pool) => pickUnique(pool, history, rng);
  const chooseCB = (cbKey, classicPool) =>
    familyOnly
      ? pickFromBag(classicPool, `fam:${cbKey}`, history, rng)
      : pickWeightedPool(cbGen[cbKey], classicPool, `gen:${cbKey}`, history, rng);

  if (phase === 'GAME_OVER') {
    const text = familyOnly
      ? choose(FAMILY_SAFE.gameOver).replace('{winner}', winnerName || 'Vítěz')
      : chooseCB('gameOver', EVENT_QUIPS.gameOver).replace('{winner}', winnerName || 'Vítěz');
    return { text, speechParts: [text], mood: 'gameover' };
  }

  if (phase === 'STANDINGS') {
    const shouldRemindJoker =
      allowJokerReminder &&
      Array.isArray(unusedJokerNames) &&
      unusedJokerNames.length > 0 &&
      (currentQuestionNum === 5 || (currentQuestionNum === 4 && rng() < 0.5));

    if (shouldRemindJoker) {
      const names = unusedJokerNames.slice(0, 3).join(', ');
      if (!familyOnly && Array.isArray(COMEBACK_PACK.moderator.jokerReminder) && COMEBACK_PACK.moderator.jokerReminder.length > 0 && rng() < COMEBACK_PREFERENCE_WEIGHT) {
        const entry = COMEBACK_PACK.moderator.jokerReminder[Math.floor(rng() * COMEBACK_PACK.moderator.jokerReminder.length)];
        markModeratorCat(history, 'jokerReminder');
        return buildHybridResult(entry, { names }, 'streak', 'jokerReminder');
      }
      const pool = familyOnly ? FAMILY_SAFE.jokerReminder : EVENT_QUIPS.jokerReminder;
      const text = choose(pool).replace('{names}', names);
      return { text, speechParts: [text], mood: 'streak', isJokerReminder: true };
    }

    if (!familyOnly && moderatorStats) {
      const modQuip = getModeratorQuip({ stats: moderatorStats, phase: 'STANDINGS', familyOnly, history, rng });
      if (modQuip) return modQuip;
    }

    if (!familyOnly && rng() < 0.35) {
      const combo = pickModularCombo('standings', history, rng);
      if (combo) return combo;
    }

    const pool = familyOnly ? FAMILY_SAFE.standings : EVENT_QUIPS.standings;
    const text = familyOnly
      ? choose(pool).replace('{leader}', leaderName || 'lídr')
      : chooseCB('roundEnd', pool).replace('{leader}', leaderName || 'lídr');
    return { text, speechParts: [text], mood: 'intro' };
  }

  if (phase === 'ANSWERING' || phase === 'FACEOFF_BUZZ') {
    // Questions 1..300 have tailored QUESTION_QUIPS — strongly prefer them (85%) instead of generic intros
    if (!familyOnly && questionId && QUESTION_QUIPS[questionId] && rng() < 0.85) {
      const qLine = QUESTION_QUIPS[questionId];
      if (isQuipSpoilerFree(qLine, question) && !isTextUsed(history, qLine)) {
        recordRecentText(history, qLine);
        return { text: qLine, speechParts: [qLine], mood: 'intro', isCustomQuestionQuip: true };
      }
    }
    if (!familyOnly && rng() < 0.25) {
      const combo = pickModularCombo('intro', history, rng);
      if (combo && (!question || isQuipSpoilerFree(combo.text, question))) {
        return { ...combo, isCustomQuestionQuip: false };
      }
    }
    // Questions 301..625 (or fallback when custom quip already used) -> rich Comeback generic intros
    const line = familyOnly
      ? pickFromBag(
          FAMILY_SAFE.intro.filter((l) => !question || isQuipSpoilerFree(l, question)),
          'fam:intro',
          history,
          rng
        )
      : pickWeightedPool(
          cbGen.intro,
          INTRO_QUIPS,
          'gen:intro',
          history,
          rng,
          (l) => !question || isQuipSpoilerFree(l, question)
        );
    const text = line || 'Tak se ukažte! Čas běží a tabule čeká na vaše tipy!';
    return { text, speechParts: [text], mood: 'intro', isCustomQuestionQuip: false };
  }

  if (phase === 'STEAL_ATTEMPT') {
    if (familyOnly) {
      const text = choose([
        `Pozor! Tři křížky! Soupeř teď může jediným tipem ukrást všech ${stealBank} bodů!`,
        `Šance na krádež! Stačí jedna jediná správná odpověď a bank ${stealBank} bodů je váš!`,
        `Napětí jak v TV! Jedna odpověď rozhodne o všem — ${stealBank} bodů je ve hře!`,
      ]);
      return { text, speechParts: [text], mood: 'strike' };
    }
    if (rng() < 0.3) {
      const combo = pickModularCombo('steal', history, rng);
      if (combo) return combo;
    }
    const text = chooseCB('stealAttempt', [
      `Bacha, přátelé! Tři křížky jak vysvědčení! Jediný tip a berete celý bank ${stealBank} bodů!`,
      'Loupež století je na spadnutí! Stačí trefit jedinou věc a soupeř půjde domů s prázdnou!',
    ]);
    return { text, speechParts: [text], mood: 'strike' };
  }

  if (phase === 'STEAL_ROUND_END') {
    if (stealOutcome === 'skipped' || skippedByVote) {
      const text = chooseCB('skipPassed', EVENT_QUIPS.skipPassed);
      return { text, speechParts: [text], mood: 'skip' };
    }
    const wName = stealWinnerName || winnerName || 'Vítěz';
    if (stealOutcome === 'steal_success') {
      if (familyOnly) {
        const text = choose([
          `Výborná krádež! ${wName} berou celý bank ${stealBank} bodů!`,
          `Povedlo se! ${wName} ukořistili ${stealBank} bodů z tohoto kola!`,
        ]);
        return { text, speechParts: [text], mood: 'streak' };
      }
      const text = chooseCB('stealSuccess', [
        `Krádež jako z akčního filmu! ${wName} si odnášejí celých ${stealBank} bodů!`,
      ]);
      return { text, speechParts: [text], mood: 'streak' };
    }
    if (stealOutcome === 'steal_failed') {
      if (familyOnly) {
        const text = choose([
          `Krádež nevyšla! ${wName} ubránili svých ${stealBank} bodů!`,
          `Skvělá obrana! ${wName} si nechávají celý bank ${stealBank} bodů!`,
        ]);
        return { text, speechParts: [text], mood: 'hit' };
      }
      const text = chooseCB('stealFailed', [
        `Krádež zkrachovala! ${wName} ubránili svých ${stealBank} bodů!`,
      ]);
      return { text, speechParts: [text], mood: 'hit' };
    }
    if (familyOnly) {
      const text = choose([
        `Skvělá práce! ${wName} vyčistili tabuli a berou celý bank ${stealBank} bodů!`,
        `Parádní kolo! ${wName} připisují ${stealBank} bodů!`,
      ]);
      return { text, speechParts: [text], mood: 'hit' };
    }
    const text = chooseCB('stealBoardCleared', [
      `Čistá práce! ${wName} vyčistili tabuli a berou ${stealBank} bodů!`,
    ]);
    return { text, speechParts: [text], mood: 'hit' };
  }

  if (phase === 'TEAM_VOTING') {
    const text = familyOnly
      ? 'V týmech se dohodněte, kterou odpověď pošlete na tabuli!'
      : chooseCB('teamVote', [
          'Týmy, neškorpte se jak na schůzi! Vyberte jednu odpověď, než Tomi Paci zazpívá další refrén.',
        ]);
    return { text, speechParts: [text], mood: 'intro' };
  }

  if (phase === 'EVALUATION') {
    if (skippedByVote) {
      const text = chooseCB('skipPassed', EVENT_QUIPS.skipPassed);
      return { text, speechParts: [text], mood: 'skip' };
    }
    if (!evaluation) {
      const text = familyOnly ? choose(FAMILY_SAFE.intro) : chooseCB('intro', INTRO_QUIPS);
      return { text, speechParts: [text], mood: 'intro' };
    }

    if (evaluation.endedByMaxSubRounds) {
      const text = chooseCB('maxRounds', EVENT_QUIPS.maxRounds);
      return { text, speechParts: [text], mood: 'intro' };
    }

    // Active moderator commentary on dramatic eval moments (zero round, all same, everyone hit, first blood, cold streak)
    if (!familyOnly && moderatorStats && (moderatorStats.zeroRound || moderatorStats.allSameCollision || moderatorStats.everyoneHit)) {
      const modQuip = getModeratorQuip({ stats: moderatorStats, phase: 'EVALUATION', familyOnly, history, rng });
      if (modQuip) return modQuip;
    }

    const newly = evaluation.newlyRevealedIndices || [];
    if (newly.length === 0) {
      if (!familyOnly && rng() < 0.35) {
        const combo = pickModularCombo('miss', history, rng);
        if (combo) return combo;
      }
      if (emptySubRounds >= 2) {
        const text = familyOnly ? choose(FAMILY_SAFE.strike2) : chooseCB('missGeneric', EVENT_QUIPS.strike2);
        return { text, speechParts: [text], mood: 'strike' };
      }
      const text = familyOnly ? choose(FAMILY_SAFE.strike1) : chooseCB('missGeneric', EVENT_QUIPS.strike1);
      return { text, speechParts: [text], mood: 'strike' };
    }

    if (evaluation.items.some((i) => i.streakBonus > 0)) {
      const text = familyOnly ? choose(FAMILY_SAFE.streak) : chooseCB('correctTop', EVENT_QUIPS.streak);
      return { text, speechParts: [text], mood: 'streak' };
    }

    if (evaluation.items.some((i) => i.status === 'collision')) {
      if (!familyOnly && rng() < 0.30) {
        const combo = pickModularCombo('collision', history, rng);
        if (combo) return combo;
      }
      const text = familyOnly ? choose(FAMILY_SAFE.collision) : chooseCB('collision', EVENT_QUIPS.collision);
      return { text, speechParts: [text], mood: 'collision' };
    }

    if (!familyOnly) {
      for (const idx of newly) {
        const slot = board[idx];
        if (!slot || !slot.text) continue;
        const found = lookupAnswerQuip(slot.text);
        if (found && !isTextUsed(history, found.text)) {
          recordRecentText(history, found.text);
          return { text: found.text, speechParts: [found.text], mood: 'hit' };
        }
      }
    }

    if (newly.includes(0)) {
      const text = familyOnly ? choose(FAMILY_SAFE.topHit) : chooseCB('correctTop', EVENT_QUIPS.topHit);
      return { text, speechParts: [text], mood: 'hit' };
    }

    const isRare = newly.some((idx) => {
      const slot = board[idx];
      return slot && (idx === board.length - 1 || (slot.points !== null && slot.points <= 8));
    });
    if (isRare) {
      const text = familyOnly ? choose(FAMILY_SAFE.rareHit) : chooseCB('correctRare', EVENT_QUIPS.rareHit);
      return { text, speechParts: [text], mood: 'hit' };
    }

    const text = familyOnly ? choose(FAMILY_SAFE.genericHit) : chooseCB('correctMid', EVENT_QUIPS.genericHit);
    return { text, speechParts: [text], mood: 'hit' };
  }

  return { text: 'Vítejte u hry Co na to Češi! Připravte si telefony.', speechParts: ['Vítejte u hry Co na to Češi! Připravte si telefony.'], mood: 'intro' };
}

function getAnswerPopupQuip({
  answerText,
  rank,
  points,
  totalAnswers = 6,
  collision = false,
  streakBonus = 0,
  familyOnly = false,
  usedQuips = null,
  force = false,
  rng = Math.random,
} = {}) {
  const history = usedQuips;
  const cbGen = COMEBACK_PACK.generic || {};
  const choose = (pool) => pickUnique(pool, history, rng);
  const chooseCB = (cbKey, classicPool) =>
    familyOnly
      ? pickFromBag(classicPool, `pfam:${cbKey}`, history, rng)
      : pickWeightedPool(cbGen[cbKey], classicPool, `pgen:${cbKey}`, history, rng);
  const mood = collision ? 'collision' : streakBonus > 0 ? 'streak' : 'hit';

  if (!familyOnly) {
    const found = lookupAnswerQuip(answerText);
    if (found && !isTextUsed(history, found.text)) {
      recordRecentText(history, found.text);
      return { text: found.text, speechParts: [found.text], mood, priority: 'high' };
    }
  }

  if (streakBonus > 0 && rng() < 0.75) {
    const text = familyOnly ? choose(FAMILY_SAFE.streak) : chooseCB('correctTop', POPUP_FALLBACK_QUIPS.streak);
    return { text, speechParts: [text], mood: 'streak', priority: 'high' };
  }
  if (collision && rng() < 0.70) {
    const text = familyOnly ? choose(FAMILY_SAFE.collision) : chooseCB('collision', POPUP_FALLBACK_QUIPS.collision);
    return { text, speechParts: [text], mood: 'collision', priority: 'high' };
  }
  if (rank === 1 && rng() < 0.70) {
    const text = familyOnly ? choose(FAMILY_SAFE.topHit) : chooseCB('correctTop', POPUP_FALLBACK_QUIPS.topHit);
    return { text, speechParts: [text], mood: 'hit', priority: 'medium' };
  }
  if ((points <= 8 || rank === totalAnswers) && rng() < 0.65) {
    const text = familyOnly ? choose(FAMILY_SAFE.rareHit) : chooseCB('correctRare', POPUP_FALLBACK_QUIPS.rareHit);
    return { text, speechParts: [text], mood: 'hit', priority: 'medium' };
  }
  if (rng() < 0.50 || force) {
    if (!familyOnly && rng() < 0.25) {
      const combo = pickModularCombo('hit', history, rng);
      if (combo) return { ...combo, priority: 'low' };
    }
    const text = familyOnly ? choose(FAMILY_SAFE.genericHit) : chooseCB('correctMid', POPUP_FALLBACK_QUIPS.genericHit);
    return { text, speechParts: [text], mood: 'hit', priority: 'low' };
  }
  return null;
}

module.exports = {
  QUESTION_QUIPS,
  INTRO_QUIPS,
  ANSWER_QUIPS,
  EVENT_QUIPS,
  POPUP_FALLBACK_QUIPS,
  COMEBACK_PACK,
  MODERATOR_BANTER,
  createQuipHistory,
  getMentionCount,
  recordMention,
  pickFairestActor,
  hasDirectBanterMatch,
  pickBanterQuestion,
  getBanterReaction,
  pickUnique,
  pickModularCombo,
  CACHED_COMBO_OPENERS,
  isQuipSpoilerFree,
  getOffBoardQuip,
  getModeratorQuip,
  getMatonohaQuip,
  getAnswerPopupQuip,
};
