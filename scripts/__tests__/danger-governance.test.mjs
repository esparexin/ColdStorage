import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const { evaluatePrGovernance } = require('../governance-pr-checks.cjs');

function body(overrides = {}) {
  const f = {
    scope: 'Refactor internal helper preserving behavior',
    classification: 'ARCHITECTURAL DEFECT',
    impact: 'NONE',
    before: 'Helper duplicated in two handlers.',
    after: 'Helper centralized with identical outputs.',
    evidence: 'docs/00-p0-lock.md and parity unit tests.',
    checksRun: 'npm run hygiene, npm run line-budget, npm run build',
    mockedVsReal: 'Mocked DangerJS unit tests + real bash SSOT fixture checks.',
    financialVerify: 'Technical (build/lint), Functional (GRN parity), Financial (persisted records, Rent/Hamali, totals, historical rate preservation verified on isolated test DB).',
    implApproval: 'Explicit owner scope approval recorded prior to edit.',
    reqApproval: 'N/A — pure centralization preserving verified behavior',
    finalAcceptance: 'Pending (AWAITING OWNER ACCEPTANCE)',
    mergeAuth: 'Pending explicit owner authorization',
    deployAuth: 'Pending explicit owner authorization',
    risks: 'No runtime risk; requires GitHub branch protection activation by admin.',
    ...overrides,
  };
  return [
    '## Approved Task Scope', `- **Task / PR Scope**: ${f.scope}`,
    '## Finding Classification', `- **Classification**: ${f.classification}`,
    '## Business Behavior Impact', `- **Impact**: ${f.impact}`,
    '## Before-and-After Behavior', `- **Before**: ${f.before}`, `- **After**: ${f.after}`,
    '## Business Requirement Evidence', `- **Evidence**: ${f.evidence}`,
    '## Verification Results', `- **Checks Run**: ${f.checksRun}`, `- **Mocked vs Real Integration Testing**: ${f.mockedVsReal}`, `- **Financial & Historical Billing Verification**: ${f.financialVerify}`,
    '## Approval & Authorization References',
    `- **Owner Implementation Approval**: ${f.implApproval}`,
    `- **Business Requirement Approval**: ${f.reqApproval}`,
    `- **Final Owner Acceptance**: ${f.finalAcceptance}`,
    `- **Merge Authorization**: ${f.mergeAuth}`,
    `- **Deployment Authorization**: ${f.deployAuth}`,
    '## Remaining Risks & Limitations', `- **Risks / Limitations**: ${f.risks}`,
  ].join('\n');
}

const basePr = (over = {}) => ({ body: body(), additions: 20, deletions: 5, userLogin: 'contributor-agent', headSha: 'abc1234', ...over });
const baseGit = (over = {}) => ({
  modifiedFiles: ['packages/backend/src/modules/grn/grn.service.ts', 'packages/backend/src/__tests__/grn.test.ts'],
  createdFiles: [], deletedFiles: [], baselineIncreased: false, ...over,
});

