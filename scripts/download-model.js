'use strict';

const path = require('node:path');

const MODELS = {
  'bge-m3': {
    id: 'Xenova/bge-m3',
    label: 'BGE-M3 (~570 MB, nejpřesnější)',
  },
  base: {
    id: 'Xenova/multilingual-e5-base',
    label: 'E5-Base (~280 MB, vyvážený)',
  },
  small: {
    id: 'Xenova/multilingual-e5-small',
    label: 'E5-Small (~118 MB, nejrychlejší)',
  },
};

const arg = String(process.argv[2] || 'bge-m3').trim().toLowerCase();

if (arg === '--help' || arg === '-h' || arg === 'help') {
  console.log('Použití: node scripts/download-model.js [bge-m3|base|small]');
  console.log('');
  console.log('Dostupné modely:');
  for (const [key, info] of Object.entries(MODELS)) {
    console.log(`  ${key.padEnd(8)} -> ${info.id} (${info.label})`);
  }
  console.log('');
  console.log('Výchozí: bge-m3 (stahuje se do data/onnx-cache/)');
  process.exit(0);
}

const selected = MODELS[arg];
if (!selected) {
  console.error(`[CHYBA] Neznámý model "${arg}". Použij: bge-m3, base nebo small.`);
  process.exit(1);
}

const cacheDir = path.join(__dirname, '..', 'data', 'onnx-cache');

async function main() {
  console.log(`▸ Stahuji model ${selected.label}`);
  console.log(`▸ Zdroj: HuggingFace (${selected.id})`);
  console.log(`▸ Cílová složka: ${cacheDir}`);
  console.log('');

  const transformers = await import('@huggingface/transformers');
  if (transformers.env) {
    transformers.env.cacheDir = cacheDir;
    transformers.env.allowLocalModels = true;
  }

  const lastPctByFile = new Map();
  const extractor = await transformers.pipeline('feature-extraction', selected.id, {
    dtype: 'q8',
    progress_callback: (evt) => {
      if (!evt) return;
      const file = evt.file || 'model';
      if (evt.status === 'progress' && typeof evt.progress === 'number') {
        const pct = Math.floor(evt.progress / 5) * 5;
        if (lastPctByFile.get(file) !== pct) {
          lastPctByFile.set(file, pct);
          const loadedMb = evt.loaded ? ` (${(evt.loaded / 1048576).toFixed(1)} MB)` : '';
          console.log(`  [${String(pct).padStart(3)}%] ${file}${loadedMb}`);
        }
      } else if (evt.status === 'done') {
        console.log(`  [ OK ] ${file} stažen`);
      }
    },
  });

  console.log('');
  console.log('▸ Ověřuji model zkušebním výpočtem…');
  const testInput = selected.id.includes('e5') ? 'query: test češtiny' : 'test češtiny';
  await extractor(testInput, { pooling: 'mean', normalize: true });
  if (typeof extractor.dispose === 'function') {
    await extractor.dispose();
  }
  console.log('✓ Model je úspěšně stažený, ověřený a připravený k offline použití!');
}

main().catch((err) => {
  console.error('[CHYBA] Stažení modelu selhalo:', err && err.message ? err.message : err);
  process.exit(1);
});
