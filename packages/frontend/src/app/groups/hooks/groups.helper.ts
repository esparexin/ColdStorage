import type { Grn } from '@cold-storage/contracts';

/**
 * Filters unassigned GRNs by case-insensitive search across GRN number,
 * commodity name, chamber, and customer/trader name.
 */
export function filterEligibleGrns(grns: Grn[], search: string): Grn[] {
  if (!search.trim()) return grns;
  const q = search.toLowerCase();
  return grns.filter(
    (g) =>
      g.grnNumber.toLowerCase().includes(q) ||
      g.commodityName.toLowerCase().includes(q) ||
      g.chamber.toLowerCase().includes(q) ||
      Boolean(g.customerName && g.customerName.toLowerCase().includes(q)),
  );
}
