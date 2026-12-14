'use strict';

const {
  VALID_CLASSIFICATIONS,
  VALID_IMPACTS,
  isNotApplicableValue,
  validatePrDeclarations,
} = require('./governance-pr-declarations.cjs');

const { lockedOutwardFiles } = require('./governance-pr-outward-lock.cjs');

const AUTHORIZED_OWNER_LOGINS = ['esparexin'];
const SOLE_REPO_OWNER_LOGINS = ['esparexin'];

const PROTECTED_GOVERNANCE_MATCHERS = [
  /^\.agents\/rules\//, /^AGENTS\.md$/, /^ARCHITECTURE\.md$/,
  /^docs\/00-p0-lock\.md$/, /^docs\/ui-backend-wiring-matrix\.md$/,
  /^docs\/architecture\//, /^docs\/governance\//, /^\.github\//,
  /^dangerfile\.ts$/, /^scripts\/check-.*\.sh$/, /^scripts\/hygiene-audit\.sh$/,
  /^scripts\/governance-pr-.*\.cjs$/, /^scripts\/line-budget-baseline\.json$/,
  /^scripts\/spacing-token-baseline\.json$/, /^\.githooks\//,
  /^package\.json$/, /^package-lock\.json$/,
];

const PROTECTED_BUSINESS_MATCHERS = [
  /^packages\/contracts\/src\//, /^packages\/backend\/src\/database\//,
  /^packages\/backend\/src\/middleware\//, /^packages\/backend\/src\/routes\//,
  /^packages\/backend\/src\/modules\//, /^packages\/backend\/src\/services\//,
  /^packages\/backend\/src\/utils\//, /^packages\/frontend\/src\/app\//,
  /^packages\/frontend\/src\/hooks\//, /^packages\/frontend\/src\/lib\//,
  /^packages\/frontend\/src\/context\//, /^packages\/frontend\/src\/components\//,
];

const LOCKED_DELIVERY_HAMALI_MATCHERS = [
  /^packages\/contracts\/src\/seasonal-periods\.ts$/,
  /^packages\/backend\/src\/modules\/delivery\//,
  /^packages\/backend\/src\/modules\/delivery\/handlers\/delivery-rent\.helper\.ts$/,
  /^packages\/frontend\/src\/app\/deliveries\//,
];

const FINANCIAL_BILLING_MATCHERS = [
  /^packages\/contracts\/src\/(?:grn|delivery|rent|hamali|commodity|pricing|discriminated-pricing|seasonal-periods|outward-seasonal-transition|monthly-occupancy|merge-periods|merged-consignment|internal-movement|movement|sorting-invoice|merge-shifting-invoice|inventory|documents)/,
  /^packages\/backend\/src\/modules\/(?:grn|delivery|rent|inventory|internal-movement|commodities)\//,
  /^packages\/backend\/src\/routes\/(?:grn|delivery|rent|inventory|internal-movement|commodity)\.routes\.ts$/,
  /^packages\/backend\/src\/database\/models\//,
  /^packages\/frontend\/src\/app\/(?:grns|deliveries|rent|grn-stock)\//,
];

const CRITICAL_NON_DELETABLE_GOVERNANCE = [
  /^\.agents\/rules\//, /^AGENTS\.md$/, /^ARCHITECTURE\.md$/, /^docs\/00-p0-lock\.md$/,
  /^dangerfile\.ts$/, /^scripts\/governance-pr-.*\.cjs$/, /^scripts\/check-governance-ssot\.sh$/,
  /^scripts\/check-line-budget\.sh$/, /^scripts\/check-seasonal-hamali-lock\.sh$/,
  /^scripts\/check-anti-speculation\.sh$/, /^scripts\/hygiene-audit\.sh$/,
  /^\.github\/CODEOWNERS$/, /^\.github\/PULL_REQUEST_TEMPLATE\.md$/,
];

const matchesAny = (filePath, matchers) => matchers.some((rx) => rx.test(filePath));
const isTestFile = (filePath) =>
  filePath.includes('.test.') || filePath.includes('.spec.') || filePath.includes('/__tests__/');

function collapseReviewerStates(reviews) {
  const byReviewer = new Map();
  for (const review of reviews) {
    const login = String(review && review.userLogin ? review.userLogin : '').trim();
    const state = String(review && review.state ? review.state : '').trim().toUpperCase();
    if (!login || (state !== 'APPROVED' && state !== 'CHANGES_REQUESTED' && state !== 'DISMISSED')) {
      continue;
    }
    byReviewer.set(login, {
      userLogin: login,
      state,
      commitId: String(review.commitId || '').trim(),
      isBot: Boolean(review.isBot),
    });
  }
  return [...byReviewer.values()];
}

