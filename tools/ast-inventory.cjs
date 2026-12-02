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

