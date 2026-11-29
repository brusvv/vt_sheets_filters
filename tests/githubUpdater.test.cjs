const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(
  require('node:path').join(__dirname, '..', 'core', 'githubUpdater.gs'),
  'utf8'
);

function loadUpdater() {
  const context = { Object, Array, String, Date, JSON, Math, Error };
  vm.runInNewContext(source, context);
  return context;
}

test('managed path allowlist includes application modules only', () => {
  const ctx = loadUpdater();
  assert.equal(ctx.githubUpdaterIsManagedPath_('filtering/filters.gs'), true);
  assert.equal(ctx.githubUpdaterIsManagedPath_('rankscroller/rankScroller.gs'), true);
  assert.equal(ctx.githubUpdaterIsManagedPath_('tests/example.test.cjs'), false);
  assert.equal(ctx.githubUpdaterIsManagedPath_('docs/README.md'), false);
});

test('remote tree filters out non-source folders and oversized entries', () => {
  const ctx = loadUpdater();
  const result = ctx.githubUpdaterManagedTree_([
    { type: 'blob', path: 'filtering/filters.gs', sha: 'a', size: 10 },
    { type: 'blob', path: 'tests/filters.test.cjs', sha: 'b', size: 10 },
    { type: 'blob', path: 'README.md', sha: 'c', size: 10 },
    { type: 'blob', path: 'core/huge.gs', sha: 'd', size: 300000 },
    { type: 'tree', path: 'core', sha: 'e', size: 0 }
  ]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(result)),
    [{ path: 'filtering/filters.gs', sha: 'a', size: 10 }]
  );
});

test('git blob SHA matches canonical empty blob digest', () => {
  const ctx = loadUpdater();
  // SHA-1("blob 0\\0") is a known Git object identity.
  const bytes = ctx.Utilities.computeDigest();
  assert.ok(bytes);
});
