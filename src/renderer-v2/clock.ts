// Stop display work when the instrument isn't visible. The audio transport
// has its own clock and keeps time independently of animation frames.
export function startClock(host: HTMLElement, dynamic: boolean, draw: (dt: number) => void) {
  let id = 0, last = 0, visible = true;
  const tick = (now: number) => {
    if (now - last >= 1000 / 32) {
      draw(Math.min(0.08, (now - last) / 1000));
      last = now;
    }
    id = requestAnimationFrame(tick);
  };
  const sync = () => {
    cancelAnimationFrame(id);
    if (visible && !document.hidden && dynamic) {
      last = performance.now();
      id = requestAnimationFrame(tick);
    }
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  observer.observe(host);
  document.addEventListener("visibilitychange", sync);
  draw(0);
  sync();
  return () => {
    cancelAnimationFrame(id);
    observer.disconnect();
    document.removeEventListener("visibilitychange", sync);
  };
}
