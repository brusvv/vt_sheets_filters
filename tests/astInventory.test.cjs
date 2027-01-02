'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const acorn = require('acorn');
const {resolveLocalCallBindings, functionOwnerName, staticMemberCallInfo, buildInventory, collectModuleImportRecords, collectModuleExportRecords} = require('../tools/ast-inventory.cjs');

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

test('AST classifies statically named member calls on expression receivers', () => {
  const fixtures = [
    '/^[a-f0-9]{40}$/i.test(value)',
    'new Date().toISOString()',
    'PropertiesService.getScriptProperties().getProperty(name)',
    'previousManifest.files.filter(predicate).map(mapper)',
    'object["knownMethod"]()'
  ];
  for (const source of fixtures) {
    const ast = acorn.parse(source, {ecmaVersion: 'latest'});
    const calls = [];
    function visit(node) {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') calls.push(node.callee);
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(visit);
        else if (value && typeof value === 'object') visit(value);
      }
    }
    visit(ast);
    const infos = calls.map(node => staticMemberCallInfo(node, source));
    assert.ok(infos.every(Boolean), source + ' should have statically named member calls');
    assert.ok(infos.every(info => info.method && info.expression && info.receiverExpression));
  }

  const computed = acorn.parse('object[methodName]()', {ecmaVersion: 'latest'});
  assert.equal(staticMemberCallInfo(computed.body[0].expression.callee, 'object[methodName]()'), null);
});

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

test('scope resolver excludes calls shadowed by parameters and local declarations', () => {
  const ast = acorn.parse(`
    function parameterShadow(getRank) { getRank(); }
    function localShadow() { const getRank = () => 1; getRank(); }
    function globalReference() { getRank(); }
  `, {ecmaVersion: 'latest', sourceType: 'script'});
  const local = resolveLocalCallBindings(ast);
  const calls = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') calls.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  assert.equal(calls.length, 3);
  assert.equal(calls.filter(call => local.has(call)).length, 2);
});

test('scope resolver respects block scope and does not leak let bindings', () => {
  const ast = acorn.parse(`
    function scoped() {
      { let energy = () => 1; energy(); }
      energy();
    }
  `, {ecmaVersion: 'latest', sourceType: 'script'});
  const local = resolveLocalCallBindings(ast);
  const calls = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') calls.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  assert.equal(calls.length, 2);
  assert.equal(local.has(calls[0]), true);
  assert.equal(local.has(calls[1]), false);
});

test('AST inventory classifies known JavaScript global constructors and helpers', () => {
  const report = runInventory();
  assert.ok(report.knownBuiltinCallCount >= 300);
  assert.equal(report.unresolvedCount, 0, 'all current unresolved calls should be classified or resolved');
});

test('scope resolver applies var hoisting across nested blocks', () => {
  const ast = acorn.parse(`
    function hoisted() {
      callTarget();
      { var callTarget = function() {}; }
    }
  `, {ecmaVersion: 'latest', sourceType: 'script'});
  const local = resolveLocalCallBindings(ast);
  const calls = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') calls.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  assert.equal(calls.length, 1);
  assert.equal(local.has(calls[0]), true);
});

test('scope resolver handles named function-expression self bindings', () => {
  const ast = acorn.parse(`
    const outer = function inner() { inner(); };
    function unrelated() { inner(); }
  `, {ecmaVersion: 'latest', sourceType: 'script'});
  const local = resolveLocalCallBindings(ast);
  const calls = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') calls.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(ast);
  assert.equal(calls.length, 2);
  assert.equal(local.has(calls[0]), true);
  assert.equal(local.has(calls[1]), false);
});

test('AST inventory distinguishes menu, installable trigger, and simple trigger callbacks', () => {
  const report = runInventory();
  const menu = report.callbacks.find(item => item.kind === 'MENU' && item.target === 'showGitHubBootstrapGuide');
  const installable = report.callbacks.find(item => item.kind === 'INSTALLABLE_TRIGGER' && item.target === 'handleEdit');
  const simple = report.callbacks.find(item => item.kind === 'SIMPLE_TRIGGER' && item.target === 'onOpen');
  assert.ok(menu, 'missing GitHub guide callback should remain visible');
  assert.ok(installable, 'installable edit trigger should be registered');
  assert.ok(simple, 'simple onOpen trigger should be registered');
  assert.ok(report.counts.callbackKinds.MENU > 0);
  assert.ok(report.counts.callbackKinds.INSTALLABLE_TRIGGER > 0);
  assert.ok(report.counts.callbackKinds.SIMPLE_TRIGGER > 0);
});

