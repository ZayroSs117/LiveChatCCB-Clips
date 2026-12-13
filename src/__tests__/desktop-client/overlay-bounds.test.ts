import { describe, expect, it } from 'vitest';
import { overlayBounds } from '../../../desktop-client/src/overlay-bounds';
import { OVERLAY_POSITION_ALLOWLIST } from '../../../desktop-client/src/utils';

describe('Desktop overlay window', () => {
  const screen = { x: -1920, y: 120, width: 1920, height: 1080 };

  it('reserves the image and caption area, centered on the selected monitor', () => {
    expect(overlayBounds(screen, 960, 'center')).toEqual({ x: -1464, y: 250, width: 1008, height: 820 });
  });

  it.each(OVERLAY_POSITION_ALLOWLIST)('keeps the %s anchor on a secondary monitor', position => {
    const [vertical, horizontal = 'center'] = position.split('-');
    const rect = overlayBounds(screen, 400, position);
    expect(rect.width).toBe(448);
    expect(rect.height).toBe(372);
    expect(rect.x).toBe(({ left: -1920, center: -1184, right: -448 } as Record<string, number>)[horizontal]);
    expect(rect.y).toBe(({ top: 120, center: 474, bottom: 828 } as Record<string, number>)[vertical]);
  });

  it.each([[640, 480], [1080, 1920], [3440, 1440], [1365, 767]])(
    'cannot cover an entire %i × %i display, even with an oversized setting', (width, height) => {
      const bounds = { x: 1200, y: -640, width, height };
      for (const size of [320, 960, 3840, 5000, NaN]) {
        const rect = overlayBounds(bounds, size, 'bottom-right');
        expect(rect.width).toBeLessThanOrEqual(width * 0.9);
        expect(rect.height).toBeLessThanOrEqual(height * 0.9);
        expect(rect.x + rect.width).toBe(bounds.x + width);
        expect(rect.y + rect.height).toBe(bounds.y + height);
      }
    },
  );
});
