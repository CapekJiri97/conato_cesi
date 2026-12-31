# Google Colab — předgenerování hlasu Tomiho Paciho (XTTS-v2)

Tahle složka obsahuje všechno potřebné pro vygenerování vlastního klonovaného hlasu na bezplatné GPU v Google Colab.

## Postup (cca 15–20 minut)

1. Otevři [Google Colab](https://colab.research.google.com/) a nahraj notebook **`co_na_to_cesi_xtts_colab.ipynb`**.
2. Zapni GPU: **Runtime → Change runtime type → T4 GPU**.
3. Spusť buňku **1)** (nainstaluje `coqui-tts`, `soundfile` a `ffmpeg`).
4. Spusť buňku **2)** a nahraj dva soubory:
   - **`phrases.json`** (z této složky `tts/colab/`),
   - **referenční nahrávku hlasu** (`.mp3` nebo `.wav`, **6–15 s čisté mluvy** bez hudby, potlesku a šumu — používej pouze vlastní nebo autorizovaný hlas).
5. V buňce **3)** si vyber režim:
   - `MODE = "core"` — reakce, intro, popupy a hlášky k odpovědím (~7 min na T4 GPU),
   - `MODE = "all_quips"` — všechny statické hlášky vč. otázkových (~13 min),
   - `MODE = "all"` — úplně vše vč. všech 300 otázek (~19 min).
6. Poslechni si 3 náhodné ukázky, které buňka vypíše. Pokud zní dobře, spusť buňku **4)** — stáhne se `tomi_paci_cache.zip`.
7. Rozbal soubory `*.mp3` z ZIPu přímo do složky **`tts/cache/`** ve hře a spusť hru (`start.bat`).

## Jak to pak funguje ve hře

- Server při požadavku na `/api/tts` nejdřív zkontroluje **`tts/cache/<sha1>.mp3`** (nebo `.wav`).
- Když soubor najde, pošle ho okamžitě (`X-TTS-Source: disk`, `0 ms`, beze změny barvy hlasu).
- Pro dynamické věty se jmény hráčů (`{leader}`, `{winner}`, `{names}`) plynule fallbackne na lokální **Piper TTS** + Tomi Paci FX.
- Aktuální počet načtených souborů v cache uvidíš na `http://localhost:3000/api/tts/status` v poli `diskCacheCount`.

## Tip pro obnovení seznamu frází

Kdyby se někdy přidaly nové otázky nebo hlášky, spusť v kořeni projektu:

```powershell
node tts/export_phrases.js
```
