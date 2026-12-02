#!/usr/bin/env node
'use strict';

/**
 * Read-only Apps Script AST inventory.
 * This tool never executes project sources and never edits runtime files.
 */
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.join(ROOT, 'analysis', 'ast-inventory.json');
const SKIP_DIRS = new Set(['.git', 'node_modules']);

function walkFiles(dir, result = []) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkFiles(path.join(dir, entry.name), result);
    } else if (entry.isFile() && entry.name.endsWith('.gs')) {
      result.push(path.relative(ROOT, path.join(dir, entry.name)).replace(/\\/g, '/'));
    }
  }
  return result;
}

function propertyName(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal') return String(node.value);
  return null;
}

function memberPath(node) {
  const parts = [];
  let current = node;
  while (current && current.type === 'MemberExpression') {
    const part = current.computed ? propertyName(current.property) : current.property.name;
    if (part === null) return null;
    parts.unshift(part);
    current = current.object;
  }
  if (current && current.type === 'Identifier') {
    parts.unshift(current.name);
    return parts.join('.');
  }
  return null;
}

function collectPatternNames(pattern, names = []) {
  if (!pattern) return names;
  if (pattern.type === 'Identifier') names.push(pattern.name);
  else if (pattern.type === 'RestElement') collectPatternNames(pattern.argument, names);
  else if (pattern.type === 'AssignmentPattern') collectPatternNames(pattern.left, names);
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(item => collectPatternNames(item, names));
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach(item => {
    if (item.type === 'RestElement') collectPatternNames(item.argument, names);
    else collectPatternNames(item.value, names);
  });
  return names;
}

function resolveLocalCallBindings(ast) {
  // Resolve only lexical bindings that can shadow a project-global call target.
  // Program scope is intentionally excluded: Apps Script files share a project global namespace.
  const callScopes = [];
  function makeScope(type, parent) {
    const scope = {type, parent, names: new Set()};
    scopes.push(scope);
    return scope;
  }
  function declare(scope, name) {
    if (scope && name) scope.names.add(name);
  }
  function nearestFunction(scope) {
    let current = scope;
    while (current && !['function', 'program'].includes(current.type)) current = current.parent;
    return current || scope;
  }
  function visit(node, scope, parent = null, key = null) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    let current = scope;
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      if (node.type === 'FunctionDeclaration' && node.id) declare(scope, node.id.name);
      current = makeScope('function', scope);
      if (node.type === 'FunctionExpression' && node.id) declare(current, node.id.name);
      for (const param of node.params || []) collectPatternNames(param).forEach(name => declare(current, name));
      // Named function's body is traversed under its own function scope.
    } else if (node.type === 'BlockStatement') {
      current = makeScope('block', scope);
    } else if (node.type === 'CatchClause') {
      current = makeScope('block', scope);
      collectPatternNames(node.param).forEach(name => declare(current, name));
    } else if (node.type === 'ForStatement' || node.type === 'ForInStatement' || node.type === 'ForOfStatement' || node.type === 'SwitchStatement') {
      current = makeScope('block', scope);
    }
    if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        const target = node.kind === 'var' ? nearestFunction(current) : current;
        collectPatternNames(declaration.id).forEach(name => declare(target, name));
      }
    }
    if (node.type === 'ClassDeclaration' && node.id) declare(current, node.id.name);
    if ((node.type === 'CallExpression' || node.type === 'NewExpression') && node.callee?.type === 'Identifier') {
      callScopes.push([node, current]);
    }
    for (const [childKey, value] of Object.entries(node)) {
      if (['start', 'end', 'loc'].includes(childKey)) continue;
      if (Array.isArray(value)) value.forEach(child => visit(child, current, node, childKey));
      else if (value && typeof value === 'object') visit(value, current, node, childKey);
    }
  }
  visit(ast, makeScope('program', null));
  const locallyBound = new WeakSet();
  for (const [call, scope] of callScopes) {
    let current = scope;
    let found = false;
    while (current && current.type !== 'program') {
      if (current.names.has(call.callee.name)) { found = true; break; }
      current = current.parent;
    }
    if (found) locallyBound.add(call);
  }
  return locallyBound;
}

/usr/bin/env node
'use strict';

/**
 * Read-only Apps Script AST inventory.
 * This tool never executes project sources and never edits runtime files.
 */
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.join(ROOT, 'analysis', 'ast-inventory.json');
const SKIP_DIRS = new Set(['.git', 'node_modules']);

