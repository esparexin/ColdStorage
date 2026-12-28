import { MAX_FUTURE_SKEW_MS, MIN_HISTORICAL_DATE_YMD, toKolkataDateParts } from '@cold-storage/contracts';

/**
 * Canonical operational date-window guardrails.
 *
 * All authorized operational transactions (Inward, Outward, Movements, Repack,
 * Payments, Loan actions, and Commodity Rate effective dates) permanently support
 * historical entry from `2022-01-01` (Asia/Kolkata) onwards while strictly rejecting
 * pre-2022 dates and future dates beyond clock-skew tolerance.
 */
export const CLOCK_SKEW_TOLERANCE_MS = MAX_FUTURE_SKEW_MS;
export const MAX_BACKDATE_DAYS = 30;
export const MAX_HISTORICAL_TESTING_DAYS = 3 * 366;

export function isHistoricalTestingAllowed(): boolean {
  return process.env.ALLOW_HISTORICAL_TESTING_DATES !== 'false';
}

export interface OperationalDateOptions {
  /** Human label used in error messages, e.g. 'Inward', 'Delivery'. */
  label: string;
  enforceFinancialYear?: boolean;
  enforceBackdatingWindow?: boolean;
  now?: Date;
  allowHistoricalTesting?: boolean;
}

export function validateOperationalDate(
  inputDate: string | Date | undefined,
  options: OperationalDateOptions,
): Date {
  const now = options.now ?? new Date();
  const operationalDate = new Date(inputDate ?? now);

  if (Number.isNaN(operationalDate.getTime())) {
    throw new Error(`${options.label} date is not a valid date`);
  }

  if (operationalDate.getTime() > now.getTime() + CLOCK_SKEW_TOLERANCE_MS) {
    throw new Error(`${options.label} date cannot be in the future`);
  }

  const ymd = toKolkataDateParts(operationalDate)?.ymd ?? '';
  if (!ymd || ymd < MIN_HISTORICAL_DATE_YMD) {
    throw new Error(`${options.label} date cannot be earlier than ${MIN_HISTORICAL_DATE_YMD}`);
  }

  return operationalDate;
}

/** Reject an operational event date that predates any participating GRN's receipt date (Asia/Kolkata). */
export function assertDateNotBeforeGrnReceipts(
  eventDate: Date,
  grns: Array<{ date: Date | string; grnNumber: string }>,
  label: string,
): void {
  const eventYmd = toKolkataDateParts(eventDate)?.ymd ?? '';
  for (const grn of grns) {
    const receiptYmd = toKolkataDateParts(grn.date)?.ymd ?? '';
    if (eventYmd && receiptYmd && eventYmd < receiptYmd) {
      throw new Error(`${label} date cannot predate GRN '${grn.grnNumber}' receipt date`);
    }
  }
}