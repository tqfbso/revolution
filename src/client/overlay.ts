// The corner overlay: which build is live, which renderer tier is running, and how fast.
declare const __BUILD__: string;

export interface OverlayInfo {
  backend: string;
  fps: number;
  frameMs: number;
  tick: number;
  hash: number;
  simMs: number;
}

export function createOverlay(): (info: OverlayInfo) => void {
  const el = document.createElement('div');
  el.id = 'overlay';
  document.body.appendChild(el);
  return (i) => {
    el.textContent =
      `build ${__BUILD__} · ${i.backend} · ${i.fps.toFixed(0)} fps (${i.frameMs.toFixed(1)} ms)` +
      ` · tick ${i.tick} · sim ${i.simMs.toFixed(2)} ms · hash ${i.hash.toString(16).padStart(8, '0')}`;
  };
}

export const BUILD_ID = __BUILD__;
