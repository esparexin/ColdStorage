import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const SSOT_CHECK_SCRIPT = path.join(REPO_ROOT, 'scripts/check-governance-ssot.sh');
const { evaluatePrGovernance } = require('../governance-pr-checks.cjs');
const ts = require('typescript');

function createCompliantBody(overrides = {}) {
  const fields = {
    scope: 'Refactor internal helper without changing any business calculations',
    classification: 'ARCHITECTURAL DEFECT',
    impact: 'NONE',
    before: 'Helper logic duplicated across two controller files.',
    after: 'Helper logic centralized with identical inputs, outputs, and rounding.',
    evidence: 'docs/00-p0-lock.md §3 and parity unit tests verify identical outputs.',
    checksRun: 'npm run hygiene, npm run line-budget, npm run build',
    mockedVsReal: 'Mocked DangerJS unit tests + real bash SSOT checks against isolated temp fixtures.',
    implApproval: 'Explicit owner scope approval recorded prior to edit.',
    reqApproval: 'N/A — pure centralization preserving verified behavior',
    finalAcceptance: 'Pending (AWAITING OWNER ACCEPTANCE)',
    mergeAuth: 'Pending explicit owner authorization',
    deployAuth: 'Pending explicit owner authorization',
    risks: 'No runtime risk; requires GitHub branch protection activation by repository admin.',
    ...overrides,
  };

  return `<!-- Governance SSOT: .agents/rules/architecture-and-business-logic-protection.md -->

## Approved Task Scope
- **Task / PR Scope**: ${fields.scope}

## Finding Classification
- **Classification**: ${fields.classification}

## Business Behavior Impact
- **Impact**: ${fields.impact}

## Before-and-After Behavior
- **Before**: ${fields.before}
- **After**: ${fields.after}

## Business Requirement Evidence
- **Evidence**: ${fields.evidence}

## Verification Results
- **Checks Run**: ${fields.checksRun}
- **Mocked vs Real Integration Testing**: ${fields.mockedVsReal}

## Approval & Authorization References
- **Owner Implementation Approval**: ${fields.implApproval}
- **Business Requirement Approval**: ${fields.reqApproval}
- **Final Owner Acceptance**: ${fields.finalAcceptance}
- **Merge Authorization**: ${fields.mergeAuth}
- **Deployment Authorization**: ${fields.deployAuth}

## Remaining Risks & Limitations
- **Risks / Limitations**: ${fields.risks}
`;
}

function copyGovernanceFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coldstorage-gov-test-'));
  const relFiles = [
    '.agents/rules/architecture-and-business-logic-protection.md',
    '.agents/rules/strict-evidence-and-zero-assumptions.md',
    '.agents/rules/anti-overengineering-and-form-integrity.md',
    '.agents/rules/cold-storage-ground-reality-and-anti-speculation.md',
    '.agents/rules/seasonal-hamali-accounting-lock.md',
    '.agents/rules/shared-component-reuse.md',
    '.agents/rules/ui-ssot.md',
    'AGENTS.md',
    'ARCHITECTURE.md',
    'docs/00-p0-lock.md',
    'docs/governance/exception-approvals.md',
    'dangerfile.ts',
    'scripts/governance-pr-checks.cjs',
    'scripts/hygiene-audit.sh',
    'scripts/check-line-budget.sh',
    'scripts/line-budget-baseline.json',
    'scripts/check-seasonal-hamali-lock.sh',
    'scripts/check-anti-speculation.sh',
    'scripts/check-governance-ssot.sh',
    '.github/CODEOWNERS',
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.github/workflows/coldstorage-ci.yml',
    '.github/workflows/governance-health-check.yml',
    '.github/workflows/dangerjs-governance.yml',
    '.github/workflows/backend-governance.yml',
  ];

  for (const rel of relFiles) {
    const src = path.join(REPO_ROOT, rel);
    const dst = path.join(tmpDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  return tmpDir;
}

function runSsotCheck(rootDir) {
  try {
    const stdout = execFileSync('bash', [SSOT_CHECK_SCRIPT], {
      env: { ...process.env, COLDSTORAGE_ROOT: rootDir },
      encoding: 'utf8',
    });
    return { status: 0, output: stdout };
  } catch (err) {
    return { status: err.status ?? 1, output: `${err.stdout || ''}\n${err.stderr || ''}` };
  }
}

test('SSOT integrity: positive check passes on live repository', () => {
  const res = runSsotCheck(REPO_ROOT);
  assert.equal(res.status, 0, res.output);
  assert.match(res.output, /\[PASS\] Governance SSOT/);
});

test('SSOT integrity: rejects missing SSOT file', () => {
  const fixture = copyGovernanceFixture();
  try {
    fs.rmSync(path.join(fixture, '.agents/rules/architecture-and-business-logic-protection.md'));
    const res = runSsotCheck(fixture);
    assert.notEqual(res.status, 0);
    assert.match(res.output, /Canonical governance SSOT missing/);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('SSOT integrity: rejects empty SSOT file', () => {
  const fixture = copyGovernanceFixture();
  try {
    fs.writeFileSync(path.join(fixture, '.agents/rules/architecture-and-business-logic-protection.md'), '');
    const res = runSsotCheck(fixture);
    assert.notEqual(res.status, 0);
    assert.match(res.output, /Canonical governance SSOT is empty/);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('SSOT integrity: rejects missing canonical references in AGENTS.md and ARCHITECTURE.md', () => {
  const fixture = copyGovernanceFixture();
  try {
    const agentsPath = path.join(fixture, 'AGENTS.md');
    fs.writeFileSync(
      agentsPath,
      fs.readFileSync(agentsPath, 'utf8').replaceAll('architecture-and-business-logic-protection.md', 'removed-ref.md')
    );
    const archPath = path.join(fixture, 'ARCHITECTURE.md');
    fs.writeFileSync(
      archPath,
      fs.readFileSync(archPath, 'utf8').replaceAll('architecture-and-business-logic-protection.md', 'removed-ref.md')
    );
    const res = runSsotCheck(fixture);
    assert.notEqual(res.status, 0);
    assert.match(res.output, /AGENTS\.md missing reference/);
    assert.match(res.output, /ARCHITECTURE\.md missing reference/);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('SSOT integrity: rejects unauthorized governance weakening', () => {
  const fixture = copyGovernanceFixture();
  try {
    const ssotPath = path.join(fixture, '.agents/rules/architecture-and-business-logic-protection.md');
    fs.writeFileSync(
      ssotPath,
      fs.readFileSync(ssotPath, 'utf8').replace('Business correctness takes absolute priority', 'Speed takes priority')
    );
    const hamaliRule = path.join(fixture, '.agents/rules/seasonal-hamali-accounting-lock.md');
    fs.writeFileSync(
      hamaliRule,
      fs.readFileSync(hamaliRule, 'utf8').replaceAll('CONFIRM_UNLOCK_HAMALI_2026', 'REMOVED_LOCK')
    );
    const budgetScript = path.join(fixture, 'scripts/check-line-budget.sh');
    fs.writeFileSync(
      budgetScript,
      fs.readFileSync(budgetScript, 'utf8').replace('"page_shell": 100', '"page_shell": 999')
    );
    const res = runSsotCheck(fixture);
    assert.notEqual(res.status, 0);
    assert.match(res.output, /Mandatory SSOT requirement missing or weakened/);
    assert.match(res.output, /CONFIRM_UNLOCK_HAMALI_2026 lock removed/);
    assert.match(res.output, /Line-budget tier threshold altered/);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('DangerJS governance: positive compliant PR with trusted review passes', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody(),
      additions: 40,
      deletions: 10,
      userLogin: 'contributor-agent',
      headSha: 'abc1234',
    },
    git: {
      modifiedFiles: ['packages/backend/src/modules/grn/grn.service.ts', 'packages/backend/src/__tests__/grn.test.ts'],
      createdFiles: [],
      deletedFiles: [],
      baselineIncreased: false,
    },
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.deepEqual(result.failures, []);
});

test('DangerJS governance: positive compliant CONFIRMED business change with requirement approval & trusted review passes', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody({
        classification: 'BUSINESS LOGIC DEFECT',
        impact: 'CONFIRMED',
        before: 'Previous behavior calculated wrong field.',
        after: 'Updated behavior aligns with approved requirement.',
        evidence: 'Owner confirmed requirement in issue #999 and docs/00-p0-lock.md.',
        reqApproval: 'Owner approved business requirement update in issue #999.',
      }),
      additions: 25,
      deletions: 5,
      userLogin: 'contributor-agent',
      headSha: 'head999',
    },
    git: {
      modifiedFiles: ['packages/contracts/src/grn.ts', 'packages/contracts/src/grn.test.ts'],
      createdFiles: [],
      deletedFiles: [],
      baselineIncreased: false,
    },
    reviews: [{ state: 'APPROVED', commitId: 'head999', userLogin: 'esparexin', isBot: false }],
  });
  assert.deepEqual(result.failures, []);
});

test('DangerJS governance: rejects missing business-impact declaration', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody({ impact: '' }),
      additions: 10,
      deletions: 2,
      userLogin: 'contributor-agent',
      headSha: 'abc1234',
    },
    git: { modifiedFiles: ['README.md'], createdFiles: [], deletedFiles: [] },
    reviews: [],
  });
  assert.ok(result.failures.some((f) => f.includes('Business Behavior Impact')));
});

test('DangerJS governance: rejects invalid business-impact classification', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody({ impact: 'LOW_RISK' }),
      additions: 10,
      deletions: 2,
      userLogin: 'contributor-agent',
      headSha: 'abc1234',
    },
    git: { modifiedFiles: ['README.md'], createdFiles: [], deletedFiles: [] },
    reviews: [],
  });
  assert.ok(result.failures.some((f) => f.includes('strictly one of: NONE, POTENTIAL, CONFIRMED, UNKNOWN')));
});