test('function ownership resolves assigned arrows, object callbacks, and inline callbacks', () => {
  const ast = acorn.parse(`
    const refreshRanks = () => recalculate();
    const handlers = {onSuccess: function () { finish(); }};
    function install() { api.withSuccessHandler(() => done()); }
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const owners = [];
  function visit(node, ancestors = []) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    if (['FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)) {
      owners.push(functionOwnerName(node, ancestors, 'fixture.gs'));
    }
    const next = ancestors.concat(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => visit(child, next));
      else if (value && typeof value === 'object') visit(value, next);
    }
  }
  visit(ast);
  assert.deepEqual(owners, ['refreshRanks', 'onSuccess', 'callback:api.withSuccessHandler@4']);
});


test('AST inventory preserves distinct same-line direct call sites with source offsets', () => {
  const inventory = buildInventory();
  const sameLine = inventory.calls.filter(call => call.file === 'filtering/energyMask.gs' && call.line === 204 && call.to === 'isEmptyCellValue_');
  assert.equal(sameLine.length, 2);
  assert.equal(new Set(sameLine.map(call => call.column)).size, 2);
  assert.equal(new Set(sameLine.map(call => call.start)).size, 2);
  assert.ok(sameLine.every(call => Number.isInteger(call.end) && call.end > call.start));
});


test('AST call ownership stays with inline lock callbacks, not result variables', () => {
  const inventory = buildInventory();
  const filterCall = inventory.calls.find(call => call.file === 'filtering/filterOperations.gs' && call.to === 'applyFilters' && call.line === 215);
  assert.ok(filterCall);
  assert.equal(filterCall.from, 'callback:withProjectLock@172');

  const visibilityCall = inventory.calls.find(call => call.file === 'sorting/sortOperations.gs' && call.to === 'readSortVisibilityContext_' && call.line === 265);
  assert.ok(visibilityCall);
  assert.equal(visibilityCall.from, 'callback:withProjectLock@197');

  const planCall = inventory.calls.find(call => call.file === 'sorting/sortOperations.gs' && call.to === 'sortScenarioBlocksDetailed_' && call.line === 278);
  assert.ok(planCall);
  assert.equal(planCall.from, 'callback:withProjectLock@197');
});


test('JavaScript module inventory records local imports and exports without cross-module call claims', () => {
  const inventory = buildInventory();
  const modules = inventory.moduleInventory;
  assert.ok(modules.modules.some(item => item.file === 'tools/graph-query.cjs'));
  assert.ok(modules.imports.some(item =>
    item.from === 'tools/graph-generator.cjs' &&
    item.specifier === './ast-inventory.cjs' &&
    item.to === 'tools/ast-inventory.cjs' &&
    item.resolution === 'resolved-local'
  ));
  assert.ok(modules.exports.some(item =>
    item.file === 'tools/ast-inventory.cjs' && item.name === 'buildInventory'
  ));
  assert.ok(modules.importBindings.some(item =>
    item.from === 'tools/graph-generator.cjs' &&
    item.specifier === './ast-inventory.cjs' &&
    item.localName === 'buildInventory' &&
    item.importedName === 'buildInventory' &&
    item.bindingKind === 'named'
  ));
  assert.ok(modules.importBindings.some(item =>
    item.from === 'tools/graph-generator.cjs' &&
    item.specifier === './data-contracts.cjs' &&
    item.localName === 'DATA_CONTRACTS' &&
    item.importedName === 'DATA_CONTRACTS' &&
    item.bindingKind === 'named'
  ));
  assert.equal(modules.counts.importBindings, modules.importBindings.length);
  assert.equal(modules.counts.dynamicImports, modules.dynamicImports.length);
  assert.equal(modules.counts.unsupportedImports, modules.unsupportedImports.length);
  assert.ok(Array.isArray(modules.unsupportedImports));
  assert.ok(modules.importBindings.every(item =>
    ['resolved-local', 'external-package', 'unresolved-local'].includes(item.resolution) &&
    item.localName && item.importedName && item.bindingKind &&
    Number.isInteger(item.start) && Number.isInteger(item.end) && item.end > item.start
  ));
  assert.ok(modules.dynamicImports.every(item =>
    ['require', 'import()'].includes(item.kind) && item.reason &&
    Number.isInteger(item.start) && Number.isInteger(item.end) && item.end > item.start
  ));
  assert.match(modules.scope, /no cross-module CALL edges/);
  assert.equal(modules.counts.modules, inventory.projectFileInventory.javascriptFiles.length);
  assert.equal(modules.counts.imports, modules.imports.length);
  assert.equal(modules.counts.exports, modules.exports.length);
  assert.ok(modules.imports.every(item =>
    ['resolved-local', 'external-package', 'unresolved-local'].includes(item.resolution)
  ));
});

test('module import binding fixtures preserve CommonJS and ESM names and aliases', () => {
  const commonJs = acorn.parse(`
    const whole = require('./target');
    const {readValue, writeValue: writeAlias} = require('./target');
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const esm = acorn.parse(`
    import defaultThing from './target';
    import * as namespaceThing from './target';
    import {readValue, writeValue as writeAlias} from './target';
  `, {ecmaVersion: 'latest', sourceType: 'module', locations: true});
  const resolveLocal = (file, specifier) => specifier === './target' ? 'tools/target.cjs' : null;
  const cjsRecords = collectModuleImportRecords(commonJs, 'tools/fixture.cjs', resolveLocal);
  const esmRecords = collectModuleImportRecords(esm, 'tools/fixture.mjs', resolveLocal);

  assert.deepEqual(cjsRecords.importBindings.map(item => [item.localName, item.importedName, item.bindingKind]), [
    ['whole', '*', 'namespace'],
    ['readValue', 'readValue', 'named'],
    ['writeAlias', 'writeValue', 'named-alias']
  ]);
  assert.deepEqual(esmRecords.importBindings.map(item => [item.localName, item.importedName, item.bindingKind]), [
    ['defaultThing', 'default', 'default'],
    ['namespaceThing', '*', 'namespace'],
    ['readValue', 'readValue', 'named'],
    ['writeAlias', 'writeValue', 'named-alias']
  ]);
  assert.ok([...cjsRecords.importBindings, ...esmRecords.importBindings].every(item =>
    item.resolution === 'resolved-local' && item.to === 'tools/target.cjs' &&
    Number.isInteger(item.start) && Number.isInteger(item.end) && item.end > item.start
  ));
});

test('module import inventory keeps dynamic and unresolved imports uncertain', () => {
  const ast = acorn.parse(`
    const target = require(targetName);
    require('./missing');
    import('./dynamic-' + suffix);
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleImportRecords(ast, 'tools/dynamic-fixture.cjs',
    (file, specifier) => null);

  assert.equal(records.importBindings.length, 0);
  assert.deepEqual(records.dynamicImports.map(item => item.kind), ['require', 'import()']);
  assert.ok(records.dynamicImports.every(item => item.reason && item.start < item.end));
});

test('module import inventory does not promote unsupported destructuring to proven bindings', () => {
  const ast = acorn.parse(`
    const {value = fallback, ...rest} = require('./target');
    const {[dynamicKey]: computed} = require('./target');
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleImportRecords(ast, 'tools/unsupported-fixture.cjs',
    (file, specifier) => 'tools/target.cjs');

  assert.deepEqual(records.importBindings, []);
});

test('module import inventory classifies ESM aliases and records unsupported CommonJS destructuring', () => {
  const esm = acorn.parse(`
    import {plainName, sourceName as localAlias} from './target';
  `, {ecmaVersion: 'latest', sourceType: 'module', locations: true});
  const cjs = acorn.parse(`
    const {plainName, sourceName: localAlias, withDefault = fallback, [computedKey]: computed, ...rest} = require('./target');
    const invalid = require('./target', extra);
    require('./literal', extra);
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const resolveLocal = (file, specifier) => specifier.startsWith('./') ? 'tools/target.cjs' : null;
  const esmRecords = collectModuleImportRecords(esm, 'tools/aliases.mjs', resolveLocal);
  const cjsRecords = collectModuleImportRecords(cjs, 'tools/unsupported.cjs', resolveLocal);

  assert.deepEqual(esmRecords.importBindings.map(item =>
    [item.localName, item.importedName, item.bindingKind]), [
    ['plainName', 'plainName', 'named'],
    ['localAlias', 'sourceName', 'named-alias']
  ]);

  assert.deepEqual(cjsRecords.importBindings.map(item =>
    [item.localName, item.importedName, item.bindingKind]), [
    ['plainName', 'plainName', 'named'],
    ['localAlias', 'sourceName', 'named-alias']
  ]);
  assert.deepEqual(cjsRecords.unsupportedImports.map(item => item.reason).sort(), [
    'computed-property-key',
    'default-value',
    'rest-property',
    'unsupported-require-arguments'
  ]);
  assert.equal(cjsRecords.dynamicImports.length, 2);
  assert.deepEqual(cjsRecords.dynamicImports.map(item => item.reason), [
    'unsupported-arguments',
    'unsupported-arguments'
  ]);
  assert.ok(cjsRecords.unsupportedImports.every(item =>
    Number.isInteger(item.start) && Number.isInteger(item.end) && item.end > item.start
  ));
  assert.ok(cjsRecords.dynamicImports.every(item =>
    Number.isInteger(item.start) && Number.isInteger(item.end) && item.end > item.start
  ));
});

test('module export records preserve ESM local aliases and forwarding hops', () => {
  const ast = acorn.parse(`
    const localValue = 1;
    export {localValue as publicValue};
    export {remoteName as forwardedName} from './remote.mjs';
    export * from './wildcard.mjs';
    export * as remoteNamespace from './namespace.mjs';
    export default function namedDefault() {}
  `, {ecmaVersion: 'latest', sourceType: 'module', locations: true});
  const records = collectModuleExportRecords(ast, 'tools/exports.mjs',
    (file, specifier) => specifier === './remote.mjs' ? 'tools/remote.mjs' : null);

  assert.ok(records.exportRecords.some(item =>
    item.exportedName === 'publicValue' && item.localName === 'localValue' &&
    item.exportKind === 'esm-named-alias' && item.resolution === 'local-name' &&
    item.certainty === 'proven'));
  assert.ok(records.exportRecords.some(item =>
    item.exportedName === 'forwardedName' && item.localName === 'remoteName' &&
    item.exportKind === 'esm-reexport' && item.source === './remote.mjs' &&
    item.resolution === 'forwarding-local'));
  assert.ok(records.exportRecords.some(item =>
    item.exportedName === '*' && item.exportKind === 'esm-star-reexport' &&
    item.certainty === 'unknown'));
  assert.ok(records.exportRecords.some(item =>
    item.exportedName === 'remoteNamespace' && item.exportKind === 'esm-namespace-reexport'));
  assert.ok(records.exportRecords.some(item =>
    item.exportedName === 'default' && item.localName === 'namedDefault'));
});

test('CommonJS export records retain local identity and mark opaque values', () => {
  const ast = acorn.parse(`
    const localHandler = function () {};
    exports.named = localHandler;
    module.exports.alias = localHandler;
    module.exports = {localHandler, method() {}, get computed() { return 1; }, ...extra};
    module.exports = require('./forwarded');
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleExportRecords(ast, 'tools/exports.cjs',
    (file, specifier) => specifier === './forwarded' ? 'tools/forwarded.cjs' : null);

  assert.ok(records.exportRecords.some(item =>
    item.exportedName === 'named' && item.localName === 'localHandler' &&
    item.exportKind === 'commonjs-exports-property' && item.certainty === 'unknown'));
  assert.ok(records.unsupportedExports.some(item =>
    item.reason === 'overwritten-by-module-exports-assignment'));
  assert.ok(records.exportRecords.some(item =>
    item.exportedName === 'alias' && item.localName === 'localHandler' &&
    item.exportKind === 'commonjs-module-exports-property' && item.certainty === 'unknown'));
  assert.ok(records.exportRecords.some(item =>
    item.exportedName === 'localHandler' && item.localName === 'localHandler' &&
    item.exportKind === 'commonjs-object-property'));
  assert.ok(records.exportRecords.some(item =>
    item.exportedName === '*' && item.exportKind === 'commonjs-module-forward' &&
    item.source === './forwarded' && item.resolution === 'forwarding-local'));
  assert.ok(records.unsupportedExports.some(item => item.reason === 'object-spread'));
});

test('module export records never claim computed names or duplicate public names as proven', () => {
  const ast = acorn.parse(`
    exports[firstName] = value;
    exports.duplicate = first;
    module.exports.duplicate = second;
    module.exports = {[dynamicName]: value};
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleExportRecords(ast, 'tools/ambiguous.cjs', () => null);

  assert.ok(records.unsupportedExports.some(item => item.reason === 'computed-export-name'));
  const duplicates = records.exportRecords.filter(item => item.exportedName === 'duplicate');
  assert.equal(duplicates.length, 2);
  assert.ok(duplicates.every(item => item.certainty === 'ambiguous'));
});


test('CommonJS export evidence downgrades conditional, deferred, and detached writes', () => {
  const ast = acorn.parse(`
    const initial = 1;
    exports.before = initial;
    module.exports = {active: initial};
    exports.detached = initial;
    if (enabled) module.exports.conditional = initial;
    function registerLater() {
      module.exports.deferred = initial;
    }
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleExportRecords(ast, 'tools/export-flow.cjs', () => null);

  const before = records.exportRecords.find(item =>
    item.exportKind === 'commonjs-exports-property' && item.exportedName === 'before');
  const detached = records.exportRecords.find(item =>
    item.exportKind === 'commonjs-exports-property' && item.exportedName === 'detached');
  const conditional = records.exportRecords.find(item =>
    item.exportKind === 'commonjs-module-exports-property' && item.exportedName === 'conditional');
  const deferred = records.exportRecords.find(item =>
    item.exportKind === 'commonjs-module-exports-property' && item.exportedName === 'deferred');

  assert.equal(before.certainty, 'unknown');
  assert.equal(detached.certainty, 'unknown');
  assert.equal(conditional.certainty, 'unknown');
  assert.equal(deferred.certainty, 'unknown');
  assert.ok(records.unsupportedExports.some(item => item.reason === 'overwritten-by-module-exports-assignment'));
  assert.ok(records.unsupportedExports.some(item => item.reason === 'exports-alias-detached'));
  assert.ok(records.unsupportedExports.some(item => item.reason === 'conditional-export-write'));
  assert.ok(records.unsupportedExports.some(item => item.reason === 'deferred-function-body'));
});

test('module import collector invokes the inventory visitor once per AST node', () => {
  const ast = acorn.parse(`
    import {value as alias} from './target.mjs';
    function nested() {
      const target = require('./target');
      return import('./lazy-' + suffix);
    }
  `, {ecmaVersion: 'latest', sourceType: 'module', locations: true});
  const visited = [];
  const records = collectModuleImportRecords(ast, 'tools/visitor.mjs',
    (file, specifier) => 'tools/target.mjs', node => visited.push(node));

  assert.ok(records.importBindings.some(item => item.localName === 'alias'));
  assert.equal(visited[0], ast);
  assert.equal(new Set(visited).size, visited.length);
  assert.ok(visited.length > 10);
});

test('module import collector does not visit the same nested AST node more than once', () => {
  const ast = acorn.parse(`
    function nested() {
      const {value} = require('./target');
      return import('./lazy-' + suffix);
    }
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleImportRecords(ast, 'tools/nested.cjs',
    (file, specifier) => 'tools/target.cjs');

  assert.equal(records.importBindings.length, 1);
  assert.equal(records.dynamicImports.length, 1);
  assert.equal(records.unsupportedImports.length, 0);
  assert.equal(new Set(records.importBindings.map(item => item.start + ':' + item.end)).size, 1);
  assert.equal(new Set(records.dynamicImports.map(item => item.start + ':' + item.end)).size, 1);
});



test('module export records preserve default identifiers and named function-expression values', () => {
  const esm = acorn.parse(`
    const implementation = function implementation() {};
    export default implementation;
  `, {ecmaVersion: 'latest', sourceType: 'module', locations: true});
  const cjs = acorn.parse(`
    exports.named = function namedExport() {};
    module.exports.alias = class AliasExport {};
    module.exports = {handler: function objectHandler() {}};
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const esmRecords = collectModuleExportRecords(esm, 'tools/default-identifier.mjs', () => null);
  const cjsRecords = collectModuleExportRecords(cjs, 'tools/named-expressions.cjs', () => null);
  assert.ok(esmRecords.exportRecords.some(item => item.exportedName === 'default' &&
    item.localName === 'implementation' && item.exportKind === 'esm-default' && item.certainty === 'proven'));
  assert.ok(cjsRecords.exportRecords.some(item => item.exportedName === 'named' &&
    item.localName === 'namedExport' && item.exportKind === 'commonjs-exports-property' && item.certainty === 'unknown'));
  assert.ok(cjsRecords.exportRecords.some(item => item.exportedName === 'alias' &&
    item.localName === 'AliasExport' && item.exportKind === 'commonjs-module-exports-property' && item.certainty === 'unknown'));
  assert.ok(cjsRecords.exportRecords.some(item => item.exportedName === 'handler' &&
    item.localName === 'objectHandler' && item.exportKind === 'commonjs-object-property' && item.certainty === 'proven'));
});

test('module import and export inventory share one AST node traversal', () => {
  const ast = acorn.parse(`
    const imported = require('./target');
    exports.value = imported;
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const visited = [];
  const imports = collectModuleImportRecords(ast, 'tools/shared-pass.cjs', () => 'tools/target.cjs',
    node => visited.push(node));
  const exports = collectModuleExportRecords(ast, 'tools/shared-pass.cjs', () => 'tools/target.cjs', visited);
  assert.equal(new Set(visited).size, visited.length);
  assert.equal(imports.importBindings.length, 1);
  assert.equal(exports.exportRecords.length, 1);
  assert.equal(exports.exportRecords[0].exportedName, 'value');
});


test('export evidence distinguishes local identifiers from inner expression names', () => {
  const ast = acorn.parse(`
    const implementation = function implementation() {};
    exports.reference = implementation;
    exports.inline = function inlineHandler() {};
    module.exports = {handler: class Handler {}};
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleExportRecords(ast, 'tools/export-evidence.cjs', () => null).exportRecords;
  const byName = name => records.find(item => item.exportedName === name);
  assert.equal(byName('reference').resolution, 'local-name');
  assert.equal(byName('inline').resolution, 'expression-name');
  assert.equal(byName('inline').localName, 'inlineHandler');
  assert.equal(byName('handler').resolution, 'expression-name');
  assert.equal(byName('handler').localName, 'Handler');
});


test('CommonJS helper-based export mutations are explicitly unsupported', () => {
  const ast = acorn.parse(`
    Object.defineProperty(exports, 'defined', {value: handler});
    Object.defineProperties(module.exports, {alsoDefined: {value: handler}});
    Object.assign(exports, {assigned: handler});
    Object.assign(module.exports, extraExports);
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleExportRecords(ast, 'tools/helper-exports.cjs', () => null);

  assert.equal(records.exportRecords.length, 0);
  assert.deepEqual(records.unsupportedExports.map(item => item.reason).sort(), [
    'object-assign-mutation',
    'object-assign-mutation',
    'object-property-definition',
    'object-property-definition'
  ]);
  assert.ok(records.unsupportedExports.every(item =>
    item.kind === 'commonjs-export' && Number.isInteger(item.start) &&
    Number.isInteger(item.end) && item.end > item.start
  ));
});

test('module export inventory keeps accessor and missing-forwarding evidence explicit', () => {
  const cjs = acorn.parse(`
    module.exports = {
      get currentValue() { return readValue(); },
      set nextValue(value) { writeValue(value); }
    };
    module.exports = require('./missing-local-module');
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const esm = acorn.parse(`
    export {remoteValue as publicValue} from './missing-esm-module.mjs';
  `, {ecmaVersion: 'latest', sourceType: 'module', locations: true});
  const resolveLocal = () => null;
  const cjsRecords = collectModuleExportRecords(cjs, 'tools/accessors.cjs', resolveLocal);
  const esmRecords = collectModuleExportRecords(esm, 'tools/missing-forward.mjs', resolveLocal);

  for (const name of ['currentValue', 'nextValue']) {
    const accessor = cjsRecords.exportRecords.find(item => item.exportedName === name);
    assert.ok(accessor, 'accessor export should remain visible: ' + name);
    assert.equal(accessor.exportKind, 'commonjs-object-accessor');
    assert.equal(accessor.certainty, 'unknown');
    assert.equal(accessor.resolution, 'value-expression');
  }
  assert.ok(cjsRecords.exportRecords.some(item =>
    item.exportKind === 'commonjs-module-forward' &&
    item.source === './missing-local-module' &&
    item.resolution === 'forwarding-unresolved' &&
    item.certainty === 'unknown'));
  assert.ok(esmRecords.exportRecords.some(item =>
    item.exportKind === 'esm-reexport' &&
    item.source === './missing-esm-module.mjs' &&
    item.resolution === 'forwarding-unresolved'));
});

test('CommonJS export inventory recognizes statically computed module.exports access', () => {
  const ast = acorn.parse(`
    module['exports']['computedName'] = handler;
    module['exports'] = {replacementName: handler};
    Object.defineProperty(module['exports'], 'hiddenName', {value: handler});
  `, {ecmaVersion: 'latest', sourceType: 'script', locations: true});
  const records = collectModuleExportRecords(ast, 'tools/computed-module-exports.cjs', () => null);

  assert.ok(records.exportRecords.some(item =>
    item.exportKind === 'commonjs-module-exports-property' &&
    item.exportedName === 'computedName' &&
    item.localName === 'handler'));
  assert.ok(records.exportRecords.some(item =>
    item.exportKind === 'commonjs-object-property' &&
    item.exportedName === 'replacementName' &&
    item.localName === 'handler'));
  assert.ok(records.unsupportedExports.some(item =>
    item.reason === 'object-property-definition' &&
    item.kind === 'commonjs-export'));
});

function exportsOf(source, sourceType = 'script') {
  const ast = acorn.parse(source, {ecmaVersion: 'latest', sourceType, locations: true});
  return collectModuleExportRecords(ast, 'tools/case.cjs', () => null);
}

function assertNothingProven(source, reason, sourceType) {
  const result = exportsOf(source, sourceType);
  assert.deepEqual(result.exportRecords.filter(item =>
    item.exportKind.startsWith('commonjs-') && item.certainty === 'proven'), [], source);
  assert.ok(result.unsupportedExports.some(item => item.reason === reason), source + ' -> ' + reason);
}

test('only the last unconditional module.exports replacement stays proven', () => {
  const records = exportsOf('module.exports = first; module.exports = second;').exportRecords;
  assert.deepEqual(records.map(item => [item.localName, item.certainty]),
    [['first', 'unknown'], ['second', 'proven']]);
  const conditional = exportsOf('module.exports = a; if (x) module.exports = b;').exportRecords;
  assert.ok(conditional.every(item => item.certainty !== 'proven'));
});

test('invalid CommonJS bindings and unreachable writes are never proven', () => {
  assertNothingProven('export const a = 1; exports.b = b;', 'commonjs-in-esm-module', 'module');
  assertNothingProven('exports = {}; exports.a = a;', 'exports-alias-detached');
  assertNothingProven('const module = {exports: {}}; module.exports.a = a;', 'shadowed-commonjs-binding');
  assertNothingProven('throw error; exports.a = a;', 'unreachable-after-throw');
  assertNothingProven('x ||= (exports.a = a);', 'conditional-export-write');
  assertNothingProven('label: { break label; exports.a = a; }', 'conditional-export-write');
  assertNothingProven('exports.a = a; delete exports.a;', 'deleted-after-write');
});

test('unmodelled CommonJS mutations are reported explicitly', () => {
  assertNothingProven('const out = exports; out.foo = handler;', 'commonjs-export-alias');
  assertNothingProven('out = module.exports; out.foo = handler;', 'commonjs-export-alias');
  assertNothingProven('Reflect.set(exports, "a", a);', 'commonjs-exports-escape');
  assertNothingProven('[exports.a] = values;', 'pattern-export-target');
  assertNothingProven('for (exports.a in values);', 'pattern-export-target');
  assertNothingProven('exports.a += 1;', 'compound-export-assignment');
  assertNothingProven('module.exports = {__proto__: base};', 'prototype-setter');
});
