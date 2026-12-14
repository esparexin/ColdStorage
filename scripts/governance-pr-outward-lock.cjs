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

function lockedOutwardFiles(files) {
  return files.filter(file => paths.some(pattern => pattern.test(file)));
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
  const blocked = lockedOutwardFiles([...new Set(files)]);
  if (blocked.length) {
    console.error('Physical Outward rent breakdown is locked. Stop and obtain a separate owner decision.');
    for (const file of blocked) console.error(JSON.stringify(file));
    process.exitCode = 1;
  }
}
