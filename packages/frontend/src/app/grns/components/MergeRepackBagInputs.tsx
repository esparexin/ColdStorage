'use client';

import React from 'react';
import { toOperationalBagType, type OperationalBagType, type RentType } from '@cold-storage/contracts';
import { Input, Select } from '@/components/ui';
import lotStyles from './MergeLotCard.module.css';

interface MergeRepackBagInputsProps {
  idPrefix?: string;
  preserveAgreement?: boolean;
  repackBagType: OperationalBagType;
  onRepackBagTypeChange: (type: OperationalBagType) => void;
  repackSmall: number | '';
  onRepackSmallChange: (val: number | '') => void;
  repackBig: number | '';
  onRepackBigChange: (val: number | '') => void;
  repackQuantity: number | '';
  onRepackQuantityChange: (val: number | '') => void;
  repackSeasonalBagPrice: number | '';
  onRepackSeasonalBagPriceChange: (val: number | '') => void;
  repackMonthlyBagPrice: number | '';
  onRepackMonthlyBagPriceChange: (val: number | '') => void;
  targetSmallRate: number;
  targetBigRate: number;
  targetGrnRentType: RentType;
  submitting: boolean;
}

const parseNumOrEmpty = (raw: string, float = false): number | '' => {
  if (raw === '') return '';
  return float ? parseFloat(raw) : parseInt(raw, 10);
};

export function MergeRepackBagInputs(props: MergeRepackBagInputsProps) {
  const {
    idPrefix = 'repack',
    repackBagType, onRepackBagTypeChange,
    repackSmall, onRepackSmallChange, repackBig, onRepackBigChange,
    repackQuantity, onRepackQuantityChange,
    repackSeasonalBagPrice, onRepackSeasonalBagPriceChange,
    repackMonthlyBagPrice, onRepackMonthlyBagPriceChange,
    targetSmallRate, targetBigRate, targetGrnRentType, submitting,
  } = props;

  return (
    <>
      <Select
        id={`${idPrefix}-bag-type-select`}
        label="Bag Type"
        value={toOperationalBagType(repackBagType)}
        onChange={(e) => onRepackBagTypeChange(e.target.value as OperationalBagType)}
        disabled={submitting || props.preserveAgreement}
      >
        <option value="S/B">S/B (Small &amp; Big)</option>
        <option value="Hybrid">Hybrid</option>
      </Select>

      {repackBagType === 'S/B' ? (
        <div className={lotStyles.flexRowGap2}>
          <div className={lotStyles.flex1}>
            <Input id={`${idPrefix}-small-step4`} label={`Repacked Small Bags * (₹${targetSmallRate}/bag)`} type="number" min={0} placeholder="Small Bags" value={repackSmall} onChange={(e) => onRepackSmallChange(parseNumOrEmpty(e.target.value))} disabled={submitting} required />
          </div>
          <div className={lotStyles.flex1}>
            <Input id={`${idPrefix}-big-step4`} label={`Repacked Big Bags * (₹${targetBigRate}/bag)`} type="number" min={0} placeholder="Big Bags" value={repackBig} onChange={(e) => onRepackBigChange(parseNumOrEmpty(e.target.value))} disabled={submitting} required />
          </div>
        </div>
      ) : (
        <>
          <Input id={`${idPrefix}-hybrid-quantity-step4`} label="Repacked Hybrid Bags *" type="number" min={1} placeholder="e.g. 35" value={repackQuantity} onChange={(e) => onRepackQuantityChange(parseNumOrEmpty(e.target.value))} disabled={submitting} required />
          {!props.preserveAgreement && <div className={lotStyles.flexRowGap2}>
            {targetGrnRentType !== 'Monthly' && (
              <div className={lotStyles.flex1}>
                <Input id={`${idPrefix}-seasonal-rate-step4`} label="Seasonal Rate (₹/bag)" type="number" min={0} placeholder="0.00" value={repackSeasonalBagPrice} onChange={(e) => onRepackSeasonalBagPriceChange(parseNumOrEmpty(e.target.value, true))} disabled={submitting} />
              </div>
            )}
            <div className={lotStyles.flex1}>
              <Input id={`${idPrefix}-monthly-rate-step4`} label="Monthly Rate (₹/bag)" type="number" min={0} placeholder="0.00" value={repackMonthlyBagPrice} onChange={(e) => onRepackMonthlyBagPriceChange(parseNumOrEmpty(e.target.value, true))} disabled={submitting} />
            </div>
          </div>}
        </>
      )}
    </>
  );
}
