const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'core', 'githubUpdater.gs'),
  'utf8'
);

function loadUpdater() {
  const context = {
    Object, Array, String, Date, JSON, Math, Error,
    Utilities: {
      newBlob(value) {
        return {
          getBytes() {
            return Array.from(Buffer.from(value, 'utf8'));
          }
        };
      },
      computeDigest(_algorithm, bytes) {
        return Array.from(crypto.createHash('sha1').update(Buffer.from(bytes)).digest())
          .map(byte => byte > 127 ? byte - 256 : byte);
      },
      DigestAlgorithm: { SHA_1: 'SHA_1' }
    }
  };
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

test('remote tree excludes tests, docs, unsupported extensions and oversized entries', () => {
  const ctx = loadUpdater();
  const result = ctx.githubUpdaterManagedTree_([
    { type: 'blob', path: 'filtering/filters.gs', sha: 'a', size: 10 },
    { type: 'blob', path: 'tests/filters.test.cjs', sha: 'b', size: 10 },
    { type: 'blob', path: 'core/NOT_SOURCE.json', sha: 'c', size: 10 },
    { type: 'blob', path: 'core/huge.gs', sha: 'd', size: 300000 },
    { type: 'tree', path: 'core', sha: 'e', size: 0 }
  ]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(result)),
    [{ path: 'filtering/filters.gs', sha: 'a', size: 10 }]
  );
});

test('Git blob SHA matches the canonical empty blob digest', () => {
  const ctx = loadUpdater();
  assert.equal(
    ctx.githubUpdaterGitBlobSha_(''),
    'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391'
  );
});

test('repository paths map to flat Apps Script file names', () => {
  const ctx = loadUpdater();
  assert.deepEqual(
    JSON.parse(JSON.stringify(ctx.githubUpdaterParsePath_('rankscroller/rankScroller.gs'))),
    { name: 'rankScroller', type: 'SERVER_JS' }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(ctx.githubUpdaterParsePath_('filtering/filters.gs'))),
    { name: 'filters', type: 'SERVER_JS' }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(ctx.githubUpdaterParsePath_('templates/dialog.html'))),
    { name: 'dialog', type: 'HTML' }
  );
  assert.throws(() => ctx.githubUpdaterParsePath_('config/settings.json'), /Unsupported/);
});

test('updater rejects basename collisions after Apps Script flattens directories', () => {
  const ctx = loadUpdater();
  assert.equal(ctx.githubUpdaterAssertUniqueAppsScriptNames_([
    { path: 'config/config.gs' },
    { path: 'core/triggers.gs' }
  ]), true);
  assert.throws(() => ctx.githubUpdaterAssertUniqueAppsScriptNames_([
    { path: 'core/utils.gs' },
    { path: 'helpers/utils.gs' }
  ]), /same Apps Script filename/);
});


test('commit comparison keeps only changed managed Apps Script source files', () => {
  const ctx = loadUpdater();
  const result = ctx.githubUpdaterGetManagedChanges_([
    { filename: 'core/triggers.gs', status: 'modified', additions: 4, deletions: 2, changes: 6, sha: 'abc' },
    { filename: 'docs/GITHUB_UPDATER.md', status: 'modified', additions: 10, deletions: 1, changes: 11, sha: 'def' },
    { filename: 'tests/githubUpdater.test.cjs', status: 'modified', additions: 3, deletions: 0, changes: 3, sha: 'ghi' },
    { filename: 'filtering/oldFilter.gs', status: 'removed', additions: 0, deletions: 20, changes: 20, sha: 'jkl' },
    { filename: 'README.md', status: 'modified', additions: 1, deletions: 1, changes: 2, sha: 'mno' }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), [
    { filename: 'core/triggers.gs', status: 'modified', additions: 4, deletions: 2, changes: 6, sha: 'abc' },
    { filename: 'filtering/oldFilter.gs', status: 'removed', additions: 0, deletions: 20, changes: 20, sha: 'jkl' }
  ]);
});

test('commit comparison ignores non-source files and malformed entries', () => {
  const ctx = loadUpdater();
  assert.deepEqual(
    JSON.parse(JSON.stringify(ctx.githubUpdaterGetManagedChanges_([
      null,
      {},
      { filename: 'core/settings.json', status: 'modified' },
      { filename: 'experiments/probe.gs', status: 'added' }
    ]))),
    []
  );
});


test('updater uses Apps Script Script ID API and exposes conventional English update actions', () => {
  assert.equal(source.includes('ScriptApp.getProjectId()'), false);
  assert.equal(source.includes('ScriptApp.getScriptId()'), true);
  assert.match(source, /addItem\('Check for Updates', 'checkGitHubUpdaterUpdates'\)/);\n  assert.match(source, /addItem\('What’s New', 'previewGitHubUpdate'\)/);
  assert.match(source, /addItem\('Install Update', 'installPreviewedGitHubUpdate'\)/);
  assert.match(source, /ui\.alert\(\s*'Install Update\?'[\s\S]*ui\.ButtonSet\.YES_NO/);
});


test('branch selector uses actual newline separators in its prompt', () => {
  assert.equal(source.includes("lines.join('\\\\n')"), false);
  assert.equal(source.includes("lines.join('\\n')"), true);
});


test('update check dialog uses newline escapes rather than literal backslash-n', () => {
  const start = source.indexOf('function checkGitHubUpdaterUpdates()');
  const end = source.indexOf('\\n\\n/**', start);
  const fn = source.slice(start, end);
  assert.equal(fn.includes('\\\\\\\\n'), false);
  assert.equal(fn.includes('\\\\n'), true);
  assert.equal(fn.includes('\\\\\\\\n\\\\\\\\n'), false);
});