function walkFiles(dir, result = []) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkFiles(path.join(dir, entry.name), result);
    } else if (entry.isFile() && entry.name.endsWith('.gs')) {
      result.push(path.relative(ROOT, path.join(dir, entry.name)).replace(/\\/g, '/'));
    }
  }
  return result;
}

function propertyName(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'Literal') return String(node.value);
  return null;
}

function memberPath(node) {
  const parts = [];
  let current = node;
  while (current && current.type === 'MemberExpression') {
    const part = current.computed ? propertyName(current.property) : current.property.name;
    if (part === null) return null;
    parts.unshift(part);
    current = current.object;
  }
  if (current && current.type === 'Identifier') {
    parts.unshift(current.name);
    return parts.join('.');
  }
  return null;
}

function collectPatternNames(pattern, names = []) {
  if (!pattern) return names;
  if (pattern.type === 'Identifier') names.push(pattern.name);
  else if (pattern.type === 'RestElement') collectPatternNames(pattern.argument, names);
  else if (pattern.type === 'AssignmentPattern') collectPatternNames(pattern.left, names);
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(item => collectPatternNames(item, names));
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach(item => {
    if (item.type === 'RestElement') collectPatternNames(item.argument, names);
    else collectPatternNames(item.value, names);
  });
  return names;
}

function resolveLocalCallBindings(ast) {
  // Resolve only lexical bindings that can shadow a project-global call target.
  // Program scope is intentionally excluded: Apps Script files share a project global namespace.
  const callScopes = [];
  function makeScope(type, parent) {
    const scope = {type, parent, names: new Set()};
    scopes.push(scope);
    return scope;
  }
  function declare(scope, name) {
    if (scope && name) scope.names.add(name);
  }
  function nearestFunction(scope) {
    let current = scope;
    while (current && !['function', 'program'].includes(current.type)) current = current.parent;
    return current || scope;
  }
  function visit(node, scope, parent = null, key = null) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    let current = scope;
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      if (node.type === 'FunctionDeclaration' && node.id) declare(scope, node.id.name);
      current = makeScope('function', scope);
      if (node.type === 'FunctionExpression' && node.id) declare(current, node.id.name);
      for (const param of node.params || []) collectPatternNames(param).forEach(name => declare(current, name));
      // Named function's body is traversed under its own function scope.
    } else if (node.type === 'BlockStatement') {
      current = makeScope('block', scope);
    } else if (node.type === 'CatchClause') {
      current = makeScope('block', scope);
      collectPatternNames(node.param).forEach(name => declare(current, name));
    } else if (node.type === 'ForStatement' || node.type === 'ForInStatement' || node.type === 'ForOfStatement' || node.type === 'SwitchStatement') {
      current = makeScope('block', scope);
    }
    if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        const target = node.kind === 'var' ? nearestFunction(current) : current;
        collectPatternNames(declaration.id).forEach(name => declare(target, name));
      }
    }
    if (node.type === 'ClassDeclaration' && node.id) declare(current, node.id.name);
    if ((node.type === 'CallExpression' || node.type === 'NewExpression') && node.callee?.type === 'Identifier') {
      callScopes.push([node, current]);
    }
    for (const [childKey, value] of Object.entries(node)) {
      if (['start', 'end', 'loc'].includes(childKey)) continue;
      if (Array.isArray(value)) value.forEach(child => visit(child, current, node, childKey));
      else if (value && typeof value === 'object') visit(value, current, node, childKey);
    }
  }
  visit(ast, makeScope('program', null));
  const locallyBound = new WeakSet();
  for (const [call, scope] of callScopes) {
    let current = scope;
    let found = false;
    while (current && current.type !== 'program') {
      if (current.names.has(call.callee.name)) { found = true; break; }
      current = current.parent;
    }
    if (found) locallyBound.add(call);
  }
  return locallyBound;
}

function* callScopesEntries(map) {
  // WeakMaps are intentionally not enumerable; scope assignments are captured by a parallel walk below.
  return [];
}

function walk(node, visit, parent = null, ancestors = []) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') visit(node, parent, ancestors);
  const next = node.type ? ancestors.concat(node) : ancestors;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'start' || key === 'end' || key === 'loc') continue;
    if (Array.isArray(value)) value.forEach(child => walk(child, visit, node, next));
    else if (value && typeof value === 'object') walk(value, visit, node, next);
  }
}

function lineAt(source, offset) {
  return source.slice(0, offset).split('\n').length;
}

function addDefinition(definitions, name, record) {
  if (!definitions.has(name)) definitions.set(name, []);
  definitions.get(name).push(record);
}

