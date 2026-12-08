(() => {
  const start = performance.now();
  const tick = (now) => {
    if (typeof window.renderFrame === 'function') {
      const frame = Math.floor((((now - start) / 1000) % window.DUR) * 30);
      window.renderFrame(frame);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();