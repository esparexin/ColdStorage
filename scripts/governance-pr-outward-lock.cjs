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

// EX-13 — Narrowly scoped transitions for feat/centralized-audit-integration merge (expires 2026-12-31T00:00:00Z).
const EX13_EXPIRY = Date.parse('2026-12-31T00:00:00Z');
const ex13PrTransitions = new Map([
    ["e2e/delivery-challans.spec.ts", ["aa71d4639024e379440eac99b067324776c9851b", "f8ad25d6ccf85be14a7cd3dc4f8617c6021aa047"]], ["packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts", ["e746646febedbdf1de377d5e394ff76e14b6cc8d", "6eecd5146263a53697faaa18b5bc5705c0885f41"]],
    ["packages/backend/src/__tests__/delivery-gatepass-outward-rent.test.ts", ["3a8844a2c440435b43ab2cb7f7cdc824a7991d29", "27597591a0406a0ffe0c5ccda9581b1402ddf927"]], ["packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts", ["b06bcee7d07d1aa8b72117d341d89b5489aa1de4", "612071ab80f615988ca8fd365ea582818269753c"]],
    ["packages/backend/src/__tests__/delivery-merged-dual-section.test.ts", ["4f8aa5bbd4ef640eaed426038eb2be34a9e34d54", "3ebb9148a34ec850b3b75994734c0f1992a0e935"]], ["packages/backend/src/__tests__/delivery-modern-size.test.ts", ["14832dbb0b4930c3d6ea315d2d28c551d611e4ab", "8d9306925b04b56393a00d92c4da3686b709480c"]],
    ["packages/backend/src/__tests__/delivery-monthly-rent-cycles.test.ts", ["8197949d75587726ea0a2ffc2569e7f5fdba5452", "bc23d8987cccf8eebc1285b1dc0e9f803ec2f52b"]], ["packages/backend/src/__tests__/delivery-outward-rent-regression.test.ts", ["4393a3cb2049a4f7a388948fa9ebdfa1cff4bf61", "b39dc9b8b4d88183d0f037fcf08792361de521af"]],
    ["packages/backend/src/__tests__/delivery-outward-rent.test.ts", ["e39d3c88e5dce91e52fb5a7931977f61e02f5e95", "8f7b5dda80732e17fa57b2c39ecf6bd856694b4a"]], ["packages/backend/src/__tests__/delivery-pre-season-transition.test.ts", ["2cc12a51edc5893c098b0eb057faf53ba5032254", "8d7053c95b7b339681c53d25cfd3997eed869432"]],
    ["packages/backend/src/__tests__/delivery-stored-agreement.test.ts", ["8baadbd817a4b081cbc8d8c4b4fc44d706d34e4d", "3eb39c98e3bd966c4912c12df9d88ee44c9c5782"]], ["packages/backend/src/__tests__/e2e-rent-outward-lifecycle.test.ts", ["eb213a9b6f1afcf447ac3b8702e2d9ccff478e39", "0cc0a1ef24cc45d597794450830042325e1e251b"]],
    ["packages/backend/src/__tests__/grn-correction-hamali.test.ts", ["5ffaa92765d129b93d7ebbdbdc7a513c61de6dcb", "0faaf3daa929b9ccd317d4de602bf78fbfc2d05b"]], ["packages/backend/src/__tests__/grn-hamali-and-seasonal-3m.test.ts", ["5f6cd75eb084935669a6344a7d1eaf2f378ba9a6", "4b9b443f36522e225265e1a0cfae7f0eba60abbe"]],
    ["packages/backend/src/__tests__/grn-sorting-partial-delivery.test.ts", ["2692dc7f1f7e084c41925fffc8b00546af79bbdd", "dccfdf73b19d6c2dfba34c197cae0cb5fcc98311"]], ["packages/backend/src/__tests__/hamali-first-season.test.ts", ["a5b4e8e3154527c9abbe771d12c306869dcf3c58", "15314fcf63c0cdc463a0485221bede8cd81389d7"]],
    ["packages/backend/src/__tests__/hamali-merge-accounting.test.ts", ["713323ed4f571dc56fe914d57a7fc4516dc95353", "4010195cdac83d5785ec04d13334eef854a7d882"]], ["packages/backend/src/__tests__/hamali-snapshot-lifecycle.test.ts", ["f14b49914b5937012a1e231eecdaf9e300480770", "c0055d4565ef5ed5b9763cf9a26bd39d50a7d5eb"]],
    ["packages/backend/src/__tests__/merge-live-subscription-hamali-cash-memo.test.ts", ["d621c1a125bff884664bede825e3c47fbcb626cc", "6fb15f0e1c7f5981d2facef7949ce5799a3f0a5a"]], ["packages/backend/src/__tests__/merge-repack-hamali.test.ts", ["2427740e93dcdad3eb9fb1bd20a029a591c1391b", "8cfb04b458b4d8d63287fa32339d76d7a4f707d2"]],
    ["packages/backend/src/__tests__/merge-zero-rent-hamali.test.ts", ["f058cad664b0d3780f0547ce67d56ea437b3f699", "a4b1e036dde257c7ea4c8311d9d3cc23aa85987f"]], ["packages/backend/src/__tests__/monthly-repack-outward-cycles.test.ts", ["60a444d139983e46dd3f69b2a56090cbe1b4cb43", "1ad14ade78b2072b15bf5b77e775b72b348ede11"]],
    ["packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts", ["518560a551b699c8d2192f099bf2e71827bb255e", "b06f121af36d94e7eeca7368478f3fe11956c993"]], ["packages/backend/src/__tests__/multi-season-hamali-accounting.test.ts", ["a63b735159f07886551cdea65a9f7522ff8c318f", "a39085143bba1130e51a3332adea3bd7b72b00b0"]],
    ["packages/backend/src/__tests__/outward-rent-hamali-gate.test.ts", ["3607bc900505af6611522ee66da75e206714d40f", "6d1907b243c6be40a1241547d59ba73f1839fb5c"]], ["packages/backend/src/__tests__/phase2e1-repack-hamali-parity.test.ts", ["036499c68ffa9a782c4c6f94aff84f664e3a91e5", "5ea83e3fd809494fd8da086c0945b2868c9e3871"]],
    ["packages/backend/src/__tests__/transfer-ownership-hamali.test.ts", ["dbe9ad166f33cf3c959af3e38b9bf1d81f1b8cee", "ad32bd7a7a283438f5ce9146dfc670d1ec9d3056"]], ["packages/backend/src/__tests__/transfer-repack-hamali.test.ts", ["e051b38872c5df2615a66f6dbe5a0652a033657d", "e367dc4f4426b8d60648d48c3b38da4a09dc61a6"]],
    ["packages/backend/src/database/models/grn.model.ts", ["82413fb69f945e5a1fa22e4790a45c7704c5918b", "2cb8674669e43e18921acea6353d9b277e728848"]], ["packages/backend/src/modules/commodities/commodity-rate-version.helper.ts", ["d427087b230ee05d20c6291bb4b5799e71482156", "d214b5b3ba8763b5f36f1f5eefd1e20e20511ac0"]],
    ["packages/backend/src/modules/common/hamali-resolution.ts", ["d3d905ea1f169a6feb3dd63106cbad8ef5490177", "d64749248df9afb1b832a2ebeb5a90a0d3ed0965"]], ["packages/backend/src/modules/common/rent-gate.service.ts", ["7e045662af86af0a5829d5ad5dea870a67f7b739", "7e843dd3876b332824ae61826da9f937a282e8f2"]],
    ["packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts", ["2a8dca7d170b10d82e66898b01c4608d8994c355", "5fbb8ec3cf0b12ab4d071ba5375653449b5e12e5"]], ["packages/backend/src/modules/delivery/handlers/__tests__/delivery-settlement-reconciliation.helper.test.ts", ["b9c6201956ed7273912c1828e3359e6b0ee6f017", "c2facaf61f01ef5e7253eb289c90d23d19a792d9"]],
    ["packages/backend/src/modules/delivery/handlers/create-delivery.handler.ts", ["b86e04fe6570f7da92d4421580f9169b0cb0c2cd", "9d6463a2894c5a18149b9dd59416675920cfa44e"]], ["packages/backend/src/modules/delivery/handlers/delivery-hamali.helper.ts", ["1bb3e64e03a9ec28410378b492cfb9544b6ab29f", "f245987b0d79919b68c2651d6a22c18fe89bbcd2"]],
    ["packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts", ["4213f4606648f1cd53818831593e2f0d3a120abc", "0a99e9f495fa3f1c0ed21d9bb4980e4919f34805"]], ["packages/backend/src/modules/delivery/handlers/delivery-idempotency.helper.ts", ["e5b95bb0ac753ec2928812f4a38ebed6cfbb7ec4", "f9d2770df600243b31b830b7cede078b1e46615a"]],
    ["packages/backend/src/modules/delivery/handlers/delivery-payment-attribution.helper.ts", ["a297652717e92ffe9163e6f0113fb047e5a482e2", "d4857429f7ec74ae63786ec4aac6d3677b9e1e70"]], ["packages/backend/src/modules/delivery/handlers/delivery-payment.helper.ts", ["973ef7bed2fb0b93f7c502177171195ebda5ad27", "2307056a615a8ead6a360ef8372bfe0a77092f2d"]],
    ["packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts", ["768403140243947f91c2db51820d67ac45bb8daa", "87075e4b42e2697b06dcd32fc24d1a2bb89a1625"]], ["packages/backend/src/modules/delivery/handlers/delivery-plan.helper.ts", ["9a3df0146ed34f9161c0688b8bc92ad69a04ee65", "66cf6c44545f6570c0593913898944a85b329101"]],
    ["packages/backend/src/modules/delivery/handlers/delivery-renewal-rates.helper.ts", ["a1736f6b6a4b7877a2ba10497d9a1a9f2134605c", "d23cdd37acf28692e59cf745aeddf69bb628e5da"]], ["packages/backend/src/modules/delivery/handlers/delivery-rent.helper.ts", ["17d909a73ac508b8d16ff20e23527ff983510597", "8114b8dd4758f31cb7d8c5df72ecc231a413a5df"]],
    ["packages/backend/src/modules/delivery/handlers/delivery-settlement-reconciliation.helper.ts", ["2cdf3f2fe36d19554f1aece02b4264f7159fffd8", "1dddfdfd0dae0b9c850dca0d919b2d556518caae"]], ["packages/backend/src/modules/delivery/handlers/dual-section-rent.helper.ts", ["a0ee5e6cedabcb322442d1b39c7ca5dcca709728", "2e5a6d0d1731a0fcef1ccc5210ee0f489cda9457"]],
    ["packages/backend/src/modules/delivery/queries/delivery.queries.ts", ["55bb22bc42c82147271fd73878ba0af3ca14551a", "0691bd6f8b6aeaacb41e91ac52a3c15eb2d2af99"]], ["packages/backend/src/modules/inventory/ledger-balance.ts", ["1eb02a2f1106fe887526995062306785990c9caa", "89b34186da297920adbdb0ccd8d901405be2865b"]],
    ["packages/backend/src/modules/inventory/ledger-polarity.ts", ["bc4425dde8ae3c9daceb7e2567bcb162a824e20c", "3faf1e451b76d049d9461b53546b6e1ea4674c6e"]], ["packages/backend/src/modules/rent/rent-extension.service.ts", ["a94920ae9b154333fbe4f0240990b88f2d0445dd", "0d4176d9ddb73ace7f133d70c6b0299d3fad98d9"]],
    ["packages/backend/src/modules/rent/rent-summary.helper.ts", ["a08d3e79da1b131afbcfd842548d440bd0dc4f09", "52df93745af6b31d2b7321de1d5126bbe24c348e"]], ["packages/backend/src/modules/rent/rent.repository.ts", ["07892277d5b4232dd734a6824374e9f3800720fe", "fa9ebadc6b28cae61f90ee594dbe99b120682876"]],
    ["packages/backend/src/modules/rent/rent.service.ts", ["bc0b354b3f2e78a9e3151e7ed63d2568094695e5", "d377f193b8d80fedbb35be807071c4ae54043720"]], ["packages/backend/src/routes/delivery.routes.ts", ["cdb4b1ed5932ce4c59c51157f37023f619f82920", "be02623d5f99183306821e3c51f6d745295a1fec"]],
    ["packages/contracts/src/__tests__/hamali-accounting-contracts.test.ts", ["86dfe2e21d207d1b861ea535729ae7a95a302826", "af27446683c52f4111a9dc4c48b7b28160607c46"]], ["packages/contracts/src/__tests__/outward-seasonal-transition.contracts.test.ts", ["2e644956423551dc6d1b8541cb637a31d0b6a71b", "da3bdcc59569c8eba96acc9abbebe5e7251c4d60"]],
    ["packages/contracts/src/challan-kind.ts", ["5765386eae56e18f1537a9a0ac91f4b1720a885d", "9a58099bf8711d5af333a323dc745ddfd10c0bda"]], ["packages/contracts/src/commodity-rate.ts", ["680c914716902157e5848c422351683bc33e7fcb", "d5fa292a23cee3a3793adfa9fd3e2c96df2a6cb8"]],
    ["packages/contracts/src/delivery.ts", ["8a04f975610ba3fb91faedc6fab99ba742b77573", "10cca2725d4ccebe4fd2b332d406bcba1b5b689d"]], ["packages/contracts/src/discriminated-pricing.ts", ["af8728813a4d5f1bea0ff4e360687d7cedfca2c4", "177e8871373d9f0c261600f8e3b3c8d24aa2e0a1"]],
    ["packages/contracts/src/grn-rent.ts", ["e892d78867dfa8e1cf161ee0021dd760c35bf285", "16e2bd364fd1f2de4277fe6898663a955b683b8c"]], ["packages/contracts/src/monthly-boundary-pricing.ts", ["b23d7c83ada962b6ab8298bcd9e0caa8230e6a83", "3fa93f234b7f598faab5cc13b2cac773b52893da"]],
    ["packages/contracts/src/pricing.ts", ["cb4fceeefcbc0458835158342d8ab85a824e8a34", "90ac11901912fc5ba45e992c0e3e5578fd0d9d7b"]], ["packages/contracts/src/rent-obligation.ts", ["dac691672190e48492334f73b421c54d1ae726e4", "7abee68a4a66d3cf21c3109492bc990953b6c764"]],
    ["packages/contracts/src/rent.ts", ["c5919049363c934c0847db9681f876f36c5fd163", "9e050a301c4bbf88c1f3a3fa1fcca520479300a2"]], ["packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.module.css", ["f37f854ccde918891a0067ff208a106a256adaa7", "6dba5275a1310202d765afdadc2725583eb1f413"]],
    ["packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.tsx", ["a3ca73d3f4bbfe27142977f03c0342aa72fcfe6c", "7a6a255e80511aa9d2c07604439daa3cbd789a77"]], ["packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx", ["8386f4f16150182c3b416bc4b896f0ea1596cd37", "a307ce3572671f21bc4a2094cd5fe88b7b7a28c4"]],
    ["packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx", ["44a2f2c06d8e4056eaf0991619186c1870b1d080", "1797971f8d9057eedba5e3d31644e347ec28bcbc"]], ["packages/frontend/src/app/deliveries/components/OutwardRentBreakdown.tsx", ["76f1f8682e03540f7bb1b0df79eecdc4b2740fd2", "935309fa7aa16b5fa0d24a09363ea364fc62f69f"]],
    ["packages/frontend/src/app/deliveries/components/__tests__/DeliveryStandardSbFields.unclassified.test.ts", ["8287c30f02e8225de157f26eefe952b9413f5125", "7ec73994c67c2838e968192d2595d5705a4933a9"]], ["packages/frontend/src/app/deliveries/components/deliveryBagComposition.helper.ts", ["a25df74fcd60d1e9d5ce28e082f023dd6577e774", "c2264ff9849ace7ab15ddd9e0f6033f5fdfbf0d2"]],
    ["packages/frontend/src/app/deliveries/components/outwardRentBreakdown.helper.ts", ["c7dd483623024ac71ab1dc5298199fa0082bbc68", "e2a2c3908beae370f654c85827ce270f36738bb3"]], ["packages/frontend/src/app/deliveries/components/outwardRentBreakdownRows.helper.ts", ["9d8eaf25b5ea11744b9e93bb264e529c5ac0d3d0", "494974d68c52aacdd7223e735e642d7f2c963dd4"]],
    ["packages/frontend/src/app/deliveries/hooks/__tests__/delivery-extraction-parity.test.ts", ["010e3f7788fac1e6477421e82de0bdc3870f67a4", "46a1941f509da63d8f717a7ac770d5b1fc56ca8b"]], ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryFormDerived.repack.test.ts", ["8b01a02469d0c6c015560218c05de584ab603300", "d4ba292e9fe9b440b5b07d99623230683f767871"]],
    ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryModernSize.test.ts", ["47eb95a393fc61d7c3d4d23ff0fbc604b2c6c428", "f7ebf6bd9f8788fa29811e865479a7c10d1a1a08"]], ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRenewalRates.test.ts", ["9210f0a3552026e2c432ce2d4bdbe25213d4ae80", "57d14fff7149b90ad0670073601a7e1e7008c466"]],
    ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRent.3m.test.ts", ["1f2e90422a93dfa0eb1a9328c48f1d438abc0cf8", "d7507811db0ab4942f01bf84ac85dc1916157378"]], ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRent.helper.test.ts", ["b73f37b11a11a2fb52c8e5c199496d78a94f06a4", "648ed0046f46d83b97294564055fbe7511919ad6"]],
    ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryRent.parity.test.ts", ["7dd2cc0aa9f3f57908389ced4cc89c5f22ae417d", "94c4921b91d9924aaab6d47e642211c9929762b8"]], ["packages/frontend/src/app/deliveries/hooks/__tests__/grn0005SeasonalTransition.test.ts", ["d682ba794dd62b14861a769131afc64479a78171", "03057c125a273df8a4839b8414ed4532778483db"]],
    ["packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts", [null, "43cacff4986c7039820402c740ac5037a73d2699"]], ["packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts", ["bcc4f95543e5975ee582256c8cd25609018a43f2", "bc2e5f6b4577f35c465b5d267c5544495ee78529"]],
    ["packages/frontend/src/app/deliveries/hooks/deliveryFormLoader.helper.ts", ["077ba0cedbc6495bee33eb485745d79d88233421", "fd72721546d890bbc94593dcf718fe72af7b9506"]], ["packages/frontend/src/app/deliveries/hooks/deliveryFormValidation.helper.ts", ["f940be81eb474f448845f66f4ae573eb285cedd8", "e0b221a3671e242918d7c4d57bfe9b433d44c8f0"]],
    ["packages/frontend/src/app/deliveries/hooks/deliveryPayload.helper.ts", ["6c566e004f8c789b05c0f8406d19825aadc79a8a", "a4055dcfdb34410b924229253789f517af5ad63f"]], ["packages/frontend/src/app/deliveries/hooks/deliveryRent.helper.ts", ["4670920586f7d160f475431118a892352c4c4fd4", "ac96ab78f5923a05d88cf88ce7323dc96308c1eb"]],
    ["packages/frontend/src/app/deliveries/hooks/useCreateDeliveryForm.ts", ["77a2c5013093f3e86b3028282daf8a3d2ef27c7c", "2e00753d7bfacfbdcc2b33a87662de8f0579b95f"]], ["packages/frontend/src/app/rent/components/RentBillingChargesSection.tsx", ["9c7699dd8b0a8aa6338f086561eb29b830c81ac7", "9790c8b4da1fe581bd9620c1fcbe3b3d5a29cf28"]],
    ["packages/frontend/src/app/rent/hooks/useRentBillingCharges.ts", ["eb43b67f3f01023b6fda778bfe1cb4aac18dcf3b", "92fa4278e25920daa8a156ea000fec76d9e0fe9b"]],
]);
const ex13LocalTransitions = new Map([
    ["packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts", ["0fec1573c90976f150aa95449fc51438faea9cc5", "6eecd5146263a53697faaa18b5bc5705c0885f41"]], ["packages/backend/src/__tests__/delivery-modern-size.test.ts", ["c27223782765fe0a87141553c29c3d3bd33ca1aa", "8d9306925b04b56393a00d92c4da3686b709480c"]],
    ["packages/backend/src/__tests__/grn-hamali-and-seasonal-3m.test.ts", ["e34db4783f2a88cb816ed8e6f1a0592086f15846", "4b9b443f36522e225265e1a0cfae7f0eba60abbe"]], ["packages/backend/src/__tests__/hamali-first-season.test.ts", ["fd11aea451da1daeddab42ea14984a39595327c1", "15314fcf63c0cdc463a0485221bede8cd81389d7"]],
    ["packages/backend/src/__tests__/hamali-merge-accounting.test.ts", ["52c7ea7063e94751a9b9260e138d93bbe2703196", "4010195cdac83d5785ec04d13334eef854a7d882"]], ["packages/backend/src/__tests__/hamali-snapshot-lifecycle.test.ts", ["0813e2c5d69f30ca070aedbc865922754e5e0e46", "c0055d4565ef5ed5b9763cf9a26bd39d50a7d5eb"]],
    ["packages/backend/src/__tests__/merge-live-subscription-hamali-cash-memo.test.ts", ["8ea21280fb708a9b6444db652ba3f88f5e5a0324", "6fb15f0e1c7f5981d2facef7949ce5799a3f0a5a"]], ["packages/backend/src/__tests__/multi-season-hamali-accounting.test.ts", ["cb5395a59ba16ad099191d2b64a46d2df6e69630", "a39085143bba1130e51a3332adea3bd7b72b00b0"]],
    ["packages/backend/src/__tests__/phase2e1-repack-hamali-parity.test.ts", ["0ba8477edeecc989f6643bac1fcdf2baaa6566bc", "5ea83e3fd809494fd8da086c0945b2868c9e3871"]], ["packages/backend/src/__tests__/pr-b3-delivery-reconciliation-and-receipts.test.ts", ["735ac0da6fc280434a143c5d5470c7fa935d92b2", "016488f5255d86d06b6ebdb0f74781b0d983b718"]],
    ["packages/backend/src/__tests__/transfer-ownership-hamali.test.ts", ["0e3e34497f56a6d59a9a99065e980163ab8746f6", "ad32bd7a7a283438f5ce9146dfc670d1ec9d3056"]], ["packages/backend/src/database/models/rent-payment.model.ts", ["10888e2690c56e60592e464fead1148af18e243b", "bcc076b8cec6152092a6f1533eacd33e5d3ad2e5"]],
    ["packages/backend/src/modules/common/hamali-resolution.ts", ["de76b686e64d7f0420b4c07b9b72828bc937c0b6", "d64749248df9afb1b832a2ebeb5a90a0d3ed0965"]], ["packages/backend/src/modules/common/rent-gate.service.ts", ["cad07c7516fe430d0fcb8e498afc28317d679205", "7e843dd3876b332824ae61826da9f937a282e8f2"]],
    ["packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts", ["5698051defa3833425aaa050ab4c7e577a2b49f7", "5fbb8ec3cf0b12ab4d071ba5375653449b5e12e5"]], ["packages/backend/src/modules/delivery/handlers/delivery-payment.helper.ts", ["708b25cbdb34cb084ac0dbaf7fa3e4b5e64a0743", "2307056a615a8ead6a360ef8372bfe0a77092f2d"]],
    ["packages/backend/src/modules/delivery/handlers/delivery-plan.helper.ts", ["abe00a9145cf413f1403d919470822d7e88b0826", "66cf6c44545f6570c0593913898944a85b329101"]], ["packages/backend/src/modules/delivery/queries/delivery-filter.helper.ts", ["af63b4a69bbf009343099cae0221046952ff4f6a", "5ba728abfc2856147661c38d697f884267699c35"]],
    ["packages/backend/src/modules/delivery/queries/delivery.queries.ts", ["3555ae681c8be51e4a3fff502f0ef480a5c71bf7", "0691bd6f8b6aeaacb41e91ac52a3c15eb2d2af99"]], ["packages/backend/src/modules/rent/rent-extension.repository.ts", ["5a38536a3dfb58e83d569965fc7d4966551b80ca", "ba0a2d1312083b1a97846033d8366452d5c10bfe"]],
    ["packages/backend/src/modules/rent/rent-extension.service.ts", ["7b84540559e23d9bc474c9552fd0bd2816278eaf", "0d4176d9ddb73ace7f133d70c6b0299d3fad98d9"]], ["packages/backend/src/modules/rent/rent-summary.helper.ts", ["8c37e9b268415ec6da49b2e3213c4d0d56f823a9", "52df93745af6b31d2b7321de1d5126bbe24c348e"]],
    ["packages/backend/src/modules/rent/rent.repository.ts", ["fd7af2b79674549134e4aef76acce56beb2cd508", "fa9ebadc6b28cae61f90ee594dbe99b120682876"]], ["packages/backend/src/modules/rent/rent.service.ts", ["870ab6ee8e2eb5d9c5ba56d422d9e6fff963cbf4", "d377f193b8d80fedbb35be807071c4ae54043720"]],
    ["packages/backend/src/routes/delivery.routes.ts", ["06045db61100a732e5fbfdd0c177afb969325873", "be02623d5f99183306821e3c51f6d745295a1fec"]], ["packages/contracts/src/delivery.ts", ["4a974661d15dd212cd4ade91a906874d3d8dab68", "10cca2725d4ccebe4fd2b332d406bcba1b5b689d"]],
    ["packages/contracts/src/hamali.ts", ["35d4a56d73b5af91637c667032dd2cdf272051c8", "4aab6490b6a6607dd2f0fd8e8e1c25e3c8c2daac"]], ["packages/contracts/src/rent-obligation.ts", ["5499546fd16dbbde55b7e89cbc0b76d13db2cecf", "7abee68a4a66d3cf21c3109492bc990953b6c764"]],
    ["packages/contracts/src/rent.ts", ["a15108c9b46ce6b4e094b6d4c7f3679e8e459afd", "9e050a301c4bbf88c1f3a3fa1fcca520479300a2"]], ["packages/frontend/src/app/deliveries/components/DeliveryConfirmSummary.tsx", ["e5a689528b0b13030ae9d45cfb41fe8ce2865771", "7c777e2615d879aca8c0b890bcc507e9307d1cea"]],
    ["packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx", ["9a8b21cf600e3fc2b7e2cba34f01f214407b2872", "a307ce3572671f21bc4a2094cd5fe88b7b7a28c4"]], ["packages/frontend/src/app/deliveries/components/IssueDeliveryConfirmDialogs.tsx", ["9dee9d1e39eeefe2fdf86d7d79a979851c938621", "cfc93c0f1c97eafa880b9df637f83c7195e4ef2e"]],
    ["packages/frontend/src/app/deliveries/components/OutwardRentBreakdown.tsx", ["2dc65b61728e3c1668d6459e223dab449c9e55dd", "935309fa7aa16b5fa0d24a09363ea364fc62f69f"]], ["packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.display.test.ts", ["d2739262e5b528218ccb19ec8d7f965c53f39e68", "0db9f39b2bfede44cb121e1bfe22eb8738ca5111"]],
    ["packages/frontend/src/app/deliveries/components/outwardRentBreakdownRows.helper.ts", ["a881f4553a1849a7d38256ab5c3e4fc4adc755fd", "494974d68c52aacdd7223e735e642d7f2c963dd4"]], ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryFormValidation.helper.test.ts", ["4fab4dae54ba4fbae9235f16f9e4db0fddb0b883", "aac85231dd792592326fc0fd1efc74789f24b9d4"]],
    ["packages/frontend/src/app/deliveries/hooks/__tests__/deliveryPayload.helper.test.ts", ["82b60c4175fbc2d842ff01995a95e7033e258ce8", "a9babf4fee4683334bfb6d1c5615f914229c3a4c"]], ["packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts", ["538276aef73256396b5d1dd109b8ae2587eafa2a", "bc2e5f6b4577f35c465b5d267c5544495ee78529"]],
    ["packages/frontend/src/app/deliveries/hooks/deliveryFormLoader.helper.ts", ["5132c34c233c84d793a251d0e61c0ce895ad5ffe", "fd72721546d890bbc94593dcf718fe72af7b9506"]], ["packages/frontend/src/app/deliveries/hooks/deliveryFormValidation.helper.ts", ["af119c2880cbb2e2c410ff4c3b9a06b439a9625c", "e0b221a3671e242918d7c4d57bfe9b433d44c8f0"]],
    ["packages/frontend/src/app/deliveries/hooks/deliveryPayload.helper.ts", ["874075260d1378ff6500ead5f18755c78d2c1df0", "a4055dcfdb34410b924229253789f517af5ad63f"]], ["packages/frontend/src/app/deliveries/hooks/useCreateDeliveryForm.ts", ["e37476e4b277d65b0fd304449412496ad681a53b", "2e00753d7bfacfbdcc2b33a87662de8f0579b95f"]],
    ["packages/frontend/src/app/deliveries/hooks/useDeliveries.ts", ["09014530bf6ab610d5488ac936ddef1733ebdad9", "fd35d3a7bdc8bffd8cd6ece1fa1947ccd215bfc2"]], ["packages/frontend/src/app/grns/components/GrnOutwardDetailsTable.tsx", ["635894883699807dd90c9fdb14f64c738979fcaa", "382db7d2219345779514db43e4de8a38b5cc3274"]],
    ["packages/frontend/src/app/grns/components/__tests__/grnOutwardDetails.helper.test.ts", ["fa1285e0065ad938ea6b1fd608e219ab2ee3a231", "f5b6c5530b71d5b0131561044d9193aea29abc11"]], ["packages/frontend/src/app/grns/components/grnOutwardDetails.helper.ts", ["5ce9dc520ee0bad71ae138651065de20574b66d3", "323a8bc7a9e1a9d52536b9f3f8c8f4de1fd9f3ce"]],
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
// EX-16 — Scope 1 Commodity Rate Integrity, genuine no-op versioning & atomic Hamali sync (expires 2027-02-28T00:00:00Z).
const EX16_EXPIRY = Date.parse('2027-02-28T00:00:00Z'), ex16PrTransitions = new Map([["packages/contracts/src/commodity-rate.ts", ["19624024d659fef91383715e091d339d69b9c043", "c235eadda72872c14e22a40b2556ec8a2f48a9f6"]], ["packages/backend/src/modules/commodities/commodity-rate.service.ts", ["4e16ff7344c0ff62d6879c5bb8b97986f94ed15e", "4a41f9ac21e8113e6a8a2c5eaa61968c8456a978"]], ["packages/backend/src/modules/commodities/commodity-rate-version.helper.ts", ["d214b5b3ba8763b5f36f1f5eefd1e20e20511ac0", "7422b40ed3ef7b9e9eff0690ca408fc9ba2838a9"]]]);

function lockedOutwardFiles(files, revisions) {
  return files.filter(file => paths.some(pattern => pattern.test(file)) && !isApprovedTransition(file, revisions) && !isPinnedTransition(file, revisions, EX13_EXPIRY, ex13PrTransitions, ex13LocalTransitions) && !isPinnedTransition(file, revisions, EX14_EXPIRY, ex14PrTransitions) && !isPinnedTransition(file, revisions, EX15_EXPIRY, ex15PrTransitions) && !isPinnedTransition(file, revisions, EX16_EXPIRY, ex16PrTransitions));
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
