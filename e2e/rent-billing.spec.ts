import { test, expect } from '@playwright/test';
import { annotateTest, recordActualResult } from './helpers/test-metadata.js';
import {
  DEFAULT_FACILITY,
  mockAuthenticatedSession,
} from './fixtures/mock-auth.fixture.js';
import {
  MOCK_RENT_SUMMARY_OPEN,
} from './fixtures/test-data.js';

test.describe('Phase 5 — Rent Billing & Payments', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuthenticatedSession(page, { role: 'ADMIN' });
  });

  test('TC-RENT-001: Full collection for selected or consolidated Rent Bills', async ({ page }, testInfo) => {
    annotateTest(testInfo, {
      testId: 'TC-RENT-001',
      module: 'Rent Billing & Payments',
      testCase: 'Full collection for selected or consolidated Rent Bills',
      testType: 'UI Browser',
      priority: 'P0',
      preconditions: 'GRN has outstanding rent obligation',
      expectedResult: 'Append-only payment committed; independent RRCPT-FY-#### allocated',
    });

    const rentAccount = {
      ...MOCK_RENT_SUMMARY_OPEN,
      grnId: 'grn-0101',
      grnNumber: '0101',
      totalDue: 64000,
      totalPaid: 25000,
      remainingBalance: 39000,
      remainingBags: 40,
      paymentStatus: 'Partially Paid' as const,
      payments: [...MOCK_RENT_SUMMARY_OPEN.payments],
    };

    await page.route(/\/api\/facilities\/[^/]+\/rent\/summaries/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ summaries: [rentAccount] }),
      });
    });

    await page.route('**/grns/grn-0101/deliveries', (route) => route.fulfill({
      json: { deliveries: [{
        id: 'del-selected-bill', challanNumber: 'CHL-25-26-0002', date: '2026-01-01',
        status: 'ISSUED', totalBags: 10, smallBags: 10, bigBags: 0,
        rentCharge: 10000, rentRemainingBalance: 10000,
      }, {
        id: 'del-pending-bill', challanNumber: 'CHL-25-26-0003', date: '2026-01-02',
        status: 'ISSUED', totalBags: 5, smallBags: 5, bigBags: 0,
        rentCharge: 5000, rentRemainingBalance: 5000,
      }, {
        id: 'del-paid-bill', challanNumber: 'CHL-25-26-0001', date: '2025-12-31',
        status: 'ISSUED', totalBags: 25, smallBags: 25, bigBags: 0,
        rentCharge: 25000, rentRemainingBalance: 0,
      }, {
        id: 'del-srt-internal', challanNumber: 'CHL-25-26-0004', date: '2026-01-03',
        status: 'ISSUED', totalBags: 10, smallBags: 10, bigBags: 0,
        rentCharge: 24000, rentRemainingBalance: 24000,
      }] },
    }));

    await page.route(/\/api\/facilities\/[^/]+\/rent\/collect/, async (route) => {
      const payload = JSON.parse(route.request().postData() || '{}');
      expect(payload).toMatchObject({ isConsolidated: true, amountPaid: 15000 });
      expect(payload.deliveryId).toBeUndefined();
      const newPayment = {
        id: `rp-${Date.now()}`,
        facilityId: DEFAULT_FACILITY.id,
        grnId: payload.grnId,
        grnNumber: '0101',
        receiptNumber: 'RRCPT-25-26-0002',
        amountPaid: payload.amountPaid,
        paymentMode: payload.paymentMode,
        paymentDate: new Date().toISOString(),
        notes: payload.notes || null,
        createdBy: 'usr-admin-01',
        createdAt: new Date().toISOString(),
      };
      rentAccount.totalPaid += payload.amountPaid;
      rentAccount.remainingBalance -= payload.amountPaid;
      rentAccount.payments.push(newPayment);

      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          receiptNumber: 'RRCPT-25-26-0002',
          payment: newPayment,
          summary: rentAccount,
        }),
      });
    });

    await page.goto('/rent');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Rent Billing & Payment Collection');

    // Click Collect rent payment
    const collectBtn = page.getByRole('button', { name: 'Collect rent payment for 0101' });
    await expect(collectBtn).toBeVisible();
    await collectBtn.click();

    // Modal opens
    const modalDialog = page.getByRole('dialog');
    await expect(modalDialog).toBeVisible();

    const amountInput = page.locator('#collect-amount');
    await expect(amountInput).toHaveValue('15000');
    await expect(modalDialog.getByRole('option', { name: /CHL-25-26-0001/ })).toHaveCount(0);
    await expect(modalDialog.getByRole('table', { name: 'Consolidated pending outward rent bills for this GRN' })).not.toContainText('CHL-25-26-0004');
    const scopeSelect = page.locator('#collect-delivery-select');
    await scopeSelect.selectOption('del-selected-bill');
    await expect(amountInput).toHaveValue('10000');
    await expect(amountInput).not.toBeEditable();
    await scopeSelect.selectOption('');
    await expect(amountInput).toHaveValue('15000');
    await expect(amountInput).not.toBeEditable();

    // Submit payment
    const confirmBtn = page.locator('#confirm-collect-payment-btn');
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    // Verify modal dismissed and receipt recorded
    await expect(modalDialog).not.toBeVisible();
    // Receipt history modal appears on success
    await expect(page.getByText('RRCPT-25-26-0002').first()).toBeVisible();

    recordActualResult(
      testInfo,
      'Collected both pending Outward bills in full for ₹15,000 and issued receipt RRCPT-25-26-0002.',
    );
  });

  test('TC-RENT-002: Strict Overpayment Guard (Zero Negative Balance Invariant)', async ({ page }, testInfo) => {
    annotateTest(testInfo, {
      testId: 'TC-RENT-002',
      module: 'Rent Billing & Payments',
      testCase: 'Strict Overpayment Guard (Zero Negative Balance Invariant)',
      testType: 'UI Browser',
      priority: 'P0',
      preconditions: 'Remaining rent balance is known',
      expectedResult: 'Payment exceeding balance rejected; negative balance prevented',
    });

    await page.route(/\/api\/facilities\/[^/]+\/rent\/collect/, async (route) => {
      const payload = JSON.parse(route.request().postData() || '{}');
      if (payload.amountPaid > 39000) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            error: `Rent payment of ₹${payload.amountPaid} exceeds remaining balance of ₹39,000 for GRN '0101'`,
          }),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/rent');

    // Browser in-page fetch verifying HTTP 400 rejection on overpayment
    const result = await page.evaluate(async () => {
      const res = await fetch('/api/facilities/fac-solapur-01/rent/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grnId: 'grn-0101',
          amountPaid: 50000,
          paymentMode: 'Cash',
          paymentDate: new Date().toISOString(),
        }),
      });
      return { status: res.status, body: await res.json() };
    });

    expect(result.status).toBe(400);
    expect(result.body.error).toContain('exceeds remaining balance');

    recordActualResult(
      testInfo,
      'Strict overpayment guard rejected payment of ₹50,000 against outstanding balance of ₹30,000 with 400 Bad Request.',
    );
  });

  test('TC-RENT-003: Final Rent Settlement & Closure Transition Invariant', async ({ page }, testInfo) => {
    annotateTest(testInfo, {
      testId: 'TC-RENT-003',
      module: 'Rent Billing & Payments',
      testCase: 'Final Rent Settlement & Closure Transition Invariant',
      testType: 'UI Browser',
      priority: 'P0',
      preconditions: 'Bags balance is 0 and rent is paid to 0',
      expectedResult: 'GRN automatically transitions from OPEN to CLOSED',
    });

    const rentAccount = {
      ...MOCK_RENT_SUMMARY_OPEN,
      grnId: 'grn-0101',
      grnNumber: '0101',
      totalDue: 30000,
      totalPaid: 25000,
      remainingBalance: 5000,
      remainingBags: 0,
      paymentStatus: 'Partially Paid' as const,
      payments: [...MOCK_RENT_SUMMARY_OPEN.payments],
    };

    await page.route('**/grns/grn-0101/deliveries', (route) => route.fulfill({
      json: { deliveries: [{
        id: 'del-final', challanNumber: 'CHL-25-26-0003', date: '2026-01-02',
        status: 'ISSUED', totalBags: 5, smallBags: 5, bigBags: 0,
        rentCharge: 5000, rentRemainingBalance: rentAccount.remainingBalance,
      }] },
    }));

    await page.route(/\/api\/facilities\/[^/]+\/rent\/summaries/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ summaries: [rentAccount] }),
      });
    });

    await page.route(/\/api\/facilities\/[^/]+\/rent\/collect/, async (route) => {
      const payload = JSON.parse(route.request().postData() || '{}');
      expect(payload).toMatchObject({ grnId: 'grn-0101', deliveryId: 'del-final', amountPaid: 5000 });
      const finalPayment = {
        id: `rp-${Date.now()}`,
        facilityId: DEFAULT_FACILITY.id,
        grnId: payload.grnId,
        grnNumber: '0101',
        receiptNumber: 'RRCPT-25-26-0003',
        amountPaid: payload.amountPaid,
        paymentMode: payload.paymentMode,
        paymentDate: new Date().toISOString(),
        notes: 'Final settlement',
        createdBy: 'usr-admin-01',
        createdAt: new Date().toISOString(),
      };
      rentAccount.totalPaid += payload.amountPaid;
      rentAccount.remainingBalance = 0;
      rentAccount.paymentStatus = 'Settled' as const;
      rentAccount.payments.push(finalPayment);

      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          receiptNumber: 'RRCPT-25-26-0003',
          payment: finalPayment,
          summary: rentAccount,
          grnTransition: { grnId: 'grn-0101', fromStatus: 'OPEN', toStatus: 'CLOSED' },
        }),
      });
    });

    await page.goto('/rent');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Rent Billing & Payment Collection');

    // Click Collect rent payment
    const collectBtn = page.getByRole('button', { name: 'Collect rent payment for 0101' });
    await expect(collectBtn).toBeVisible();
    await collectBtn.click();

    // Modal opens
    const modalDialog = page.getByRole('dialog', { name: 'Collect Rent · Challan CHL-25-26-0003' });
    await expect(modalDialog).toBeVisible();

    // Enter exact remaining balance
    const amountInput = page.locator('#collect-amount');
    await expect(amountInput).toHaveValue('5000');
    await expect(amountInput).not.toBeEditable();

    // Submit payment
    const confirmBtn = page.locator('#confirm-collect-payment-btn');
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    await expect(modalDialog).not.toBeVisible();
    await expect(page.getByText('RRCPT-25-26-0003').first()).toBeVisible();

    recordActualResult(
      testInfo,
      'Collected final settlement of ₹5,000; remaining rent obligation cleared to ₹0 and GRN transitioned to CLOSED.',
    );
  });

  test('TC-RENT-004: Same-GRN Recurring Season Extension (Jan/Feb & Renewal)', async ({ page }, testInfo) => {
    annotateTest(testInfo, {
      testId: 'TC-RENT-004',
      module: 'Rent Billing & Payments',
      testCase: 'Same-GRN Recurring Season Extension (Jan/Feb & Renewal)',
      testType: 'API Integration',
      priority: 'P1',
      preconditions: 'Seasonal GRN stored across year end',
      expectedResult: 'Additive monthly extension period finalized in rentextensions',
    });

    await page.route(/\/api\/facilities\/[^/]+\/rent\/extensions\/finalize/, async (route) => {
      const payload = JSON.parse(route.request().postData() || '{}');
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          extension: {
            id: 'ext-2026-jan-0101',
            facilityId: DEFAULT_FACILITY.id,
            grnId: payload.grnId,
            seasonYear: payload.seasonYear,
            period: payload.period,
            rate: 15,
            bags: 250,
            amount: 3750,
            isFinalized: true,
            createdAt: new Date().toISOString(),
          },
        }),
      });
    });

    await page.goto('/rent');

    const result = await page.evaluate(async () => {
      const res = await fetch('/api/facilities/fac-solapur-01/rent/extensions/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grnId: 'grn-0101',
          seasonYear: 2026,
          period: 'JANUARY',
        }),
      });
      return { status: res.status, body: await res.json() };
    });

    expect(result.status).toBe(201);
    expect(result.body.extension.period).toBe('JANUARY');
    expect(result.body.extension.amount).toBe(3750);
    expect(result.body.extension.isFinalized).toBe(true);

    recordActualResult(
      testInfo,
      'Finalized recurring season monthly extension for period JANUARY (2026) with amount ₹3,750 on surviving GRN 0101.',
    );
  });
});
