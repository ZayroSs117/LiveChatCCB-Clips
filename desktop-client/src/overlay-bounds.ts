import { clampOverlaySize, DEFAULT_SETTINGS } from './utils';

type Bounds = { x: number; y: number; width: number; height: number };

// Use display coordinates in Electron DIPs. Even if Windows fails to composite
// the transparent pixels, the always-on-top surface must stay inside the display.
export function overlayBounds(display: Bounds, size: number, position: string): Bounds {
  const media = Number.isFinite(size) ? clampOverlaySize(size) : DEFAULT_SETTINGS.overlaySize;
  // 24px padding on either side. Allow for the author and three lines of text
  // above a 16:9 image. The page scales the whole group to fit smaller screens.
  const width = Math.min(media + 48, Math.max(1, Math.floor(display.width * 0.9)));
  const height = Math.min(Math.ceil(media * 0.8) + 52, Math.max(1, Math.floor(display.height * 0.9)));
  const dx = display.width - width;
  const dy = display.height - height;
  return {
    x: display.x + (position.endsWith('-left') ? 0 : position.endsWith('-right') ? dx : Math.round(dx / 2)),
    y: display.y + (position.startsWith('top-') ? 0 : position.startsWith('bottom-') ? dy : Math.round(dy / 2)),
    width,
    height,
  };
}
