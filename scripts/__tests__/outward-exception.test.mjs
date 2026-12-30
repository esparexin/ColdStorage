import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const hybridCss = 'packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.module.css';
const hybridFields = 'packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx';

function checkTransition(file, base, expected, retiredBase) {
  const locked = 'packages/backend/src/modules/delivery/handlers/create-delivery.handler.ts';
  const source = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  const module = { exports: {} };
  let now = Date.parse('2026-12-14T00:00:00Z');
  let mode = '100644';
  let before = base;
  let after = expected;
  let unstaged = false;
  let consumerChanged = true;
  vm.runInNewContext(source, {
    module,
    Date: class extends Date { static now() { return now; } },
    require: () => ({
      execFileSync: (_git, args) => {
        if (args[0] === 'diff') {
          if (unstaged) throw new Error('Unstaged change');
          return '';
        }
        if (file === hybridCss && args.at(-1) === hybridFields) {
          const prior = '88a6a0107a0420d268c62ae1682b74f0d9c18d91';
          const next = consumerChanged ? '8386f4f16150182c3b416bc4b896f0ea1596cd37' : prior;
          if (args[0] === 'ls-files') return `100644 ${next} 0\t${hybridFields}\n`;
          return `100644 blob ${args[2] === 'head' ? next : prior}\t${hybridFields}\n`;
        }
        if (args[0] === 'ls-files') return `${mode} ${after} 0\t${file}\n`;
        return `${mode} blob ${args[2] === 'head' ? after : before}\t${file}\n`;
      },
    }),
  });
  const revisions = { base: 'base', head: 'head' };
  const local = { base: 'base', index: true };
  assert.deepEqual(module.exports.lockedOutwardFiles([file, locked], revisions), [locked]);
  assert.deepEqual(module.exports.lockedOutwardFiles([file], local), []);
  assert.deepEqual(module.exports.lockedOutwardFiles([file]), [file]);
  if (file === hybridCss) {
    assert.deepEqual(module.exports.lockedOutwardFiles([file, hybridFields], revisions), []);
    assert.deepEqual(module.exports.lockedOutwardFiles([file, hybridFields], local), []);
    consumerChanged = false;
    assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
    assert.deepEqual(module.exports.lockedOutwardFiles([file], local), [file]);
  }
  const other = ['packages/contracts/src/seasonal-periods.ts', 'packages/backend/src/database/models/rent-payment.model.ts',
    file === 'packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx'
      ? 'packages/frontend/src/app/deliveries/components/OutwardRentBreakdown.tsx'
      : 'packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx'];
  assert.deepEqual(module.exports.lockedOutwardFiles(other, revisions), other);
  assert.deepEqual(module.exports.lockedOutwardFiles([file], { base: 'base' }), [file]);
  consumerChanged = true;
  if (retiredBase) {
    before = retiredBase;
    after = base;
    assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
    assert.deepEqual(module.exports.lockedOutwardFiles([file], local), [file]);
    before = base;
    after = expected;
  }
  unstaged = true;
  assert.deepEqual(module.exports.lockedOutwardFiles([file], local), [file]);
  after = 'a'.repeat(40);
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
  after = expected;
  before = expected;
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
  before = base;
  mode = '100755';
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
  mode = '100644';
  now = Date.parse('2026-12-22T00:00:00Z');
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
}

test('EX-12 permits only the unused grid removal together with its EX-11 consumer', () => {
  checkTransition(hybridCss, '6dba5275a1310202d765afdadc2725583eb1f413', 'f37f854ccde918891a0067ff208a106a256adaa7');
});

test('EX-10 permits only removal of the GRN Hybrid renewal field before expiry', () => {
  checkTransition('packages/backend/src/database/models/grn.model.ts',
    '6dfa54cb88a6a18de369f5e6b6f717bfe4f9e11d', '82413fb69f945e5a1fa22e4790a45c7704c5918b',
    'e2db7499a0a286b4546b75eb4b8ffc573ac14cd1');
});

