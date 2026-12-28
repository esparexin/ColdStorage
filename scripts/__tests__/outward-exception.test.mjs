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

test('EX-14 permits only the 11 exact reviewed 4-bucket ledger transitions before expiry', () => {
  const source = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  const pairs = [
    ['packages/contracts/src/inventory.ts', '38f48e1310f4c0a53e6c3332fbe8ee1086167584', 'd3ba701e690ba34151085d42ad1ee0c84b10d0e4'],
    ['packages/contracts/src/bags.ts', 'a9dfefe3774bc3badf725c720998a23786b0dbaf', '96151c5b38769c1cb839718aa3cedbf1b53405d8'],
    ['packages/contracts/src/commodity-rate.ts', 'd5fa292a23cee3a3793adfa9fd3e2c96df2a6cb8', '19624024d659fef91383715e091d339d69b9c043'],
    ['packages/backend/src/database/models/inventory-transaction.model.ts', 'be3e283875c1d032f37978c54129adad71378a91', '74c580b7ea9d96a882cc3e670f84bcc0ecfc147f'],
    ['packages/backend/src/modules/inventory/ledger-polarity.ts', '3faf1e451b76d049d9461b53546b6e1ea4674c6e', '254d439713de69973d645ca0296fc714c7727c1c'],
    ['packages/backend/src/modules/inventory/ledger-balance.ts', '89b34186da297920adbdb0ccd8d901405be2865b', 'b4fd424a45c4750c831a989b74631004e99fe5d1'],
    ['packages/backend/src/modules/inventory/ledger-balance-asof.ts', 'cfcc8749991d471969f28ed1c8389e3da3513cd5', 'dbc506c21f1f80a753566d0e9ebb6c921ab04d5d'],
    ['packages/backend/src/modules/delivery/handlers/delivery-validation.helper.ts', '0ac1e3ec472c93955d64b0817a8473101f4ee677', '1ec2a2bcf3938673ac9caddbb7e5b1d6ee1a9139'],
    ['packages/backend/src/modules/delivery/handlers/delivery-persistence.helper.ts', '87075e4b42e2697b06dcd32fc24d1a2bb89a1625', '187aba205bbfdf8385f59e699025437d04226403'],
    ['packages/backend/src/modules/delivery/handlers/__tests__/delivery-validation.helper.test.ts', '37ff359e755182de0004afb4b8511ab053331e42', 'b3738faa33371a664548473f13e835d949ccff13'],
    ['packages/backend/src/modules/rent/rent-extension.service.ts', '0d4176d9ddb73ace7f133d70c6b0299d3fad98d9', 'dc0a21935892347306b1edb3d71c965497c20a7d'],
  ];
  for (const [file, base, expected] of pairs) {
    let now = Date.parse('2026-12-26T12:00:00Z');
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
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), []);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', index: true }), []);
    after = 'b'.repeat(40);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
    after = expected;
    now = Date.parse('2027-01-31T00:00:00Z');
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
  }
});

test('EX-15 permits only delivery-sb-composition.test.ts exact transition before expiry', () => {
  const source = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  const file = 'packages/backend/src/__tests__/delivery-sb-composition.test.ts';
  const base = '22f79eb37ae747926ab0148b3cbc0ff012c78681';
  const expected = '22dbc11d0c9268e9fab37c435115ed7949842cd8';
  let now = Date.parse('2026-12-26T12:00:00Z');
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
  assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), []);
  assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', index: true }), []);
  after = 'c'.repeat(40);
  assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
  after = expected;
  now = Date.parse('2027-01-31T00:00:00Z');
  assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
});

test('EX-16 permits only the 3 exact reviewed Scope 1 transitions before expiry', () => {
  const source = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  const pairs = [
    ['packages/contracts/src/commodity-rate.ts', '19624024d659fef91383715e091d339d69b9c043', 'c235eadda72872c14e22a40b2556ec8a2f48a9f6'],
    ['packages/backend/src/modules/commodities/commodity-rate.service.ts', '4e16ff7344c0ff62d6879c5bb8b97986f94ed15e', '4a41f9ac21e8113e6a8a2c5eaa61968c8456a978'],
    ['packages/backend/src/modules/commodities/commodity-rate-version.helper.ts', 'd214b5b3ba8763b5f36f1f5eefd1e20e20511ac0', '7422b40ed3ef7b9e9eff0690ca408fc9ba2838a9'],
  ];
  for (const [file, base, expected] of pairs) {
    let now = Date.parse('2026-12-28T00:00:00Z');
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
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), []);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', index: true }), []);
    after = 'd'.repeat(40);
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
    after = expected;
    now = Date.parse('2027-02-28T00:00:00Z');
    assert.deepEqual(mod.exports.lockedOutwardFiles([file], { base: 'base', head: 'head' }), [file]);
  }
});
