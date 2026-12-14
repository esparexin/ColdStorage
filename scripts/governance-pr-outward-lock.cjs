'use strict';

const { execFileSync } = require('node:child_process');

// Freeze the physical delivery surface, including shared pricing and stored evidence.
// Match whole paths so additions, non-TS assets and removals are covered too.
const paths = [
  /^packages\/frontend\/src\/app\/deliveries\//,
  /^packages\/frontend\/src\/app\/(?:grns|rent)\/.*(?:outward|gatepass|deliver(?:y|ies)|rentBillingCharges|rentStorageBreakdown|challan)/i,
  /^packages\/backend\/src\/(?:modules\/delivery\/|routes\/delivery[.-])/,
  /^packages\/backend\/src\/modules\/(?:common\/(?:hamali-resolution|occupancy-rent|rent-balance|rent-gate|counter\.)|inventory\/ledger-|commodities\/commodity-rate)/,
  /^packages\/backend\/src\/modules\/(?:rent\/(?:delivery-bills|rent-extension|rent-summary|rent\.repository|rent\.service)|documents\/(?:document\.service|templates\/challan))/,
  /^packages\/backend\/src\/database\/(?:models\/(?:delivery-challan|inventory-transaction|rent-payment|rent-extension|grn|commodity|commodity-rate|counter)\.model\.|indexes\.)/,
  /^(?:packages\/backend\/(?:src\/(?:database\/)?)?)?migrations\//,
  /^packages\/contracts\/src\/(?:delivery|outward-|challan-kind|seasonal-|monthly-|hamali|pricing|discriminated-pricing|commodity-rate|date-kolkata|commodity\.|documents\.|rent\.|grn-rent|rent-extension|rent-obligation|rent-settlement|bags\.|inventory\.)/,
  /^(?:packages\/[^/]+\/src\/.*__tests__\/|e2e\/).*(?:outward|delivery|gate-?pass|seasonal-periods|hamali)/i,
];

// EX-07 permits only these reviewed test-file transitions. Remove after #348 and #350 land.
const testExceptionExpiry = Date.parse('2026-12-22T00:00:00Z');
const approvedTestBlobs = new Map([
  ['packages/backend/src/__tests__/phase2e1-repack-hamali-parity.test.ts',
    ['36c3c8b01b2f33a2e0cd367dd984198dcdf02793', '036499c68ffa9a782c4c6f94aff84f664e3a91e5']],
  ['packages/backend/src/__tests__/pr-b3-delivery-reconciliation-and-receipts.test.ts',
    ['8c07baf14a01227f9c596a4680499f6ec661fe8d', '016488f5255d86d06b6ebdb0f74781b0d983b718']],
  ['packages/backend/src/__tests__/merge-live-subscription-hamali-cash-memo.test.ts',
    ['0d87b721c6cbd97cd153b0e2b6d2dea1f744afaf', '17775b366aa9aa2a721cd828179286b1a17d8cea']],
]);

function isApprovedOutwardTestEdit(file, revisions) {
  const approved = approvedTestBlobs.get(file);
  if (!approved || !revisions?.base || Date.now() >= testExceptionExpiry) return false;

  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const atRevision = (ref) => /^100644 blob ([a-f0-9]{40})\t/.exec(git('ls-tree', '--full-tree', ref, '--', file))?.[1];
  try {
    if (atRevision(revisions.base) !== approved[0]) return false;
    if (revisions.head) return atRevision(revisions.head) === approved[1];
    if (!revisions.index) return false;

    // Locally require the exact candidate to be staged, with no further worktree edits.
    git('diff', '--quiet', '--', file);
    const staged = /^100644 ([a-f0-9]{40}) 0\t/.exec(git('ls-files', '--stage', '--', file))?.[1];
    return staged === approved[1];
  } catch {
    return false;
  }
}

function lockedOutwardFiles(files, revisions) {
  return files.filter(file => paths.some(pattern => pattern.test(file)) && !isApprovedOutwardTestEdit(file, revisions));
}

module.exports = { lockedOutwardFiles };

if (require.main === module) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
  const diff = (...args) => git('diff', '--no-renames', '--name-only', '-z', ...args, '--');
  const [base, head] = process.argv.slice(2);
  if (process.argv.length !== 2 && (!base || !head)) throw new Error('Both PR revisions are required');
  const files = base && head ? diff(base + '...' + head) : [
    ...diff('--cached', 'HEAD'), ...diff(), ...git('ls-files', '--others', '--exclude-standard', '-z'),
  ];
  const revisions = base && head ? { base, head } : { base: 'HEAD', index: true };
  const blocked = lockedOutwardFiles([...new Set(files)], revisions);
  if (blocked.length) {
    console.error('Physical Outward rent breakdown is locked. Stop and obtain a separate owner decision.');
    for (const file of blocked) console.error(JSON.stringify(file));
    process.exitCode = 1;
  }
}
