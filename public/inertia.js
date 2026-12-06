// ---- inertia, on every page: the wheel pushes the page, which glides to a stop instead of stepping ----
// Wheel only: touch keeps the phone's own momentum, and keys, anchors and the scrollbar stay native (they cancel a glide in progress).
// Inner scroll areas (a list, a popup, the log in stage) keep their own native wheel. Off when motion is paused or reduced.
// shortcut: a trackpad has its own momentum, so it gets both; if that feels floaty, skip events with a small deltaY.
(() => {
  const EASE_MS = 120; // bigger = longer glide
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduce.matches || root.classList.contains('paused');
  let target = scrollY, y = scrollY, last = 0, running = false, ours = -1;
  const stop = () => { running = false; };
  const max = () => root.scrollHeight - innerHeight;

  /** True when the wheel is over something that scrolls on its own, not the page. */
  function innerScroller(node) {
    for (let el = node; el && el !== document.body && el !== root; el = el.parentElement) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.matches('model-viewer, textarea, input, select')) return true;
      const { overflowY } = getComputedStyle(el);
      if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) return true;
    }
    return false;
  }

  function step(now) {
    if (!running) return;
    const dt = Math.min(now - last, 50);
    last = now;
    y += (target - y) * (1 - Math.exp(-dt / EASE_MS));
    if (Math.abs(target - y) < .4) { y = target; running = false; }
    ours = Math.round(y);
    scrollTo({ top: y, behavior: 'instant' });
    if (running) requestAnimationFrame(step);
  }

  addEventListener('wheel', event => {
    if (event.ctrlKey || event.defaultPrevented || still() || max() <= 0 || !matchMedia('(pointer: fine)').matches) return;
    if (innerScroller(event.target)) return;
    event.preventDefault();
    if (!running) { y = target = scrollY; last = performance.now(); running = true; requestAnimationFrame(step); }
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    target = Math.max(0, Math.min(max(), target + event.deltaY * unit));
  }, { passive: false });

  // anything else that moves the page (an anchor, a key, the scrollbar, a page change) takes over from the glide
  addEventListener('scroll', () => { if (running && Math.abs(scrollY - ours) > 2) stop(); if (!running) y = target = scrollY; }, { passive: true });
  for (const type of ['keydown', 'pointerdown']) addEventListener(type, stop, { capture: true });
})();
