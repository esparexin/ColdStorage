import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { canEligibleMergeRepackAgreement } from '../mergeRepackComposition.helper';

describe('canEligibleMergeRepackAgreement - Strict 1:1 Stock Preservation & Repack Agreement Guard', () => {
  const verifiedTarget: Grn = {
    id: 'grn-tgt-1',
    facilityId: 'fac-1',
    grnNumber: '5011',
    inwardReceiptNumber: 'RCP-5011',
    date: new Date('2026-03-10'),
    customerId: 'cust-1',
    customerName: 'Kalyan',
    commodityId: 'cmd-mirchi',
    commodityName: 'Mirchi',
    chamber: 'CH-01',
    bags: 100,
    closingBags: 100,
    bagType: 'S/B',
    smallBags: 60,
    bigBags: 40,
    rentAmount: 0,
    rentType: 'Seasonal',
    status: 'OPEN',
    createdBy: 'admin',
    isBondForLoan: false,
    bondNumber: null,
    loanStatus: 'NONE',
    isCompositionVerified: true,
  };

  const verifiedSource: Grn = {
    id: 'grn-src-1',
    facilityId: 'fac-1',
    grnNumber: '5012',
    inwardReceiptNumber: 'RCP-5012',
    date: new Date('2026-03-15'),
    customerId: 'cust-1',
    customerName: 'Kalyan',
    commodityId: 'cmd-mirchi',
    commodityName: 'Mirchi',
    chamber: 'CH-02',
    bags: 50,
    closingBags: 50,
    bagType: 'S/B',
    smallBags: 30,
    bigBags: 20,
    rentAmount: 5000,
    rentType: 'Seasonal',
    status: 'OPEN',
    createdBy: 'admin',
    isBondForLoan: false,
    bondNumber: null,
    loanStatus: 'NONE',
    isCompositionVerified: true,
  };

  it('satisfies agreement eligibility when both target and sources are verified and all validations pass', () => {
    const result = canEligibleMergeRepackAgreement({
      targetGrn: verifiedTarget,
      selectedSources: [verifiedSource],
    });
    expect(result).toBe(true);
  });

  it('fails agreement eligibility when target GRN has unverified composition', () => {
    const unverifiedTarget: Grn = {
      ...verifiedTarget,
      isCompositionVerified: false,
    };
    const result = canEligibleMergeRepackAgreement({
      targetGrn: unverifiedTarget,
      selectedSources: [verifiedSource],
    });
    expect(result).toBe(false);
  });

  it('fails agreement eligibility when any source GRN has unverified composition', () => {
    const unverifiedSource: Grn = {
      ...verifiedSource,
      isCompositionVerified: false,
    };
    const result = canEligibleMergeRepackAgreement({
      targetGrn: verifiedTarget,
      selectedSources: [verifiedSource, unverifiedSource],
    });
    expect(result).toBe(false);
  });

  it('fails agreement eligibility when target has an active loan hold', () => {
    const result = canEligibleMergeRepackAgreement({
      targetGrn: { ...verifiedTarget, loanStatus: 'TAKEN' },
      selectedSources: [verifiedSource],
    });
    expect(result).toBe(false);

    const resultWithFlag = canEligibleMergeRepackAgreement({
      targetGrn: verifiedTarget,
      selectedSources: [verifiedSource],
      isTargetLoanHold: true,
    });
    expect(resultWithFlag).toBe(false);
  });

  it('fails agreement eligibility when any source has an active loan hold', () => {
    const loanSource: Grn = {
      ...verifiedSource,
      loanStatus: 'TAKEN',
    };
    const result = canEligibleMergeRepackAgreement({
      targetGrn: verifiedTarget,
      selectedSources: [loanSource],
    });
    expect(result).toBe(false);
  });

  it('fails agreement eligibility on commodity mismatch', () => {
    const mismatchSource: Grn = {
      ...verifiedSource,
      commodityId: 'cmd-cotton',
    };
    const result = canEligibleMergeRepackAgreement({
      targetGrn: verifiedTarget,
      selectedSources: [mismatchSource],
    });
    expect(result).toBe(false);
  });

  it('fails agreement eligibility when source is from a future season relative to target', () => {
    const futureSource: Grn = {
      ...verifiedSource,
      date: new Date('2027-03-10'),
    };
    const result = canEligibleMergeRepackAgreement({
      targetGrn: verifiedTarget,
      selectedSources: [futureSource],
    });
    expect(result).toBe(false);
  });

  it('fails agreement eligibility when selected sources list is empty', () => {
    const result = canEligibleMergeRepackAgreement({
      targetGrn: verifiedTarget,
      selectedSources: [],
    });
    expect(result).toBe(false);
  });
});
