'use strict';

const fs = require('fs');
const path = require('path');
const { matchAnswer, normalizeText } = require('../server/matcher');
const { isQuipSpoilerFree } = require('../server/matonoha');

const QUESTIONS_PATH = path.join(__dirname, '..', 'data', 'questions.json');

const NEW_QUESTIONS = [
  {
    id: 601,
    source: 'ai',
    primarySource: 'Kupi.cz / GfK ČR',
    question: 'Který řetězec supermarketů navštěvují Češi nejčastěji?',
    tags: ['rodina', 'jidlo', 'zivot'],
    answerHint: 'Název obchodního řetězce',
    detailLevel: 5,
    answers: [
      { text: 'Lidl', points: 28, aliases: ['lidl market', 'lidlu', 'do lidlu'] },
      { text: 'Kaufland', points: 24, aliases: ['kauf', 'kauflandu', 'do kauflandu'] },
      { text: 'Albert', points: 18, aliases: ['albert supermarket', 'albert hypermarket', 'alberta'] },
      { text: 'Penny', points: 12, aliases: ['penny market', 'pennymarket', 'do penny'] },
      { text: 'Billa', points: 10, aliases: ['billy', 'do billy'] },
      { text: 'Tesco', points: 8, aliases: ['tesca', 'do tesca'] },
    ],
  },
  {
    id: 602,
    source: 'ai',
    primarySource: 'ČSÚ / Eurobarometr',
    question: 'Který cizí jazyk ovládají Češi podle průzkumů nejčastěji?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Konkrétní cizí řeč',
    detailLevel: 4,
    answers: [
      { text: 'Angličtina', points: 42, aliases: ['anglicky', 'anglicky jazyk', 'english', 'aj'] },
      { text: 'Němčina', points: 24, aliases: ['nemecky', 'nemecky jazyk', 'deutsch', 'nj'] },
      { text: 'Ruština', points: 13, aliases: ['rusky', 'rusky jazyk', 'rj'] },
      { text: 'Slovenština', points: 10, aliases: ['slovensky', 'slovensky jazyk', 'sj'] },
      { text: 'Francouzština', points: 6, aliases: ['francouzsky', 'francouzsky jazyk', 'fj'] },
      { text: 'Španělština', points: 5, aliases: ['spanelsky', 'spanelsky jazyk'] },
    ],
  },
  {
    id: 603,
    source: 'ai',
    primarySource: 'ČSÚ / Agrární komora',
    question: 'Jaký druh masa jedí Češi podle statistik nejvíce?',
    tags: ['rodina', 'jidlo'],
    answerHint: 'Konkrétní druh živočišné suroviny',
    detailLevel: 4,
    answers: [
      { text: 'Vepřové', points: 40, aliases: ['veprove maso', 'vepr', 'praseci', 'veprova'] },
      { text: 'Kuřecí / Drůbeží', points: 32, aliases: ['kureci', 'drubezi', 'kure', 'kureci maso', 'drubez'] },
      { text: 'Hovězí', points: 13, aliases: ['hovezi maso', 'kravi', 'teleci'] },
      { text: 'Ryby', points: 6, aliases: ['ryba', 'rybi maso'] },
      { text: 'Krůtí', points: 5, aliases: ['kruti maso', 'kruta', 'krocan'] },
      { text: 'Kachní / Zvěřina', points: 4, aliases: ['kachna', 'zverina', 'kachni', 'divocak', 'srnci'] },
    ],
  },
  {
    id: 604,
    source: 'ai',
    primarySource: 'Ipsos ČR / ČBA',
    question: 'Kterou banku používají Češi nejčastěji jako svou hlavní?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Název finanční instituce',
    detailLevel: 5,
    answers: [
      { text: 'Česká spořitelna', points: 30, aliases: ['sporka', 'csas', 'sporitelna', 'ceska sporitelna', 'george'] },
      { text: 'ČSOB', points: 22, aliases: ['csob banka', 'postovni sporitelna', 'era'] },
      { text: 'Komerční banka', points: 18, aliases: ['komercka', 'kb', 'komercni'] },
      { text: 'Air Bank', points: 12, aliases: ['airbank', 'air'] },
      { text: 'Raiffeisenbank', points: 10, aliases: ['raifka', 'rb', 'raiffeisen', 'equa'] },
      { text: 'Moneta', points: 8, aliases: ['moneta money bank', 'ge money'] },
    ],
  },
  {
    id: 605,
    source: 'ai',
    primarySource: 'Vyplňto.cz — veřejné průzkumy',
    question: 'Který druh ořechů mají Češi nejraději?',
    tags: ['rodina', 'jidlo'],
    answerHint: 'Konkrétní druh skořápkového plodu',
    detailLevel: 4,
    answers: [
      { text: 'Vlašské ořechy', points: 28, aliases: ['vlasske', 'vlasaky', 'vlassky orech', 'vlasske orechy'] },
      { text: 'Mandle', points: 22, aliases: ['mandlicky', 'mandlovy', 'prazene mandle'] },
      { text: 'Kešu', points: 18, aliases: ['kesu orechy', 'kesu orisky', 'cashew'] },
      { text: 'Arašídy / Buráky', points: 13, aliases: ['arasidy', 'buraky', 'burske orisky', 'bursiky'] },
      { text: 'Pistácie', points: 11, aliases: ['pistacie', 'pistaciove', 'pistacove orisky'] },
      { text: 'Lískové ořechy', points: 8, aliases: ['liskace', 'liskove', 'liskovy orech', 'liskove orisky'] },
    ],
  },
  {
    id: 606,
    source: 'ai',
    primarySource: 'TopRecepty / Vyplňto.cz',
    question: 'Které základní koření nesmí chybět v české kuchyni?',
    tags: ['rodina', 'jidlo'],
    answerHint: 'Konkrétní dochucovadlo v prášku či zrnku',
    detailLevel: 4,
    answers: [
      { text: 'Sůl', points: 34, aliases: ['sul', 'kuchynska sul', 'morska sul'] },
      { text: 'Pepř', points: 26, aliases: ['cerny pepr', 'mlynek na pepr', 'pepr'] },
      { text: 'Kmín', points: 14, aliases: ['kmin', 'drceny kmin', 'cely kmin'] },
      { text: 'Sladká paprika', points: 11, aliases: ['paprika', 'cervena paprika', 'mleta paprika', 'paliva paprika'] },
      { text: 'Majoránka', points: 8, aliases: ['majoranka', 'susena majoranka'] },
      { text: 'Oregano / Bazalka', points: 7, aliases: ['oregano', 'bazalka', 'italske bylinky', 'provensalske'] },
    ],
  },
  {
    id: 607,
    source: 'ai',
    primarySource: 'Vyplňto.cz — houbařské ankety',
    question: 'Kterou lesní houbu sbírají Češi nejraději?',
    tags: ['rodina', 'jidlo', 'zabava'],
    answerHint: 'Konkrétní jedlý druh z lesa',
    detailLevel: 4,
    answers: [
      { text: 'Hřib / Pravák', points: 42, aliases: ['hrib', 'pravak', 'hribek', 'smrkovy hrib', 'dubak', 'hrib smrkovy'] },
      { text: 'Liška', points: 16, aliases: ['liska obecna', 'lisky', 'kuratko'] },
      { text: 'Kozák / Křemenáč', points: 14, aliases: ['kozak', 'kremenac', 'osikac', 'brazak'] },
      { text: 'Suchohřib / Babka', points: 11, aliases: ['suchohrib', 'babka', 'panska houba', 'hnedak'] },
      { text: 'Bedla', points: 10, aliases: ['bedla vysoka', 'bedly'] },
      { text: 'Václavka / Žampion', points: 7, aliases: ['vaclavka', 'zampion', 'hliva', 'klouzek'] },
    ],
  },
  {
    id: 608,
    source: 'ai',
    primarySource: 'Český svaz pivovarů / Ipsos',
    question: 'Kterou značku českého piva mají lidé podle anket nejraději?',
    tags: ['rodina', 'jidlo', 'party'],
    answerHint: 'Konkrétní obchodní značka nápoje',
    detailLevel: 5,
    answers: [
      { text: 'Pilsner Urquell / Plzeň', points: 36, aliases: ['plzen', 'pilsner', 'prazdroj', 'plzensky prazdroj', 'urquell'] },
      { text: 'Radegast', points: 20, aliases: ['radek', 'radegasta', 'radegast 12'] },
      { text: 'Kozel', points: 16, aliases: ['velkopopovicky kozel', 'kozel 11', 'kozlik'] },
      { text: 'Gambrinus', points: 11, aliases: ['gambac', 'gambik', 'g10', 'gambrin'] },
      { text: 'Budvar', points: 9, aliases: ['budejovicky budvar', 'budweiser', 'budvarku'] },
      { text: 'Staropramen', points: 8, aliases: ['starac', 'staropramen 11', 'smichov'] },
    ],
  },
  {
    id: 609,
    source: 'ai',
    primarySource: 'CzechTourism / Kudy z nudy',
    question: 'Který český hrad nebo zámek je podle lidí nejznámější?',
    tags: ['rodina', 'zabava'],
    answerHint: 'Název konkrétní historické památky',
    detailLevel: 5,
    answers: [
      { text: 'Karlštejn', points: 34, aliases: ['hrad karlstejn', 'karlstejna'] },
      { text: 'Pražský hrad', points: 22, aliases: ['hradcany', 'prazsky hrad'] },
      { text: 'Hluboká nad Vltavou', points: 15, aliases: ['hluboka', 'zamek hluboka'] },
      { text: 'Český Krumlov', points: 12, aliases: ['krumlov', 'zamek cesky krumlov', 'krumlovsky zamek'] },
      { text: 'Lednice', points: 10, aliases: ['zamek lednice', 'lednicko valticky areal', 'lednicky zamek'] },
      { text: 'Konopiště', points: 7, aliases: ['zamek konopiste', 'konopisti'] },
    ],
  },
  {
    id: 610,
    source: 'ai',
    primarySource: 'Vyplňto.cz — školní ankety',
    question: 'Který předmět ve škole měli Češi nejraději?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Název vyučovací hodiny',
    detailLevel: 4,
    answers: [
      { text: 'Tělocvik', points: 32, aliases: ['tv', 'telesna vychova', 'telak', 'sport'] },
      { text: 'Dějepis', points: 18, aliases: ['historie', 'dejak'] },
      { text: 'Zeměpis', points: 15, aliases: ['geografie', 'zemak'] },
      { text: 'Výtvarka', points: 14, aliases: ['vytvarna vychova', 'vv', 'kresleni'] },
      { text: 'Matematika', points: 11, aliases: ['matika', 'mat'] },
      { text: 'Angličtina / Jazyky', points: 10, aliases: ['anglictina', 'jazyky', 'aj', 'cizi jazyky'] },
    ],
  },
  {
    id: 611,
    source: 'ai',
    primarySource: 'Vyplňto.cz — školní ankety',
    question: 'Který předmět ve škole měli lidé naopak nejméně rádi?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Název vyučovací hodiny',
    detailLevel: 4,
    answers: [
      { text: 'Matematika', points: 34, aliases: ['matika', 'mat', 'počty'] },
      { text: 'Fyzika', points: 22, aliases: ['fyz', 'fyziku'] },
      { text: 'Chemie', points: 18, aliases: ['chem', 'chemii'] },
      { text: 'Dějepis', points: 10, aliases: ['historie', 'dejak', 'letopocty'] },
      { text: 'Čeština', points: 9, aliases: ['cesky jazyk', 'cj', 'pravopis'] },
      { text: 'Němčina / Cizí jazyk', points: 7, aliases: ['nemcina', 'cizi jazyk', 'rustina'] },
    ],
  },
  {
    id: 612,
    source: 'ai',
    primarySource: 'ČSÚ / Ipsos ČR',
    question: 'Kterou aplikaci nebo službu používají Češi nejčastěji na psaní zpráv?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Název komunikační aplikace',
    detailLevel: 5,
    answers: [
      { text: 'WhatsApp', points: 42, aliases: ['whatsap', 'watsap', 'votsap', 'wa'] },
      { text: 'Messenger', points: 30, aliases: ['mesendzr', 'facebook messenger', 'fb messenger', 'msgr'] },
      { text: 'SMS / Zprávy', points: 12, aliases: ['sms', 'esemesky', 'zpravy', 'imessage'] },
      { text: 'Viber', points: 6, aliases: ['vajbr', 'viberu'] },
      { text: 'Instagram', points: 5, aliases: ['ig', 'insta', 'instagram direct', 'dm'] },
      { text: 'Signal / Telegram', points: 5, aliases: ['signal', 'telegram', 'teams', 'discord'] },
    ],
  },
  {
    id: 613,
    source: 'ai',
    primarySource: 'ČSÚ / Spotřeba potravin',
    question: 'Který mléčný výrobek (kromě mléka a másla) jedí Češi nejčastěji?',
    tags: ['rodina', 'jidlo'],
    answerHint: 'Konkrétní fermentovaný či čerstvý produkt',
    detailLevel: 4,
    answers: [
      { text: 'Sýr', points: 32, aliases: ['syry', 'eidam', 'tvrdy syr', 'syrek'] },
      { text: 'Jogurt', points: 30, aliases: ['bily jogurt', 'ovocny jogurt', 'jogurtek'] },
      { text: 'Tvaroh', points: 14, aliases: ['tvarohovy', 'tvarozek', 'mebky tvaroh'] },
      { text: 'Smetana', points: 10, aliases: ['zakysana smetana', 'slehacka', 'smetanka'] },
      { text: 'Kefír / Acidofilní mléko', points: 8, aliases: ['kefir', 'acido', 'podmasli', 'zakys'] },
      { text: 'Puding / Pribináček', points: 6, aliases: ['puding', 'pribinacek', 'termix', 'lipanek'] },
    ],
  },
  {
    id: 614,
    source: 'ai',
    primarySource: 'Vyplňto.cz — veřejné průzkumy',
    question: 'Jakou barvu očí považují lidé za nejběžnější nebo nejhezčí?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Jednoslovný název odstínu',
    detailLevel: 4,
    answers: [
      { text: 'Modrá', points: 36, aliases: ['modre', 'modre oci', 'blankytna'] },
      { text: 'Hnědá', points: 30, aliases: ['hnede', 'hnede oci', 'tmave'] },
      { text: 'Zelená', points: 20, aliases: ['zelene', 'zelene oci'] },
      { text: 'Šedá', points: 8, aliases: ['sede', 'sede oci', 'modrosede'] },
      { text: 'Oříšková / Míchaná', points: 6, aliases: ['oriskova', 'zlata', 'jantarkova', 'zeleno hneda'] },
    ],
  },
  {
    id: 615,
    source: 'ai',
    primarySource: 'Heureka / Zalando ankety',
    question: 'Kterou barvu oblečení mají Češi ve skříni nejčastěji?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Jednoslovný odstín textilu',
    detailLevel: 4,
    answers: [
      { text: 'Černá', points: 42, aliases: ['cerne', 'cerna barva'] },
      { text: 'Modrá', points: 22, aliases: ['modre', 'tmave modra', 'dzinova'] },
      { text: 'Bílá', points: 14, aliases: ['bile', 'bila barva'] },
      { text: 'Šedá', points: 10, aliases: ['sede', 'seda barva', 'seda'] },
      { text: 'Zelená', points: 7, aliases: ['zelene', 'khaki', 'olivova'] },
      { text: 'Červená', points: 5, aliases: ['cervene', 'vinova', 'bordova'] },
    ],
  },
  {
    id: 616,
    source: 'ai',
    primarySource: 'Vyplňto.cz — hudební ankety',
    question: 'Na který hudební nástroj by se lidé nejraději naučili hrát?',
    tags: ['rodina', 'zabava'],
    answerHint: 'Konkrétní typ hudebního zařízení',
    detailLevel: 4,
    answers: [
      { text: 'Kytara', points: 36, aliases: ['akusticka kytara', 'elektricka kytara', 'spanelka'] },
      { text: 'Klavír / Piano', points: 28, aliases: ['klavir', 'piano', 'klavesy', 'pianino'] },
      { text: 'Bicí', points: 14, aliases: ['buben', 'bubny', 'bici souprava'] },
      { text: 'Housle', points: 9, aliases: ['houslicky', 'violoncello'] },
      { text: 'Saxofon', points: 7, aliases: ['sax', 'trubka', 'klarinet'] },
      { text: 'Harmonika / Akordeon', points: 6, aliases: ['harmonika', 'akordeon', 'tahaci harmonika', 'fletna'] },
    ],
  },
  {
    id: 617,
    source: 'ai',
    primarySource: 'CzechTourism / STEM',
    question: 'Který zimní sport provozují Češi na horách nejčastěji?',
    tags: ['rodina', 'zabava'],
    answerHint: 'Konkrétní zimní pohybová disciplína',
    detailLevel: 4,
    answers: [
      { text: 'Sjezdové lyžování', points: 42, aliases: ['lyze', 'lyzovani', 'sjezdovky', 'alpske lyzovani'] },
      { text: 'Běžky', points: 22, aliases: ['bezkovani', 'bezecke lyzovani'] },
      { text: 'Snowboard', points: 16, aliases: ['prkno', 'snowboarding', 'snb'] },
      { text: 'Sáňkování / Bobování', points: 9, aliases: ['sanky', 'bobovani', 'boby', 'sankovani'] },
      { text: 'Bruslení', points: 7, aliases: ['brusle', 'ledni brusleni', 'hokej'] },
      { text: 'Skialpy', points: 4, aliases: ['skialpinismus', 'snezne boty', 'sneznice'] },
    ],
  },
  {
    id: 618,
    source: 'ai',
    primarySource: 'Ipsos / Zdravotní průzkumy',
    question: 'Kterou část těla si lidé při sportu nebo doma nejčastěji zraní?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Konkrétní anatomické místo či kloub',
    detailLevel: 4,
    answers: [
      { text: 'Kotník / Noha', points: 32, aliases: ['kotnik', 'noha', 'chodidlo', 'vyvrtnuty kotnik'] },
      { text: 'Koleno', points: 24, aliases: ['kolena', 'vazy v koleni', 'meniskus'] },
      { text: 'Zápěstí / Ruka', points: 16, aliases: ['zapesti', 'ruka', 'paze', 'predlokti', 'loket'] },
      { text: 'Prst', points: 11, aliases: ['prsty', 'palec', 'malicek'] },
      { text: 'Záda', points: 10, aliases: ['pater', 'bedra', 'zablokovana zada'] },
      { text: 'Hlava', points: 7, aliases: ['hlavu', 'otres mozku', 'celo'] },
    ],
  },
  {
    id: 619,
    source: 'ai',
    primarySource: 'Vyplňto.cz — veřejné průzkumy',
    question: 'Který den v týdnu mají Češi podle anket nejraději?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Konkrétní název dne',
    detailLevel: 4,
    answers: [
      { text: 'Pátek', points: 44, aliases: ['patek odpoledne', 'patky'] },
      { text: 'Sobota', points: 34, aliases: ['soboty', 'sobotni'] },
      { text: 'Neděle', points: 12, aliases: ['nedele', 'nedelni'] },
      { text: 'Čtvrtek', points: 6, aliases: ['maly patek', 'ctvrtek'] },
      { text: 'Středa', points: 4, aliases: ['streda', 'zlom tydne'] },
    ],
  },
  {
    id: 620,
    source: 'ai',
    primarySource: 'Kudy z nudy / CzechTourism',
    question: 'Kterou českou zoologickou zahradu navštěvují lidé nejčastěji?',
    tags: ['rodina', 'zabava'],
    answerHint: 'Název města se zahradou',
    detailLevel: 5,
    answers: [
      { text: 'ZOO Praha', points: 40, aliases: ['praha', 'prazska zoo', 'troja', 'zoo troja'] },
      { text: 'ZOO Dvůr Králové', points: 20, aliases: ['dvur kralove', 'safari', 'safari park'] },
      { text: 'ZOO Zlín / Lešná', points: 16, aliases: ['zlin', 'lesna', 'zoo lesna', 'zoo zlin'] },
      { text: 'ZOO Olomouc', points: 9, aliases: ['olomouc', 'svaty kopecek', 'olomoucka zoo'] },
      { text: 'ZOO Brno', points: 8, aliases: ['brno', 'brnenska zoo', 'bystrc'] },
      { text: 'ZOO Plzeň', points: 7, aliases: ['plzen', 'plzenska zoo', 'dinopark'] },
    ],
  },
  {
    id: 621,
    source: 'ai',
    primarySource: 'ČSÚ / Kupi.cz',
    question: 'Kterou rybu jedí Češi v průběhu roku nejčastěji?',
    tags: ['rodina', 'jidlo'],
    answerHint: 'Konkrétní druh vodního živočicha',
    detailLevel: 4,
    answers: [
      { text: 'Losos', points: 34, aliases: ['lososovy', 'uzený losos', 'filet z lososa'] },
      { text: 'Kapr', points: 24, aliases: ['kaprik', 'vanocni kapr'] },
      { text: 'Tuňák', points: 18, aliases: ['tunak', 'tunak v konzerve'] },
      { text: 'Treska', points: 11, aliases: ['rybi prsty', 'file', 'fille'] },
      { text: 'Pstruh', points: 8, aliases: ['pstruha', 'duhovy pstruh'] },
      { text: 'Makrela', points: 5, aliases: ['uzena makrela', 'sardinky', 'sled'] },
    ],
  },
  {
    id: 622,
    source: 'ai',
    primarySource: 'Apetit / TopRecepty / Vyplňto.cz',
    question: 'Která klasická česká omáčka je podle anket nejoblíbenější?',
    tags: ['rodina', 'jidlo'],
    answerHint: 'Název tradičního pokrmu na talíři',
    detailLevel: 4,
    answers: [
      { text: 'Svíčková', points: 42, aliases: ['svickova na smetane', 'svickovou'] },
      { text: 'Rajská', points: 22, aliases: ['rajska omacka', 'rajskou', 'rajcatova'] },
      { text: 'Koprová', points: 14, aliases: ['koprovka', 'koprova omacka'] },
      { text: 'Gulášová / Guláš', points: 9, aliases: ['gulas', 'hovezi gulas', 'segadin'] },
      { text: 'Křenová', points: 7, aliases: ['krenovka', 'krenova omacka'] },
      { text: 'Houbová / Znojemská', points: 6, aliases: ['houbova', 'znojemska', 'znojmo', 'kopr'] },
    ],
  },
  {
    id: 623,
    source: 'ai',
    primarySource: 'Heureka / IDC ČR',
    question: 'Kterou značku mobilního telefonu používají Češi nejčastěji?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Konkrétní výrobce elektroniky',
    detailLevel: 5,
    answers: [
      { text: 'Samsung', points: 36, aliases: ['galaxy', 'samsung galaxy'] },
      { text: 'Apple / iPhone', points: 30, aliases: ['apple', 'iphone', 'ajfon', 'ios'] },
      { text: 'Xiaomi', points: 18, aliases: ['redmi', 'poco', 'sjaomi'] },
      { text: 'Motorola', points: 6, aliases: ['moto', 'motorola edge'] },
      { text: 'Huawei', points: 5, aliases: ['huawej', 'huawei p'] },
      { text: 'Honor / Google Pixel', points: 5, aliases: ['honor', 'pixel', 'google pixel', 'oneplus', 'realme'] },
    ],
  },
  {
    id: 624,
    source: 'ai',
    primarySource: 'Ipsos / Sdružení pro bankovní karty',
    question: 'Jak Češi nejčastěji platí při běžném nákupu v obchodě?',
    tags: ['rodina', 'zivot'],
    answerHint: 'Konkrétní platební prostředek',
    detailLevel: 3,
    answers: [
      { text: 'Platební karta', points: 42, aliases: ['kartou', 'karta', 'debetni karta', 'kreditka', 'kreditni karta'] },
      { text: 'Mobil / Apple & Google Pay', points: 28, aliases: ['mobil', 'mobilem', 'telefonem', 'apple pay', 'google pay', 'nfc'] },
      { text: 'Hotovost', points: 18, aliases: ['hotove', 'bankovky', 'mince', 'cash', 'penize'] },
      { text: 'Chytré hodinky', points: 8, aliases: ['hodinky', 'hodinkami', 'apple watch', 'garmin pay', 'watch'] },
      { text: 'Stravenková karta', points: 4, aliases: ['stravenky', 'stravenkova', 'edenred', 'up', 'sodexo'] },
    ],
  },
  {
    id: 625,
    source: 'ai',
    primarySource: 'Vyplňto.cz / Kupi.cz',
    question: 'Jaký druh čaje pijí Češi doma nejčastěji?',
    tags: ['rodina', 'jidlo'],
    answerHint: 'Konkrétní varianta teplého nápoje',
    detailLevel: 4,
    answers: [
      { text: 'Ovocný čaj', points: 32, aliases: ['ovocny', 'lesni plody', 'lesni smes', 'jahodovy'] },
      { text: 'Černý čaj', points: 26, aliases: ['cerny', 'pigi', 'ceylonsky'] },
      { text: 'Zelený čaj', points: 18, aliases: ['zeleny', 'jasmínový', 'sencha', 'matcha'] },
      { text: 'Bylinkový / Mátový čaj', points: 12, aliases: ['bylinkovy', 'matovy', 'mata', 'medunka', 'bylinky'] },
      { text: 'Heřmánkový čaj', points: 7, aliases: ['hermankovy', 'hermanek', 'sipkovy', 'lipovy'] },
      { text: 'Rooibos / Earl Grey', points: 5, aliases: ['rooibos', 'earl grey', 'zazvorovy', 'bily caj'] },
    ],
  },
];

