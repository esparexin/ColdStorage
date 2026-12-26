import { describe, expect, it } from 'vitest';
import {
  formatRepackComposition,
} from '../mergeConfirmSummary.helper';

describe('mergeConfirmSummary.helper', () => {
  describe('formatRepackComposition', () => {
    it('formats non-repack mode as consolidated pool', () => {
      expect(formatRepackComposition(false, 'S/B', '', '', 0, 150)).toBe('150 Bags (Consolidated Pool)');
      expect(formatRepackComposition(false, 'S/B', '', '', 0, 30, 38)).toBe('38 Bags (Consolidated Pool)');
    });

    it('formats repack mode for Hybrid bag type', () => {
      expect(formatRepackComposition(true, 'Hybrid', '', '', 200, 200)).toBe('200 Bags (Hybrid)');
    });

    it('formats repack mode for S/B bag type with small and big counts', () => {
      expect(formatRepackComposition(true, 'S/B', 50, 75, 125, 125)).toBe('50 Small / 75 Big (125 Total)');
    });

    it('handles empty string counts cleanly in S/B', () => {
      expect(formatRepackComposition(true, 'S/B', '', 50, 50, 50)).toBe('0 Small / 50 Big (50 Total)');
    });
  });

});