test('EX-11 permits only the proposed Hybrid transitions and rejects consumed EX-09', () => {
  const patch = fs.readFileSync(new URL('../../docs/governance/hybrid-final-price.patch', import.meta.url), 'utf8');
  const pins = [...patch.matchAll(/^# EX-11 .+\ndiff --git a\/(\S+) b\/\1\nindex ([a-f0-9]{40})\.\.([a-f0-9]{40}) 100644$/gm)];
  assert.equal(pins.length, 35);
  assert.equal(new Set(pins.map(match => match[1])).size, pins.length);
  const guard = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  const pinned = [...guard.matchAll(/^  \['(packages\/[^']+)',/gm)].map(match => match[1]);
  assert.deepEqual(pinned.sort(), ['packages/backend/src/database/models/grn.model.ts', ...pins.map(match => match[1]), hybridCss].sort());
  const hybrid = 'packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts';
  assert.ok(pins.some(match => match[1] === hybrid && match[2] === '4821fc8582b10e04bc29387420ec59e2228b1cd4'));
  for (const [, file, base, expected] of pins) {
    assert.notEqual(base, expected);
    checkTransition(file, base, expected, file === hybrid ? '0249482ee243c9d24bffdfdfccf9ee309f7c8c69' : undefined);
  }
});

function checkPinnedPairs(pairs, activeIso, expiryIso, retiredOnly = false) {
  const source = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  for (const [file, base, expected] of pairs) {
    let now = Date.parse(activeIso);
    let after = expected;
    const mod = { exports: {} };
    vm.runInNewContext(source, {
      module: mod,
      Date: class extends Date { static now() { return now; } },
      require: () => ({
        execFileSync: (_git, args) => {
          if (args[0] === 'diff') return '';
          if (args[0] === 'ls-files') return `100644 ${after} 0\t${file}\n`;
          return `100644 blob ${args[2] === 'head' ? after : base}\t${file}\n`;
        },
      }),
    });
    if (retiredOnly) {
      assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
      assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', index: true }), [file]);
      continue;
    }
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), []);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', index: true }), []);
    after = 'b'.repeat(40);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
    after = expected;
    now = Date.parse(expiryIso);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
  }
}

test('EX-14 permits only the 11 exact reviewed 4-bucket ledger transitions before expiry', () => {
  checkPinnedPairs([
    ['packages/contracts/src/inventory.ts', '38f48e1310f4c0a53e6c3332fbe8ee1086167584', 'd3ba701e690ba34151085d42ad1ee0c84b10d0e4'], ['packages/contracts/src/bags.ts', 'a9dfefe3774bc3badf725c720998a23786b0dbaf', '96151c5b38769c1cb839718aa3cedbf1b53405d8'],
    ['packages/contracts/src/commodity-rate.ts', 'd5fa292a23cee3a3793adfa9fd3e2c96df2a6cb8', '19624024d659fef91383715e091d339d69b9c043'], ['packages/backend/src/database/models/inventory-transaction.model.ts', 'be3e283875c1d032f37978c54129adad71378a91', '74c580b7ea9d96a882cc3e670f84bcc0ecfc147f'],
    ['packages/backend/src/modules/inventory/ledger-polarity.ts', '3faf1e451b76d049d9461b53546b6e1ea4674c6e', '254d439713de69973d645ca0296fc714c7727c1c'], ['packages/backend/src/modules/inventory/ledger-balance.ts', '89b34186da297920adbdb0ccd8d901405be2865b', 'b4fd424a45c4750c831a989b74631004e99fe5d1'],
    ['packages/backend/src/modules/inventory/ledger-balance-asof.ts', 'cfcc8749991d471969f28ed1c8389e3da3513cd5', 'dbc506c21f1f80a753566d0e9ebb6c921ab04d5d'], ['packages/backend/src/modules/delivery/handlers/delivery-validation.helper.ts', '0ac1e3ec472c93955d64b0817a8473101f4ee677', '1ec2a2bcf3938673ac9caddbb7e5b1d6ee1a9139'],
    ['packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts', '87075e4b42e2697b06dcd32fc24d1a2bb89a1625', '187aba205bbfdf8385f59e699025437d04226403'], ['packages/backend/src/modules/delivery/handlers/__tests__/delivery-validation.helper.test.ts', '37ff359e755182de0004afb4b8511ab053331e42', 'b3738faa33371a664548473f13e835d949ccff13'],
    ['packages/backend/src/modules/rent/rent-extension.service.ts', '0d4176d9ddb73ace7f133d70c6b0299d3fad98d9', 'dc0a21935892347306b1edb3d71c965497c20a7d'],
  ], '2026-12-26T12:00:00Z', '2027-01-31T00:00:00Z');
});

test('EX-15 permits only delivery-sb-composition.test.ts exact transition before expiry', () => {
  checkPinnedPairs([
    ['packages/backend/src/__tests__/delivery-sb-composition.test.ts', '22f79eb37ae747926ab0148b3cbc0ff012c78681', '22dbc11d0c9268e9fab37c435115ed7949842cd8'],
  ], '2026-12-26T12:00:00Z', '2027-01-31T00:00:00Z');
});

test('EX-16 is retired and restores lock protection on Scope 1 commodity-rate files', () => {
  checkPinnedPairs([
    ['packages/contracts/src/commodity-rate.ts', '19624024d659fef91383715e091d339d69b9c043', 'c235eadda72872c14e22a40b2556ec8a2f48a9f6'], ['packages/backend/src/modules/commodities/commodity-rate.service.ts', '4e16ff7344c0ff62d6879c5bb8b97986f94ed15e', '4a41f9ac21e8113e6a8a2c5eaa61968c8456a978'],
    ['packages/backend/src/modules/commodities/commodity-rate-version.helper.ts', 'd214b5b3ba8763b5f36f1f5eefd1e20e20511ac0', '7422b40ed3ef7b9e9eff0690ca408fc9ba2838a9'],
  ], '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z', true);
});

test('EX-13 is retired and restores lock protection on retired EX-13 transitions', () => {
  checkPinnedPairs([['packages/contracts/src/pricing.ts', 'cb4fceeefcbc0458835158342d8ab85a824e8a34', '90ac11901912fc5ba45e992c0e3e5578fd0d9d7b']], '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z', true);
});

test('EX-17 is retired and restores lock protection on Hybrid Outward files', () => {
  checkPinnedPairs([
    ['packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts', '6eecd5146263a53697faaa18b5bc5705c0885f41', '13ba9dcf18794f6ed7d8264c58b3185afe1665e9'], ['packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts', '612071ab80f615988ca8fd365ea582818269753c', '656b49aca0a2f47847239e2093bf0f404e3819a8'],
    ['packages/backend/src/__tests__/delivery-modern-size.test.ts', '8d9306925b04b56393a00d92c4da3686b709480c', '4ac1db9ecfa8160d6eebe22580774cf111b5ec32'], ['packages/backend/src/__tests__/delivery-pre-season-transition.test.ts', '8d7053c95b7b339681c53d25cfd3997eed869432', '37189303664b833564b7b9f8fdc482ac1e9a845b'],
    ['packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts', 'b06f121af36d94e7eeca7368478f3fe11956c993', 'a8611bc45dd5bde996a202fdef0a36a9aa6b08e1'], ['packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts', '5fbb8ec3cf0b12ab4d071ba5375653449b5e12e5', 'a80e5584126c9729dcb0776bb30325fcca3cf72a'],
    ['packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts', '0a99e9f495fa3f1c0ed21d9bb4980e4919f34805', '14d493a2066ca2ff14622c0b22448700b1639bb0'], ['packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts', '187aba205bbfdf8385f59e699025437d04226403', 'c5f8e63dabb8101e447de73757503b2d82425aec'],
    ['packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx', '1797971f8d9057eedba5e3d31644e347ec28bcbc', '64e32f322566243e649ec73ea949aae0d50a453d'], ['packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts', '43cacff4986c7039820402c740ac5037a73d2699', '85671c5570fe7d76c65e42f7caee7a8426926ce0'],
    ['packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts', 'bc2e5f6b4577f35c465b5d267c5544495ee78529', '38248f76eed4963db85c4cbc50adb5ba5ea0358a'],
  ], '2026-12-28T00:00:00Z', '2026-12-28T00:00:00Z', true);
});

test('EX-18 is retired and restores lock protection on Four-Bucket Outward UI files', () => {
  checkPinnedPairs([
    ['packages/frontend/src/app/deliveries/components/IssueDeliveryChallanModal.tsx', '59d32bdfded672afb1226163aa1c7354dcadc7b8', 'afcbd9fda420edd6b77bf95fd2f744a352c296b4'], ['packages/frontend/src/app/deliveries/components/IssueDeliveryChallanPanel.tsx', '8f5d3e5be9a231e9b73e55a68f89b044cc87421f', '22f1cd02d778605529d6e8a915c776d052c4b5ec'],
    ['packages/frontend/src/app/deliveries/components/__tests__/DeliveryStandardSbFields.unclassified.test.ts', '7ec73994c67c2838e968192d2595d5705a4933a9', '72b49cb5451406bc4eb189fbc40fddc67294e4e2'], ['packages/frontend/src/app/deliveries/components/deliveryBagComposition.helper.ts', 'c2264ff9849ace7ab15ddd9e0f6033f5fdfbf0d2', '1795af065ed2cd9d713166659462761b8d65d3be'],
    ['packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts', '38248f76eed4963db85c4cbc50adb5ba5ea0358a', '74e5bf6824a9358f9e4bd19a75325e632c734282'], ['packages/frontend/src/app/deliveries/hooks/deliveryFormLoader.helper.ts', 'fd72721546d890bbc94593dcf718fe72af7b9506', '36ae65ea907eb36ffbb48f15b0bf076d843f23da'],
    ['packages/frontend/src/app/deliveries/hooks/eligibleGrn.helper.ts', '0cdb273cc2754e90cf1487606b2a1a1eda227f81', '852bf1a2f392fda0861b84225409cb6378e4c943'], ['packages/frontend/src/app/deliveries/hooks/useDeliveriesPageController.ts', 'c3d4d12c0a7450b6550541ea63c316e987d023eb', '90cd91c1b9c7ba8562685b61045f103c62a78860'],
    ['packages/frontend/src/app/deliveries/page.tsx', 'f697eb385062902c6503a50df38eaace1ef24335', 'ee3359ffce5d439ec851d047abf3d0e87dbf636c'],
  ], '2026-12-28T16:30:00Z', '2026-12-28T16:30:00Z', true);
});

test('EX-19 is retired and restores lock protection on Scope 4 Phase B files', () => {
  checkPinnedPairs([
    ['packages/backend/src/modules/common/occupancy-rent.ts', '064d851eee5ec7c0bf00eb982341a094f2ba25cf', 'ff2fc0f263a09ea9c7b3d4a52953fab89619110c'], ['packages/backend/src/modules/rent/rent.service.ts', 'd377f193b8d80fedbb35be807071c4ae54043720', '150314bf45f987bbb9298b184fab0a0a3281f49a'],
    ['packages/frontend/src/app/rent/components/GatePassRentBillCard.tsx', 'c21393a96894f2692e842086f6cbe409b5413e1f', '45d4e0b6edcb9f1a975775bfb433c74bdeb62102'], ['packages/frontend/src/app/rent/components/OutwardTransactionCard.tsx', 'd022154b34affda3e9f94d58dafd00831b95a525', '85605875f2e02ae514889de0bdd52a99205d3093'],
    ['packages/frontend/src/app/rent/hooks/rentDeliveries.helper.ts', '7a3405003696348e0070a14bc5fd3f58d8d40a53', '6dd86b95741e27af9552ab272c524a6ec8890a9f'],
  ], '2026-12-29T02:45:00Z', '2026-12-29T02:45:00Z', true);
});

test('EX-20 is retired and restores lock protection on Manual Hybrid Outward files', () => {
  checkPinnedPairs([
    ['packages/contracts/src/discriminated-pricing.ts', '177e8871373d9f0c261600f8e3b3c8d24aa2e0a1', '85c71bda7508927d586063ec1803c270a18231df'], ['packages/contracts/src/__tests__/hybrid-outward-rates.contracts.test.ts', null, 'dc6d24f49cc7d7e383631e7f692a19e749ac42d8'],
    ['packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts', '14d493a2066ca2ff14622c0b22448700b1639bb0', '50e983d9fe5145bbbf2d7449d9d1527b4f7fe708'], ['packages/backend/src/routes/delivery.routes.ts', 'be02623d5f99183306821e3c51f6d745295a1fec', '93bbdd0d32aeed4d1244f7c22e9922bb654df191'],
    ['packages/backend/src/__tests__/delivery-hybrid-manual-rate.test.ts', null, '242ed7672883dbba341dc476eb2ac2fc77bb140a'], ['packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts', '74e5bf6824a9358f9e4bd19a75325e632c734282', '3af39de484a2466b4bd3655f7ce1acb966262e91'],
    ['packages/frontend/src/app/deliveries/hooks/useCreateDeliveryForm.ts', '2e00753d7bfacfbdcc2b33a87662de8f0579b95f', 'bf0720d16b6aa9bacdec25a8f476ddbb08ce378d'], ['packages/frontend/src/app/deliveries/hooks/deliveryFormValidation.helper.ts', 'e0b221a3671e242918d7c4d57bfe9b433d44c8f0', '03d4ec91a2245f5b2b9ec0b5558a26653c923523'],
    ['packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx', '64e32f322566243e649ec73ea949aae0d50a453d', '34a7b7445e8ab7bd19a99a03eaaec8ba6cf06ede'], ['packages/frontend/src/app/deliveries/components/DeliveryHybridFields.tsx', 'a307ce3572671f21bc4a2094cd5fe88b7b7a28c4', '79e0c99fc5aad0859ab95c266be33c04be5eb273'],
    ['packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts', '85671c5570fe7d76c65e42f7caee7a8426926ce0', '32935e3f22b3685cee679f694900796c873dd7bf'],
  ], '2026-12-29T16:00:00Z', '2026-12-29T16:00:00Z', true);
});

test('EX-21 is retired and restores lock protection on Phases 3-5 perf files', () => {
  checkPinnedPairs([
    ['packages/backend/src/modules/delivery/queries/delivery.queries.ts', '0691bd6f8b6aeaacb41e91ac52a3c15eb2d2af99', '0b27e4b8f55a80ec229230ad5cc5047864b994dc'], ['packages/backend/src/modules/delivery/queries/delivery-filter.helper.ts', '5ba728abfc2856147661c38d697f884267699c35', '9cb225b28144fcc3ab8665e567996e7f72dc553f'],
    ['packages/backend/src/modules/delivery/queries/delivery-summary.helper.ts', '2f617f02ce384de1e4a3763f54edbe1dd7d6d4c3', 'af63a22039da22ab8ce2fe8d94b117904f63294a'], ['packages/backend/src/routes/delivery.routes.ts', '93bbdd0d32aeed4d1244f7c22e9922bb654df191', 'b592055d0daa2c25a197c5fca90627c6e6ef527e'],
    ['packages/frontend/src/app/deliveries/hooks/useDeliveries.ts', 'fd35d3a7bdc8bffd8cd6ece1fa1947ccd215bfc2', '45ea067c114991b6b437cd69fd157518095f598a'], ['packages/frontend/src/app/deliveries/hooks/deliveryFormLoader.helper.ts', '36ae65ea907eb36ffbb48f15b0bf076d843f23da', '97d43ef8931ee6fb70675397d9225391a128d203'],
    ['packages/frontend/src/app/deliveries/components/DeliveryPageModals.tsx', 'e5ad4dfc43c7e8ea2193468e73726f17e9a56ded', '40cbb8b7133a6b620cfb18f8d85a72a58a950c6d'], ['packages/frontend/src/app/grns/components/GrnOutwardDetailsTable.tsx', '382db7d2219345779514db43e4de8a38b5cc3274', 'cfad1adc9179ab40b8a4f6d18e27aa5759b3fb59'],
    ['packages/contracts/src/rent.ts', '9e050a301c4bbf88c1f3a3fa1fcca520479300a2', '3431bebe124f4e3b554061a2117240b2e8789a43'], ['packages/backend/src/modules/rent/rent.service.ts', '150314bf45f987bbb9298b184fab0a0a3281f49a', '1cf79fd4efd21405b47d0571512d0efb928d1434'],
    ['packages/backend/src/modules/rent/rent.repository.ts', 'fa9ebadc6b28cae61f90ee594dbe99b120682876', 'faa1e9eeea37e7613b07ed2643382d9a7c824ecb'], ['packages/backend/src/modules/rent/rent-summary.helper.ts', '52df93745af6b31d2b7321de1d5126bbe24c348e', '338c4de91a552f73147d48b3f4425ec509d313b0'],
    ['packages/backend/src/modules/common/occupancy-rent.ts', 'ff2fc0f263a09ea9c7b3d4a52953fab89619110c', 'e8e385865f5fe7de1c7fe484c32f16030a5eca32'], ['packages/frontend/src/app/rent/hooks/useGrnDeliveries.ts', 'cc3b6f7ab1c5a4b8e60f3fad1d81fbe801bb4362', '50ceef770477e64007836dad3f38883b9c14cc13'],
    ['packages/frontend/src/app/rent/components/RentOutwardHistoryTab.tsx', 'b31be1f6aacce7d846f3a1b9ca41b51480eef325', 'fc55872b559c32788c6560ba9e84bd7171e52f3b'], ['packages/backend/src/database/models/delivery-challan.model.ts', '37b9203443af38c88d5f348ecadf4973af04878c', '17be0e1f29094ae6aea3e143509ed6235f7d606e'],
    ['packages/backend/src/database/indexes.ts', 'ea6b8b21c2ff46a0b060c9f438e08d7fe633eda8', '263b25e8da6cccb5b132af85cb5fe91dba00cc8f'],
  ], '2026-12-30T16:15:00Z', '2026-12-30T16:15:00Z', true);
});

test('EX-22 permits only the 21 exact Hybrid SSOT and Jan-Feb breakdown transitions before expiry', () => {
  checkPinnedPairs([
    ['packages/backend/src/__tests__/centralized-hamali-hybrid-billing-regression.test.ts', '13ba9dcf18794f6ed7d8264c58b3185afe1665e9', '6cfe76e8ecae01c07449209f065a68facf2f5810'], ['packages/backend/src/__tests__/delivery-hybrid-manual-rate.test.ts', '242ed7672883dbba341dc476eb2ac2fc77bb140a', '65eda57e817819232ba4e8da350cf27793327560'], ['packages/backend/src/__tests__/delivery-hybrid-rent-cycles.test.ts', '656b49aca0a2f47847239e2093bf0f404e3819a8', '62237b2cf9cf96c5c32ce7b1b51176f5b4a9d436'],
    ['packages/backend/src/__tests__/delivery-modern-size.test.ts', '4ac1db9ecfa8160d6eebe22580774cf111b5ec32', '4da7d967eb05ebbcfa7d227ceed011047c9cc2c0'], ['packages/backend/src/__tests__/delivery-pre-season-transition.test.ts', '37189303664b833564b7b9f8fdc482ac1e9a845b', '762bbf4f5966f05ae967969eca0d1c0a98674015'], ['packages/backend/src/__tests__/monthly-repack-outward-cycles.unit.test.ts', 'a8611bc45dd5bde996a202fdef0a36a9aa6b08e1', '93c16cc3b63b5ed47e58bd9651b3ca71fb859fa8'],
    ['packages/backend/src/modules/delivery/handlers/__tests__/delivery-handlers-extraction.parity.test.ts', 'a80e5584126c9729dcb0776bb30325fcca3cf72a', 'e86f641d99681e3d70b661332eafe8d820766389'], ['packages/backend/src/modules/delivery/handlers/delivery-hybrid-rent.helper.ts', '50e983d9fe5145bbbf2d7449d9d1527b4f7fe708', '8cadc783f684b8eeee9dbccf03685161165a665c'], ['packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts', 'c5f8e63dabb8101e447de73757503b2d82425aec', '058f4b32dfe227fd736c6fa0996a49c5c22b0e3f'],
    ['packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.tsx', '7a6a255e80511aa9d2c07604439daa3cbd789a77', '2d70fb4cfb6414c696b1c51ae5ee14a47e412f04'], ['packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.audit.test.ts', '944ddb8071d7c921a8408278fda02bb0a33c8f9d', '8e2e30f9fb2961fe88f0f4e75e585df7729c85da'], ['packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.display.test.ts', '0db9f39b2bfede44cb121e1bfe22eb8738ca5111', 'd164ba6acd21af84ef3947727cee558019677271'],
    ['packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.gatepass.test.ts', '60d7f2e5a72524f6197628ccabd82dc8fea86ad6', 'bb2e47f830f5d9e2b5ec2fb75ef1c610057cd416'], ['packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.helper.test.ts', 'f5a9fe4d713167014f00fdd8a5546caeb280e8d1', '84127c60554249ab1ceb33f7e8ad912186f8b066'], ['packages/frontend/src/app/deliveries/components/__tests__/outwardRentBreakdown.optionA.test.ts', '4041647224e68cc4fc20191a6e02691b418426b3', '1b0ec07e5af7302f4719f4404dc2f54a48a7da5d'],
    ['packages/frontend/src/app/deliveries/components/outwardRentBreakdown.helper.ts', 'e2a2c3908beae370f654c85827ce270f36738bb3', '2e392776afabdc7acebf6a33fdb6c16de7e52637'], ['packages/frontend/src/app/deliveries/components/outwardRentBreakdownRows.helper.ts', '494974d68c52aacdd7223e735e642d7f2c963dd4', '45cf51761367d77868a4afde072f0b5ae30f26bb'], ['packages/frontend/src/app/deliveries/hooks/__tests__/grn0005SeasonalTransition.test.ts', '03057c125a273df8a4839b8414ed4532778483db', 'b15ae3ae1d6e264e9d024f6366b0ee7a7c7fd2b4'],
    ['packages/frontend/src/app/deliveries/hooks/__tests__/subscription-pricing.test.ts', '32935e3f22b3685cee679f694900796c873dd7bf', '5a062a68e9906ed1312949569689624096a4cd88'], ['packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts', '3af39de484a2466b4bd3655f7ce1acb966262e91', 'b1ad02e5e971bc0882d9fa8a7e7907ec69933824'], ['packages/frontend/src/app/deliveries/hooks/deliveryRent.helper.ts', 'ac96ab78f5923a05d88cf88ce7323dc96308c1eb', 'a33f8241b7e17c35bb9e48277f4211860f7f02e5'],
  ], '2026-12-30T18:15:00Z', '2027-02-28T00:00:00Z');
});

test('EX-23 localMap permits only exact local Phase 5 transitions while blocking unpinned PR head or altered hashes', () => {
  const source = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  for (const [file, base, after] of [
    ['packages/frontend/src/app/deliveries/components/DeliveryBagCompositionFields.tsx', '2d70fb4cfb6414c696b1c51ae5ee14a47e412f04', '4b41c2556f27fd57a6d7b2d905fc1a0558d75dfe'], ['packages/frontend/src/app/deliveries/components/IssueDeliveryFormFields.tsx', '34a7b7445e8ab7bd19a99a03eaaec8ba6cf06ede', 'fc30272d0ae27f137c686e2825526dcfe6c2f3e7'],
    ['packages/frontend/src/app/deliveries/hooks/deliveryFormDerived.helper.ts', 'b1ad02e5e971bc0882d9fa8a7e7907ec69933824', '06b804bd7479ccd3a1d0be5fe0dcc0b7a8a006cf'], ['packages/frontend/src/app/deliveries/hooks/deliveryFormValidation.helper.ts', '03d4ec91a2245f5b2b9ec0b5558a26653c923523', '32580b0f755fd6f54fdc3b76399cba33285b843b'],
    ['packages/frontend/src/app/deliveries/hooks/deliveryPayload.helper.ts', 'a4055dcfdb34410b924229253789f517af5ad63f', '4314c4178752586a68560d5853800ab0eca16423'], ['packages/frontend/src/app/deliveries/hooks/deliveryRenewalRates.helper.ts', '4227b370fe0ca53be2e032d138f8f3378f35049c', '2eb2ef6d1d9eab60a68cd211e6fe122a5a40be40'],
    ['packages/frontend/src/app/deliveries/hooks/deliveryRent.helper.ts', 'a33f8241b7e17c35bb9e48277f4211860f7f02e5', '552efb1aa76d90a09ae62973b54f8b88fcec6403'], ['packages/frontend/src/app/deliveries/hooks/useCreateDeliveryForm.ts', 'bf0720d16b6aa9bacdec25a8f476ddbb08ce378d', 'd3371ced2b900f3e9a837908d3d87be04f7cf8c2'],
  ]) {
    let staged = after;
    const mod = { exports: {} };
    vm.runInNewContext(source, { module: mod, Date: class extends Date { static now() { return Date.parse('2026-12-30T20:45:00Z'); } },
      require: () => ({ execFileSync: (_g, args) => args[0] === 'diff' ? '' : args[0] === 'ls-files' ? `100644 ${staged} 0\t${file}\n` : `100644 blob ${base}\t${file}\n` }) });
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'HEAD', index: true }), []);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'main', head: 'head' }), [file]);
    staged = 'c'.repeat(40);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'HEAD', index: true }), [file]);
  }
});
