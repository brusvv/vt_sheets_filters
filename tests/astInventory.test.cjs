'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'tools', 'ast-inventory.cjs');

function runInventory() {
  const result = spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

test('AST inventory parses the complete Apps Script source tree', () => {
  const report = runInventory();
  assert.ok(report.counts.sourceFiles >= 30);
  assert.ok(report.counts.globalDefinitions > 0);
  assert.ok(report.counts.directCalls > 0);
});

test('AST inventory reports known duplicate global definition', () => {
  const report = runInventory();
  const duplicate = report.duplicateGlobals.find(item => item.name === 'auditRichTextMatrix_');
  assert.ok(duplicate, 'expected AUD-002 duplicate to remain visible');
  assert.equal(duplicate.definitions.length, 2);
});

test('AST inventory exposes unresolved menu callback instead of silently dropping it', () => {
  const report = runInventory();
  const callback = report.unresolvedCallbacks.find(item => item.target === 'showGitHubBootstrapGuide');
  assert.ok(callback, 'expected AUD-015 missing menu callback to be reported');
  assert.equal(callback.kind, 'MENU');
});

test('AST inventory does not report direct-call SCC cycles in current source', () => {
  const report = runInventory();
  assert.deepEqual(report.cycles, []);
});