test('positive: contributor PR with authorized owner approval passes', () => {
  const res = evaluatePrGovernance({
    pr: basePr(), git: baseGit(),
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.deepEqual(res.failures, []);
});

test('positive: CONFIRMED business change with requirement approval and authorized review passes', () => {
  const res = evaluatePrGovernance({
    pr: basePr({
      body: body({
        classification: 'BUSINESS LOGIC DEFECT', impact: 'CONFIRMED',
        before: 'Previous formula differed.', after: 'Updated to approved rule.',
        evidence: 'Owner decision in issue #999.', reqApproval: 'Owner approved in issue #999.',
      }),
    }),
    git: baseGit({ modifiedFiles: ['packages/contracts/src/grn.ts', 'packages/contracts/src/grn.test.ts'] }),
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.deepEqual(res.failures, []);
});

test('positive: single-maintainer sole owner PR avoids self-approval deadlock while keeping CI/acceptance gates', () => {
  const res = evaluatePrGovernance({
    pr: basePr({ userLogin: 'esparexin' }),
    git: baseGit(),
    reviews: [],
  });
  assert.deepEqual(res.failures, []);
  assert.ok(res.messages.some((m) => m.includes('Single-maintainer mode')));
});

test('negative: rejects missing or invalid business-impact declaration', () => {
  const missing = evaluatePrGovernance({ pr: basePr({ body: body({ impact: '' }) }), git: baseGit({ modifiedFiles: ['README.md'] }), reviews: [] });
  const invalid = evaluatePrGovernance({ pr: basePr({ body: body({ impact: 'LOW_RISK' }) }), git: baseGit({ modifiedFiles: ['README.md'] }), reviews: [] });
  assert.ok(missing.failures.some((f) => f.includes('Business Behavior Impact')));
  assert.ok(invalid.failures.some((f) => f.includes('strictly one of: NONE, POTENTIAL, CONFIRMED, UNKNOWN')));
});

test('negative: rejects unauthorized non-self reviewer approval', () => {
  const res = evaluatePrGovernance({
    pr: basePr(), git: baseGit(),
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'random-collaborator', isBot: false }],
  });
  assert.ok(res.failures.some((f) => f.includes('non-authorized reviewer')));
  assert.ok(res.failures.some((f) => f.includes('authorized GitHub `APPROVED` review')));
});

test('negative: rejects dismissed approval and subsequent CHANGES_REQUESTED after APPROVED on same SHA', () => {
  const dismissed = evaluatePrGovernance({
    pr: basePr(), git: baseGit(),
    reviews: [
      { state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false },
      { state: 'DISMISSED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false },
    ],
  });
  assert.ok(dismissed.failures.some((f) => f.includes('dismissed')));

  const changesRequested = evaluatePrGovernance({
    pr: basePr({ userLogin: 'esparexin' }), git: baseGit(),
    reviews: [
      { state: 'APPROVED', commitId: 'abc1234', userLogin: 'reviewer2', isBot: false },
      { state: 'CHANGES_REQUESTED', commitId: 'abc1234', userLogin: 'reviewer2', isBot: false },
    ],
  });
  assert.ok(changesRequested.failures.some((f) => f.includes('CHANGES_REQUESTED')));
});

test('negative: rejects stale approval, self-review, self-asserted checkboxes, and missing review metadata', () => {
  const stale = evaluatePrGovernance({
    pr: basePr({ headSha: 'new-sha' }), git: baseGit(),
    reviews: [{ state: 'APPROVED', commitId: 'old-sha', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(stale.failures.some((f) => f.includes('Stale approval detected')));

  const selfApprove = evaluatePrGovernance({
    pr: basePr({ userLogin: 'esparexin' }), git: baseGit(),
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(selfApprove.failures.some((f) => f.includes('Self-approval')));

  const checkbox = evaluatePrGovernance({
    pr: basePr({ body: body({ mergeAuth: 'Approved' }) + '\n- [x] Owner Approved\n' }),
    git: baseGit(), reviews: [],
  });
  assert.ok(checkbox.failures.some((f) => f.includes('asserts owner approval without trusted GitHub')));

  const missingMeta = evaluatePrGovernance({
    pr: basePr({ userLogin: '' }), git: baseGit(),
    reviewMetadataAvailable: false, reviews: [],
  });
  assert.ok(missingMeta.failures.some((f) => f.includes('Incomplete GitHub PR/review metadata')));
});

test('negative: rejects governance deletion, locked Delivery/Hamali edit, baseline growth, and missing verification/tests', () => {
  const res = evaluatePrGovernance({
    pr: basePr({ body: body({ checksRun: '', mockedVsReal: '' }) }),
    git: baseGit({
      modifiedFiles: ['packages/contracts/src/seasonal-periods.ts', 'scripts/line-budget-baseline.json'],
      deletedFiles: ['.agents/rules/ui-ssot.md'],
      baselineIncreased: true,
    }),
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(res.failures.some((f) => f.includes('Unauthorized deletion of protected governance file')));
  assert.ok(res.failures.some((f) => f.includes('CONFIRM_UNLOCK_HAMALI_2026')));
  assert.ok(res.failures.some((f) => f.includes('line-budget-baseline.json` added new entries')));
  assert.ok(res.failures.some((f) => f.includes('Checks Run')));
  assert.ok(res.failures.some((f) => f.includes('Mocked vs Real Integration Testing')));
  assert.ok(res.failures.some((f) => f.includes('Protected business code was modified without corresponding test coverage')));
});

test('Dangerfile TypeScript entrypoint compiles and emits blocking fail() violations', async (t) => {
  let ts;
  try {
    ts = require('typescript');
  } catch {
    t.skip('typescript package not installed in no-install hygiene job');
    return;
  }
  const src = fs.readFileSync(path.join(REPO_ROOT, 'dangerfile.ts'), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const emitted = { fail: [] };
  const mockDanger = {
    danger: {
      git: { modified_files: ['packages/contracts/src/grn.ts'], created_files: [], deleted_files: [], head: 'abc1234', JSONDiffForFile: async () => ({}) },
      github: { pr: { body: 'short', additions: 10, deletions: 1, user: { login: 'contributor-agent' }, head: { sha: 'abc1234' } }, reviews: [] },
    },
    fail: (t) => emitted.fail.push(t), warn: () => {}, message: () => {},
  };
  const mod = { exports: {} };
  vm.runInThisContext(`(function(exports, require, module) {\n${js}\n})`, { filename: 'dangerfile.ts' })(
    mod.exports, (id) => (id === 'danger' ? mockDanger : id.startsWith('.') ? require(path.resolve(REPO_ROOT, id)) : require(id)), mod
  );
  await new Promise((r) => setTimeout(r, 25));
  assert.ok(emitted.fail.length > 0);
});

test('positive & negative: Financial & Historical Billing Verification required for financial paths, N/A allowed only for non-financial paths', () => {
  const nonFinancial = evaluatePrGovernance({
    pr: basePr({ body: body({ financialVerify: 'N/A — non-financial scope' }) }),
    git: baseGit({ modifiedFiles: ['README.md'] }),
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.deepEqual(nonFinancial.failures, []);

  const financialWithNa = evaluatePrGovernance({
    pr: basePr({ body: body({ financialVerify: 'N/A — skipped' }) }),
    git: baseGit({ modifiedFiles: ['packages/backend/src/modules/rent/rent.service.ts', 'packages/backend/src/__tests__/rent.test.ts'] }),
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(financialWithNa.failures.some((f) => f.includes('Financial & Historical Billing Verification` cannot be N/A')));

  const financialMissing = evaluatePrGovernance({
    pr: basePr({ body: body({ financialVerify: '' }) }),
    git: baseGit({ modifiedFiles: ['README.md'] }),
    reviews: [],
  });
  assert.ok(financialMissing.failures.some((f) => f.includes('Missing required `Financial & Historical Billing Verification`')));
});

test('Physical Outward freeze survives sole-owner mode, old unlock code and review', () => {
  const paths = [
    'packages/frontend/src/app/deliveries/components/outwardRentBreakdownRows.helper.ts',
    'packages/frontend/src/app/rent/components/GatePassRentBillCard.tsx',
    'packages/backend/src/modules/delivery/handlers/create-delivery.handler.ts',
    'packages/backend/src/routes/delivery.routes.ts',
    'packages/backend/src/database/models/delivery-challan.model.ts',
    'packages/backend/src/modules/documents/templates/challan.template.ts',
    'packages/backend/src/modules/inventory/ledger-balance.ts',
    'packages/contracts/src/monthly-boundary-pricing.ts',
    'packages/contracts/src/seasonal-periods.ts',
    'packages/backend/src/__tests__/delivery-outward-rent.test.ts',
    'packages/backend/src/__tests__/phase2e1-repack-hamali-parity.test.ts',
    'packages/backend/src/__tests__/pr-b3-delivery-reconciliation-and-receipts.test.ts',
    'packages/backend/src/__tests__/merge-live-subscription-hamali-cash-memo.test.ts',
    'packages/backend/src/database/migrations/change.ts',
  ];
  for (const file of paths) {
    const approved = evaluatePrGovernance({
      pr: basePr({ body: body({ scope: 'CONFIRM_UNLOCK_HAMALI_2026' }) }),
      git: baseGit({ createdFiles: [file] }),
      reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
    });
    assert.ok(approved.failures.some(f => f.includes('Physical Outward')));
    for (const change of ['modifiedFiles', 'createdFiles', 'deletedFiles']) {
      const result = evaluatePrGovernance({
        pr: basePr({ userLogin: 'esparexin', body: body({ scope: 'CONFIRM_UNLOCK_HAMALI_2026' }) }),
        git: baseGit({ [change]: [file] }), reviews: [],
      });
      assert.ok(result.failures.some(f => f.includes('Physical Outward') && f.includes(file)));
    }
  }
});
