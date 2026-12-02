'use strict';

const VALID_CLASSIFICATIONS = [
  'ARCHITECTURAL DEFECT',
  'TECHNICAL DEBT',
  'SECURITY DEFECT',
  'BUSINESS LOGIC DEFECT',
  'INTENTIONAL BUSINESS LOGIC',
  'BUSINESS REQUIREMENT UNKNOWN',
  'LOCKED BUSINESS LOGIC',
];

const VALID_IMPACTS = ['NONE', 'POTENTIAL', 'CONFIRMED', 'UNKNOWN'];

const PROTECTED_GOVERNANCE_MATCHERS = [
  /^\.agents\/rules\//,
  /^AGENTS\.md$/,
  /^ARCHITECTURE\.md$/,
  /^docs\/00-p0-lock\.md$/,
  /^docs\/ui-backend-wiring-matrix\.md$/,
  /^docs\/architecture\//,
  /^docs\/governance\//,
  /^\.github\//,
  /^dangerfile\.ts$/,
  /^scripts\/check-.*\.sh$/,
  /^scripts\/hygiene-audit\.sh$/,
  /^scripts\/governance-pr-checks\.cjs$/,
  /^scripts\/line-budget-baseline\.json$/,
  /^scripts\/spacing-token-baseline\.json$/,
  /^\.githooks\//,
  /^package\.json$/,
  /^package-lock\.json$/,
];

const PROTECTED_BUSINESS_MATCHERS = [
  /^packages\/contracts\/src\//,
  /^packages\/backend\/src\/database\//,
  /^packages\/backend\/src\/middleware\//,
  /^packages\/backend\/src\/routes\//,
  /^packages\/backend\/src\/modules\//,
  /^packages\/backend\/src\/services\//,
  /^packages\/backend\/src\/utils\//,
  /^packages\/frontend\/src\/app\//,
  /^packages\/frontend\/src\/hooks\//,
  /^packages\/frontend\/src\/lib\//,
  /^packages\/frontend\/src\/context\//,
  /^packages\/frontend\/src\/components\//,
];

const LOCKED_DELIVERY_HAMALI_MATCHERS = [
  /^packages\/contracts\/src\/seasonal-periods\.ts$/,
  /^packages\/backend\/src\/modules\/delivery\//,
  /^packages\/backend\/src\/services\/delivery-rent\.helper\.ts$/,
  /^packages\/frontend\/src\/app\/deliveries\//,
];

const CRITICAL_NON_DELETABLE_GOVERNANCE = [
  /^\.agents\/rules\//,
  /^AGENTS\.md$/,
  /^ARCHITECTURE\.md$/,
  /^docs\/00-p0-lock\.md$/,
  /^dangerfile\.ts$/,
  /^scripts\/governance-pr-checks\.cjs$/,
  /^scripts\/check-governance-ssot\.sh$/,
  /^scripts\/check-line-budget\.sh$/,
  /^scripts\/check-seasonal-hamali-lock\.sh$/,
  /^scripts\/check-anti-speculation\.sh$/,
  /^scripts\/hygiene-audit\.sh$/,
  /^\.github\/CODEOWNERS$/,
  /^\.github\/PULL_REQUEST_TEMPLATE\.md$/,
];

function matchesAny(filePath, matchers) {
  return matchers.some((rx) => rx.test(filePath));
}

function isTestFile(filePath) {
  return (
    filePath.includes('.test.') ||
    filePath.includes('.spec.') ||
    filePath.includes('/__tests__/')
  );
}

function stripHtmlComments(text) {
  return String(text || '').replace(/<!--[\s\S]*?-->/g, '');
}

function parseSections(body) {
  const clean = stripHtmlComments(body);
  const sections = new Map();
  const headingRx = /^##\s+(.+?)\s*$/gm;
  const matches = [...clean.matchAll(headingRx)];

  for (let i = 0; i < matches.length; i += 1) {
    const title = matches[i][1].trim().toLowerCase();
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : clean.length;
    sections.set(title, clean.slice(start, end).trim());
  }
  return sections;
}

