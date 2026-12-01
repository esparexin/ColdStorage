import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Merge Step 2 & 3 - Source Bag Editability and Pricing Detection', () => {
  const componentsDir = path.resolve(__dirname, '..');
  const sourceCardPath = path.join(componentsDir, 'MergeSourceGrnCard.tsx');
  const bagFieldsPath = path.join(componentsDir, 'MergeBagTypeFields.tsx');
  const step2Path = path.join(componentsDir, 'MergeStep2BagType.tsx');
  const step3Path = path.join(componentsDir, 'MergeStep3Settlement.tsx');

  it('keeps source Bag Configuration mounted and editable for unverified or Hybrid lots', () => {
    const source = fs.readFileSync(sourceCardPath, 'utf-8');
    expect(source).toContain('const isDbCompositionLocked = Boolean(source.isCompositionVerified);');
    expect(source).toContain('{(!isDbCompositionLocked || rentCalc.isHybrid) && (');
    expect(source).toContain('isConfirmed={isDbCompositionLocked}');
    expect(source).not.toContain('{!isConfirmed && (');
  });

  it('resolves effective rent type and monthly/seasonal rates for source lots', () => {
    const source = fs.readFileSync(sourceCardPath, 'utf-8');
    expect(source).toContain('resolveEffectiveGrnRentType');
    expect(source).toContain("const effectiveRates = effectiveSourceRentType === 'Monthly' ? monthlyRates : seasonalRates;");
    expect(source).toContain('{effectiveSourceRentType}');
    expect(source).toContain('rentType={effectiveSourceRentType}');
    expect(source).toContain('rates={effectiveRates}');
  });

  it('uses per-GRN idPrefix in MergeBagTypeFields and avoids polluting Hybrid prices on S/B edits', () => {
    const bagFields = fs.readFileSync(bagFieldsPath, 'utf-8');
    const step2 = fs.readFileSync(step2Path, 'utf-8');
    const sourceCard = fs.readFileSync(sourceCardPath, 'utf-8');

    expect(bagFields).toContain("idPrefix = 'merge'");
    expect(bagFields).toContain('id={`${idPrefix}-small-bags`}');
    expect(bagFields).toContain('id={`${idPrefix}-big-bags`}');
    expect(bagFields).not.toContain('seasonalBagPrice: smallRate');
    expect(bagFields).not.toContain('seasonalBagPrice: bigRate');
    expect(step2).toContain('idPrefix={`target-${targetGrn.id}`}');
    expect(sourceCard).toContain('idPrefix={`source-${source.id}`}');
  });

  it('passes Hybrid commodity/GRN rate fallbacks into OutwardRentBreakdown in Step 3', () => {
    const step3 = fs.readFileSync(step3Path, 'utf-8');
    expect(step3).toContain('seasonalRates.small > 0 ? seasonalRates.small : undefined');
    expect(step3).toContain('monthlyRates.small > 0 ? monthlyRates.small : undefined');
  });
});