test('DangerJS governance: rejects protected business changes without required trusted review', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody(),
      additions: 20,
      deletions: 5,
      userLogin: 'contributor-agent',
      headSha: 'abc1234',
    },
    git: {
      modifiedFiles: ['packages/backend/src/modules/inventory/inventory.service.ts', 'packages/backend/src/__tests__/inventory.test.ts'],
      createdFiles: [],
      deletedFiles: [],
    },
    reviews: [],
  });
  assert.ok(result.failures.some((f) => f.includes('trusted GitHub `APPROVED` review')));
});

test('DangerJS governance: rejects self-asserted approval without trusted review evidence and rejects self-review', () => {
  const checkboxOnly = evaluatePrGovernance({
    pr: {
      body: createCompliantBody({ mergeAuth: 'Approved' }) + '\n- [x] Owner Approved\n',
      additions: 5,
      deletions: 2,
      userLogin: 'contributor-agent',
      headSha: 'abc1234',
    },
    git: {
      modifiedFiles: ['packages/contracts/src/grn.ts', 'packages/contracts/src/grn.test.ts'],
      createdFiles: [],
      deletedFiles: [],
    },
    reviews: [],
  });
  assert.ok(checkboxOnly.failures.some((f) => f.includes('asserts owner approval without trusted GitHub')));

  const selfReview = evaluatePrGovernance({
    pr: {
      body: createCompliantBody(),
      additions: 5,
      deletions: 2,
      userLogin: 'esparexin',
      headSha: 'abc1234',
    },
    git: {
      modifiedFiles: ['packages/contracts/src/grn.ts', 'packages/contracts/src/grn.test.ts'],
      createdFiles: [],
      deletedFiles: [],
    },
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(selfReview.failures.some((f) => f.includes('Self-approval by PR author is not valid')));
});

test('DangerJS governance: rejects stale approval after new commit', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody(),
      additions: 15,
      deletions: 3,
      userLogin: 'contributor-agent',
      headSha: 'new-commit-sha',
    },
    git: {
      modifiedFiles: ['packages/backend/src/modules/rent/rent.service.ts', 'packages/backend/src/__tests__/rent.test.ts'],
      createdFiles: [],
      deletedFiles: [],
    },
    reviews: [{ state: 'APPROVED', commitId: 'old-commit-sha', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(result.failures.some((f) => f.includes('Stale approval detected')));
});

test('DangerJS governance: rejects unauthorized governance bypass and locked Delivery/Hamali change', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody(),
      additions: 10,
      deletions: 40,
      userLogin: 'contributor-agent',
      headSha: 'abc1234',
    },
    git: {
      modifiedFiles: [
        'packages/contracts/src/seasonal-periods.ts',
        'packages/contracts/src/seasonal-periods.test.ts',
        'scripts/line-budget-baseline.json',
      ],
      createdFiles: [],
      deletedFiles: ['.agents/rules/ui-ssot.md'],
      baselineIncreased: true,
    },
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(result.failures.some((f) => f.includes('Unauthorized deletion of protected governance file')));
  assert.ok(result.failures.some((f) => f.includes('CONFIRM_UNLOCK_HAMALI_2026')));
  assert.ok(result.failures.some((f) => f.includes('line-budget-baseline.json` added new entries or increased')));
});

