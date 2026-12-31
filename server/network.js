'use strict';

const os = require('os');
const QRCode = require('qrcode');

const VIRTUAL_NAME_REGEX = /vethernet|wsl|hyper-v|vmware|virtualbox|docker|loopback|tunnel|teredo|bluetooth/i;

function rankAddress(ifaceName, address) {
  let score = 0;
  if (VIRTUAL_NAME_REGEX.test(ifaceName)) {
    score -= 100;
  }
  if (/wi-?fi|wlan|wireless/i.test(ifaceName)) {
    score += 30;
  } else if (/ethernet|eth|lan/i.test(ifaceName)) {
    score += 20;
  }

  if (address.startsWith('192.168.')) {
    score += 50;
  } else if (address.startsWith('10.')) {
    score += 40;
  } else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) {
    score += 25;
  } else if (address.startsWith('169.254.')) {
    score -= 50; // link-local APIPA
  }
  return score;
}

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!Array.isArray(list)) continue;
    for (const info of list) {
      if (info && info.family === 'IPv4' && !info.internal && info.address) {
        candidates.push({
          name,
          address: info.address,
          score: rankAddress(name, info.address),
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const unique = [];
  const seen = new Set();
  for (const item of candidates) {
    if (!seen.has(item.address)) {
      seen.add(item.address);
      unique.push({ name: item.name, address: item.address });
    }
  }

  if (unique.length === 0) {
    unique.push({ name: 'localhost', address: '127.0.0.1' });
  }
  return unique;
}

async function generateQrDataUrl(url) {
  return QRCode.toDataURL(url, {
    width: 320,
    margin: 2,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

module.exports = {
  getLanAddresses,
  generateQrDataUrl,
};