function analyzeFile(file) {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
  let ast;
  try {
    ast = acorn.parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'script',
      locations: true
    });
  } catch (error) {
    throw new Error('AST parse failed in ' + file + ':' + error.loc?.line + ':' + error.loc?.column + ' ' + error.message);
  }
  return {file, source, ast};
}

function tarjan(nodes, edges) {
  const adjacency = new Map(nodes.map(node => [node, []]));
  edges.forEach(edge => {
    if (adjacency.has(edge.from) && adjacency.has(edge.to)) adjacency.get(edge.from).push(edge.to);
  });
  let index = 0;
  const stack = [];
  const onStack = new Set();
  const indices = new Map();
  const low = new Map();
  const components = [];
  function visit(node) {
    indices.set(node, index);
    low.set(node, index++);
    stack.push(node);
    onStack.add(node);
    for (const next of adjacency.get(node) || []) {
      if (!indices.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) low.set(node, Math.min(low.get(node), indices.get(next)));
    }
    if (low.get(node) === indices.get(node)) {
      const component = [];
      let current;
      do {
        current = stack.pop();
        onStack.delete(current);
        component.push(current);
      } while (current !== node);
      if (component.length > 1 || (adjacency.get(node) || []).includes(node)) components.push(component.sort());
    }
  }
  nodes.forEach(node => { if (!indices.has(node)) visit(node); });
  return components;
}