function evaluateReviews({ prAuthor, headSha, reviewMetadataAvailable, reviews, authorizedReviewers, soleOwnerLogins, requiresReview, cleanBody, failures, messages }) {
  const latestByReviewer = collapseReviewerStates(reviews);
  const authorizedSet = new Set(authorizedReviewers);
  const soleOwnerSet = new Set(soleOwnerLogins);

  const selfApprovals = latestByReviewer.filter((r) => r.state === 'APPROVED' && prAuthor && r.userLogin === prAuthor);
  if (selfApprovals.length > 0) failures.push('Self-approval by PR author is not valid owner approval.');

  const activeChangesRequested = latestByReviewer.filter((r) => r.state === 'CHANGES_REQUESTED');
  if (activeChangesRequested.length > 0) {
    failures.push(`Active \`CHANGES_REQUESTED\` review blocks merge (${activeChangesRequested.map((r) => r.userLogin).join(', ')}).`);
  }

  const unauthorizedApprovals = latestByReviewer.filter(
    (r) => r.state === 'APPROVED' && !r.isBot && (!prAuthor || r.userLogin !== prAuthor) && !authorizedSet.has(r.userLogin)
  );
  if (unauthorizedApprovals.length > 0) {
    failures.push(`Approval from non-authorized reviewer (${unauthorizedApprovals.map((r) => r.userLogin).join(', ')}) does not constitute owner approval.`);
  }

  const validApprovals = latestByReviewer.filter(
    (r) => r.state === 'APPROVED' && headSha.length > 0 && r.commitId === headSha && !r.isBot && prAuthor.length > 0 && r.userLogin !== prAuthor && authorizedSet.has(r.userLogin)
  );
  const staleApprovals = latestByReviewer.filter((r) => r.state === 'APPROVED' && (!headSha || r.commitId !== headSha));
  const dismissedApprovals = latestByReviewer.filter((r) => r.state === 'DISMISSED');

  const selfAssertedPattern = /(?:\[x\]\s*(?:owner\s+)?approv|self-approv|owner\s+approved\s+via\s+checkbox|merge\s+authorization\s*:\s*approved|final\s+owner\s+acceptance\s*:\s*approved)/i;
  if (selfAssertedPattern.test(cleanBody) && validApprovals.length === 0) {
    failures.push('PR description/checkbox asserts owner approval without trusted GitHub `APPROVED` review metadata on the latest commit.');
  }

  if (requiresReview) {
    if (!reviewMetadataAvailable || !prAuthor || !headSha) {
      failures.push('Incomplete GitHub PR/review metadata prevents verifying owner approval status.');
      return { validApprovals, staleApprovals };
    }
    if (staleApprovals.length > 0 && validApprovals.length === 0) {
      failures.push(`Stale approval detected: an \`APPROVED\` review exists for an older commit, not current HEAD (${headSha}).`);
    } else if (dismissedApprovals.length > 0 && validApprovals.length === 0) {
      failures.push('Prior approval was dismissed; fresh authorized owner review is required.');
    } else if (validApprovals.length === 0 && !soleOwnerSet.has(prAuthor)) {
      failures.push('Protected business/governance changes or non-NONE behavior impact require an authorized GitHub `APPROVED` review on the latest commit SHA.');
    } else if (validApprovals.length === 0 && soleOwnerSet.has(prAuthor) && activeChangesRequested.length === 0) {
      messages.push('Single-maintainer mode (`' + prAuthor + '` is sole collaborator/author): GitHub disallows self-approval; verify all CI gates and explicit owner acceptance before merge.');
    }
  }
  return { validApprovals, staleApprovals };
}

