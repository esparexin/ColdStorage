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

// Only reviewed file transitions qualify. Remove each entry when its base changes.
const approvedTransitions = new Map([
  ['packages/backend/src/database/models/grn.model.ts', // EX-08
    ['e2db7499a0a286b4546b75eb4b8ffc573ac14cd1', '6dfa54cb88a6a18de369f5e6b6f717bfe4f9e11d']],
  ['packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts', // EX-09
    ['0249482ee243c9d24bffdfdfccf9ee309f7c8c69', '4821fc8582b10e04bc29387420ec59e2228b1cd4']],
]);

function isApprovedTransition(file, revisions) {
  const pair = approvedTransitions.get(file);
  if (!pair || !revisions?.base || Date.now() >= Date.parse('2026-12-22T00:00:00Z')) return false;
  const [before, after] = pair;

  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const atRevision = (ref) => /^100644 blob ([a-f0-9]{40})\t/.exec(git('ls-tree', '--full-tree', ref, '--', file))?.[1];
  try {
    if (atRevision(revisions.base) !== before) return false;
    if (revisions.head) return atRevision(revisions.head) === after;
    if (!revisions.index) return false;

    // Locally require the exact candidate to be staged, with no further worktree edits.
    git('diff', '--quiet', '--', file);
    const staged = /^100644 ([a-f0-9]{40}) 0\t/.exec(git('ls-files', '--stage', '--', file))?.[1];
    return staged === after;
  } catch {
    return false;
  }
}

function lockedOutwardFiles(files, revisions) {
  return files.filter(file => paths.some(pattern => pattern.test(file)) && !isApprovedTransition(file, revisions));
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
