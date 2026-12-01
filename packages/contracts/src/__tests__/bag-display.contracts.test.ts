import { describe, expect, it } from 'vitest';
import { formatConfirmedBagComposition, formatDisplayBagType } from '../bag-display.js';

describe('formatDisplayBagType contracts SSOT', () => {
  it('formats single type S and B correctly', () => {
    expect(formatDisplayBagType({ bagType: 'S' })).toBe('Small');
    expect(formatDisplayBagType({ bagType: 'B' })).toBe('Big');
    expect(formatDisplayBagType({ category: 'Small' })).toBe('Small');
    expect(formatDisplayBagType({ category: 'Big' })).toBe('Big');
  });

  it('formats verified composition with all small or all big bags', () => {
    expect(formatDisplayBagType({ bagType: 'S/B', smallBags: 10, bigBags: 0 })).toBe('Small');
    expect(formatDisplayBagType({ bagType: 'S/B', smallBags: 0, bigBags: 10 })).toBe('Big');
    expect(formatDisplayBagType({ bagType: 'S+B', smallBags: 5, bigBags: 0 })).toBe('Small');
  });

  it('formats mixed or unsegregated S/B as Small & Big', () => {
    expect(formatDisplayBagType({ bagType: 'S/B', smallBags: 10, bigBags: 10 })).toBe('Small & Big');
    expect(formatDisplayBagType({ bagType: 'S', isCompositionVerified: false })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: 'B', isCompositionVerified: false })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: 'S/B', smallBags: 10, bigBags: 0, isCompositionVerified: false })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: 'S/B', smallBags: 0, bigBags: 10, isCompositionVerified: false })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: 'S/B', smallBags: 0, bigBags: 0, isCompositionVerified: null })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: 'S/B', isCompositionVerified: null })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: undefined })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: null })).toBe('N/A');
    expect(formatDisplayBagType({})).toBe('N/A');
    expect(formatDisplayBagType({ bagType: 'Unconfirmed' })).toBe('N/A');
    expect(formatDisplayBagType({ bagType: 'S/B' })).toBe('Small & Big');
    expect(formatDisplayBagType({ bagType: 'S+B' })).toBe('Small & Big');
    expect(formatDisplayBagType({ category: 'Small & Big' })).toBe('Small & Big');
  });

  it('formats hybrid categories cleanly', () => {
    expect(formatDisplayBagType({ isHybrid: true })).toBe('Hybrid');
    expect(formatDisplayBagType({ category: 'Hybrid' })).toBe('Hybrid');
    expect(formatDisplayBagType({ category: 'Modern' })).toBe('Hybrid');
    expect(formatDisplayBagType({ category: 'Mixed' })).toBe('Hybrid');
  });

  describe('formatConfirmedBagComposition SSOT', () => {
    it('formats confirmed S/B composition with both Small and Big counts', () => {
      expect(formatConfirmedBagComposition({ remainingBags: 4, smallBags: 2, bigBags: 2 })).toBe('Small – 2, Big – 2 (S/B)');
      expect(formatConfirmedBagComposition({ remainingBags: 100, smallBags: 60, bigBags: 40 })).toBe('Small – 60, Big – 40 (S/B)');
    });

    it('formats confirmed S/B composition with only small bags', () => {
      expect(formatConfirmedBagComposition({ remainingBags: 4, smallBags: 4, bigBags: 0 })).toBe('Small – 4, Big – N/A (S/B)');
      expect(formatConfirmedBagComposition({ remainingBags: 4, smallBags: 4, bigBags: '' })).toBe('Small – 4, Big – N/A (S/B)');
    });

    it('formats confirmed S/B composition with only big bags', () => {
      expect(formatConfirmedBagComposition({ remainingBags: 4, smallBags: 0, bigBags: 4 })).toBe('Small – N/A, Big – 4 (S/B)');
      expect(formatConfirmedBagComposition({ remainingBags: 4, smallBags: '', bigBags: 4 })).toBe('Small – N/A, Big – 4 (S/B)');
    });

    it('formats confirmed Hybrid composition', () => {
      expect(formatConfirmedBagComposition({ remainingBags: 2, isHybrid: true })).toBe('Hybrid – 2');
      expect(formatConfirmedBagComposition({ remainingBags: 4, bagType: 'Hybrid' })).toBe('Hybrid – 4');
      expect(formatConfirmedBagComposition({ remainingBags: 50, category: 'Hybrid' })).toBe('Hybrid – 50');
    });
  });
});
