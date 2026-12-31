'use strict';

/**
 * Expands data/comeback_quips.json with ~520+ fresh, TTS-ready Czech phrases:
 *  - generic.missGeneric (+110): authentic Comeback references + Alík.cz-style witty jokes
 *  - generic.roundEnd (+45): standings & scoreboard drama commentary
 *  - generic.intro (+10), correctTop (+8), correctMid (+8), correctRare (+6), collision (+8)
 *  - moderator hybrid entries (+135): leaderTaunt, lastPlaceRoast, bigLead, narrowGap,
 *    tieDrama, lateGameHype, comebackJump, coldStreakRoast, zeroRound
 *  - modular 2-part openers & closers (+194): miss, standings (new), intro, hit, steal, collision (new)
 *
 * Idempotent: deduplicates normalized strings against existing data/comeback_quips.json.
 * Usage:
 *   node scripts/expandComebackPackA100.js
 */

const fs = require('fs');
const path = require('path');

const PACK_PATH = path.join(__dirname, '..', 'data', 'comeback_quips.json');
const pack = JSON.parse(fs.readFileSync(PACK_PATH, 'utf8'));

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function addUniqueStrings(targetArr, additions, seen) {
  let added = 0;
  for (const raw of targetArr) seen.add(norm(raw));
  for (const line of additions) {
    const clean = String(line || '').trim();
    if (!clean) continue;
    if (clean.includes('{') || clean.includes('}')) {
      throw new Error(`Unexpected placeholder in static line: ${clean}`);
    }
    const key = norm(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    targetArr.push(clean);
    added += 1;
  }
  return added;
}

function addUniqueModerator(targetArr, additions, seenPunch) {
  let added = 0;
  for (const entry of targetArr) {
    if (entry && entry.punchline) seenPunch.add(norm(entry.punchline));
  }
  for (const entry of additions) {
    const lead = String(entry.lead || '').trim();
    const punchline = String(entry.punchline || '').trim();
    if (!lead || !punchline) continue;
    if (punchline.includes('{') || punchline.includes('}')) {
      throw new Error(`Unexpected placeholder in moderator punchline: ${punchline}`);
    }
    const key = norm(punchline);
    if (seenPunch.has(key)) continue;
    seenPunch.add(key);
    targetArr.push({ lead, punchline });
    added += 1;
  }
  return added;
}

// =====================================================================
// 1) generic.missGeneric (+110: ~55 Comeback refs + ~55 Alík.cz-style jokes)
// =====================================================================
const NEW_MISS_GENERIC = [
  // --- Comeback references & gags ---
  'Tohle je tak špatné, že by se i Ozzák podíval do půllitru a řekl, že dneska pije jen na žal.',
  'Kdepak! Tenhle tip má k pravdě stejně daleko jako Bruntál k mořskému pobřeží.',
  'Vedle! Přesně takhle marně se Lexa snažil vysvětlit, proč je Země placatá jak jeho pizza.',
  'Mimo terč! Tohle by v Království hraček neprodali ani se slevou devadesát devět procent.',
  'Tenhle tip zní jak můj nepovedený duet s králíčkem v okresním kulturním domě.',
  'Bohužel nula! Simona by u pípy jen utřela sklenici a suše pronesla, že s blbci nepracuje.',
  'Když tohle vidím, chce se mi dát si ofinu do záklonu a odejít zadním vchodem.',
  'Špatně! Tohle je větší zrada než když Ozzák vyměnil moje nejlepší elpíčko za basu lahváčů.',
  'Ne, ne, ne! U Zlatého zubu by se nad takovým tipem rozesmál i vycpaný los.',
  'Tohle neklaplo ani omylem! Jako když Marcelka zkouší udělat pořádek v Zoranových fakturách.',
  'Tenhle nápad má stejnou životnost jako Ivuščin klid, když Lexa zaklepe na dveře.',
  'Vedle jak ta jedle! To je jak pouštět metal na disko soutěž a divit se, proč porota utekla.',
  'Mimo mísu! Přesně takhle mimo bývám já, když se pokouším zpívat bez playbacku naživo.',
  'Ani bodík! Tuhle odpověď by Ozzák bez váhání hodil do koše na nevratné zálohy.',
  'To bolelo! Skoro jako když jsem si při tanci v bílém saku roztrhl švy přímo před kamerou.',
  'Kdepak! Tady nepomůže ani Mamba, ani trvalá z roku osmdesát sedm.',
  'Ouha, čistá nula! Takhle zklamaně se naposledy tvářil Zoran, když mu nevyšel zázračný byznys s kaktusy.',
  'Tohle neprojde! I Saša by se tiše otočila, vzala si jídlo a radši předstírala, že tu není.',
  'Vedle! Možná jste si spletli otázku se seznamem věcí, co má Ozzák v kapse u staré džísky.',
  'Tenhle tip skončil pod čarou jak moje zlatá deska v bazaru na rohu.',
  'Bez bodu! Tady by si i Marcelka řekla, že si radši vezme neplacené volno na měsíc.',
  'Špatný pokus! Jak říká Ozzák, z tohohle se ani poctivá kocovina nevyspí.',
  'Takhle se to nedělá, přátelé! To je horší než Lexův nápad otevřít si bazén v obýváku.',
  'Netrefeno! Kdyby za tohle byla zlatá malina, máte doma rovnou celou sbírku.',
  'Nula jak vyšitá! Dokonce i u Jezevce by vám za tohle nenalili ani malý tuzemák.',
  'Mimo! Tohle mi připomíná můj legendární koncert, kde přišla jen uklízečka a pes.',
  'Kdepak, tohle tabule neschválí! Ozzák už chystá smutný sólo na prázdnou kytaru.',
  'To bylo vedle jak když se snažíš naučit Ozzáka třídit odpad podle barev.',
  'Ani ťuk! Tomu se v účetnictví říká čistá ztráta s hvězdičkou a dvěma vykřičníky.',
  'Špatně! To by nezachránilo ani moje bílé sako vyprané v nejlepší aviváži.',
  'Bohužel mimo! Připomíná mi to ráno, kdy jsme s Ozzákem hledali, kde v bytě skončil balkon.',
  'Tak tohle ne! Iva by obrátila oči v sloup až ke stropu a odešla se učit chemii.',
  'Vedle! Tady jste si půjčili logiku přímo od Lexy po probdělé noci u televize.',
  'Prázdno! Jako v Ozzákově hlavě v pondělí před devátou ráno.',
  'Nulový zásah! Tomi Paci teď cítí stejnou prázdnotu jako po konci posledního hitu.',
  'Kdepak, přátelé! Tohle není na tabuli, tohle patří do ztracených nálezů v Bruntále.',
  'Špatný tah! Kdyby tohle byl vtip v sitcomu, ani nahraný smích by se neozval.',
  'Mimo! Ozzák by řekl, že radši půjde spočítat zátky na podlaze, než tohle komentovat.',
  'Nic tam nesvítí! Stejně jako naděje, že Marcelka někdy vyhraje hádku se Zoranem.',
  'Tenhle tip se rozpadl rychleji než moje první kapela po jediné zkoušce v garáži.',
  'Vedle jak jedle v obýváku po Třech králích! Smeták na to a jedeme dál.',
  'Bohužel, tohle nebylo ani těsně! Jako když Mireček zpívá do prázdného sálu v úterý dopoledne.',
  'Neuspělo! Tomi Paci by vám rád dal bod za sympatie, ale tabule má srdce z kamene.',
  'Tohle je tak mimo, že by na to nestačil ani dalekohled z hvězdárny.',
  'Vedle! I můj manažer, když mi zrušil šňůru po vesnicích, měl lepší načasování.',
  'Nula! Zní to skoro jako když se snažíš udělat z metalisty fanouška disko tance.',
  'Kdepak! Tohle by neprošlo ani jako výmluva pro Simonu, když dojdou utopenci.',
  'Špatný odhad! Přesně takhle si Ozzák představuje zdravou snídani — úplně mimo realitu.',
  'Tady se stala chyba v matrici! Lexa by řekl, že to je určitě spiknutí sousedů.',
  'Mimo terč! I králíček by jen zakroutil ušima a radši zalezl zpátky do klece.',
  'Bohužel nula! Tohle má úroveň mého tanečního sóla s vysavačem v sobotu ráno.',
  'Netrefeno! Kdyby bylo mistrovství světa v mýlení se, máte jasné finále.',
  'Vedle! Ani v archivu Zoranových nejlepších výmluv jsem nic tak odvážného nenašel.',
  'Tenhle tip utekl od správné odpovědi rychleji než Ozzák od složenky za elektřinu.',
  'Prázdná tabule! Jako když skončí playback a ty pořád otevíráš pusu na prázdno.',

  // --- Clean Alík.cz-style witty jokes & dry Czech one-liners ---
  'Vedle! To je jak když se ptá žák učitele, jestli může dostat trest za něco, co neudělal — a pak se přizná, že neudělal úkol.',
  'Špatně! Připomíná mi to optimistu, který si bere deštník do pouště, jen aby měl kam schovat stín.',
  'Nula! To je jak u doktora: bolí mě to jen když dýchám, a rada zní: tak to radši nedělejte.',
  'Mimo! To je přesně jak šnek, který si koupil rychlé boty, a teď se bojí, že zakopne.',
  'Kdepak! Tady se stala chyba jak když pes honí vlastní ocas a nakonec ho kousne z principu.',
  'Netrefeno! Zní to jak recept na úspěch od želvy: hlavně nespěchat, ono se to nějak samo vyřeší.',
  'Bohužel ne! To je jak když se dva matematici pohádají a pak si to vyřídí na pěsti v úhlopříčce.',
  'Vedle! Přesně jak ryba, co si objednala sklenici vody, aby mohla zůstat v kondici.',
  'Špatný tip! Je to jak když budík zazvoní v neděli ráno a pak se diví, proč skončil pod polštářem.',
  'Nula bodů! To mi připomíná žábu, která trénuje skok do výšky pod nízkým stropem.',
  'Mimo terč! Jak říká stará moudrost: kdo pozdě chodí, sám si může za to, že už není snídaně.',
  'Kdepak! To je jak ptát se šéfa na přidání přesně ve chvíli, kdy rozlil kávu do klávesnice.',
  'Vedle! Jako když si koupíš mapu světa, ale stejně zabloudíš na cestě do vlastní kuchyně.',
  'Ani bod! To je přesně jak tučňák, co se přihlásil do kurzu létání a ještě si stěžuje na počasí.',
  'Tenhle tip selhal jak když dáš kočce hračku za tisíc korun a ona si radši sedne do krabice.',
  'Nula! Jako když chceš šetřit elektřinu a celý večer si svítíš jen dobrým nápadem.',
  'Mimo! To je jak když se kuchař chlubí, že jeho polévka má duši — a host zjistí, že z ní lezou bublající duchové.',
  'Špatně! Připomíná to studenta, který se učil celou noc, a ráno zjistil, že si spletl předmět.',
  'Vedle! Jako když jdeš na fotbal a fandíš rozhodčímu, aby měl taky někdo radost.',
  'Netrefeno! To je jak poslat telegram poštovnímu holubovi a čekat na potvrzení o přečtení.',
  'Kdepak! Připomíná mi to zedníka, co postavil zeď nakřivo a tvrdí, že to je moderní umění.',
  'Bohužel nula! To je jak když ti počítač napíše, že nebyla nalezena klávesnice, a chce, abys stiskl libovolnou klávesu.',
  'Mimo! Jako když si stěžuješ, že v restauraci je málo jídla a je to ještě k tomu nechutné.',
  'Špatný odhad! To je jak pštros, který strčil hlavu do písku a teď čeká, že mu zmizí složenky.',
  'Vedle! Přesně jak šachista, který zapomněl, kam smí táhnout král, ale hraje sebevědomě.',
  'Ani ťuk! To je jak když se sova zeptá lišky, co dělá za bílého dne venku, a obě jen zívají.',
  'Nula! To mi připomíná malíře, který vymaloval celý pokoj až ke dveřím — z té špatné strany.',
  'Mimo terč! Jako když si koupíš budík se dvěma zvonky a stejně zaspíš na oba.',
  'Kdepak! To je jak říct zubaři, že se bojíš jen vrtačky, a on na tebe vytáhne kleště.',
  'Vedle! Jako když chceš utéct před vlastním stínem a divíš se, že má pořád stejné tempo.',
  'Špatně! To je jak recept od babičky: přidej špetku všeho, a pak se modli.',
  'Netrefeno! Připomíná mi to rybáře, který chytil jen rýmu a jednu promáčenou botu.',
  'Nula bodů! Jako když se mravenec pokouší odtáhnout celý meloun a ještě se dívá na hodinky.',
  'Mimo! To je jak v autoškole: když nevíš, kudy jet, hlavně u toho dělej suverénní obličej.',
  'Kdepak! To je jak když se ptáš souseda na heslo k síti a on ti řekne: napiš si to sám.',
  'Vedle! Jako když si křeček myslí, že v tom kolečku už konečně doběhne až k moři.',
  'Ani bod! To je jak když spí vlk pod stromem a ovce mu tiše nosí další deku.',
  'Špatný pokus! Připomíná to meteorologa, který předpovídá včerejší déšť s devadesátiprocentní jistotou.',
  'Bohužel mimo! Jako když otevřeš prázdnou lednici po páté a pořád doufáš, že tam něco dorostlo.',
  'Netrefeno! To je jak když se kniha zavře přesně před rozuzlením a poslední stránka chybí.',
  'Nula! Jako když se stonožka zamotá do vlastních tkaniček hned ráno před odchodem.',
  'Mimo terč! To je jak fotbalista, který kopne penaltu až na vedlejší parkoviště a prosí o nový míč.',
  'Vedle! Jako když se zeptáš hodináře, kolik je hodin, a on řekne: záleží, jak moc spěcháš.',
  'Kdepak! To je jak když ti číšník přinese účet dřív než jídlo, jen aby otestoval tvůj optimismus.',
  'Špatně! Jako když si koupíš nový deštník a celý měsíc nepadne ani kapka.',
  'Ani ťuk! To je jak když komár přistane na slonovi a slon se jen mírně poškrábe.',
  'Vedle! Jako když hledáš brýle po celém bytě a celou dobu je máš posazené na nose.',
  'Nula bodů! Jako když chceš uspat medvěda ukolébavkou a on ti tleská, jak pěkně zpíváš.',
  'Mimo! To je jak když se zeptáš kuchaře, proč je v polévce moucha, a on řekne: klid, moc toho nevypije.',
  'Kdepak! To je jak když se vlak opozdí tak moc, že dorazí až na zítřejší spoj.',
  'Špatný tip! Jako když jdeš na nákup se seznamem a přineseš úplně všechno kromě toho seznamu.',
  'Netrefeno! Jako když se snažíš nafouknout děravý balónek a pořád věříš na zázrak.',
  'Vedle! Jako když hraješ schovávanou a necháš si svítit baterku v kapse.',
  'Bohužel ne! Jako když si dáš budík na šest, vstaneš v osm a pochválíš se za dobrý spánek.',
  'Mimo! Jako když se ptáš navigace na nejkratší cestu a ona tě pošle přes les a řeku.',
];

// =====================================================================
// 2) generic.roundEnd (+45: standings & scoreboard drama)
// =====================================================================
const NEW_ROUND_END = [
  'Kolo končí! Koukněte na tabulku — někdo letí nahoru jak raketa, jiný se plazí jak šnek po dešti.',
  'Zastavte čas a mrkněte na skóre! Tady to houstne víc než guláš u Jezevce v pátek večer.',
  'Další runda je v účetnictví! A věřte mi, tohle sedí mnohem líp než Zoranova daňová přiznání.',
  'Mezičasy jsou venku! Jestli vedete, neslavte předčasně — i můj první hit rychle klesl z prvního místa.',
  'Tabulka se zase promíchala jak karty v hospodě po půlnoci! Kdo teď drží trumfy?',
  'Podívejme se na průběžné skóre! Někdo má bílé sako čisté, jiný si právě polil košili kečupem.',
  'Jedna kapitola dopsána! A pořadí ukazuje, kdo dneska jí chleba a kdo jen sbírá drobky.',
  'Výsledky svítí! Ozzák už si dělá čárky na tácek, kolikrát se to dneska ještě otočí.',
  'Taková tabulka by rozbrečela i Marcelku! Podívejte se, jak se rozdíly roztahují a zase smršťují.',
  'Průběžný účet předložen! Naštěstí se tohle neplatí v hotovosti, jen vlastní hrdostí.',
  'Chvilka pravdy na tabuli! Kdo je teď v trháku a kdo ještě hledá správný směr?',
  'Kolo uzavřeno! Takhle napínavé pořadí neměl ani závod želv v mateřské školce.',
  'Skóre se přepisuje! Pamatujte, že první vyhrání z kapsy vyhání — nebo tak nějak to říká Simona.',
  'Mrkněte na čísla! Někteří se drží na špici jak klíště, jiní si dávají strategickou pauzu na dně.',
  'Průběžná hitparáda je venku! A kupodivu nejsem na prvním místě já, ale někdo z vás.',
  'Další kolo v kapse! Pořadí vypadá divoce jak Ozzákova kytara po oslavě narozenin.',
  'Zatímco si utíráte pot z čela, tabulka nemilosrdně ukazuje aktuální síly.',
  'Rychlý pohled na žebříček! Tady ještě nic není jisté, každý dobrý tip může být zemětřesení.',
  'Kolo za námi! Některé skoky v tabulce byly vyšší než Lexovy výmluvy u tabule.',
  'Zapište si průběžný stav! Tohle může být zlomový moment celého večera.',
  'Podívejte na ty rozestupy! Někdo má náskok jak vlak na trati, jiný ještě hledá jízdenku.',
  'Průběžné výsledky jsou tady! Užívejte si slávu, než přijde další zákeřná otázka.',
  'Tabulka mluví jasnou řečí! A bez zbytečných okolků — někdo teď ztrácí půdu pod nohama.',
  'Chvíle na kontrolu skóre! I malý krok vpřed je lepší než zůstat sedět na startu.',
  'A je spočítáno! Tady by si ani kalkulačka neodpočinula, jak rychle ty body lítají.',
  'Pohled na čelo tabulky! Atmosféra je hustá, že by se dala krájet příborovým nožem.',
  'Průběžná bilance je hotová! Kdo má dneska nejlepší čuch na českou náturu?',
  'Další dílek skládačky zapadl! Pořadí se začíná rýsovat jak nové album v nahrávacím studiu.',
  'Už je to na obrazovce! Žádné výmluvy, jen čistá čísla a lehký úsměv vítězů.',
  'Krátká zastávka u tabulky! Nadechněte se, napijte se a připravte se na další souboj.',
  'Body jsou rozdané! Někdo odchází s úsměvem, jiný už tiše plánuje sportovní pomstu.',
  'Průběžné pořadí drží napětí! Tohle je lepší drama než nedělní televizní inscenace.',
  'Kolo se uzavřelo s velkým rachotem! Koukněte, komu to dneska opravdu šlape.',
  'Závěr rundy! Jestli jste vzadu, nezoufejte — každý dobrý příběh potřebuje pořádný obrat.',
  'Tabulka je neúprosná jako revizor v pondělí ráno! Ukažte si, na čem jste.',
  'Koukejte na ten žebříček! Tady se bojuje o každý bodík jak o poslední rohlík v obchodě.',
  'Průběžný verdikt padl! Teď si všichni zkontrolujte své ambice a jedeme dál.',
  'Pořadí se usadilo jen na chvilku — už za pár vteřin to zase může vypadat úplně jinak.',
  'Další kolo odškrtnuto! Ozzák tvrdí, že nejdůležitější je stejně dobrá nálada a plná sklenice.',
  'Tabule ukázala svůj verdikt! Někdo je dneska hvězda, jiný spíš věrný člen publika.',
  'Mrkněte na skóre a nechte to v sobě doznít! Brzy přijde šance na sladkou odvetu.',
  'Rychlá inventura bodů! U Království hraček by takový pohyb zboží záviděli.',
  'Skóre je venku! Ať už vedete nebo doháníte, další kolo může všechno přepsat.',
  'Mezistav vypadá zajímavě! Takhle těsné to nebývá ani při losování obecní tomboly.',
  'Další runda skončila! Upravte si koruny, zavažte tkaničky a podívejte se na výsledky.',
];

// =====================================================================
// 3) Extra variety in generic (intro +10, correctTop +8, correctMid +8, correctRare +6, collision +8)
// =====================================================================
const NEW_INTRO = [
  'Ozzák se opřel o pult a čeká, jestli někdo z vás konečně řekne pořádnou pravdu!',
  'Tomi Paci si dolaďuje trvalou — vy si zatím dolaďte odpovědi, jedeme další kolo!',
  'Další otázka je tady rychleji než SMS od bývalého šéfa v pátek odpoledne!',
  'Pozor, tohle je otázka z čistého českého života! Žádné výmluvy, prsty na tlačítka!',
  'Už se to rozjíždí! Přemýšlejte tak rychle, jak Simona odmítá nezdvořilé hosty.',
  'Čerstvá dávka české moudrosti právě dorazila! Kdo ji rozluští jako první?',
  'Hlavu vzhůru, srdce na dlani a první slušný nápad přímo na tabuli!',
  'Nové zadání je připraveno — nenechte se zaskočit jak Lexa při neohlášeném testu!',
  'Světla svítí naplno! Ukažte, že dneska nemáte v hlavě jen melodii z reklamy.',
  'Další otázka přistává! Připravit, zamířit a hlavně pálit přesně na český terč!',
];

const NEW_CORRECT_TOP = [
  'Naprosto královská trefa! Takhle čistě naposledy zářily moje bílé boty na galavečeru.',
  'První místo na tabuli! Dokonce i Ozzák odložil půllitr a uznale pokýval hlavou.',
  'Trefa přímo do srdce národa! Tohle byla tutovka jak pátek po výplatě.',
  'Parádní rána! Tohle by se dostalo i na první místo v československé hitparádě.',
  'Bezchybná intuice! Zoran by za takový odhad hned podepsal novou smlouvu.',
  'Jednička jak vyšitá! Takhle přesně myslí většina republiky po dlouhém dni.',
  'Senzační zásah! Kdybych měl klobouk, hned ho vyhodím až pod strop.',
  'Čistá špička! Tomi Paci by vám za tohle bez váhání věnoval podpisovou kartu.',
];

const NEW_CORRECT_MID = [
  'Slušný úlovek! Není to sice hlavní cena v tombole, ale radost udělá pořádnou.',
  'Body jsou doma! Přesně takový spolehlivý výkon drží tým nad vodou.',
  'Pěkná trefa! Lepší vrabec v hrsti než celá tabule plná červených křížků.',
  'Dobrá práce! I poctivý průměr občas vyhrává dlouhé turnaje.',
  'Zasloužené bodíky! Tabule se ochotně otočila a my jedeme spokojeně dál.',
  'Jo, tohle se počítá! Jako když najdeš zapomenutou dvoustovku v zimní bundě.',
  'Šikovný tip! Část Čechů má úplně stejnou hlavu jako vy.',
  'Fajn zásah! Klidně si u toho můžete nenápadně poklepat na rameno.',
];

const NEW_CORRECT_RARE = [
  'To byla ale skrytá perla! Vytáhnout tohle z konce tabule chce opravdový dar.',
  'Neuvěřitelné! Tuhle odpověď by si možná nevzpomněli ani ti, co ji do průzkumu řekli.',
  'Taková rarita! Jako najít v Ozzákově lednici jogurt před datem spotřeby.',
  'Malý zázrak v přímém přenosu! I pár bodů umí pořádně potěšit.',
  'Odvaha se vyplatila! Tuhle schovanou položku by čekal málokdo.',
  'Klobouk dolů! Vykopat zlato z úplně posledního řádku se jen tak nevidí.',
];

const NEW_COLLISION = [
  'Dva mozky, jeden nápad a nulový zisk! Příště si radši šeptejte jiné odpovědi.',
  'Srážka na čáře! Tohle je větší shoda než když celá rodina řekne, že v neděli bude řízek.',
  'Duplikát! Tady si dva hráči vyměnili myšlenky a oba za to dostali jen vzduch.',
  'Stejný tip! Jako když dva kamarádi přijdou na ples ve stejné kravatě.',
  'Auč, vzájemný zásah! Oba jste měli pravdu, ale pravidla jsou tvrdá jak chleba z minulého týdne.',
  'Totální shoda! Škoda, že tohle není soutěž v synchronizovaném myšlení.',
  'Kolize! Body se navzájem snědly rychleji než Ozzák poslední utopenec.',
  'Dvě identické odpovědi! Příště zkuste být trochu originálnější, ať neskončíte s prázdnou.',
];

// =====================================================================
// 4) moderator hybrid entries (+135 total)
// =====================================================================
const NEW_MODERATOR = {
  leaderTaunt: [
    { lead: '{leader} kraluje se skóre {score}.', punchline: 'Už se na to ostatní začínají dívat jak Ozzák na nealkoholické pivo.' },
    { lead: 'Vede {leader}, aktuálně {score}.', punchline: 'Bílé sako by mu sice nesedělo tak jako mně, ale forma mu drží.' },
    { lead: 'Na prvním místě sedí {leader}: {score}.', punchline: 'Pozor, ať vám ta sláva nestoupne do hlavy jak bublinky z levnýho šampaňskýho.' },
    { lead: '{leader} má náskok a skóre {score}.', punchline: 'Tohle je tak suverénní jízda, až by jí záviděl i řidič autobusu na prázdné dálnici.' },
    { lead: 'Tabulce velí {leader}: {score}.', punchline: 'Ostatní už tajně doufají, že si lídr dá na chvíli pauzu na záchod.' },
    { lead: 'Na špici září {leader}, celkem {score}.', punchline: 'Takhle bezpečně se necítil ani Lexa, když našel učitelskou příručku.' },
    { lead: '{leader} drží první příčku: {score}.', punchline: 'Kdo mu konečně sebere tu zlatou desku přímo z rukou?' },
    { lead: 'Král kola {leader} hlásí {score}.', punchline: 'Dokonce i Simona by si možná odpustila jedovatou poznámku.' },
    { lead: '{leader} se směje z vrcholu: {score}.', punchline: 'Nezapomeňte ale, že na vrcholu nejvíc fouká a nejrychleji padá paruka.' },
    { lead: 'Stále první je {leader}: {score}.', punchline: 'Už to vypadá jak soukromý koncert na jednu velkou oslavu.' },
    { lead: 'Velký lídr {leader} má {score}.', punchline: 'Jestli to takhle půjde dál, budeme muset změnit pravidla pro dobrou atmosféru.' },
    { lead: '{leader} vládne tabulce: {score}.', punchline: 'Konečně někdo, kdo má v hlavě pořádek a ne jen seznam věcí k nákupu.' },
    { lead: 'Na čele trůní {leader}: {score}.', punchline: 'Takhle pevně naposledy držel Zoran klíč od firemního sejfu.' },
    { lead: '{leader} si hlídá trůn: {score}.', punchline: 'Dávejte si pozor na záda, v téhle místnosti se nejspíš už peče spiknutí.' },
    { lead: 'Čelo patří {leader}, skóre {score}.', punchline: 'Skvělý výkon, ale my ostatní tu ještě nejsme úplně jen do počtu.' },
    { lead: '{leader} sbírá body jak houby: {score}.', punchline: 'Tady se někdo ráno místo kávy očividně napil čistého štěstí.' },
    { lead: 'Neohrožený {leader} drží {score}.', punchline: 'To je větší klid na špici než v hospodě deset minut po otevření.' },
    { lead: '{leader} ukazuje všem záda: {score}.', punchline: 'Možná by měl ostatním půjčit svůj tahák, ať je to trochu napínavější.' },
    { lead: 'Pořád na špici: {leader} s {score}.', punchline: 'Pýcha se ale nevyplácí, zeptejte se mého producenta po druhé desce.' },
    { lead: 'Jasná jednička {leader}: {score}.', punchline: 'Takhle vypadá sebevědomí, i bez hlasových cvičení před zrcadlem.' },
  ],
  lastPlaceRoast: [
    { lead: 'Na konci je {player}: {score}, ztráta {gap}.', punchline: 'Neztrácejte naději, i šnek někdy dojde na konec zahrady — sice v příštím roce, ale dojde.' },
    { lead: '{player} má {score}, chybí {gap}.', punchline: 'Tady dole je aspoň teplo a nikdo po vás nechce podepisovat autogramy.' },
    { lead: 'Vzadu se krčí {player}: {score}, manko {gap}.', punchline: 'Když se na tu tabulku podíváte vzhůru nohama, jste naprostý šampion!' },
    { lead: 'Poslední příčka: {player}, {score}, ztráta {gap}.', punchline: 'Takhle osamělý jsem si naposledy připadal při zvukovce v prázdné sokolovně.' },
    { lead: '{player} uzavírá pole: {score}, chybí {gap}.', punchline: 'Pozitivní zpráva je, že už prakticky nemáte kam spadnout níž.' },
    { lead: 'U paty tabulky {player}: {score}, díra {gap}.', punchline: 'Možná je čas vyměnit taktiku z náhodného tipování na lehké přemýšlení.' },
    { lead: '{player} drží zadní voj: {score}, ztráta {gap}.', punchline: 'Ozzák by vám na útěchu nabídl teplou limonádu a tichý soucit.' },
    { lead: 'Červená lucerna pro {player}: {score}, manko {gap}.', punchline: 'Aspoň poctivě svítíte všem ostatním na cestu dopředu.' },
    { lead: '{player} má skóre {score}, zaostává o {gap}.', punchline: 'Takhle skromně začínala i moje hudební kariéra — pak teda taky skromně skončila.' },
    { lead: 'Chvost drží {player}: {score}, chybí {gap}.', punchline: 'Třeba jste jen tajný stratég, který si všechny dobré nápady šetří na úplně poslední minutu.' },
    { lead: '{player} na dně: {score}, ztráta {gap}.', punchline: 'Důležité není vyhrát, důležité je umět u toho udělat důstojný obličej.' },
    { lead: 'Poslední místo: {player}, {score}, schází {gap}.', punchline: 'I Iva by vám teď radši půjčila tahák z biologie než se na tohle dívala.' },
    { lead: '{player} má {score}, ztráta {gap}.', punchline: 'Z tohohle místa se dobře startuje velký zázrak — tak už na něj přestaňte čekat.' },
    { lead: 'Až vzadu je {player}: {score}, manko {gap}.', punchline: 'Nevadí, příště můžete říct, že jste jen testovali, jestli funguje tlačítko odeslat.' },
    { lead: '{player} se trápí: {score}, chybí {gap}.', punchline: 'Marcelka by vám na to poslala motivační citát a jeden suchý rohlík.' },
    { lead: 'Zadní řada: {player}, {score}, ztráta {gap}.', punchline: 'Tady se hraje o body, ne o rekord v nejtišším výsledku večera.' },
    { lead: '{player} zatím jen {score}, díra {gap}.', punchline: 'Jestli to teď otočíte, natočím o vás dojemný film s bílým sakem.' },
    { lead: 'Poslední je {player}: {score}, zaostává o {gap}.', punchline: 'Ještě štěstí, že z tabulky nikoho nevyhazujeme rovnou k popelnicím.' },
    { lead: '{player} drží konec: {score}, schází {gap}.', punchline: 'Zkuste se víc soustředit — teď už nemáte vůbec co ztratit.' },
    { lead: 'Smolný konec má {player}: {score}, ztráta {gap}.', punchline: 'Někdy se holt nedaří, ale humor vás naštěstí ještě neopustil.' },
  ],
  bigLead: [
    { lead: '{leader} utekl! {runnerUp} ztrácí {gap}!', punchline: 'To už není sportovní klání, to je soukromá spanilá jízda na červeném koberci.' },
    { lead: '{leader} vede před {runnerUp} o {gap}.', punchline: 'Takovou propast by nevyplnila ani celá knihovna Lexových špatných nápadů.' },
    { lead: 'Náskok {gap}! {leader} válcuje {runnerUp}.', punchline: 'Už můžete pomalu chystat děkovnou řeč a kapesníček na slzy dojetí.' },
    { lead: '{leader} má na {runnerUp} k dobru {gap}!', punchline: 'To je větší rozdíl než mezi metalovým koncertem a čajovým dýchánkem.' },
    { lead: 'Obří mezera {gap} mezi {leader} a {runnerUp}.', punchline: 'Tady bude potřeba nejen dobrý odhad, ale i menší zásah z nebes.' },
    { lead: '{leader} drtí {runnerUp} rozdílem {gap}!', punchline: 'Zoran by tohle účetnictví hned použil jako ukázku na firemním školení.' },
    { lead: 'Propast {gap}! {leader} utíká {runnerUp}.', punchline: 'Ostatní už si začínají měřit tempo na chůzi a vyhlížet občerstvení.' },
    { lead: '{leader} vede o parník: {gap} před {runnerUp}.', punchline: 'Dokonce i Ozzák by se nad takovým rozdílem zadíval z okna a zamlčel komentář.' },
    { lead: 'Jasná dominance: {leader} o {gap} před {runnerUp}.', punchline: 'Chudák pronásledovatel bude potřebovat aspoň dvoje kolečkové brusle.' },
    { lead: 'Rozdíl {gap}! {leader} nechává {runnerUp} vzadu.', punchline: 'Takhle daleko utekl naposledy můj klid, když mi zazvonil budík v šest ráno.' },
    { lead: '{leader} má {gap} náskok nad {runnerUp}.', punchline: 'Už je čas, aby se zbytek sálu domluvil na nějaké pořádné taktické ofenzívě.' },
    { lead: '{leader} utekl o {gap} od {runnerUp}.', punchline: 'Takhle drtivý náskok se vidí jen v televizních reklamách na prací prášek.' },
    { lead: 'Mezi {leader} a {runnerUp} zeje {gap}!', punchline: 'Ještě štěstí, že ve sportu i ve hře občas padají ty největší zázraky.' },
    { lead: '{leader} nadělil {runnerUp} ztrátu {gap}.', punchline: 'To je tak chladnokrevné, že by vám i lednička záviděla výkon.' },
    { lead: 'Obrovský trhák {gap}: {leader} vede nad {runnerUp}!', punchline: 'Snad nám lídr ještě dovolí, abychom tuhle hru důstojně dohráli.' },
  ],
  narrowGap: [
    { lead: '{leader} a {runnerUp} dělí jen {gap}!', punchline: 'Takhle těsně to nebylo ani v přeplněné tramvaji během páteční špičky.' },
    { lead: 'Rozdíl pouhých {gap}: {leader} před {runnerUp}!', punchline: 'Stačí jeden slabší moment a celá pyramida se okamžitě sesype.' },
    { lead: '{leader} má nad {runnerUp} jen {gap}!', punchline: 'To je tak malý náskok, že by ho sfoukl i lehký průvan z otevřeného okna.' },
    { lead: 'Drama! {leader} a {runnerUp} — rozdíl {gap}.', punchline: 'Tady teď nikdo nedýchá, napětí praská ve švech jak kalhoty po vánocích.' },
    { lead: 'Pouhých {gap} mezi {leader} a {runnerUp}!', punchline: 'Jeden šťastný tip a koruna letí přes celý stůl novému majiteli.' },
    { lead: '{leader} se bojí {runnerUp}, náskok jen {gap}!', punchline: 'V uších už určitě slyší kroky pronásledovatele hned za dveřmi.' },
    { lead: 'Na ostří nože: {leader} vede o {gap} nad {runnerUp}.', punchline: 'Takhle napínavý finiš jsem nezažil ani při čekání na poslední autobus.' },
    { lead: 'Mikroskopický náskok {gap}: {leader} před {runnerUp}.', punchline: 'Ani Zoranova účetní kalkulačka by nevěděla, komu teď víc fandit.' },
    { lead: '{leader} vede před {runnerUp} o pouhých {gap}!', punchline: 'Už se tady schyluje ke sportovnímu dramatu nejvyšší kategorie.' },
    { lead: 'Těsný boj! {leader} a {runnerUp} dělí {gap}.', punchline: 'To je těsnější než když si zkouším své džíny z osmdesátých let.' },
    { lead: 'Jen {gap} dělí {leader} od {runnerUp}!', punchline: 'Jediné mrknutí oka a první místo změní majitele bez varování.' },
    { lead: '{leader} ještě dýchá: {gap} před {runnerUp}.', punchline: 'Zase to vypadá, že dneska nikdo nevyhraje v poklidu a bez nervů.' },
    { lead: 'Horký souboj! {leader} vede o {gap} nad {runnerUp}.', punchline: 'Tohle je přesně ten důvod, proč tu všichni pořád sedíme na kraji židle.' },
    { lead: 'Rozdíl jako vlas: {gap} mezi {leader} a {runnerUp}.', punchline: 'Teď už rozhodne jen čistý klid a správný čuch na českou duši.' },
    { lead: '{leader} versus {runnerUp}, rozdíl {gap}!', punchline: 'Kdo se dřív roztřese, ten bude příští kolo vysvětlovat, co se stalo.' },
  ],
  tieDrama: [
    { lead: 'Remíza! {players} mají shodně {score}.', punchline: 'To je tak dokonalá rovnováha, že by z toho měli radost i ve švýcarské bance.' },
    { lead: 'Naprostá plichta: {players} na {score}!', punchline: 'Tady bude rozhodovat každý drobný bodík jak zlato v klenotnictví.' },
    { lead: 'Stejné skóre {score} pro {players}!', punchline: 'Vy se snad doma tajně domlouváte, jak mi udělat infarkt ze statistik.' },
    { lead: 'Špičková remíza! {players} drží {score}.', punchline: 'Zlatou desku ale nelámeme vejpůl, takže někdo to musí rozlousknout.' },
    { lead: 'Nerozhodně! {players} stojí bok po boku na {score}.', punchline: 'Tohle připomíná souboj dvou kohoutů, kteří zapomněli, proč se vlastně perou.' },
    { lead: 'Dokonalý pat! {players} mají oba {score}.', punchline: 'Příští otázka bude čistý duel bez milosti a bez zbytečných zdvořilostí.' },
    { lead: 'Hlava na hlavu! {players} sdílí {score}.', punchline: 'Už se ani nedivím, že Ozzák radši ani nepočítá, kdo platí další rundu.' },
    { lead: 'Vyrovnaný stav {score}: {players}!', punchline: 'Tady by se i počítač na chvilku zamyslel, koho napsat na první řádek.' },
    { lead: 'Remíza na scéně! {players} mají {score}.', punchline: 'Někdy je spravedlnost krásná, ale my tady chceme vidět pořádný souboj.' },
    { lead: 'Dvě stejná čísla {score} u {players}!', punchline: 'Takhle synchronizovaně by nezazpívala ani moje doprovodná kapela.' },
    { lead: 'Stále nerozhodně: {players} drží {score}.', punchline: 'Zhluboka se nadechněte, teď jde doslova o čest i o rodinný respekt.' },
    { lead: 'Tabulka hlásí shodu! {players} jsou na {score}.', punchline: 'Nikdo nechce ustoupit ani o milimetr, a to se mi jako moderátorovi líbí.' },
    { lead: 'Rovný účet! {players} nasbírali shodně {score}.', punchline: 'Doufám, že jste připraveni na pěkně ostrý souboj nervů.' },
    { lead: 'Identické skóre {score}: {players}!', punchline: 'Tohle nerozhodne ani losování u piva, musí to rozseknout další otázka.' },
    { lead: 'Plná shoda: {players} mají {score}!', punchline: 'Je čas ukázat, kdo má pevnější ruku a rychlejší hlavu.' },
  ],
  lateGameHype: [
    { lead: 'Pozor, zbývá posledních {remaining}!', punchline: 'Teď už se nic neschovává do šuplíku, všechno musí rovnou na stůl.' },
    { lead: 'Už jen {remaining} do konce!', punchline: 'Přitáhněte pásy, zhluboka se nadechněte a dejte do toho poslední kapku odvahy.' },
    { lead: 'Cílová rovinka! Zbývá {remaining}.', punchline: 'Tady se právě láme chleba i sny o slavném vítězství večera.' },
    { lead: 'Zbývá pouze {remaining}!', punchline: 'Žádné šetření sil na zítra, zítra se stejně hraje od nuly.' },
    { lead: 'Poslední úsek: {remaining}!', punchline: 'I Ozzák zpozorněl a přestal cinkat zátkami od lahváčů.' },
    { lead: 'Konec se blíží, ještě {remaining}!', punchline: 'Tady se rodí legendy — nebo se aspoň dobře baví poražení.' },
    { lead: 'Finální sprint: zbývá {remaining}!', punchline: 'Ukažte všem, že nejlepší kousky jste si schovávali až na samý závěr.' },
    { lead: 'Už jen krůček, zbývá {remaining}!', punchline: 'Jestli máte nějaký tajný trik v rukávu, teď je přesně jeho chvíle.' },
    { lead: 'Do finiše chybí posledních {remaining}!', punchline: 'Celá místnost teď čeká, kdo zvedne vítěznou trofej nad hlavu.' },
    { lead: 'Počítáme na prstech: zbývá {remaining}!', punchline: 'Hlavně nepodlehnout trémě jak já před svou první televizní kamerou.' },
  ],
  comebackJump: [
    { lead: '{player} vystřelil o {points}!', punchline: 'Takový vzestup z hlubin nezažil ani můj hit po zařazení do noční hitparády.' },
    { lead: 'Velký obrat! {player} bere {points}.', punchline: 'Tady někdo vypil kouzelný lektvar a začal číst Čechům myšlenky.' },
    { lead: 'Parádní skok: {player} získal {points}!', punchline: 'Ostatní právě nervózně kontrolují, jestli nezačal platit jiný kurz.' },
    { lead: '{player} se vrátil ve velkém stylu: {points}!', punchline: 'Přesně tomuhle se říká pořádný comeback — i Tomi Paci závidí.' },
    { lead: 'Krásná otočka! {player} připisuje {points}.', punchline: 'Někdy se vážně vyplatí nevzdávat se a počkat na svou silnou otázku.' },
    { lead: 'Zázrak v kole! {player} urval {points}!', punchline: 'Soupeři teď hledí do prázdna jak zmatená kočka na novou skříň.' },
    { lead: '{player} zabral a skočil o {points}!', punchline: 'S takovou energií byste klidně rozsvítili celé okresní město.' },
    { lead: 'Nečekaný nápor! {player} bere {points}.', punchline: 'A já si myslel, že dneska už mě nic nepřekvapí.' },
    { lead: 'Skok kola! {player} připsal {points}!', punchline: 'Jestli takhle pojede dál, brzy tu bude rozdávat rozhovory.' },
    { lead: '{player} se probudil s {points}!', punchline: 'Důkaz, že stačí chvilka soustředění a celá tabulka je vzhůru nohama.' },
  ],
  coldStreakRoast: [
    { lead: '{player} už minul {misses}krát v řadě!', punchline: 'Takhle často se nedařilo ani Lexovi při pokusech o rozumný nápad.' },
    { lead: 'Au, {player} drží sérii {misses} omylů!', punchline: 'Možná by to chtělo na chvilku vyměnit židli nebo si jen srovnat karmu.' },
    { lead: '{player}, počet minutí: {misses}!', punchline: 'Tady už se dá mluvit o poctivém sběratelství nul bez jediného kazu.' },
    { lead: 'Smutná série {misses} pro {player}.', punchline: 'I rozbité hodiny mají pravdu dvakrát denně, tak už by to mohlo přijít!' },
    { lead: '{player} nasbíral už {misses} křížků!', punchline: 'Ještě pár a můžete si z nich otevřít malou papírenskou prodejnu.' },
    { lead: 'Pořád nic, {player}: už {misses} omylů!', punchline: 'Snad vás tahle smůla brzo opustí jak zima v dubnu.' },
    { lead: '{player} má {misses} vedle za sebou.', punchline: 'Ozzák by vám na to nabídl jen hluboký soucit a druhou sklenici.' },
    { lead: 'Chudák {player}, série {misses} bez bodu.', punchline: 'Ale vytrvalost se cení — jednou se ta tabule prostě bude muset zlomit.' },
    { lead: '{player} je na {misses} nezdarech.', punchline: 'To už je delší sucho než v hospodě při výpadku chlazení.' },
    { lead: '{player} hlásí {misses}krát mimo!', punchline: 'Pozitivní je, že příští správná odpověď bude chutnat dvojnásob sladce.' },
    { lead: 'Těžké časy pro {player}: {misses} vedle!', punchline: 'Už se na to i moje paruka dívá s tichým pochopením.' },
    { lead: '{player} prodloužil smůlu na {misses}.', punchline: 'Možná píšete odpovědi na úplně jinou soutěž, ale my vám pořád fandíme.' },
    { lead: 'Už {misses} omylů si zapsal {player}!', punchline: 'Takhle tvrdě se s osudem pral naposledy můj manažer před uzávěrkou.' },
    { lead: '{player} stále čeká, {misses} pokusů vedle.', punchline: 'Klid, i hvězdy občas potřebují chvilku, než zase začnou svítit.' },
    { lead: 'Černá série {misses} u {player}!', punchline: 'Tak a teď to pojďme konečně zlomit jednou poctivou trefou!' },
  ],
  zeroRound: [
    { lead: 'Kompletní nula pro celý stůl!', punchline: 'To je větší ticho než po konci mé nejpomalejší balady v kulturáku.' },
    { lead: 'Ani jediný bodík v celém kole!', punchline: 'Gratuluji všem k naprosto spravedlivému a vyrovnanému neúspěchu.' },
    { lead: 'Totální zatmění! Všichni mají nulu.', punchline: 'Snad vás na chvilku neunesli mimozemšťani a nevrátili vás bez selského rozumu.' },
    { lead: 'Všichni vedle jak jedna velká rodina!', punchline: 'Tohle je tak solidární výkon, že by z něj měla radost i paní učitelka.' },
    { lead: 'Nulová smršť pro každého!', punchline: 'Kdyby se platilo za netrefy, už si kupuju nový mikrofon ze zlata.' },
    { lead: 'Tabule ani nepípla, nula pro všechny!', punchline: 'Možná si tahle otázka vzala na dnešek tajné volno.' },
    { lead: 'Čistý štít bez jediného zásahu!', punchline: 'Zoran by tohle zázračné kolo hned smazal z účetní knihy.' },
    { lead: 'Nikdo se netrefil ani o milimetr!', punchline: 'To chce určitý talent — shodnout se všichni na tom, že nic nevíme.' },
    { lead: 'Absolutní nula v celém sále!', punchline: 'Ozzák říká, že přesně v tuhle chvíli nastává čas na klidné zamyšlení.' },
    { lead: 'Bez bodu pro celou partu!', punchline: 'Aspoň nikdo nemůže závidět sousedovi, jak skvěle zabodoval.' },
    { lead: 'Prázdné kolo od začátku do konce!', punchline: 'Takhle hluboké ticho naposledy nastalo, když u Jezevce došly sudy.' },
    { lead: 'Nula svítí úplně všem!', punchline: 'Pěkně jste se srovnali do jedné řady, jen bohužel až na úplném začátku.' },
    { lead: 'Ani ťuk od kohokoliv!', punchline: 'Naštěstí tu máme další otázku, kde už to určitě bude lepší podívaná.' },
    { lead: 'Všichni ostrouhali mrkvičku!', punchline: 'Taková nevídaná shoda v omylech si skoro zaslouží společnou fotku.' },
    { lead: 'Kolo bez jediného vítěze!', punchline: 'Stovka Čechů teď sedí doma a pobaveně kroutí hlavou nad námi všemi.' },
  ],
};

// =====================================================================
// 5) modular 2-part openers & closers (+194 pieces)
// =====================================================================
const NEW_MODULAR = {
  openers: {
    miss: [
      'Ale ne, tohle je úplně mimo.',
      'No pane jo, vedle jak ta jedle!',
      'Tady se nám ozvalo kruté ticho.',
      'Čistá nula přímo do statistiky!',
      'Tak tudy rozhodně neprojedeme.',
      'Auvajs, to muselo zabolet i z dálky.',
      'Kdepak, tady tabule jen zakroutila hlavou.',
      'Tohle nevyšlo ani s přivřenýma očima.',
      'Prázdná síť a smutný povzdech.',
      'Tenhle pokus spadl rovnou pod stůl.',
      'Bohužel, tohle si Češi nevybrali.',
      'Není to tam, ani o kousek.',
      'Smutná zpráva: za tohle nic nedáváme.',
      'Ozzák se jen tiše zasmál pod fousy.',
      'Takhle mimo nebyl ani můj poslední singl.',
      'Špatná zastávka, přestupovat!',
      'Tady bodíky opravdu nečekejte.',
      'Krutá realita: nula bez milosti.',
      'Zkusili jste to hezky, ale vedle.',
      'Tenhle tip utekl hodně daleko od terče.',
      'Sál ztichl a světýlko zůstalo zhasnuté.',
      'Bohužel, netrefili jsme se ani do kraje.',
      'Tak tohle neprošlo ani přes vrátnici.',
      'Nic z toho není, přátelé.',
      'Tohle je tak špatné, že to až baví.',
    ],
    standings: [
      'Mrkněme se teď na tabulku!',
      'Podívejme se na aktuální pořadí.',
      'Chvilka pravdy na obrazovce!',
      'Koukněte na ty průběžné počty.',
      'Zastavme se na moment u výsledků.',
      'Pojďme zkontrolovat, kdo je na koni.',
      'Takhle nám to zatím vychází.',
      'Krátký pohled do našeho žebříčku.',
      'Čísla mluví naprosto jasnou řečí.',
      'Průběžná bilance je právě před vámi.',
      'Nechme na chvilku promluvit skóre.',
      'A máme tady průběžný stav!',
      'Podívejme, jak se nám to vybarvilo.',
      'Uvidíme, kdo teď vládne celému stolu.',
      'Zkontrolujeme si rychle účty.',
      'Tabule ukázala svůj aktuální obrázek.',
      'Tady máme malou inventuru bodů.',
      'Rychlé ohlédnutí za uplynulým kolem.',
      'Zatím to vypadá opravdu zajímavě.',
      'Takhle stojí síly právě v tuhle chvíli.',
    ],
    intro: [
      'Pozor, je čas na další výzvu!',
      'Všichni oči na tabuli, začínáme.',
      'Už se blíží čerstvá dávka tipování.',
      'Odložte na chvilku hrnky, jdeme hrát.',
      'Máme tu novou šanci na krásné body.',
      'Další otázka už klepe na dveře.',
      'Pojďme se podívat, co myslí národ.',
      'Rozjíždíme další soutěžní kapitolu!',
      'Soustředění na maximum, prosím.',
      'Tady je vaše další velká příležitost.',
      'Hrajeme dál, ať to má pořádné tempo!',
      'Tak co vyčarujete z tohohle zadání?',
      'Připravte si mozky i špetku odvahy.',
      'Teď se ukáže, kdo má nejlepší čuch.',
      'Nové kolo startuje přesně teď!',
    ],
    hit: [
      'Nádherná práce, to se povedlo!',
      'Správně, tabule se nadšeně rozsvítila!',
      'Ano, přesně takhle se to hraje!',
      'Moc pěkný odhad, klobouk dolů!',
      'Zasloužené body letí k vám!',
      'Tady někdo přesně trefil hřebíček!',
      'Skvělá odpověď, celý stůl tleská!',
      'Výborně, tohle sedlo jak ulité!',
      'Bravo, bodová pokladnice roste!',
      'Paráda, přesně v duchu české nátury!',
      'Máte to v kapse, skvělý postřeh!',
      'Krásně zahrané, tak to má vypadat!',
    ],
    steal: [
      'Tři chyby jsou na světě, pozor!',
      'Nastává hodina pravdy pro soupeře!',
      'Teď můžete ukrást všechno jediným slovem.',
      'Velká loupež právě dostala zelenou!',
      'Tlak stoupá až pod samotný strop.',
      'Všechny oči se teď upírají na vás.',
      'Tak tohle je skutečný nervový trhák!',
      'Jeden dobrý nápad změní celé kolo.',
      'Obránci právě zadrželi dech napětím.',
      'Máte před sebou obrovskou šanci!',
    ],
    collision: [
      'Pozor, máme tu přesnou shodu!',
      'Srážka dvou úplně stejných myšlenek!',
      'Ouha, tady se někdo trefil do stejného!',
      'Dvě stejné odpovědi proti sobě!',
      'Bum, máme tu nešťastný duplikát!',
      'Telepatie se nám tu vymkla z rukou.',
      'Totožný tip u dvou hráčů najednou!',
      'Au, srazili jste se přesně na čáře!',
      'Tady se nám odpovědi vzájemně vynulovaly.',
      'Duplicita jak z kopírky!',
    ],
  },
  closers: {
    miss: [
      'Přesně takhle marně Ozzák hledal svou ztracenou botu po oslavě.',
      'I Iva by jen obrátila oči v sloup a šla radši psát úkol.',
      'V Bruntále by vám za tohle nevydali ani turistickou známku.',
      'Skoro jako kdyby si Lexa snažil vzpomenout, jak se píše vlastní jméno.',
      'To je jak poslat šneka pro čerstvé rohlíky a divit se, že jsou tvrdé.',
      'Zoran by tohle okamžitě zaúčtoval jako nechtěný experiment.',
      'Možná by pomohl hrnek silné kávy a chvilka tichého přemýšlení.',
      'Naštěstí tu ještě nekončíme a příští pokus může být úplně jiný.',
      'Tady by se i tučňák podivil, jak moc jsme mimo trasu.',
      'I můj manažer, když mi zrušil koncert, měl lepší náladu než tohle.',
      'Ještě že za vtipné omyly nerozdáváme záporné body.',
      'Tenhle tip si s úsměvem zařadíme mezi velké legendy večera.',
      'Tak trochu jako hledat brýle, které máte celou dobu na hlavě.',
      'Nevadí, aspoň ostatní teď ví, co určitě nemají psát.',
      'Takhle překvapeně se naposledy tvářil můj králíček u zrcadla.',
      'Občas se holt netrefí ani největší profesionál z osmdesátek.',
      'Ozzák by k tomu tiše dodal, že je čas na krátkou pauzu.',
      'Jako když budík zazvoní v sobotu a vy se rozhodnete dělat, že neexistuje.',
      'Po tomhle výkonu by si i Marcelka vzala na chvíli oddych.',
      'Čistá improvizace — jen bez toho štěstí na konci.',
      'Možná jsme dneska jen trochu předběhli dobu, o pár století.',
      'Takhle vtipné ticho bývá jen předtím, než někdo rozbije vázu.',
      'Příště zkuste myslet o trošku víc při zemi, určitě to vyjde.',
      'Zbytek republiky měl v hlavě očividně úplně jiný příběh.',
      'Hlavu vzhůru, tohle není konec světa ani konec show.',
      'Připomíná mi to mého souseda, když tvrdí, že má skvělý hudební sluch.',
      'Zapsáno do paměti, ale bohužel ne do bodového skóre.',
      'Ještě štěstí, že se dneska hraje hlavně pro radost ze hry.',
      'Simona by nad tím mávla rukou a pokračovala dál v práci.',
      'Nevadí, i ten nejlepší kanonýr občas přestřelí prázdnou bránu.',
    ],
    standings: [
      'Někdo si užívá výhled ze špice, jiný teprve leze z podpalubí.',
      'Všechno se ještě může obrátit dřív, než stihnu zazpívat refrén.',
      'Tabulka je neúprosná jak váha po vánočních svátcích.',
      'Takhle dramatické zvraty naposledy zažil náš dům při výpadku proudu.',
      'Kdo je dneska v čele, ať radši nezpychne víc než nutné.',
      'Ať už máte bodů kolik chcete, pořád tu zbývá prostor na velký obrat.',
      'Dokonce i Zoran by uznal, že tohle vypadá docela napínavě.',
      'Náskok se zdá bezpečný, ale jediná zrádná otázka dělá divy.',
      'Takhle vyrovnanou partu už jsem na svém pódiu dlouho neviděl.',
      'Usmívejte se, přátelé — horší než poslední místo je jen sedět doma.',
      'Ozzák se sází, že se to celé ještě minimálně jednou otočí.',
      'Už teď je jasné, že se nikdo nehodlá vzdát bez pořádného boje.',
      'Když se dívám na ty skoky, připomíná mi to horskou dráhu na pouti.',
      'Držte si nervy na uzdě, nejostřejší kola jsou teprve před námi.',
      'Pamatujte si: na konci se vždycky směje ten, kdo vydrží do finiše.',
      'Průběžný lídr teď možná cítí lehký vánek slávy ve vlasech.',
      'Skromná ztráta se dá smazat rychleji než včerejší nepořádek.',
      'Někdo tu dneska sbírá body tak hladce, jako by měl křišťálovou kouli.',
      'Je vidět, že každý má svou vlastní cestu ke slávě i k omylům.',
      'Dejte si kratičký oddych, než se zase pustíme do ostrého tipování.',
      'V tomhle žebříčku se nedá ani na vteřinu usnout na vavřínech.',
      'I zadní pozice má své kouzlo — aspoň od ní nikdo nic moc nečeká.',
      'Taková čísla by si i Marcelka ráda zarámovala nad pracovní stůl.',
      'Někdy stačí jeden dobrý nápad a z outsidera je rázem hvězda večera.',
      'Už teď se těším, jak to všechno zamíchá další otázka.',
    ],
    intro: [
      'A hlavně nezapomeňte, že jednoduché nápady bývají ty nejlepší.',
      'Tomi Paci se už nemůže dočkat, co z vás tentokrát vypadne.',
      'Dokonce i Saša by teď na chvilku přestala jíst a zpozorněla.',
      'Zatím si nikdo nestěžoval, že by bylo moc snadné vyhrát.',
      'První poctivý blesk v hlavě většinou trefuje přesně do černého.',
      'Tady se ukáže, jak dobře znáte vlastní rodinu i sousedy.',
      'Ukažte všem, že dneska nemáte místo mozku jen gramofonovou desku.',
      'Hrajte srdcem, trochu rozumem a hlavně bez zbytečného stresu.',
      'Ozzák už má připravené své tiché hodnocení každého vašeho pokusu.',
      'Nezdržujte se složitostmi, stovka Čechů taky málokdy filozofuje.',
      'I můj kadeřník by potvrdil, že tohle chce pevnou ruku.',
      'Kdo bude mít dneska nejostřejší postřeh ze všech?',
      'Připravit se na velký zážitek, protože tahle otázka má grády.',
      'Teď už záleží jen na vaší fantazii a trošce zdravého štěstí.',
      'Nebojte se riskovat, odvážným se body připisují nejčastěji.',
    ],
    hit: [
      'Přesně takhle má vypadat poctivá trefa bez zbytečných oklik.',
      'I moje zlatá deska na poličce právě spokojeně zazářila.',
      'Není nad ten krásný pocit, když se vám na tabuli rozsvítí pravda.',
      'Soupeři teď na chvilku přestali mluvit a jen tiše přemýšlí.',
      'Tohle mělo přesnost hodinek a šmrnc sobotní estrády.',
      'Takhle se posiluje nejen skóre, ale i dobrá nálada u stolu.',
      'Tomi Paci vám za takový zásah posílá velký virtuální potlesk.',
      'Těžko k tomu něco dodávat — prostě čistá a elegantní práce.',
      'Přesně kvůli takovým trefám stojí za to tuhle hru milovat.',
      'Zasloužíte si pochvalu před celým nastoupeným obývákem.',
      'Tady se jasně ukázalo, kdo má dneska skvělou mušku.',
      'Skoro jako byste si ráno přečetli výsledky v tajné poště.',
    ],
    steal: [
      'Pamatujte si, že stačí opravdu jen jedna jediná dobrá volba.',
      'Buď se tady bude křičet radostí, nebo si někdo pěkně oddychne.',
      'Takhle blízko k obřímu úlovku už jste dneska nebyli.',
      'Ostatní se teď dívají tak soustředěně, jak by měli zkoušku z matematiky.',
      'Jestli tohle klapne, bude se o tom vyprávět ještě příští týden.',
      'Dejte hlavy dohromady a nechte zazářit nejlepší týmový nápad.',
      'Taková příležitost se v průběhu hry opravdu neopakuje často.',
      'Ukažte, že pod tlakem umíte přemýšlet ještě líp než v klidu.',
      'Jeden správný zásah a celá tabule zažije menší zemětřesení.',
      'Nechť vyhraje ten klidnější a chytřejší odhad večera!',
    ],
    collision: [
      'Pravidla jsou nemilosrdná a oba si tak dělíte jen krásnou nulu.',
      'Škoda, protože myšlenka to byla výborná — jen příliš populární.',
      'Takhle se stává, když dva lidé uvažují úplně na stejné vlně.',
      'Naštěstí jsou oba aspoň důkazem, že vaše hlavy fungují správně.',
      'Příště zkuste myslet o kousek jinak než soused po pravé ruce.',
      'Vzájemné vyrušení bodů vždycky trochu zamrzí, ale aspoň je legrace.',
      'Dokonce i Ozzák se musí pousmát nad takovou nešťastnou náhodou.',
      'Kdyby se za shodu dávaly body, jste oba rovnou na prvním místě.',
      'Od teď už radši své nápady schovávejte pod peřinu.',
      'Jedna věc je jistá: ani jeden z vás dneska nehraje úplně sám.',
    ],
  },
};

// Apply additions
const stats = { generic: {}, moderator: {}, modularOpeners: {}, modularClosers: {} };
const seenGen = new Set();
for (const lines of Object.values(pack.generic || {})) {
  if (Array.isArray(lines)) for (const l of lines) seenGen.add(norm(l));
}

stats.generic.missGeneric = addUniqueStrings(pack.generic.missGeneric, NEW_MISS_GENERIC, seenGen);
stats.generic.roundEnd = addUniqueStrings(pack.generic.roundEnd, NEW_ROUND_END, seenGen);
stats.generic.intro = addUniqueStrings(pack.generic.intro, NEW_INTRO, seenGen);
stats.generic.correctTop = addUniqueStrings(pack.generic.correctTop, NEW_CORRECT_TOP, seenGen);
stats.generic.correctMid = addUniqueStrings(pack.generic.correctMid, NEW_CORRECT_MID, seenGen);
stats.generic.correctRare = addUniqueStrings(pack.generic.correctRare, NEW_CORRECT_RARE, seenGen);
stats.generic.collision = addUniqueStrings(pack.generic.collision, NEW_COLLISION, seenGen);

const seenModPunch = new Set();
for (const entries of Object.values(pack.moderator || {})) {
  if (Array.isArray(entries)) {
    for (const e of entries) if (e && e.punchline) seenModPunch.add(norm(e.punchline));
  }
}
for (const [cat, additions] of Object.entries(NEW_MODERATOR)) {
  if (!Array.isArray(pack.moderator[cat])) pack.moderator[cat] = [];
  stats.moderator[cat] = addUniqueModerator(pack.moderator[cat], additions, seenModPunch);
}

if (!pack.modular) pack.modular = { openers: {}, closers: {} };
if (!pack.modular.openers) pack.modular.openers = {};
if (!pack.modular.closers) pack.modular.closers = {};

const seenModOp = new Set();
for (const arr of Object.values(pack.modular.openers)) {
  if (Array.isArray(arr)) for (const l of arr) seenModOp.add(norm(l));
}
for (const [cat, additions] of Object.entries(NEW_MODULAR.openers)) {
  if (!Array.isArray(pack.modular.openers[cat])) pack.modular.openers[cat] = [];
  stats.modularOpeners[cat] = addUniqueStrings(pack.modular.openers[cat], additions, seenModOp);
}

const seenModCl = new Set();
for (const arr of Object.values(pack.modular.closers)) {
  if (Array.isArray(arr)) for (const l of arr) seenModCl.add(norm(l));
}
for (const [cat, additions] of Object.entries(NEW_MODULAR.closers)) {
  if (!Array.isArray(pack.modular.closers[cat])) pack.modular.closers[cat] = [];
  stats.modularClosers[cat] = addUniqueStrings(pack.modular.closers[cat], additions, seenModCl);
}

// Recompute meta.stats
const genericLines = Object.values(pack.generic).reduce((sum, a) => sum + (Array.isArray(a) ? a.length : 0), 0);
const moderatorLines = Object.values(pack.moderator).reduce((sum, a) => sum + (Array.isArray(a) ? a.length : 0), 0);
const modularOpenerLines = Object.values(pack.modular.openers).reduce((sum, a) => sum + (Array.isArray(a) ? a.length : 0), 0);
const modularCloserLines = Object.values(pack.modular.closers).reduce((sum, a) => sum + (Array.isArray(a) ? a.length : 0), 0);
let totalCombos = 0;
for (const k of Object.keys(pack.modular.openers)) {
  const opLen = (pack.modular.openers[k] || []).length;
  const clLen = (pack.modular.closers[k] || []).length;
  totalCombos += opLen * clLen;
}

pack.meta = pack.meta || {};
pack.meta.stats = Object.assign({}, pack.meta.stats || {}, {
  genericCategories: Object.keys(pack.generic).length,
  genericLines,
  moderatorCategories: Object.keys(pack.moderator).length,
  moderatorLines,
  modularCategories: Object.keys(pack.modular.openers).length,
  modularOpenerLines,
  modularCloserLines,
  modularCombinations: totalCombos,
});

fs.writeFileSync(PACK_PATH, JSON.stringify(pack, null, 2) + '\n', 'utf8');

const sumObj = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const addedTotal =
  sumObj(stats.generic) +
  sumObj(stats.moderator) +
  sumObj(stats.modularOpeners) +
  sumObj(stats.modularClosers);

console.log('Added counts:', JSON.stringify(stats, null, 2));
console.log(`Total NEW phrases added: ${addedTotal}`);
console.log(`New modular combinations total: ${totalCombos}`);
console.log('Updated meta.stats:', pack.meta.stats);
