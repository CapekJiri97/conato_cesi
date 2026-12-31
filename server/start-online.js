'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const ngrok = require('@ngrok/ngrok');
const { createAppServer } = require('./index');
const { getLanAddresses } = require('./network');

const PORT = Number(process.env.PORT) || 3000;

function readAuthtokenFromFile(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return '';
    const content = fs.readFileSync(filePath, 'utf8');
    const match = content.match(/^\s*authtoken\s*:\s*["']?([^\s"']+)["']?/m);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}

function loadAuthtoken() {
  if (process.env.NGROK_AUTHTOKEN && process.env.NGROK_AUTHTOKEN.trim()) {
    return process.env.NGROK_AUTHTOKEN.trim();
  }
  const candidates = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'ngrok', 'ngrok.yml'));
  }
  candidates.push(path.join(os.homedir(), '.config', 'ngrok', 'ngrok.yml'));
  candidates.push(path.join(os.homedir(), '.ngrok2', 'ngrok.yml'));
  for (const c of candidates) {
    const token = readAuthtokenFromFile(c);
    if (token) return token;
  }
  return '';
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // non-fatal
  }
}

async function main() {
  const authtoken = loadAuthtoken();
  if (!authtoken) {
    console.error('[CHYBA] Chybí ngrok authtoken.');
    console.error('Ulož ho do souboru %LOCALAPPDATA%\\ngrok\\ngrok.yml ve formátu:');
    console.error('  version: "2"');
    console.error('  authtoken: TVUJ_TOKEN');
    console.error('Nebo nastav proměnnou prostředí NGROK_AUTHTOKEN.');
    process.exit(1);
  }

  const instance = createAppServer({ port: PORT });
  await new Promise((resolve) => instance.server.listen(instance.port, '0.0.0.0', resolve));
  instance.semanticMatcher.warmup();

  const hostUrl = `http://localhost:${instance.port}/host`;
  const lanPrimary = getLanAddresses()[0];
  let listener = null;
  let shuttingDown = false;

  console.log('');
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║        CO NA TO ČEŠI — Online režim (ngrok tunel)      ║');
  console.log('╠════════════════════════════════════════════════════════╣');
  console.log(`║ Host (notebook): ${hostUrl}`);
  if (lanPrimary) {
    console.log(`║ Hráči (Wi-Fi):   http://${lanPrimary.address}:${instance.port}`);
  }
  console.log('║ Spouštím ngrok tunel…                                  ║');
  console.log('╚════════════════════════════════════════════════════════╝');
  console.log('');

  try {
    listener = await ngrok.forward({ addr: instance.port, authtoken });
    const pubUrl = listener.url();
    instance.setPublicUrl(pubUrl);
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║             ONLINE TUNEL (NGROK) PŘIPRAVEN!            ║');
    console.log('╠════════════════════════════════════════════════════════╣');
    console.log(`║ Hráči (mimo Wi-Fi): ${pubUrl}/play.html`);
    console.log('║ QR kód & odkaz jsou automaticky v lobby Hostu.         ║');
    console.log('║ Zavřením tohoto okna se tunel okamžitě vypne.          ║');
    console.log('╚════════════════════════════════════════════════════════╝');
    console.log('');
  } catch (err) {
    console.error('[VAROVÁNÍ] Nepodařilo se otevřít ngrok tunel:', err.message || err);
    console.error('Lokální hra na Wi-Fi dál běží.');
  }

  openBrowser(hostUrl);

  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\nVypínám server a ngrok tunel…');
    if (listener) {
      try {
        await listener.close();
      } catch {
        // ignore
      }
    }
    try {
      await ngrok.disconnect();
    } catch {
      // ignore
    }
    await instance.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[CHYBA]', err);
  process.exit(1);
});