function evaluatePrGovernance(ctx) {
  const failures = [];
  const warnings = [];
  const messages = [];
  const pr = ctx.pr || {};
  const git = ctx.git || {};
  const reviewMetadataAvailable = ctx.reviewMetadataAvailable !== false && Array.isArray(ctx.reviews);
  const reviews = Array.isArray(ctx.reviews) ? ctx.reviews : [];

  const modifiedFiles = Array.isArray(git.modifiedFiles) ? git.modifiedFiles : [];
  const createdFiles = Array.isArray(git.createdFiles) ? git.createdFiles : [];
  const deletedFiles = Array.isArray(git.deletedFiles) ? git.deletedFiles : [];
  const allChangedFiles = [...modifiedFiles, ...createdFiles, ...deletedFiles];
  const revisions = pr.baseSha && pr.headSha ? { base: pr.baseSha, head: pr.headSha } : undefined;
  for (const file of lockedOutwardFiles(allChangedFiles, revisions)) {
    failures.push(`Physical Outward rent breakdown is locked: \`${file}\`. Separate owner action required.`);
  }
  const nonDeletedChangedFiles = [...modifiedFiles, ...createdFiles];

  if (Number(pr.additions || 0) + Number(pr.deletions || 0) > 500) {
    warnings.push(`PR size warning: ${Number(pr.additions || 0) + Number(pr.deletions || 0)} lines changed (< 500 lines preferred).`);
  }
  if (modifiedFiles.includes('package.json') && !modifiedFiles.includes('package-lock.json')) {
    failures.push('Changes were made to `package.json`, but not to `package-lock.json`. Run `npm install` to update the lockfile.');
  }
  if (allChangedFiles.includes('docs/00-p0-lock.md')) {
    warnings.push('This PR modifies `docs/00-p0-lock.md`. Any architecture lock modifications require explicit owner sign-off.');
  }
  if (allChangedFiles.includes('scripts/line-budget-baseline.json')) {
    if (git.baselineIncreased) failures.push('`scripts/line-budget-baseline.json` added new entries or increased line budgets. Ratchet allows decreases only.');
    else messages.push('Line-budget baseline was modified. Verify that baseline files only decreased in size and no files grew.');
  }
  for (const delFile of deletedFiles) {
    if (matchesAny(delFile, CRITICAL_NON_DELETABLE_GOVERNANCE)) {
      failures.push(`Unauthorized deletion of protected governance file: \`${delFile}\`.`);
    }
  }

  const { cleanBody, impact, matchedClasses, financialVerifyVal } = validatePrDeclarations(String(pr.body || ''), failures);
  const touchesProtectedGovernance = allChangedFiles.some((f) => matchesAny(f, PROTECTED_GOVERNANCE_MATCHERS));
  const touchesProtectedBusiness = allChangedFiles.some((f) => !isTestFile(f) && matchesAny(f, PROTECTED_BUSINESS_MATCHERS));
  const touchesLockedDeliveryHamali = allChangedFiles.some((f) => !isTestFile(f) && matchesAny(f, LOCKED_DELIVERY_HAMALI_MATCHERS));
  const touchesFinancialBilling = allChangedFiles.some((f) => !isTestFile(f) && matchesAny(f, FINANCIAL_BILLING_MATCHERS));
  const hasSourceChanges = nonDeletedChangedFiles.some((f) => f.startsWith('packages/') && (f.endsWith('.ts') || f.endsWith('.tsx')) && !isTestFile(f));
  const hasTestChanges = nonDeletedChangedFiles.some((f) => isTestFile(f));

  if (touchesProtectedBusiness && !hasTestChanges) {
    failures.push('Protected business code was modified without corresponding test coverage (`.test.` / `.spec.` / `__tests__/`). Self-declared NONE is not proof of behavioral parity.');
  } else if (hasSourceChanges && !hasTestChanges) {
    warnings.push('Source code in `packages/` was added or modified without corresponding test files. Please ensure test coverage.');
  }
  if (touchesFinancialBilling && financialVerifyVal && isNotApplicableValue(financialVerifyVal)) {
    failures.push('Financial/billing code was modified: `Financial & Historical Billing Verification` cannot be N/A; document Technical vs Functional vs Financial verification and historical rate integrity.');
  }
  if (touchesLockedDeliveryHamali && !cleanBody.includes('CONFIRM_UNLOCK_HAMALI_2026')) {
    failures.push('Locked Delivery / Seasonal Hamali path was modified without explicit `CONFIRM_UNLOCK_HAMALI_2026` authorization reference.');
  }

  const { validApprovals, staleApprovals } = evaluateReviews({
    prAuthor: String(pr.userLogin || '').trim(),
    headSha: String(pr.headSha || '').trim(),
    reviewMetadataAvailable,
    reviews,
    authorizedReviewers: Array.isArray(ctx.authorizedReviewers) ? ctx.authorizedReviewers : AUTHORIZED_OWNER_LOGINS,
    soleOwnerLogins: Array.isArray(ctx.soleOwnerLogins) ? ctx.soleOwnerLogins : SOLE_REPO_OWNER_LOGINS,
    requiresReview: touchesProtectedBusiness || touchesProtectedGovernance || (impact !== null && impact !== 'NONE'),
    cleanBody,
    failures,
    messages,
  });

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
      touchesFinancialBilling,
      validApprovalsCount: validApprovals.length,
      staleApprovalsCount: staleApprovals.length,
    },
  };
}

module.exports = {
  AUTHORIZED_OWNER_LOGINS,
  VALID_CLASSIFICATIONS,
  VALID_IMPACTS,
  collapseReviewerStates,
  evaluatePrGovernance,
};
