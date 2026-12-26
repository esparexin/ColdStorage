import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const SSOT_CHECK_SCRIPT = path.join(REPO_ROOT, 'scripts/check-governance-ssot.sh');

function copyGovernanceFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coldstorage-ssot-test-'));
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
    'scripts/governance-pr-declarations.cjs',
    'scripts/governance-pr-checks.cjs',
    'scripts/governance-pr-outward-lock.cjs',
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

test('SSOT integrity: rejects AGENTS.md bloat, weakened PR governance checks, and weakened CODEOWNERS', () => {
  const fixture = copyGovernanceFixture();
  try {
    const agentsPath = path.join(fixture, 'AGENTS.md');
    fs.writeFileSync(agentsPath, fs.readFileSync(agentsPath, 'utf8') + '\n'.repeat(110));
    const prChecksPath = path.join(fixture, 'scripts/governance-pr-checks.cjs');
    fs.writeFileSync(
      prChecksPath,
      fs.readFileSync(prChecksPath, 'utf8').replace("AUTHORIZED_OWNER_LOGINS = ['esparexin']", "AUTHORIZED_OWNER_LOGINS = ['anyone']")
    );
    const codeownersPath = path.join(fixture, '.github/CODEOWNERS');
    fs.writeFileSync(
      codeownersPath,
      fs.readFileSync(codeownersPath, 'utf8').replace('.agents/rules/ @esparexin', '.agents/rules/ @other')
    );
    const res = runSsotCheck(fixture);
    assert.notEqual(res.status, 0);
    assert.match(res.output, /AGENTS\.md exceeds concise entry-point limit/);
    assert.match(res.output, /PR governance guard missing or weakened/);
    assert.match(res.output, /Required owner guard missing in \.github\/CODEOWNERS/);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
