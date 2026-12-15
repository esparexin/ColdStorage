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
