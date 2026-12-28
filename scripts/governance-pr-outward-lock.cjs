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
  ['packages/backend/src/database/models/grn.model.ts', // EX-10
    ['6dfa54cb88a6a18de369f5e6b6f717bfe4f9e11d', '82413fb69f945e5a1fa22e4790a45c7704c5918b']],
  // EX-11 — exact proposed changes in docs/governance/hybrid-final-price.patch
  ['packages/contracts/src/pricing.ts',
    ['9836d6b914714539ec4d58b4fc48beeea70e7514', 'cb4fceeefcbc0458835158342d8ab85a824e8a34']],
  ['packages/contracts/src/delivery.ts',
    ['10cca2725d4ccebe4fd2b332d406bcba1b5b689d', '8a04f975610ba3fb91faedc6fab99ba742b77573']],
  ['packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts',
    ['4821fc8582b10e04bc29387420ec59e2228b1cd4', '4213f4606648f1cd53818831593e2f0d3a120abc']],
  ['packages/backend/src/modules/delivery/handlers/delivery-rent.helper.ts',
    ['652b5da51054cda6b6350d08b2406c5abca48932', '17d909a73ac508b8d16ff20e23527ff983510597']],
  ['packages/backend/src/modules/delivery/handlers/delivery-plan.helper.ts',
    ['b21eaa6214b53b215c0fddd33a29acad92c25180', '9a3df0146ed34f9161c0688b8bc92ad69a04ee65']],
  ['packages/backend/src/modules/delivery/handlers/dual-section-rent.helper.ts',
    ['a58218cfb2c2108bbd1fdb02ab7563018e84a00c', 'a0ee5e6cedabcb322442d1b39c7ca5dcca709728']],
  ['packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts',
    ['bbb74761a2b60cfc38d321af97705f23337323a3', '768403140243947f91c2db51820d67ac45bb8daa']],
  ['packages/backend/src/modules/delivery/handlers/delivery-idempotency.helper.ts',
    ['f9d2770df600243b31b830b7cede078b1e46615a', 'e5b95bb0ac753ec2928812f4a38ebed6cfbb7ec4']],
  ['packages/backend/src/routes/delivery.routes.ts',
    ['c7210d0702b46dc2224259a3bfb58ec8ce5e59f2', 'cdb4b1ed5932ce4c59c51157f37023f619f82920']],
  ['packages/frontend/src/app/deliveries/hooks/deliveryRent.helper.ts',
    ['07ebbed8e1b05973a80b17672470c1207aade142', '4670920586f7d160f475431118a892352c4c4fd4']],
  ['packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts',
    ['042f0d754ea0ff29d1799b39c5da9cb89ae88d60', 'bcc4f95543e5975ee582256c8cd25609018a43f2']],
  ['packages/frontend/src/app/deliveries/hooks/deliveryFormValidation.helper.ts',
    ['e0b221a3671e242918d7c4d57bfe9b433d44c8f0', 'f940be81eb474f448845f66f4ae573eb285cedd8']],
  ['packages/frontend/src/app/deliveries/hooks/deliveryPayload.helper.ts',
    ['a4055dcfdb34410b924229253789f517af5ad63f', '6c566e004f8c789b05c0f8406d19825aadc79a8a']],
  ['packages/frontend/src/app/deliveries/hooks/deliveryFormLoader.helper.ts',
    ['5132c34c233c84d793a251d0e61c0ce895ad5ffe', '077ba0cedbc6495bee33eb485745d79d88233421']],
  ['packages/frontend/src/app/deliveries/hooks/useCreateDeliveryForm.ts',
    ['bbb17c67b91f9e5a154522552f8319d7faeebfd8', '77a2c5013093f3e86b3028282daf8a3d2ef27c7c']],
  ['packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx',
    ['f099bfb084297f27ef4d454ede169b24e0530081', '44a2f2c06d8e4056eaf0991619186c1870b1d080']],
  ['packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.tsx',
    ['fead8e042ed90fe4c39dc4338450e7e0ebfb82aa', 'a3ca73d3f4bbfe27142977f03c0342aa72fcfe6c']],
  ['packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx',
    ['88a6a0107a0420d268c62ae1682b74f0d9c18d91', '8386f4f16150182c3b416bc4b896f0ea1596cd37']],
  ['packages/frontend/src/app/deliveries/components/outwardRentBreakdownRows.helper.ts',
    ['1e9f8c72a9f2802809cb8e7a8ef31d0f25a5551b', '9d8eaf25b5ea11744b9e93bb264e529c5ac0d3d0']],
  ['packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts',
    ['7833fd9645344513644058bf3988065995720116', 'b06bcee7d07d1aa8b72117d341d89b5489aa1de4']],
  ['packages/backend/src/__tests__/delivery-pre-season-transition.test.ts',
    ['5fee82bfc3baf177f2c4f1a0f036b38697ebbc12', '2cc12a51edc5893c098b0eb057faf53ba5032254']],
  ['packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts',
    ['c742ad3cdc5c19560c75d4bdf64a4b5330e718a1', 'e746646febedbdf1de377d5e394ff76e14b6cc8d']],
  ['packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts',
    ['c43dc5c29e5a5ae5c713fb7a9cf63af11810f099', '2a8dca7d170b10d82e66898b01c4608d8994c355']],
  ['packages/backend/src/__tests__/delivery-modern-size.test.ts',
    ['b17283db5e3b5fc9e316ba02abe2cf6a2df761a4', '14832dbb0b4930c3d6ea315d2d28c551d611e4ab']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRent.3m.test.ts',
    ['d7507811db0ab4942f01bf84ac85dc1916157378', '1f2e90422a93dfa0eb1a9328c48f1d438abc0cf8']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRent.parity.test.ts',
    ['94c4921b91d9924aaab6d47e642211c9929762b8', '7dd2cc0aa9f3f57908389ced4cc89c5f22ae417d']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRent.helper.test.ts',
    ['648ed0046f46d83b97294564055fbe7511919ad6', 'b73f37b11a11a2fb52c8e5c199496d78a94f06a4']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/grn0005SeasonalTransition.test.ts',
    ['03057c125a273df8a4839b8414ed4532778483db', 'd682ba794dd62b14861a769131afc64479a78171']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/deliveryPayload.helper.test.ts',
    ['b5c2d6428dd8339bd086ab0db29ddb23a0cf8662', 'a9babf4fee4683334bfb6d1c5615f914229c3a4c']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/delivery-extraction-parity.test.ts',
    ['46a1941f509da63d8f717a7ac770d5b1fc56ca8b', '010e3f7788fac1e6477421e82de0bdc3870f67a4']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/deliveryModernSize.test.ts',
    ['f7ebf6bd9f8788fa29811e865479a7c10d1a1a08', '47eb95a393fc61d7c3d4d23ff0fbc604b2c6c428']],
  ['packages/backend/src/__tests__/monthly-repack-outward-cycles.test.ts',
    ['a498c055f63c1e7abc403e3d00aac9388af1bb07', '60a444d139983e46dd3f69b2a56090cbe1b4cb43']],
  ['packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts',
    ['0db553030baac6c10bb168285c4920715844e8b4', '518560a551b699c8d2192f099bf2e71827bb255e']],
  ['packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRenewalRates.test.ts',
    ['e988fd040ca2d87c4958104ff083e76a5b9d9995', '9210f0a3552026e2c432ce2d4bdbe25213d4ae80']],
  ['packages/frontend/src/app/deliveries/components/__tests__/DeliveryStandardSbFields.unclassified.test.ts',
    ['7ec73994c67c2838e968192d2595d5705a4933a9', '8287c30f02e8225de157f26eefe952b9413f5125']],
  ['packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.module.css', // EX-12
    ['6dba5275a1310202d765afdadc2725583eb1f413', 'f37f854ccde918891a0067ff208a106a256adaa7']],
]);