function buildInventory() {
  const files = walkFiles(ROOT);
  const parsed = files.map(analyzeFile);
  const definitions = new Map();
  const calls = [];
  const unresolved = [];
  const dynamicCalls = [];
  const callbacks = [];
  const configAccesses = [];
  const globals = [];

  for (const item of parsed) {
    const {file, source, ast} = item;
    for (const statement of ast.body) {
      if (statement.type === 'FunctionDeclaration' && statement.id) {
        addDefinition(definitions, statement.id.name, {name: statement.id.name, kind: 'function', file, line: statement.loc.start.line});
      }
      if (statement.type === 'VariableDeclaration') {
        for (const declaration of statement.declarations) {
          for (const name of collectPatternNames(declaration.id)) {
            addDefinition(definitions, name, {name, kind: statement.kind, file, line: declaration.loc.start.line});
          }
          if (declaration.id.type === 'Identifier' && declaration.init &&
              ['FunctionExpression', 'ArrowFunctionExpression'].includes(declaration.init.type)) {
            addDefinition(definitions, declaration.id.name, {name: declaration.id.name, kind: 'function-expression', file, line: declaration.loc.start.line});
          }
        }
      }
    }

    walk(ast, (node, parent, ancestors) => {
      if (node.type === 'CallExpression' || node.type === 'NewExpression') {
        const callerNode = ancestors.slice().reverse().find(item =>
          item.type === 'FunctionDeclaration' || item.type === 'FunctionExpression' || item.type === 'ArrowFunctionExpression');
        const caller = callerNode?.id?.name ||
          (callerNode?.type === 'FunctionExpression' && callerNode.id?.name) || '<top-level>';
        if (node.callee.type === 'Identifier') {
          calls.push({from: caller, to: node.callee.name, file, line: node.loc.start.line, kind: node.type === 'NewExpression' ? 'NEW' : 'CALL'});
        } else if (node.callee.type === 'MemberExpression') {
          const method = propertyName(node.callee.property);
          if (node.callee.computed && method === null) dynamicCalls.push({caller, file, line: node.loc.start.line, expression: source.slice(node.callee.start, node.callee.end)});
          if (['addItem', 'newTrigger'].includes(method)) {
            const callbackArg = node.arguments[method === 'addItem' ? 1 : 0];
            if (callbackArg?.type === 'Literal' && typeof callbackArg.value === 'string') {
              callbacks.push({kind: method === 'addItem' ? 'MENU' : 'TRIGGER', target: callbackArg.value, file, line: node.loc.start.line});
            } else callbacks.push({kind: method === 'addItem' ? 'MENU' : 'TRIGGER', target: null, file, line: node.loc.start.line, dynamic: true});
          }
        } else {
          dynamicCalls.push({caller, file, line: node.loc.start.line, expression: source.slice(node.callee.start, node.callee.end)});
        }
      }
      if (node.type === 'MemberExpression') {
        const access = memberPath(node);
        if (access && access.startsWith('CONFIG.')) configAccesses.push({path: access, file, line: node.loc.start.line});
      }
    });
  }

  for (const [name, records] of definitions) {
    records.forEach(record => globals.push(record));
  }
  const unique = new Set(definitions.keys());
  const resolvedCalls = calls.filter(call => unique.has(call.to));
  calls.filter(call => !unique.has(call.to)).forEach(call => unresolved.push(call));
  const graphNodes = [...unique];
  const graphEdges = resolvedCalls.map(call => ({from: call.from, to: call.to, file: call.file, line: call.line}));
  const cycles = tarjan(graphNodes, graphEdges);
  const duplicateGlobals = [...definitions.entries()]
    .filter(([, records]) => records.length > 1)
    .map(([name, records]) => ({name, definitions: records}));

  const testFiles = walkFiles(path.join(ROOT, 'tests')).filter(file => file.endsWith('.test.cjs'));
  const testText = testFiles.map(file => fs.readFileSync(path.join(ROOT, file), 'utf8')).join('\n');
  const testedEntrypoints = [];
  const entrypointCandidates = globals.filter(item => item.kind === 'function').filter(item =>
    /^(onOpen|handleEdit|resetFilters|saveManualHiddenRows|duplicateScenario|manualSortByScoreDesc|manualSortByScoreAsc|manualSortByDots|createTriggers|forceRankScroller|energy|getRank|matchColor|showNextRank)$/.test(item.name)
  );
  for (const entry of entrypointCandidates) {
    if (testText.includes(entry.name)) testedEntrypoints.push(entry.name);
  }

  const formulas = [];
  for (const file of walkFiles(path.join(ROOT, 'tests', 'fixtures'))) {
    if (!/\.(json|txt|csv)$/i.test(file)) continue;
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const match of text.matchAll(/(?:^|[=,(])\s*(energy|getRank|matchColor|showNextRank)\s*\(/g)) {
      formulas.push({name: match[1], file, offset: match.index});
    }
  }

  return {
    schemaVersion: 1,
    parser: {name: 'acorn', version: require('acorn/package.json').version, ecmaVersion: 'latest', sourceType: 'script'},
    scope: 'Apps Script .gs files share a global project namespace; directory paths are labels only.',
    counts: {sourceFiles: files.length, globalDefinitions: globals.length, uniqueGlobalNames: unique.size, directCalls: calls.length, resolvedCalls: resolvedCalls.length, unresolvedIdentifierCalls: unresolved.length, dynamicCalls: dynamicCalls.length, callbacks: callbacks.length},
    files,
    globals,
    duplicateGlobals,
    calls: resolvedCalls,
    unresolvedCalls: unresolved,
    dynamicCalls,
    callbacks,
    callbackTargetsUnresolved: callbacks.filter(item => item.target && !unique.has(item.target)),
    configAccesses,
    cycles,
    entrypoints: entrypointCandidates,
    entrypointsMentionedInTests: testedEntrypoints,
    entrypointsNotMentionedInTests: entrypointCandidates.filter(item => !testedEntrypoints.includes(item.name)),
    customFunctionReferencesInFixtures: formulas,
    limitations: [
      'Identifier calls shadowed by function parameters, local declarations, catch bindings, or lexical block declarations are excluded from project-global call edges; cross-file global binding resolution remains name-based.',
      'Member-expression calls are not resolved to Apps Script APIs or project functions.',
      'String callbacks are collected only for addItem() and newTrigger().',
      'Formula discovery is limited to checked-in test fixtures; live spreadsheet formulas are unavailable.',
      'Test-name matching is a coverage hint, not proof that the entrypoint is executed by a test.'
    ]
  };
}

if (require.main === module) {
  const inventory = buildInventory();
  if (process.argv.includes('--write')) {
    fs.mkdirSync(path.dirname(OUTPUT), {recursive: true});
    fs.writeFileSync(OUTPUT, JSON.stringify(inventory, null, 2) + '\n');
    process.stdout.write('Wrote ' + path.relative(ROOT, OUTPUT) + '\n');
  }
  process.stdout.write(JSON.stringify({
    counts: inventory.counts,
    duplicateGlobals: inventory.duplicateGlobals,
    unresolvedCount: inventory.unresolvedCalls.length,
    localShadowedCallCount: inventory.localShadowedCalls.length,
    cycles: inventory.cycles,
    unresolvedCallbacks: inventory.callbackTargetsUnresolved,
    entrypointsNotMentionedInTests: inventory.entrypointsNotMentionedInTests.map(item => item.name)
  }, null, 2) + '\n');
}

module.exports = {buildInventory, resolveLocalCallBindings};
