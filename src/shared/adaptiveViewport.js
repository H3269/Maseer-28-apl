export function readAdaptiveViewportMetrics(win) {
  const documentHeight = Number(win?.document?.documentElement?.clientHeight) || 0;
  const layoutHeight = Math.max(1, Number(win?.innerHeight) || documentHeight || 1);
  const viewport = win?.visualViewport;
  const visualHeight = Math.max(1, Number(viewport?.height) || layoutHeight);
  const visualTop = Math.max(0, Number(viewport?.offsetTop) || 0);
  const bottomGap = Math.max(0, layoutHeight - visualTop - visualHeight);
  return { layoutHeight, visualHeight, visualTop, bottomGap };
}
export function installAdaptiveViewport(win = window, doc = document) {
  const root = doc?.documentElement;
  if (!root || !win) return () => {};
  let frame = null, dockObserver = null, mutationObserver = null, observedDock = null;
  const requestFrame = win.requestAnimationFrame?.bind(win) || (callback => win.setTimeout(callback, 0));
  const cancelFrame = win.cancelAnimationFrame?.bind(win) || win.clearTimeout.bind(win);
  const measureDockHeight = () => {
    if (!observedDock) { root.style.setProperty('--m28-bottom-dock-clearance', '136px'); return; }
    const height = observedDock.getBoundingClientRect?.().height || 0;
    if (height > 0) root.style.setProperty('--m28-bottom-dock-clearance', `${Math.ceil(height + 18)}px`);
  };
  const measureDock = () => {
    const dock = doc.querySelector?.('.appBottomDock') || null;
    if (dock !== observedDock) {
      dockObserver?.disconnect(); observedDock = dock; dockObserver = null;
      if (dock && typeof win.ResizeObserver === 'function') {
        dockObserver = new win.ResizeObserver(measureDockHeight);
        dockObserver.observe(dock);
      }
    }
    measureDockHeight();
  };
  const update = () => {
    if (frame !== null) cancelFrame(frame);
    frame = requestFrame(() => {
      frame = null;
      const metrics = readAdaptiveViewportMetrics(win);
      root.style.setProperty('--m28-viewport-height', `${metrics.visualHeight}px`);
      root.style.setProperty('--m28-visual-viewport-bottom-gap', `${metrics.bottomGap}px`);
      const capacitor = win.Capacitor;
      const nativeAndroid = capacitor?.getPlatform?.() === 'android'
        && (typeof capacitor.isNativePlatform !== 'function' || capacitor.isNativePlatform());
      root.classList.toggle('path28-native-android', Boolean(nativeAndroid));
      measureDock();
    });
  };
  const viewport = win.visualViewport;
  win.addEventListener?.('resize', update);
  win.addEventListener?.('orientationchange', update);
  win.addEventListener?.('pageshow', update);
  viewport?.addEventListener?.('resize', update);
  viewport?.addEventListener?.('scroll', update);
  if (typeof win.MutationObserver === 'function' && doc.body) {
    mutationObserver = new win.MutationObserver(() => {
      if ((doc.querySelector?.('.appBottomDock') || null) !== observedDock) measureDock();
    });
    mutationObserver.observe(doc.body, { childList: true, subtree: true });
  }
  update();
  return () => {
    if (frame !== null) cancelFrame(frame);
    win.removeEventListener?.('resize', update);
    win.removeEventListener?.('orientationchange', update);
    win.removeEventListener?.('pageshow', update);
    viewport?.removeEventListener?.('resize', update);
    viewport?.removeEventListener?.('scroll', update);
    dockObserver?.disconnect(); mutationObserver?.disconnect();
  };
}