test('DangerJS governance: rejects missing verification evidence and NONE without parity tests', () => {
  const result = evaluatePrGovernance({
    pr: {
      body: createCompliantBody({ checksRun: '', mockedVsReal: '' }),
      additions: 20,
      deletions: 2,
      userLogin: 'contributor-agent',
      headSha: 'abc1234',
    },
    git: {
      modifiedFiles: ['packages/backend/src/modules/grn/grn.service.ts'],
      createdFiles: [],
      deletedFiles: [],
    },
    reviews: [{ state: 'APPROVED', commitId: 'abc1234', userLogin: 'esparexin', isBot: false }],
  });
  assert.ok(result.failures.some((f) => f.includes('Checks Run')));
  assert.ok(result.failures.some((f) => f.includes('Mocked vs Real Integration Testing')));
  assert.ok(result.failures.some((f) => f.includes('Protected business code was modified without corresponding test coverage')));
});

test('Dangerfile TypeScript entrypoint compiles and forwards failures/warnings to DangerJS runtime', async () => {
  const dangerSource = fs.readFileSync(path.join(REPO_ROOT, 'dangerfile.ts'), 'utf8');
  const transpiled = ts.transpileModule(dangerSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const emitted = { fail: [], warn: [], message: [] };
  const mockDangerModule = {
    danger: {
      git: {
        modified_files: ['packages/contracts/src/grn.ts'],
        created_files: [],
        deleted_files: [],
        head: 'abc1234',
        JSONDiffForFile: async () => ({}),
      },
      github: {
        pr: {
          body: 'too short',
          additions: 10,
          deletions: 1,
          user: { login: 'contributor-agent' },
          head: { sha: 'abc1234' },
        },
        reviews: [],
      },
    },
    fail: (txt) => emitted.fail.push(txt),
    warn: (txt) => emitted.warn.push(txt),
    message: (txt) => emitted.message.push(txt),
  };

  const sandboxRequire = (id) => {
    if (id === 'danger') return mockDangerModule;
    if (id.startsWith('.')) return require(path.resolve(REPO_ROOT, id));
    return require(id);
  };

  const moduleObj = { exports: {} };
  const wrapped = `(function(exports, require, module) {\n${transpiled}\n})`;
  const runner = vm.runInThisContext(wrapped, { filename: 'dangerfile.ts' });
  runner(moduleObj.exports, sandboxRequire, moduleObj);

  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.ok(emitted.fail.length > 0, 'Expected compiled dangerfile.ts to emit blocking fail() violations');
});