function isApprovedTransition(file, revisions) {
  const pair = approvedTransitions.get(file);
  if (!pair || !revisions?.base || Date.now() >= Date.parse('2026-12-22T00:00:00Z')) return false;
  // Main still uses the four-column layout until the EX-11 consumer changes.
  if (file === 'packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.module.css' &&
      !isApprovedTransition('packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx', revisions)) return false;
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

// EX-17 — Narrowly scoped Hybrid Outward lifecycle alignment (retires merged/obsolete EX-13; expires 2027-02-28T00:00:00Z).
const EX17_EXPIRY = Date.parse('2027-02-28T00:00:00Z');
const ex17PrTransitions = new Map([
    ['packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts', ['6eecd5146263a53697faaa18b5bc5705c0885f41', '13ba9dcf18794f6ed7d8264c58b3185afe1665e9']],
    ['packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts', ['612071ab80f615988ca8fd365ea582818269753c', '656b49aca0a2f47847239e2093bf0f404e3819a8']],
    ['packages/backend/src/__tests__/delivery-modern-size.test.ts', ['8d9306925b04b56393a00d92c4da3686b709480c', '4ac1db9ecfa8160d6eebe22580774cf111b5ec32']],
    ['packages/backend/src/__tests__/delivery-pre-season-transition.test.ts', ['8d7053c95b7b339681c53d25cfd3997eed869432', '37189303664b833564b7b9f8fdc482ac1e9a845b']],
    ['packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts', ['b06f121af36d94e7eeca7368478f3fe11956c993', 'a8611bc45dd5bde996a202fdef0a36a9aa6b08e1']],
    ['packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts', ['5fbb8ec3cf0b12ab4d071ba5375653449b5e12e5', 'a80e5584126c9729dcb0776bb30325fcca3cf72a']],
    ['packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts', ['0a99e9f495fa3f1c0ed21d9bb4980e4919f34805', '14d493a2066ca2ff14622c0b22448700b1639bb0']],
    ['packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts', ['187aba205bbfdf8385f59e699025437d04226403', 'c5f8e63dabb8101e447de73757503b2d82425aec']],
    ['packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx', ['1797971f8d9057eedba5e3d31644e347ec28bcbc', '64e32f322566243e649ec73ea949aae0d50a453d']],
    ['packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts', ['43cacff4986c7039820402c740ac5037a73d2699', '85671c5570fe7d76c65e42f7caee7a8426926ce0']],
    ['packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts', ['bc2e5f6b4577f35c465b5d267c5544495ee78529', '38248f76eed4963db85c4cbc50adb5ba5ea0358a']],
]);

// EX-14 — 4-Bucket Inventory Ledger, Rent Extension Guard & Active Net Rent Consolidation (expires 2027-01-31T00:00:00Z).
const EX14_EXPIRY = Date.parse('2027-01-31T00:00:00Z');
const ex14PrTransitions = new Map([
    ["packages/contracts/src/inventory.ts", ["38f48e1310f4c0a53e6c3332fbe8ee1086167584", "d3ba701e690ba34151085d42ad1ee0c84b10d0e4"]], ["packages/contracts/src/bags.ts", ["a9dfefe3774bc3badf725c720998a23786b0dbaf", "96151c5b38769c1cb839718aa3cedbf1b53405d8"]], ["packages/contracts/src/commodity-rate.ts", ["d5fa292a23cee3a3793adfa9fd3e2c96df2a6cb8", "19624024d659fef91383715e091d339d69b9c043"]],
    ["packages/backend/src/database/models/inventory-transaction.model.ts", ["be3e283875c1d032f37978c54129adad71378a91", "74c580b7ea9d96a882cc3e670f84bcc0ecfc147f"]], ["packages/backend/src/modules/inventory/ledger-polarity.ts", ["3faf1e451b76d049d9461b53546b6e1ea4674c6e", "254d439713de69973d645ca0296fc714c7727c1c"]], ["packages/backend/src/modules/inventory/ledger-balance.ts", ["89b34186da297920adbdb0ccd8d901405be2865b", "b4fd424a45c4750c831a989b74631004e99fe5d1"]],
    ["packages/backend/src/modules/inventory/ledger-balance-asof.ts", ["cfcc8749991d471969f28ed1c8389e3da3513cd5", "dbc506c21f1f80a753566d0e9ebb6c921ab04d5d"]], ["packages/backend/src/modules/delivery/handlers/delivery-validation.helper.ts", ["0ac1e3ec472c93955d64b0817a8473101f4ee677", "1ec2a2bcf3938673ac9caddbb7e5b1d6ee1a9139"]], ["packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts", ["87075e4b42e2697b06dcd32fc24d1a2bb89a1625", "187aba205bbfdf8385f59e699025437d04226403"]],
    ["packages/backend/src/modules/delivery/handlers/__tests__/delivery-validation.helper.test.ts", ["37ff359e755182de0004afb4b8511ab053331e42", "b3738faa33371a664548473f13e835d949ccff13"]], ["packages/backend/src/modules/rent/rent-extension.service.ts", ["0d4176d9ddb73ace7f133d70c6b0299d3fad98d9", "dc0a21935892347306b1edb3d71c965497c20a7d"]],
]);

function isPinnedTransition(file, revisions, expiry, prMap, localMap) {
  if (!revisions?.base || Date.now() >= expiry) return false;
  const pair = revisions.head ? prMap.get(file) : revisions.index ? (localMap?.get(file) || prMap.get(file)) : null;
  if (!pair) return false;
  const [before, after] = pair;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const atRevision = (ref) => /^100644 blob ([a-f0-9]{40})\t/.exec(git('ls-tree', '--full-tree', ref, '--', file))?.[1] ?? null;
  try {
    if (before === null ? atRevision(revisions.base) !== null : atRevision(revisions.base) !== before) return false;
    if (revisions.head) return atRevision(revisions.head) === after;
    if (!revisions.index) return false;
    git('diff', '--quiet', '--', file);
    return (/^100644 ([a-f0-9]{40}) 0\t/.exec(git('ls-files', '--stage', '--', file))?.[1] ?? null) === after;
  } catch { return false; }
}

// EX-15 — Test-only assertion alignment for EX-14 4-bucket ledger in delivery-sb-composition.test.ts (expires 2027-01-31T00:00:00Z).
const EX15_EXPIRY = Date.parse('2027-01-31T00:00:00Z');
const ex15PrTransitions = new Map([["packages/backend/src/__tests__/delivery-sb-composition.test.ts", ["22f79eb37ae747926ab0148b3cbc0ff012c78681", "22dbc11d0c9268e9fab37c435115ed7949842cd8"]]]);

function lockedOutwardFiles(files, revisions) {
  return files.filter(file => paths.some(pattern => pattern.test(file)) && !isApprovedTransition(file, revisions) && !isPinnedTransition(file, revisions, EX14_EXPIRY, ex14PrTransitions) && !isPinnedTransition(file, revisions, EX15_EXPIRY, ex15PrTransitions) && !isPinnedTransition(file, revisions, EX17_EXPIRY, ex17PrTransitions));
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