function extractField(sectionText, label) {
  if (!sectionText) return '';
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?:^|\\n)[ \\t]*(?:-\\s*)?(?:\\*\\*)?${escaped}(?:\\*\\*)?[ \\t]*:[ \\t]*([^\\n]*)`, 'i');
  const m = sectionText.match(rx);
  return m ? m[1].trim() : '';
}

function hasMeaningfulText(value) {
  const normalized = String(value || '').trim();
  return normalized.length >= 3 && !/^[-_.]+$/.test(normalized);
}

function isNotApplicableValue(value) {
  return /^(?:n\/a|na|none|-)$/i.test(String(value || '').trim());
}

function evaluatePrGovernance(ctx) {
  const failures = [];
  const warnings = [];
  const messages = [];

  const pr = ctx.pr || {};
  const git = ctx.git || {};
  const reviews = Array.isArray(ctx.reviews) ? ctx.reviews : [];

  const body = String(pr.body || '');
  const cleanBody = stripHtmlComments(body).trim();
  const modifiedFiles = Array.isArray(git.modifiedFiles) ? git.modifiedFiles : [];
  const createdFiles = Array.isArray(git.createdFiles) ? git.createdFiles : [];
  const deletedFiles = Array.isArray(git.deletedFiles) ? git.deletedFiles : [];
  const allChangedFiles = [...modifiedFiles, ...createdFiles, ...deletedFiles];
  const nonDeletedChangedFiles = [...modifiedFiles, ...createdFiles];

  if (cleanBody.length < 20) {
    failures.push('PR description is missing or too short (< 20 non-comment characters). Complete the canonical PR template.');
  }

  const totalChanges = Number(pr.additions || 0) + Number(pr.deletions || 0);
  if (totalChanges > 500) {
    warnings.push(
      `PR size warning: ${totalChanges} lines changed. ColdStorage governance mandates small, reviewable pull-request sized changes (< 500 lines).`
    );
  }

  if (modifiedFiles.includes('package.json') && !modifiedFiles.includes('package-lock.json')) {
    failures.push('Changes were made to `package.json`, but not to `package-lock.json`. Run `npm install` to update the lockfile.');
  }

  if (allChangedFiles.includes('docs/00-p0-lock.md')) {
    warnings.push('This PR modifies `docs/00-p0-lock.md`. Any architecture lock modifications require explicit owner sign-off.');
  }

  if (allChangedFiles.includes('scripts/line-budget-baseline.json')) {
    if (git.baselineIncreased) {
      failures.push('`scripts/line-budget-baseline.json` added new entries or increased line budgets. Ratchet allows decreases only.');
    } else {
      messages.push('Line-budget baseline was modified. Verify that baseline files only decreased in size and no files grew.');
    }
  }

  for (const delFile of deletedFiles) {
    if (matchesAny(delFile, CRITICAL_NON_DELETABLE_GOVERNANCE)) {
      failures.push(`Unauthorized deletion of protected governance file: \`${delFile}\`.`);
    }
  }

  const sections = parseSections(body);

  const scopeText = sections.get('approved task scope') || '';
  const scopeVal = extractField(scopeText, 'Task / PR Scope') || scopeText;
  if (!hasMeaningfulText(scopeVal)) {
    failures.push('Missing required PR declaration: `## Approved Task Scope` (`Task / PR Scope`).');
  }

  const classText = sections.get('finding classification') || '';
  const classVal = extractField(classText, 'Classification') || classText;
  const matchedClasses = VALID_CLASSIFICATIONS.filter((c) => classVal.toUpperCase().includes(c));
  if (matchedClasses.length === 0) {
    failures.push(
      `Missing or invalid \`## Finding Classification\`. Must include one or more of: ${VALID_CLASSIFICATIONS.join(', ')}.`
    );
  }

  const impactText = sections.get('business behavior impact') || '';
  const impactRaw = (extractField(impactText, 'Impact') || impactText).trim().toUpperCase();
  const matchedImpacts = VALID_IMPACTS.filter((imp) => new RegExp(`\\b${imp}\\b`).test(impactRaw));
  let impact = null;
  if (matchedImpacts.length !== 1 || !VALID_IMPACTS.includes(impactRaw)) {
    failures.push(
      `Missing or invalid \`## Business Behavior Impact\`. \`Impact\` must be strictly one of: ${VALID_IMPACTS.join(', ')}.`
    );
  } else {
    impact = impactRaw;
  }

  const beforeAfterText = sections.get('before-and-after behavior') || '';
  const beforeVal = extractField(beforeAfterText, 'Before');
  const afterVal = extractField(beforeAfterText, 'After');
  if (!hasMeaningfulText(beforeVal) || !hasMeaningfulText(afterVal)) {
    failures.push('Missing required `Before` or `After` behavior summary under `## Before-and-After Behavior`.');
  }

  const evidenceText = sections.get('business requirement evidence') || '';
  const evidenceVal = extractField(evidenceText, 'Evidence') || evidenceText;
  if (!hasMeaningfulText(evidenceVal)) {
    failures.push('Missing required `## Business Requirement Evidence` declaration.');
  } else if (impact && impact !== 'NONE' && isNotApplicableValue(evidenceVal)) {
    failures.push(`Business requirement evidence cannot be N/A when Business Behavior Impact is \`${impact}\`.`);
  }

  const verifyText = sections.get('verification results') || '';
  const checksRunVal = extractField(verifyText, 'Checks Run');
  const mockedVsRealVal = extractField(verifyText, 'Mocked vs Real Integration Testing');
  if (!hasMeaningfulText(checksRunVal)) {
    failures.push('Missing required `Checks Run` under `## Verification Results`.');
  }
  if (!hasMeaningfulText(mockedVsRealVal)) {
    failures.push('Missing required `Mocked vs Real Integration Testing` distinction under `## Verification Results`.');
  }

  const approvalText = sections.get('approval & authorization references') || '';
  const implApprovalVal = extractField(approvalText, 'Owner Implementation Approval');
  const reqApprovalVal = extractField(approvalText, 'Business Requirement Approval');
  const finalAcceptanceVal = extractField(approvalText, 'Final Owner Acceptance');
  const mergeAuthVal = extractField(approvalText, 'Merge Authorization');
  const deployAuthVal = extractField(approvalText, 'Deployment Authorization');

  if (!hasMeaningfulText(implApprovalVal) || !hasMeaningfulText(reqApprovalVal)) {
    failures.push(
      'Missing `Owner Implementation Approval` or `Business Requirement Approval` under `## Approval & Authorization References`.'
    );
  } else if (impact && impact !== 'NONE' && isNotApplicableValue(reqApprovalVal)) {
    failures.push(`\`Business Requirement Approval\` cannot be N/A when Business Behavior Impact is \`${impact}\`.`);
  }
  if (!hasMeaningfulText(finalAcceptanceVal) || !hasMeaningfulText(mergeAuthVal) || !hasMeaningfulText(deployAuthVal)) {
    failures.push(
      '`## Approval & Authorization References` must explicitly distinguish `Final Owner Acceptance`, `Merge Authorization`, and `Deployment Authorization`.'
    );
  }

  const risksText = sections.get('remaining risks & limitations') || '';
  const risksVal = extractField(risksText, 'Risks / Limitations') || risksText;
  if (!hasMeaningfulText(risksVal)) {
    failures.push('Missing required `## Remaining Risks & Limitations` declaration.');
  }

  if (impact === 'NONE') {
    if (
      matchedClasses.includes('BUSINESS LOGIC DEFECT') ||
      matchedClasses.includes('BUSINESS REQUIREMENT UNKNOWN')
    ) {
      failures.push(
        'Contradictory PR declaration: `Business Behavior Impact: NONE` conflicts with `BUSINESS LOGIC DEFECT` or `BUSINESS REQUIREMENT UNKNOWN`.'
      );
    }
    if (/\b(?:behavior|calculation|formula|output)\s+(?:will\s+)?change(?:s|d)?\b/i.test(afterVal)) {
      failures.push('Contradictory PR declaration: `Impact: NONE` conflicts with `After` behavior stating behavioral changes.');
    }
  }

  const touchesProtectedGovernance = allChangedFiles.some((f) => matchesAny(f, PROTECTED_GOVERNANCE_MATCHERS));
  const touchesProtectedBusiness = allChangedFiles.some(
    (f) => !isTestFile(f) && matchesAny(f, PROTECTED_BUSINESS_MATCHERS)
  );
  const touchesLockedDeliveryHamali = allChangedFiles.some(
    (f) => !isTestFile(f) && matchesAny(f, LOCKED_DELIVERY_HAMALI_MATCHERS)
  );

  const hasSourceChanges = nonDeletedChangedFiles.some(
    (file) =>
      file.startsWith('packages/') &&
      (file.endsWith('.ts') || file.endsWith('.tsx')) &&
      !isTestFile(file)
  );
  const hasTestChanges = nonDeletedChangedFiles.some((file) => isTestFile(file));

  if (touchesProtectedBusiness && !hasTestChanges) {
    failures.push(
      'Protected business code was modified without corresponding test coverage (`.test.` / `.spec.` / `__tests__/`). Self-declared NONE is not proof of behavioral parity.'
    );
  } else if (hasSourceChanges && !hasTestChanges) {
    warnings.push('Source code in `packages/` was added or modified without corresponding test files. Please ensure test coverage.');
  }

  if (touchesLockedDeliveryHamali && !cleanBody.includes('CONFIRM_UNLOCK_HAMALI_2026')) {
    failures.push(
      'Locked Delivery / Seasonal Hamali path was modified without explicit `CONFIRM_UNLOCK_HAMALI_2026` authorization reference.'
    );
  }

  const prAuthor = String(pr.userLogin || '');
  const headSha = String(pr.headSha || '');
  const validApprovals = reviews.filter(
    (r) =>
      r.state === 'APPROVED' &&
      headSha.length > 0 &&
      r.commitId === headSha &&
      !r.isBot &&
      (!prAuthor || r.userLogin !== prAuthor)
  );
  const staleApprovals = reviews.filter(
    (r) => r.state === 'APPROVED' && (!headSha || r.commitId !== headSha)
  );
  const selfApprovals = reviews.filter(
    (r) => r.state === 'APPROVED' && prAuthor && r.userLogin === prAuthor
  );

  if (selfApprovals.length > 0) {
    failures.push('Self-approval by PR author is not valid owner approval.');
  }

  const selfAssertedApprovalPattern =
    /(?:\[x\]\s*(?:owner\s+)?approv|self-approv|owner\s+approved\s+via\s+checkbox|merge\s+authorization\s*:\s*approved)/i;
  if (selfAssertedApprovalPattern.test(cleanBody) && validApprovals.length === 0) {
    failures.push(
      'PR description/checkbox asserts owner approval without trusted GitHub `APPROVED` review metadata on the latest commit.'
    );
  }

  const requiresTrustedReview =
    touchesProtectedBusiness ||
    touchesProtectedGovernance ||
    (impact !== null && impact !== 'NONE');

  if (requiresTrustedReview) {
    if (staleApprovals.length > 0 && validApprovals.length === 0) {
      failures.push(
        `Stale approval detected: an \`APPROVED\` review exists for an older commit, not the latest commit (${headSha || 'unknown'}). Obtain fresh owner review.`
      );
    } else if (validApprovals.length === 0) {
      failures.push(
        'Protected business/governance changes or non-NONE behavior impact require a trusted GitHub `APPROVED` review on the latest commit SHA. PR text alone is insufficient.'
      );
    }
  }

  if (touchesProtectedBusiness && impact === 'NONE' && validApprovals.length > 0) {
    messages.push(
      'Protected business paths changed with `Impact: NONE`: verify parity tests and trusted owner review on latest commit before merge.'
    );
  }

  return {
    failures,
    warnings,
    messages,
    metadata: {
      impact,
      matchedClasses,
      touchesProtectedBusiness,
      touchesProtectedGovernance,
      touchesLockedDeliveryHamali,
      validApprovalsCount: validApprovals.length,
      staleApprovalsCount: staleApprovals.length,
    },
  };
}

module.exports = {
  VALID_CLASSIFICATIONS,
  VALID_IMPACTS,
  evaluatePrGovernance,
};
