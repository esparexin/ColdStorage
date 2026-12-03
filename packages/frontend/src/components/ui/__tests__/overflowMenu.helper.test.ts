import { describe, expect, it } from 'vitest';
import { getNextMenuFocusIndex, shouldMenuOpenUpward } from '../overflowMenu.helper';

describe('overflowMenu.helper', () => {
  describe('shouldMenuOpenUpward', () => {
    it('opens downward when viewport and scroll container both have sufficient space below', () => {
      expect(
        shouldMenuOpenUpward({
          containerRect: { top: 200, bottom: 230 },
          scrollParentRect: { bottom: 600 },
          viewportHeight: 800,
          itemCount: 3,
        }),
      ).toBe(false);
    });

    it('opens upward when insufficient space below inside scroll container and more space above', () => {
      expect(
        shouldMenuOpenUpward({
          containerRect: { top: 500, bottom: 530 },
          scrollParentRect: { bottom: 560 },
          viewportHeight: 900,
          itemCount: 4,
        }),
      ).toBe(true);
    });

    it('opens downward when neither above nor below has enough space and below >= above', () => {
      expect(
        shouldMenuOpenUpward({
          containerRect: { top: 40, bottom: 70 },
          scrollParentRect: null,
          viewportHeight: 150,
          itemCount: 4,
        }),
      ).toBe(false);
    });
  });

  describe('getNextMenuFocusIndex', () => {
    it('wraps ArrowDown and ArrowUp across enabled items', () => {
      expect(getNextMenuFocusIndex('ArrowDown', 0, 3)).toBe(1);
      expect(getNextMenuFocusIndex('ArrowDown', 2, 3)).toBe(0);
      expect(getNextMenuFocusIndex('ArrowUp', 0, 3)).toBe(2);
      expect(getNextMenuFocusIndex('ArrowUp', 2, 3)).toBe(1);
    });

    it('jumps to first and last on Home and End', () => {
      expect(getNextMenuFocusIndex('Home', 2, 4)).toBe(0);
      expect(getNextMenuFocusIndex('End', 0, 4)).toBe(3);
    });

    it('returns null for unhandled keys or empty enabled item lists', () => {
      expect(getNextMenuFocusIndex('Enter', 0, 3)).toBeNull();
      expect(getNextMenuFocusIndex('ArrowDown', 0, 0)).toBeNull();
    });
  });
});
