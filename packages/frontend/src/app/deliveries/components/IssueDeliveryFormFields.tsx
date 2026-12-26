'use client';

import React from 'react';
import type { Grn, OutwardBagCategory } from '@cold-storage/contracts';
import { resolveHybridAgreement, activeStorageStart, isHybridBagCategory, toOperationalBagType } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { LOADING_LABELS } from '@/components/ui/stateCopy';
import type { useCreateDeliveryForm } from '../hooks/useCreateDeliveryForm';
import { DeliveryBagCompositionFields } from './DeliveryBagCompositionFields';
import { DeliveryTransportFields } from './DeliveryTransportFields';
import { SelectedGrnCard } from './SelectedGrnCard';
import pageStyles from '../page.module.css';

interface IssueDeliveryFormFieldsProps {
  form: ReturnType<typeof useCreateDeliveryForm>;
  onChangeGrn?: () => void;
  onClearLoan?: (grn: Grn) => void;
  canClearLoan?: boolean;
}

export function IssueDeliveryFormFields({
  form,
  onChangeGrn,
  onClearLoan,
  canClearLoan = false,
}: IssueDeliveryFormFieldsProps) {
  const confirmed = Boolean(form.selectedGrn?.hybridRenewals?.length);
  const agreement = form.selectedGrn ? resolveHybridAgreement(form.selectedGrn) : null;
  return (
    <>
      {form.selectedGrn && (
        <SelectedGrnCard
          grn={form.selectedGrn}
          summary={form.grnSummary}
          rentSummary={form.rentSummary}
          onChangeGrn={onChangeGrn ? onChangeGrn : () => void form.handleSelectGrn('')}
          bagType={toOperationalBagType(form.bagCategory)}
          bagCategory={form.bagCategory}
          onBagTypeChange={(bt) => form.setBagCategory(bt as OutwardBagCategory)}
          onBagCategoryChange={form.setBagCategory}
        />
      )}

      {form.isLoanHoldActive && form.selectedGrn && (
        <div id="issue-panel-loan-hold-banner" className={pageStyles.loanHoldBanner} role="alert">
          <strong>⚠️ Outward Blocked — Active Loan Hold Against GRN {form.selectedGrn.grnNumber}</strong>
          <div>This commodity is pledged. Delivery challan generation is strictly blocked until loan is cleared.</div>
          {canClearLoan && onClearLoan && (
            <div className={pageStyles.loanHoldAction}>
              <Button
                id="issue-panel-clear-loan-btn"
                type="button"
                variant="primary"
                size="sm"
                onClick={() => onClearLoan(form.selectedGrn!)}
              >
                Pay / Clear Loan
              </Button>
            </div>
          )}
        </div>
      )}

      {form.loadingGrnSummary || form.rentLoading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.data} />
      ) : (
        form.grnSummary &&
        form.selectedGrn &&
        !form.isLoanHoldActive && (
          <>
            {!form.rateGap && <DeliveryBagCompositionFields
              summary={form.grnSummary}
              bagType={isHybridBagCategory(form.bagCategory) ? 'Hybrid' : (isHybridBagCategory(form.selectedGrn.bagType) ? 'S/B' : form.selectedGrn.bagType)}
              isCompositionVerified={form.selectedGrn.isCompositionVerified}
              rentType={form.selectedGrn.rentType}
              rentMonths={form.billableRentMonths}
              smallBagPrice={form.selectedGrn.smallBagPrice ?? (form.selectedGrn.rentType === 'Monthly' ? form.monthlyCommodityRates?.small : form.seasonalCommodityRates?.small)}
              bigBagPrice={form.selectedGrn.bigBagPrice ?? (form.selectedGrn.rentType === 'Monthly' ? form.monthlyCommodityRates?.big : form.seasonalCommodityRates?.big)}
              bagPrice={form.selectedGrn.bagPrice}
              inwardDate={form.selectedGrn.rentType === 'Seasonal' ? activeStorageStart(form.selectedGrn) : form.selectedGrn.date}
              deliveryDate={form.createDate}
              seasonalRates={form.seasonalCommodityRates}
              monthlyRates={form.monthlyCommodityRates}
              bagCategory={form.bagCategory}
              manualBagPrice={form.manualBagPrice}
              onManualBagPriceChange={form.setManualBagPrice}
              seasonalBagPrice={form.seasonalBagPrice}
              monthlyBagPrice={form.monthlyBagPrice}
              onSeasonalBagPriceChange={confirmed || agreement?.seasonalRate != null ? undefined : form.setSeasonalBagPrice}
              onMonthlyBagPriceChange={confirmed || agreement?.monthlyRate != null ? undefined : form.setMonthlyBagPrice}
              showSeasonalRate={form.rateVisibility.showSeasonalRate}
              showMonthlyRate={form.rateVisibility.showMonthlyRate}
              outwardRent={form.outwardRent} periodRatesByKey={form.periodRatesByKey} monthlyPricing={form.monthlyPricing}
              withdrawal={form.withdrawal}
              onQuantityChange={form.setWithdrawalQuantity}
              onSmallBagsChange={form.setWithdrawalSmallBags}
              onBigBagsChange={form.setWithdrawalBigBags}
              fieldErrors={form.fieldErrors}
              rentSummary={form.rentSummary}
              hamaliRate={form.hamaliRate}
              currentCommodityHamaliRate={form.currentCommodityHamaliRate}
            />}
            <DeliveryTransportFields
              createDate={form.createDate}
              setCreateDate={form.setCreateDate}
              createVehicleNumber={form.createVehicleNumber}
              setCreateVehicleNumber={form.setCreateVehicleNumber}
              createGpNumber={form.createGpNumber}
              setCreateGpNumber={form.setCreateGpNumber}
              createDriverName={form.createDriverName}
              setCreateDriverName={form.setCreateDriverName}
              createWeight={form.createWeight}
              setCreateWeight={form.setCreateWeight}
              createRemarks={form.createRemarks}
              setCreateRemarks={form.setCreateRemarks}
              fieldErrors={form.fieldErrors}
            />
          </>
        )
      )}
    </>
  );
}
