# Vlastní zvuky, znělky a hudba na pozadí (`public/audio/`)

Do této složky stačí nahrát audio soubory (`.mp3`, `.wav`, `.ogg`, `.m4a` nebo `.webm`) s přesným názvem podle tabulky níže. Hra je přes `/api/audio-manifest` **automaticky rozpozná** a použije bez jakýchkoli úprav kódu. Když soubor chybí, hra bez chyby použije vestavěný syntetický zvuk.

## Znělky a zvukové efekty (SFX)

| Název souboru (bez přípony) | Kdy se přehraje |
|---|---|
| `intro` | Start hry (přechod z lobby do 1. kola) |
| `round_start` | Začátek nové otázky / kola |
| `join` | Připojení nového hráče v lobby |
| `buzz` | Stisknutí bzučáku při rozstřelu (Krádež) |
| `go` | Rozsvícení zelené na bzučáku |
| `hit` | Odhalení správné odpovědi |
| `top_answer` | Trefa #1 (nejčastější odpověď) — fallback: `hit` |
| `collision` | Srážka více hráčů na stejné odpovědi |
| `wrong` | Špatná odpověď / mimo tabuli (fallback: `miss`) |
| `miss` | Alternativa pro špatnou odpověď |
| `strike` | Křížek v režimu Krádež — fallback: `wrong` |
| `streak` | Bonus za sérii tref (3×+) |
| `lead_change` | Hráč nebo tým jde do vedení (`👑 Jde do vedení!`) |
| `steal_success` | Úspěšná krádež banku — fallback: `fanfare` |
| `steal_fail` | Neúspěšná krádež banku — fallback: `wrong` |
| `skip` | Přeskočení otázky hlasováním |
| `tick` | Odpočet posledních sekund |
| `fanfare` | Konec hry / vyhlášení vítěze |

## Hudba na pozadí (BGM — automaticky se smyčkuje a ztiší, když mluví Tomi Paci)

| Název souboru (bez přípony) | Fáze hry |
|---|---|
| `bgm_lobby` | Lobby (čekání na hráče) |
| `bgm_answering` | Odpovídání, týmové hlasování, hraní týmu |
| `bgm_faceoff` | Rozstřel na bzučák (`FACEOFF_BUZZ` / `FACEOFF_ANSWER`) |
| `bgm_evaluation` | Vyhodnocování odpovědí (Spotlight) |
| `bgm_steal` | Pokus o krádež (`STEAL_ATTEMPT`) |
| `bgm_standings` | Průběžné pořadí / konec kola v Krádeži |
| `bgm_gameover` | Finální výsledky hry |

## Aktivní hudební vstupy ze složky `music/` (nehrají pořád!)

Hra automaticky čte soubory přímo z kořenové složky `music/` přes `/api/audio-manifest` a spouští je jen jako **krátké, nepřetržitě nesmyčkované znělky** s plynulým fade-in/fade-out, automatickým ztišením při mluvení Tomiho Paciho a 9s cooldownem proti únavě. Běžné lobby, normální odpovídání a klidné kroky vyhodnocení zůstávají v tichu.

| Událost ve hře | Soubor v `music/` | Max délka |
|---|---|---|
| Start hry (`LOBBY` → 1. kolo) | `Quiz Time!.mp3` | 10 s |
| Rozstřel na bzučák (`FACEOFF_BUZZ`) | `Hokejový pochod.mp3` | 15 s *(utne se při bzučáku)* |
| Poslední kolo (1. pokus) | `Hokejový pochod.mp3` | 13 s |
| Poslední odpověď / poslední pokus | `Bare Pulse.mp3` | 9 s |
| Pokus o krádež (`STEAL_ATTEMPT`) | `One-Handed Motif.mp3` | 12 s |
| Velká série tref (3×+) | `One-Handed Motif.mp3` | 7,5 s |
| Změna vedení (`👑 Jde do vedení!`) | `Modest Victory.mp3` | 7 s |
| Odhalená celá tabule / úspěšná krádež | `Game Over!.mp3` | 12,5 s |
| Nikdo nic netrefil / neúspěšná krádež | `Game Over.mp3` | 11 s |
| 3. křížek / série chyb | `Game Over.mp3` | 9 s |
| Tomi Paci se ptá hráčů (banter) | `Game Over (1).mp3` | 18 s |
| Průběžné pořadí (`STANDINGS`) | `Level Complete.mp3` | 11 s |
| Konec hry — klidný dojezd po fanfáře | `Soft 8-Baby.mp3` | 18 s |

*(`Quiz Time! (1).mp3` je kopie `Quiz Time!.mp3`, takže se nepoužívá dvakrát.)*
