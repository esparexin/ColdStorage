'use client';

import React from 'react';
import { Button } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';

interface GrnSortingStep2HamaliSectionProps {
  isCustomerAgreed: boolean;
  onChangeAgreed: (agreed: boolean) => void;
  submitting: boolean;
}

export function GrnSortingStep2HamaliSection({
  isCustomerAgreed,
  onChangeAgreed,
  submitting,
}: GrnSortingStep2HamaliSectionProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', margin: 'var(--space-2) 0' }}>
      <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-secondary)' }}>
        Hamali Charge Generation *
      </span>
      <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
        <Button
          type="button"
          size="sm"
          variant={isCustomerAgreed ? 'primary' : 'outline'}
          onClick={() => onChangeAgreed(true)}
          disabled={submitting}
        >
          Generate Hamali Charge
        </Button>
        <Button
          type="button"
          size="sm"
          variant={!isCustomerAgreed ? 'primary' : 'outline'}
          onClick={() => onChangeAgreed(false)}
          disabled={submitting}
        >
          Do Not Generate Now
        </Button>
      </div>
      {isCustomerAgreed && (
        <Banner
          message="Hamali charge will be generated now. Once billed, it will not be charged again during Outward Delivery, Merge, Sorting, or Ownership Transfer."
          id="generate-hamali-banner"
        />
      )}
    </div>
  );
}
