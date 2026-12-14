import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('EX-07 permits only an exact test edit before expiry', () => {
  const file = 'packages/backend/src/__tests__/phase2e1-repack-hamali-parity.test.ts';
  const locked = 'packages/backend/src/modules/delivery/handlers/create-delivery.handler.ts';
  const base = '36c3c8b01b2f33a2e0cd367dd984198dcdf02793';
  const expected = '036499c68ffa9a782c4c6f94aff84f664e3a91e5';
  const source = fs.readFileSync(new URL('../governance-pr-outward-lock.cjs', import.meta.url), 'utf8');
  const module = { exports: {} };
  let now = Date.parse('2026-12-14T00:00:00Z');
  let mode = '100644';
  let before = base;
  let after = expected;
  let unstaged = false;
  vm.runInNewContext(source, {
    module,
    Date: class extends Date { static now() { return now; } },
    require: () => ({
      execFileSync: (_git, args) => {
        if (args[0] === 'diff') {
          if (unstaged) throw new Error('Unstaged change');
          return '';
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
  unstaged = true;
  assert.deepEqual(module.exports.lockedOutwardFiles([file], local), [file]);
  after = 'a'.repeat(40);
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
  after = expected;
  before = 'b'.repeat(40);
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
  before = base;
  mode = '100755';
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
  mode = '100644';
  now = Date.parse('2026-12-22T00:00:00Z');
  assert.deepEqual(module.exports.lockedOutwardFiles([file], revisions), [file]);
});
