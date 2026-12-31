export function enableWakeLock() {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock) {
    return;
  }

  let sentinel = null;
  let requesting = false;

  const acquire = async () => {
    if (requesting || sentinel || document.visibilityState !== 'visible') return;
    requesting = true;
    try {
      const s = await navigator.wakeLock.request('screen');
      sentinel = s;
      s.addEventListener?.('release', () => {
        if (sentinel === s) sentinel = null;
      });
    } catch {
      // Unsupported context, low battery mode, or user gesture required — fail silently
    } finally {
      requesting = false;
    }
  };

  acquire();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      acquire();
    }
  });

  // Fallback for strict mobile browsers that require a user gesture
  window.addEventListener('pointerdown', acquire, { once: true, passive: true });
}
