export function renderScoreChart(canvas, scoreSeries) {
  if (!canvas || !scoreSeries) return;
  const { labels = [], series = [] } = scoreSeries;
  const parent = canvas.parentElement;
  const rect = parent ? parent.getBoundingClientRect() : { width: 640, height: 340 };
  const width = Math.max(320, Math.floor(rect.width || 640));
  const height = Math.max(220, Math.floor(rect.height || 340));

  const dpr = window.devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  ctx.imageSmoothingEnabled = false;

  // Background
  ctx.fillStyle = '#090d1a';
  ctx.fillRect(0, 0, width, height);

  if (labels.length === 0 || series.length === 0) {
    ctx.fillStyle = '#9aa7c7';
    ctx.font = 'bold 16px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Žádná data pro graf', width / 2, height / 2);
    return;
  }

  let maxVal = 100;
  for (const s of series) {
    for (const v of s.values) {
      if (v > maxVal) maxVal = v;
    }
  }
  const niceMax = Math.max(50, Math.ceil(maxVal / 50) * 50);

  const hasPowerUps = series.some(
    (s) => Array.isArray(s.powerUps) && s.powerUps.some((arr) => Array.isArray(arr) && arr.length > 0)
  );

  const padLeft = 56;
  const padRight = 138;
  const padTop = hasPowerUps ? 40 : 26;
  const padBottom = 38;
  const plotW = Math.max(80, width - padLeft - padRight);
  const plotH = Math.max(80, height - padTop - padBottom);

  const POWER_UP_META = {
    joker: { icon: '🃏', label: 'Žolík ×2', border: '#fbbf24' },
    shield: { icon: '🛡️', label: 'Štít', border: '#38bdf8' },
    hint: { icon: '💡', label: 'Nápověda', border: '#a3e635' },
  };

  if (hasPowerUps) {
    ctx.save();
    ctx.font = 'bold 11px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let lx = padLeft;
    const ly = 14;
    for (const key of ['joker', 'shield', 'hint']) {
      const m = POWER_UP_META[key];
      const text = `${m.icon} ${m.label}`;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = m.border;
      ctx.lineWidth = 1.5;
      const tw = ctx.measureText(text).width + 12;
      ctx.fillRect(lx, ly - 9, tw, 18);
      ctx.strokeRect(lx, ly - 9, tw, 18);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(text, lx + 6, ly + 0.5);
      lx += tw + 8;
    }
    ctx.restore();
  }

  const xFor = (i) =>
    labels.length <= 1 ? padLeft + plotW / 2 : padLeft + (i / (labels.length - 1)) * plotW;
  const yFor = (val) => padTop + plotH - (val / niceMax) * plotH;

  // Grid lines & Y-axis labels
  const ySteps = 5;
  ctx.font = 'bold 12px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= ySteps; i++) {
    const val = Math.round((niceMax / ySteps) * i);
    const y = Math.round(yFor(val));
    ctx.strokeStyle = i === 0 ? '#4e639e' : 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = i === 0 ? 2 : 1;
    ctx.setLineDash(i === 0 ? [] : [4, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = '#9aa7c7';
    ctx.fillText(`${val}`, padLeft - 10, y);
  }
  ctx.setLineDash([]);

  // X-axis labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#cbd5e1';
  ctx.font = labels.length > 18 ? 'bold 10px ui-monospace, Consolas, monospace' : 'bold 12px ui-monospace, Consolas, monospace';
  const maxLabels = Math.max(2, Math.floor(plotW / (labels.length > 18 ? 44 : 54)));
  const step = Math.max(1, Math.ceil(labels.length / maxLabels));
  for (let i = 0; i < labels.length; i++) {
    if (i % step !== 0 && i !== labels.length - 1) continue;
    const x = Math.round(xFor(i));
    ctx.fillText(labels[i], x, padTop + plotH + 10);
  }

  // Lines & pixel square markers
  const markerOuter = labels.length > 18 ? 7 : 10;
  const markerInner = labels.length > 18 ? 5 : 8;
  const markerHalfO = Math.floor(markerOuter / 2);
  const markerHalfI = Math.floor(markerInner / 2);
  const endLabels = [];
  for (const s of series) {
    const color = s.color || '#22d3ee';
    ctx.strokeStyle = color;
    ctx.lineWidth = labels.length > 18 ? 3 : 4;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    s.values.forEach((v, i) => {
      const x = Math.round(xFor(i));
      const y = Math.round(yFor(v));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Square pixel markers
    for (let i = 0; i < s.values.length; i++) {
      const x = Math.round(xFor(i));
      const y = Math.round(yFor(s.values[i]));
      ctx.fillStyle = '#04060d';
      ctx.fillRect(x - markerHalfO, y - markerHalfO, markerOuter, markerOuter);
      ctx.fillStyle = color;
      ctx.fillRect(x - markerHalfI, y - markerHalfI, markerInner, markerInner);
    }

    const lastVal = s.values[s.values.length - 1] ?? 0;
    endLabels.push({
      name: s.name,
      val: lastVal,
      color,
      y: yFor(lastVal),
    });
  }

  // Power-up badges drawn on top of all lines & markers
  if (hasPowerUps) {
    const badgesByBucket = new Map();
    for (const s of series) {
      if (!Array.isArray(s.powerUps)) continue;
      for (let i = 0; i < s.powerUps.length; i++) {
        const list = s.powerUps[i];
        if (!Array.isArray(list) || list.length === 0) continue;
        const x = Math.round(xFor(i));
        const y = Math.round(yFor(s.values[i] ?? 0));
        const bucketKey = `${i}:${Math.round(y / 14)}`;
        for (const type of list) {
          const meta = POWER_UP_META[type];
          if (!meta) continue;
          if (!badgesByBucket.has(bucketKey)) badgesByBucket.set(bucketKey, []);
          badgesByBucket.get(bucketKey).push({
            x,
            y,
            type,
            icon: meta.icon,
            actorColor: s.color || meta.border,
          });
        }
      }
    }

    ctx.save();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const badgeR = 10;
    for (const items of badgesByBucket.values()) {
      const cols = Math.min(items.length, 3);
      items.forEach((b, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const offsetX = (col - (cols - 1) / 2) * (badgeR * 2 + 2);
        const rawBx = b.x + offsetX;
        const rawBy = b.y - 18 - row * (badgeR * 2 + 2);
        const bx = Math.max(padLeft + badgeR, Math.min(padLeft + plotW - badgeR, rawBx));
        const by = Math.max(padTop + badgeR, rawBy);

        ctx.beginPath();
        ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = b.actorColor;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillText(b.icon, bx, by + 0.5);
      });
    }
    ctx.restore();
  }

  // Resolve vertical overlap among direct end labels
  endLabels.sort((a, b) => a.y - b.y);
  const minGap = 20;
  for (let i = 1; i < endLabels.length; i++) {
    if (endLabels[i].y - endLabels[i - 1].y < minGap) {
      endLabels[i].y = endLabels[i - 1].y + minGap;
    }
  }
  // Keep within bottom bound
  for (let i = endLabels.length - 1; i >= 0; i--) {
    const maxY = height - 14;
    if (endLabels[i].y > maxY) endLabels[i].y = maxY;
    if (i > 0 && endLabels[i].y - endLabels[i - 1].y < minGap) {
      endLabels[i - 1].y = Math.max(14, endLabels[i].y - minGap);
    }
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 13px ui-monospace, Consolas, monospace';
  for (const lbl of endLabels) {
    const x = padLeft + plotW + 10;
    const shortName = lbl.name.length > 9 ? `${lbl.name.slice(0, 8)}…` : lbl.name;
    ctx.fillStyle = lbl.color;
    ctx.fillRect(x, Math.round(lbl.y) - 5, 10, 10);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(`${shortName} ${lbl.val}`, x + 15, lbl.y);
  }
}
