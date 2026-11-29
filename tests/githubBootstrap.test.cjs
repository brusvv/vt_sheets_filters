const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'bootstrap', 'VT_RANK_BOOTSTRAP.gs'),
  'utf8'
);

function loadBootstrap() {
  const context = { Object, Array, String, Number, Error, Date, JSON, Math, RegExp };
  vm.runInNewContext(source, context);
  return context;
}

test('bootstrap selects only managed Apps Script source files', () => {
  const ctx = loadBootstrap();
  const files = ctx.vtRankBootstrapSelectSourceFiles_([
    { type: 'blob', path: 'config/config.gs', sha: 'a', size: 100 },
    { type: 'blob', path: 'core/triggers.gs', sha: 'b', size: 100 },
    { type: 'blob', path: 'tests/updater.test.cjs', sha: 'c', size: 100 },
    { type: 'blob', path: 'README.md', sha: 'd', size: 100 },
    { type: 'blob', path: 'experiments/demo.gs', sha: 'e', size: 100 }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(files)), [
    { path: 'config/config.gs', sha: 'a', size: 100, appsScriptName: 'config' },
    { path: 'core/triggers.gs', sha: 'b', size: 100, appsScriptName: 'triggers' }
  ]);
});

test('bootstrap blocks duplicate flat Apps Script filenames', () => {
  const ctx = loadBootstrap();
  assert.throws(() => ctx.vtRankBootstrapSelectSourceFiles_([
    { type: 'blob', path: 'core/utils.gs', sha: 'a', size: 10 },
    { type: 'blob', path: 'config/utils.gs', sha: 'b', size: 10 }
  ]), /одинаковое имя Apps Script/);
});

test('bootstrap requires critical application modules', () => {
  const ctx = loadBootstrap();
  assert.throws(() => ctx.vtRankBootstrapAssertRequiredFiles_([
    { path: 'config/config.gs' },
    { path: 'core/triggers.gs' }
  ]), /core\/githubUpdater.gs/);
});

test('bootstrap accepts only its own file, the untouched editor starter, and manifest', () => {
  const ctx = loadBootstrap();
  assert.doesNotThrow(() => ctx.vtRankBootstrapAssertEmptyProject_([
    { name: 'VT_RANK_BOOTSTRAP', type: 'SERVER_JS', source },
    { name: 'Code', type: 'SERVER_JS', source: 'function myFunction() {}' },
    { name: 'appsscript', type: 'JSON', source: '{}' }
  ]));
  assert.throws(() => ctx.vtRankBootstrapAssertEmptyProject_([
    { name: 'VT_RANK_BOOTSTRAP', type: 'SERVER_JS', source },
    { name: 'customLogic', type: 'SERVER_JS', source: 'function customLogic() {}' },
    { name: 'appsscript', type: 'JSON', source: '{}' }
  ]), /пользовательский скрипт/);
  assert.throws(() => ctx.vtRankBootstrapAssertEmptyProject_([
    { name: 'VT_RANK_BOOTSTRAP', type: 'SERVER_JS', source },
    { name: 'dialog', type: 'HTML', source: '<p>custom</p>' },
    { name: 'appsscript', type: 'JSON', source: '{}' }
  ]), /дополнительный файл/);
});

test('bootstrap validates branch names', () => {
  const ctx = loadBootstrap();
  assert.doesNotThrow(() => ctx.vtRankBootstrapValidateBranch_('feature/my-branch'));
  assert.throws(() => ctx.vtRankBootstrapValidateBranch_('feature/bad branch'), /Некорректное имя/);
  assert.throws(() => ctx.vtRankBootstrapValidateBranch_('feature/a?b'), /Некорректное имя/);
});


test('bootstrap exposes the Google API error body on Projects API failures', () => {
  const ctx = loadBootstrap();
  ctx.ScriptApp = { getOAuthToken: () => 'test-token' };
  ctx.UrlFetchApp = {
    fetch: (url, options) => {
      assert.ok(url.includes('https://script.googleapis.com/v1/projects/script-id/content'));
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      return {
        getResponseCode: () => 403,
        getContentText: () => JSON.stringify({
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            message: 'The caller does not have permission'
          }
        }),
        getAllHeaders: () => ({ 'x-request-id': 'request-123' })
      };
    }
  };

  assert.throws(
    () => ctx.vtRankBootstrapGetProjectContent_('script-id'),
    error => {
      assert.match(error.message, /HTTP: 403/);
      assert.match(error.message, /PERMISSION_DENIED/);
      assert.match(error.message, /The caller does not have permission/);
      assert.match(error.message, /request-123/);
      return true;
    }
  );
});

test('bootstrap accepts a valid Projects API content response', () => {
  const ctx = loadBootstrap();
  ctx.ScriptApp = { getOAuthToken: () => 'test-token' };
  ctx.UrlFetchApp = {
    fetch: () => ({
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({ files: [
        { name: 'appsscript', type: 'JSON', source: '{}' }
      ] })
    })
  };

  const result = ctx.vtRankBootstrapGetProjectContent_('script-id');
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].name, 'appsscript');
});

test('bootstrap rejects a successful Projects API response without files array', () => {
  const ctx = loadBootstrap();
  ctx.ScriptApp = { getOAuthToken: () => 'test-token' };
  ctx.UrlFetchApp = {
    fetch: () => ({
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({ projectId: 'script-id' })
    })
  };

  assert.throws(
    () => ctx.vtRankBootstrapGetProjectContent_('script-id'),
    /отсутствует массив files/
  );
});
