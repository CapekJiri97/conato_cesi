const COLORS = ['#ffcc00', '#22d3ee', '#34d399', '#f43f5e', '#fb923c', '#a855f7', '#ffffff'];

let rafId = null;
let activeCanvas = null;
let particles = [];

export function startConfetti(canvas, durationMs = 5500) {
  stopConfetti();
  if (!canvas) return;
  activeCanvas = canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    ctx.imageSmoothingEnabled = false;
  };
  resize();
  window.addEventListener('resize', resize);

  particles = [];
  const count = Math.min(180, Math.max(90, Math.floor(window.innerWidth / 8)));
  for (let i = 0; i < count; i++) {
    const size = Math.random() > 0.5 ? 10 : 8;
    particles.push({
      x: Math.random() * canvas.width,
      y: -Math.random() * canvas.height * 0.8 - 20,
      size,
      vx: (Math.random() - 0.5) * 3.0,
      vy: 2.4 + Math.random() * 4.4,
      step: Math.random() * 10,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      alpha: 1,
    });
  }

  const start = performance.now();
  const loop = (now) => {
    if (!activeCanvas) return;
    const elapsed = now - start;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let alive = 0;
    for (const p of particles) {
      p.x += p.vx + Math.sin(elapsed * 0.004 + p.step) * 0.8;
      p.y += p.vy;
      if (elapsed > durationMs - 1400) {
        p.alpha = Math.max(0, 1 - (elapsed - (durationMs - 1400)) / 1400);
      }
      if (p.y < canvas.height + 24 && p.alpha > 0.02) {
        alive += 1;
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = '#04060d';
        ctx.fillRect(Math.round(p.x) + 2, Math.round(p.y) + 2, p.size, p.size);
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;

    if (alive > 0 && elapsed < durationMs + 500) {
      rafId = requestAnimationFrame(loop);
    } else {
      window.removeEventListener('resize', resize);
      stopConfetti();
    }
  };

  rafId = requestAnimationFrame(loop);
}

export function stopConfetti() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (activeCanvas) {
    const ctx = activeCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
    activeCanvas = null;
  }
  particles = [];
}