function validateAll(questions) {
  let errors = 0;
  for (const q of questions) {
    const sum = q.answers.reduce((s, a) => s + a.points, 0);
    if (sum !== 100) {
      console.error(`SUM != 100 on Q${q.id}: ${sum}`);
      errors++;
    }
    const seen = new Map();
    for (let i = 0; i < q.answers.length; i++) {
      const a = q.answers[i];
      const terms = [a.text, ...a.text.split('/'), ...(a.aliases || [])].map(normalizeText).filter(Boolean);
      for (const t of new Set(terms)) {
        if (seen.has(t) && seen.get(t) !== i) {
          console.error(`COLLISION on Q${q.id}: "${t}" between #${seen.get(t)} and #${i}`);
          errors++;
        }
        seen.set(t, i);
      }
      const res = matchAnswer(a.text, q.answers, { questionText: q.question });
      if (!res || res.answerIndex !== i) {
        console.error(`SELF-MATCH FAIL on Q${q.id} #${i} ("${a.text}") ->`, res);
        errors++;
      }
    }
    if (!isQuipSpoilerFree(q.answerHint, q)) {
      console.error(`HINT SPOILER on Q${q.id}: "${q.answerHint}"`);
      errors++;
    }
  }
  return errors;
}

function main() {
  const existing = JSON.parse(fs.readFileSync(QUESTIONS_PATH, 'utf8'));
  const existingIds = new Set(existing.map((q) => q.id));

  const toAdd = NEW_QUESTIONS.filter((q) => !existingIds.has(q.id));
  const errs = validateAll(toAdd);
  if (errs > 0) {
    console.error(`Validation failed with ${errs} error(s). Not writing.`);
    process.exit(1);
  }

  const merged = [...existing, ...toAdd];
  fs.writeFileSync(QUESTIONS_PATH, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  console.log(`Added ${toAdd.length} new survey questions! Total is now ${merged.length}.`);
}

main();
