import { isHybridBagCategory } from './bags.js';

export interface FormatDisplayBagTypeInput {
  bagType?: string | null;
  category?: string | null;
  smallBags?: number | null;
  bigBags?: number | null;
  isHybrid?: boolean;
  isCompositionVerified?: boolean | null;
}

/**
 * Canonical human-readable label for bag types and categories across the system.
 * Translates raw internal storage tokens ('S/B', 'S+B', 'S', 'B') to
 * clean user-facing labels ('Small & Big', 'Small', 'Big', 'Hybrid').
 */
export function formatDisplayBagType(input: FormatDisplayBagTypeInput): string {
  if (input.isHybrid || input.bagType === 'Hybrid' || isHybridBagCategory(input.category) || isHybridBagCategory(input.bagType)) {
    return 'Hybrid';
  }

  // An unverified lot or lot with undefined/unformed bag type cannot be resolved to a single bag type purely from DB fallback placeholders.
  if (input.isCompositionVerified === false || input.isCompositionVerified === null) {
    return 'N/A';
  }

  const type = input.bagType ?? input.category;
  if (!type || type === 'undefined' || type === 'null' || type === 'N/A' || type === 'Unconfirmed') {
    return 'N/A';
  }

  if (type === 'S' || type === 'Small') return 'Small';
  if (type === 'B' || type === 'Big') return 'Big';

  const s = input.smallBags ?? 0;
  const b = input.bigBags ?? 0;
  if (s > 0 && b === 0) return 'Small';
  if (b > 0 && s === 0) return 'Big';
  return 'Small & Big';
}

export interface FormatConfirmedCompositionInput {
  isHybrid?: boolean;
  bagType?: string | null;
  category?: string | null;
  remainingBags: number;
  smallBags?: number | null | '';
  bigBags?: number | null | '';
}

/**
 * Formats confirmed bag composition for read-only presentation across Transfer and GRN workflows.
 * Examples:
 * - Small – 2, Big – 2 (S/B)
 * - Hybrid – 2
 * - Small – 4, Big – N/A (S/B)
 * - Small – N/A, Big – 4 (S/B)
 */
export function formatConfirmedBagComposition(input: FormatConfirmedCompositionInput): string {
  const isHyb =
    input.isHybrid ||
    input.bagType === 'Hybrid' ||
    isHybridBagCategory(input.category) ||
    isHybridBagCategory(input.bagType);
  if (isHyb) {
    return `Hybrid – ${input.remainingBags}`;
  }
  const s = typeof input.smallBags === 'number' ? input.smallBags : null;
  const b = typeof input.bigBags === 'number' ? input.bigBags : null;
  const hasSmall = s !== null && s > 0;
  const hasBig = b !== null && b > 0;

  if (hasSmall && hasBig) {
    return `Small – ${s}, Big – ${b} (S/B)`;
  }
  if (hasSmall && !hasBig) {
    return `Small – ${s}, Big – N/A (S/B)`;
  }
  if (!hasSmall && hasBig) {
    return `Small – N/A, Big – ${b} (S/B)`;
  }
  return `Small – ${s ?? 0}, Big – ${b ?? 0} (S/B)`;
}

/**
 * Formats per-side availability suffix ONLY when stock represents confirmed Small/Big pools.
 * Never surfaces raw ledger placeholder counts (e.g. Small: 2, Big: 0) for unclassified lots.
 */
export function formatSideAvailabilityText(isCombinedPool: boolean, sideCount: number): string {
  return isCombinedPool ? '' : ` (Avail: ${sideCount})`;
}
