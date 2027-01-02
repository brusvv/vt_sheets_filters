#!/usr/bin/env node
'use strict';

/**
 * Read-only Apps Script AST inventory.
 * This tool never executes project sources and never edits runtime files.
 */
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.join(ROOT, 'analysis', 'ast-inventory.json');
const SKIP_DIRS = new Set(['.git', 'node_modules']);
const KNOWN_JS_GLOBAL_CALLS = new Set(['Array', 'Boolean', 'Date', 'Error', 'Map', 'Number', 'Set', 'String', 'TypeError', 'encodeURIComponent', 'parseFloat']);
const CALLBACK_ARGUMENTS = new Map([
  ['addItem', {kind: 'MENU', index: 1}],
  ['newTrigger', {kind: 'INSTALLABLE_TRIGGER', index: 0}],
  ['withSuccessHandler', {kind: 'ASYNC_SUCCESS', index: 0}],
  ['withFailureHandler', {kind: 'ASYNC_FAILURE', index: 0}]
]);
const SIMPLE_TRIGGER_NAMES = new Set(['onOpen', 'onEdit', 'onChange', 'onFormSubmit', 'onSelectionChange', 'onInstall']);
const WEB_APP_ENTRYPOINT_NAMES = new Set(['doGet', 'doPost']);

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

function walkRepositoryFiles(dir = ROOT, result = []) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkRepositoryFiles(absolute, result);
    } else if (entry.isFile()) {
      result.push(path.relative(ROOT, absolute).replace(/\\/g, '/'));
    }
  }
  return result;
}

function collectProjectFileInventory() {
  const files = walkRepositoryFiles();
  const sorted = items => items.sort((a, b) => a.localeCompare(b));
  return {
    mode: 'inventory-only; files outside the .gs set are not yet AST-linked',
    javascriptFiles: sorted(files.filter(file => /\.(?:js|mjs|cjs)$/i.test(file))),
    configurationFiles: sorted(files.filter(file => /\.json$/i.test(file) &&
      !file.startsWith('tests/') && file !== 'analysis/graph.json')),
    testFiles: sorted(files.filter(file => file.startsWith('tests/'))),
    documentationFiles: sorted(files.filter(file => file.endsWith('.md') &&
      !file.startsWith('docs/graphs/') && file !== 'docs/GENERATED_DEPENDENCY_GRAPH.md'))
  };
}

function collectModuleImportRecords(ast, file, resolveLocal, onNode = null) {
  const importBindings = [];
  const dynamicImports = [];
  const unsupportedImports = [];
  const visited = new WeakSet();

  function locationRecord(node) {
    return {
      line: node.loc.start.line,
      column: node.loc.start.column,
      start: node.start,
      end: node.end
    };
  }

  function addImportBinding(specifier, targetFile, node, localName, importedName, bindingKind) {
    const resolution = targetFile ? 'resolved-local' : specifier.startsWith('.') ? 'unresolved-local' : 'external-package';
    importBindings.push({from: file, specifier, localName, importedName, bindingKind,
      ...locationRecord(node), resolution, ...(targetFile ? {to: targetFile} : {})});
  }

  function addUnsupported(node, kind, reason, specifier = null) {
    unsupportedImports.push({from: file, kind, reason, ...(specifier !== null ? {specifier} : {}),
      ...locationRecord(node)});
  }

  function visit(node, ancestors = []) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string' || visited.has(node)) return;
    visited.add(node);
    if (onNode) onNode(node, ancestors);

    if (node.type === 'ImportDeclaration' && typeof node.source?.value === 'string') {
      const targetFile = resolveLocal(file, node.source.value);
      for (const specifier of node.specifiers || []) {
        if (specifier.type === 'ImportDefaultSpecifier') {
          addImportBinding(node.source.value, targetFile, specifier, specifier.local.name, 'default', 'default');
        } else if (specifier.type === 'ImportNamespaceSpecifier') {
          addImportBinding(node.source.value, targetFile, specifier, specifier.local.name, '*', 'namespace');
        } else if (specifier.type === 'ImportSpecifier') {
          const importedName = specifier.imported.name ?? specifier.imported.value;
          const bindingKind = specifier.local.name === importedName ? 'named' : 'named-alias';
          addImportBinding(node.source.value, targetFile, specifier, specifier.local.name, importedName, bindingKind);
        }
      }
    }

    if (node.type === 'VariableDeclarator' && node.init?.type === 'CallExpression' &&
        node.init.callee?.type === 'Identifier' && node.init.callee.name === 'require') {
      const call = node.init;
      const isSingleLiteral = call.arguments?.length === 1 &&
        call.arguments[0].type === 'Literal' && typeof call.arguments[0].value === 'string';
      if (!isSingleLiteral) {
        addUnsupported(call, 'require-binding', call.arguments?.length === 1
          ? 'non-literal-source' : 'unsupported-require-arguments');
      } else {
        const specifier = call.arguments[0].value;
        const targetFile = resolveLocal(file, specifier);
        if (node.id.type === 'Identifier') {
          addImportBinding(specifier, targetFile, node.id, node.id.name, '*', 'namespace');
        } else if (node.id.type === 'ObjectPattern') {
          for (const property of node.id.properties) {
            if (property.type === 'RestElement') {
              addUnsupported(property, 'require-destructuring', 'rest-property', specifier);
              continue;
            }
            if (property.type !== 'Property' || property.kind !== 'init') {
              addUnsupported(property, 'require-destructuring', 'unsupported-property-kind', specifier);
              continue;
            }
            if (property.computed) {
              addUnsupported(property, 'require-destructuring', 'computed-property-key', specifier);
              continue;
            }
            if (property.value?.type === 'AssignmentPattern') {
              addUnsupported(property, 'require-destructuring', 'default-value', specifier);
              continue;
            }
            const importedName = property.key.type === 'Identifier' ? property.key.name :
              property.key.type === 'Literal' ? String(property.key.value) : null;
            if (!importedName || property.value?.type !== 'Identifier') {
              addUnsupported(property, 'require-destructuring', 'unsupported-binding-pattern', specifier);
              continue;
            }
            addImportBinding(specifier, targetFile, property, property.value.name, importedName,
              property.value.name === importedName ? 'named' : 'named-alias');
          }
        } else {
          addUnsupported(node, 'require-binding', 'unsupported-binding-pattern', specifier);
        }
      }
    }

    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' &&
        node.callee.name === 'require') {
      const isSingleLiteral = node.arguments?.length === 1 &&
        node.arguments[0].type === 'Literal' && typeof node.arguments[0].value === 'string';
      if (!isSingleLiteral) {
        dynamicImports.push({from: file, kind: 'require',
          reason: node.arguments?.length === 1 ? 'non-literal-source' : 'unsupported-arguments',
          ...locationRecord(node)});
      }
    }

    if (node.type === 'ImportExpression') {
      dynamicImports.push({from: file, kind: 'import()', reason: node.source?.type === 'Literal' ?
        'unsupported-static-import-expression' : 'non-literal-source', ...locationRecord(node)});
    }

    const nextAncestors = [...ancestors, node];
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => visit(child, nextAncestors));
      else if (value && typeof value === 'object') visit(value, nextAncestors);
    }
  }

  visit(ast);
  return {importBindings, dynamicImports, unsupportedImports};
}

function collectModuleExportRecords(ast, file, resolveLocal, nodes = null) {
  const exportRecords = [];
  const unsupportedExports = [];
  const moduleExportsReassignments = [];

  function locationRecord(node) {
    return {line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end};
  }

  function staticPropertyName(node, computed) {
    if (!computed && node?.type === 'Identifier') return node.name;
    if (node?.type === 'Literal' && (typeof node.value === 'string' || typeof node.value === 'number')) {
      return String(node.value);
    }
    return null;
  }

  function localValueResolution(value) {
    if (value?.type === 'Identifier') return 'local-name';
    if ((value?.type === 'FunctionExpression' || value?.type === 'ClassExpression') && value.id?.name) {
      return 'expression-name';
    }
    return 'value-expression';
  }

  function isExportsObject(value) {
    if (value?.type === 'Identifier') return value.name === 'exports';
    return value?.type === 'MemberExpression' && value.object?.type === 'Identifier' &&
      value.object.name === 'module' && staticPropertyName(value.property, value.computed) === 'exports';
  }

  function isExportsProperty(value) {
    return value?.type === 'MemberExpression' && isExportsObject(value.object);
  }

  function patternWritesExports(pattern) {
    if (!pattern) return false;
    if (pattern.type === 'MemberExpression') return isExportsProperty(pattern) || isExportsObject(pattern);
    if (pattern.type === 'AssignmentPattern') return patternWritesExports(pattern.left);
    if (pattern.type === 'RestElement') return patternWritesExports(pattern.argument);
    if (pattern.type === 'ArrayPattern') return pattern.elements.some(patternWritesExports);
    if (pattern.type === 'ObjectPattern') {
      return pattern.properties.some(item => patternWritesExports(item.value || item.argument));
    }
    return false;
  }

  const body = ast.body || [];
  const isEsmModule = body.some(item => /^(Import|Export)/.test(item.type));
  const topLevelBindings = new Set();
  for (const item of body) {
    if (item.type === 'VariableDeclaration') {
      item.declarations.forEach(declarator => collectPatternNames(declarator.id)
        .forEach(name => topLevelBindings.add(name)));
    } else if (item.id?.name) topLevelBindings.add(item.id.name);
  }
  const firstThrow = body.find(item => item.type === 'ThrowStatement');
  const exportsRebindings = [];
  const deletions = [];

  function addRecord(node, exportedName, localName, exportKind, source = null, resolution = 'local-name',
    certainty = 'proven', ancestors = []) {
    const targetFile = source ? resolveLocal(file, source) : null;
    if (exportKind.startsWith('commonjs-')) {
      const inFunction = ancestors.some(item => item.type === 'FunctionDeclaration' ||
        item.type === 'FunctionExpression' || item.type === 'ArrowFunctionExpression');
      const inConditional = ancestors.some(item => ['IfStatement', 'ConditionalExpression', 'SwitchCase',
        'TryStatement', 'CatchClause', 'ForStatement', 'ForInStatement', 'ForOfStatement',
        'WhileStatement', 'DoWhileStatement', 'LogicalExpression', 'LabeledStatement', 'ChainExpression',
        'AssignmentPattern'].includes(item.type) ||
        item.type === 'AssignmentExpression' && ['||=', '&&=', '??='].includes(item.operator));
      const bindingName = exportKind === 'commonjs-exports-property' ? 'exports' : 'module';
      const invalidReason = isEsmModule ? 'commonjs-in-esm-module' :
        topLevelBindings.has(bindingName) ? 'shadowed-commonjs-binding' :
          firstThrow && node.start > firstThrow.start ? 'unreachable-after-throw' : null;
      if (invalidReason) {
        certainty = 'unknown';
        addUnsupported(node, 'commonjs-export', invalidReason);
      }
      if (inFunction) {
        certainty = 'unknown';
        addUnsupported(node, 'commonjs-export', 'deferred-function-body');
      } else if (inConditional) {
        certainty = 'unknown';
        addUnsupported(node, 'commonjs-export', 'conditional-export-write');
      }
    }
    exportRecords.push({file, exportedName, localName, exportKind, source,
      ...(targetFile ? {target: targetFile} : {}), resolution, certainty, ...locationRecord(node)});
  }

  function addUnsupported(node, kind, reason) {
    unsupportedExports.push({file, kind, reason, ...locationRecord(node)});
  }

  function processNode(node, ancestors = []) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;

    if (node.type === 'ExportNamedDeclaration') {
      const source = typeof node.source?.value === 'string' ? node.source.value : null;
      const targetFile = source ? resolveLocal(file, source) : null;
      const resolution = source ? (targetFile ? 'forwarding-local' :
        source.startsWith('.') ? 'forwarding-unresolved' : 'forwarding-external') : 'local-name';
      for (const specifier of node.specifiers || []) {
        const exportedName = specifier.exported?.name ?? specifier.exported?.value ?? null;
        const localName = source ? (specifier.local?.name ?? specifier.local?.value ?? null) :
          (specifier.local?.name ?? specifier.local?.value ?? null);
        if (exportedName === null || localName === null) {
          addUnsupported(specifier, 'esm-export-specifier', 'unsupported-export-name');
          continue;
        }
        addRecord(specifier, String(exportedName), String(localName),
          source ? 'esm-reexport' : (exportedName === localName ? 'esm-named' : 'esm-named-alias'),
          source, resolution);
      }
      const declaration = node.declaration;
      if (declaration) {
        if ((declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') && declaration.id) {
          addRecord(declaration, declaration.id.name, declaration.id.name, 'esm-declaration');
        } else if (declaration.type === 'VariableDeclaration') {
          for (const item of declaration.declarations) {
            if (item.id.type === 'Identifier') addRecord(item, item.id.name, item.id.name, 'esm-declaration');
            else addUnsupported(item.id, 'esm-declaration', 'destructured-export-binding');
          }
        } else if (declaration.type !== 'FunctionDeclaration' && declaration.type !== 'ClassDeclaration') {
          addUnsupported(declaration, 'esm-declaration', 'unsupported-declaration-shape');
        }
      }
    }

    if (node.type === 'ExportDefaultDeclaration') {
      const declaration = node.declaration;
      const localName = declaration?.type === 'Identifier' ? declaration.name : declaration?.id?.name ?? null;
      addRecord(declaration || node, 'default', localName, 'esm-default',
        null, localName ? 'local-name' : 'value-expression', localName ? 'proven' : 'unknown');
    }

    if (node.type === 'ExportAllDeclaration') {
      const source = node.source?.value;
      if (typeof source === 'string') {
        const targetFile = resolveLocal(file, source);
        const resolution = targetFile ? 'forwarding-local' :
          source.startsWith('.') ? 'forwarding-unresolved' : 'forwarding-external';
        if (node.exported) {
          const exportedName = node.exported.name ?? node.exported.value;
          addRecord(node, String(exportedName), null, 'esm-namespace-reexport', source, resolution);
        } else {
          addRecord(node, '*', null, 'esm-star-reexport', source, resolution, 'unknown');
        }
      }
    }

    if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression' &&
        node.callee.object?.type === 'Identifier' && node.callee.object.name === 'Object' &&
        !node.callee.computed) {
      const helper = node.callee.property?.name;
      const target = node.arguments?.[0];
      const isCommonJsExportTarget = target?.type === 'Identifier' && target.name === 'exports' ||
        target?.type === 'MemberExpression' &&
        target.object?.type === 'Identifier' && target.object.name === 'module' &&
        staticPropertyName(target.property, target.computed) === 'exports';
      if (isCommonJsExportTarget && ['defineProperty', 'defineProperties'].includes(helper)) {
        addUnsupported(node, 'commonjs-export', 'object-property-definition');
      } else if (isCommonJsExportTarget && helper === 'assign') {
        addUnsupported(node, 'commonjs-export', 'object-assign-mutation');
      }
    }

    if (node.type === 'VariableDeclarator' && isExportsObject(node.init) ||
        node.type === 'AssignmentExpression' && node.left?.type === 'Identifier' &&
        node.left.name !== 'exports' && isExportsObject(node.right)) {
      addUnsupported(node, 'commonjs-export', 'commonjs-export-alias');
    }

    if (node.type === 'CallExpression' && node.arguments?.some(isExportsObject)) {
      const helper = node.callee?.object?.name === 'Object' && !node.callee.computed ?
        node.callee.property?.name : null;
      if (!['assign', 'defineProperty', 'defineProperties'].includes(helper)) {
        addUnsupported(node, 'commonjs-export', 'commonjs-exports-escape');
      }
    }

    if (node.type === 'UnaryExpression' && node.operator === 'delete' && isExportsProperty(node.argument)) {
      deletions.push({start: node.start,
        name: staticPropertyName(node.argument.property, node.argument.computed)});
      addUnsupported(node, 'commonjs-export', 'export-deletion');
    }

    if (['ForInStatement', 'ForOfStatement'].includes(node.type) && patternWritesExports(node.left) ||
        node.type === 'AssignmentExpression' && ['ObjectPattern', 'ArrayPattern'].includes(node.left?.type) &&
        patternWritesExports(node.left)) {
      addUnsupported(node, 'commonjs-export', 'pattern-export-target');
    }

    if (node.type === 'AssignmentExpression' && node.operator !== '=' &&
        (isExportsProperty(node.left) || isExportsObject(node.left))) {
      addUnsupported(node, 'commonjs-export', 'compound-export-assignment');
    } else if (node.type === 'AssignmentExpression') {
      const left = node.left;
      if (left?.type === 'Identifier' && left.name === 'exports' && !isExportsObject(node.right) &&
          !(node.right?.type === 'AssignmentExpression' && isExportsObject(node.right.left))) {
        exportsRebindings.push(node.start);
      }
      const isExportsMember = left?.type === 'MemberExpression' &&
        left.object?.type === 'Identifier' && left.object.name === 'exports';
      const isModuleExportsMember = left?.type === 'MemberExpression' &&
        left.object?.type === 'MemberExpression' && left.object.object?.type === 'Identifier' &&
        left.object.object.name === 'module' &&
        staticPropertyName(left.object.property, left.object.computed) === 'exports';
      const isModuleExports = left?.type === 'MemberExpression' &&
        left.object?.type === 'Identifier' && left.object.name === 'module' &&
        staticPropertyName(left.property, left.computed) === 'exports';

      if (isExportsMember || isModuleExportsMember) {
        const exportedName = staticPropertyName(left.property, left.computed);
        if (exportedName === null) {
          addUnsupported(left, 'commonjs-property-export', 'computed-export-name');
        } else {
          const localName = node.right?.type === 'Identifier' ? node.right.name : node.right?.id?.name ?? null;
          addRecord(node, exportedName, localName,
            isExportsMember ? 'commonjs-exports-property' : 'commonjs-module-exports-property',
            null, localValueResolution(node.right), localName ? 'proven' : 'unknown', ancestors);
        }
      }

      if (isModuleExports) {
        moduleExportsReassignments.push({start: node.start, end: node.end, node, ancestors});
        if (node.right?.type === 'ObjectExpression') {
          for (const property of node.right.properties) {
            if (property.type === 'SpreadElement') {
              addUnsupported(property, 'commonjs-object-export', 'object-spread');
              continue;
            }
            const exportedName = staticPropertyName(property.key, property.computed);
            if (exportedName === null) {
              addUnsupported(property, 'commonjs-object-export', 'computed-export-name');
              continue;
            }
            if (exportedName === '__proto__' && !property.computed && !property.shorthand &&
                !property.method && property.kind === 'init') {
              addUnsupported(property, 'commonjs-object-export', 'prototype-setter');
              continue;
            }
            const localName = property.value?.type === 'Identifier' ? property.value.name : property.value?.id?.name ?? null;
            const kind = property.kind === 'init' ? 'commonjs-object-property' : 'commonjs-object-accessor';
            addRecord(property, exportedName, localName, kind, null,
              localValueResolution(property.value), localName ? 'proven' : 'unknown', ancestors);
          }
        } else if (node.right?.type === 'CallExpression' && node.right.callee?.type === 'Identifier' &&
            node.right.callee.name === 'require' && node.right.arguments?.length === 1 &&
            node.right.arguments[0].type === 'Literal' && typeof node.right.arguments[0].value === 'string') {
          const source = node.right.arguments[0].value;
          const targetFile = resolveLocal(file, source);
          addRecord(node, '*', null, 'commonjs-module-forward', source,
            targetFile ? 'forwarding-local' : source.startsWith('.') ? 'forwarding-unresolved' : 'forwarding-external', 'unknown', ancestors);
        } else {
          const localName = node.right?.type === 'Identifier' ? node.right.name :
            node.right?.id?.name ?? null;
          addRecord(node, 'default', localName, 'commonjs-module-assignment', null,
            localValueResolution(node.right), localName ? 'proven' : 'unknown', ancestors);
        }
      }
    }

  }

  if (Array.isArray(nodes)) {
    nodes.forEach(entry => {
      if (entry?.node) processNode(entry.node, entry.ancestors || []);
      else processNode(entry, []);
    });
  } else {
    const visited = new WeakSet();
    function visit(node, ancestors = []) {
      if (!node || typeof node !== 'object' || typeof node.type !== 'string' || visited.has(node)) return;
      visited.add(node);
      processNode(node, ancestors);
      const nextAncestors = [...ancestors, node];
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(child => visit(child, nextAncestors));
        else if (value && typeof value === 'object') visit(value, nextAncestors);
      }
    }
    visit(ast);
  }

  const overwritten = new Set();
  function downgrade(record, reason) {
    record.certainty = 'unknown';
    overwritten.add(record);
    unsupportedExports.push({file, kind: 'commonjs-export', reason,
      line: record.line, column: record.column, start: record.start, end: record.end});
  }
  for (const record of exportRecords) {
    if (!record.exportKind.startsWith('commonjs-')) continue;
    const laterReplacement = moduleExportsReassignments.some(item => item.start > record.start);
    const priorReplacement = moduleExportsReassignments.some(item => item.start < record.start);
    const viaExports = record.exportKind === 'commonjs-exports-property';
    if (laterReplacement) {
      downgrade(record, 'overwritten-by-module-exports-assignment');
    } else if (viaExports && (priorReplacement || exportsRebindings.some(start => start < record.start))) {
      downgrade(record, 'exports-alias-detached');
    } else if (deletions.some(item => item.start > record.start &&
        (item.name === null || item.name === record.exportedName))) {
      downgrade(record, 'deleted-after-write');
    }
  }

  const live = exportRecords.filter(record => record.exportedName !== '*' && !overwritten.has(record));
  const seen = new Map();
  for (const record of live) seen.set(record.exportedName, (seen.get(record.exportedName) || 0) + 1);
  for (const record of live) {
    if (seen.get(record.exportedName) > 1) record.certainty = 'ambiguous';
  }
  // With no surviving write, duplicated names stay ambiguous.
  for (const record of overwritten) {
    const sameName = exportRecords.filter(item => item.exportedName === record.exportedName);
    if (record.exportedName !== '*' && sameName.length > 1 && !seen.has(record.exportedName)) {
      record.certainty = 'ambiguous';
    }
  }
  exportRecords.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line ||
    a.start - b.start || a.exportedName.localeCompare(b.exportedName));
  unsupportedExports.sort((a, b) => a.line - b.line || a.start - b.start || a.reason.localeCompare(b.reason));
  return {exportRecords, unsupportedExports};
}

function collectModuleInventory(files) {
  const javascriptFiles = files.javascriptFiles || [];
  const modules = [];
  const imports = [];
  const exports = [];
  const exportRecords = [];
  const unsupportedExports = [];
  const importBindings = [];
  const dynamicImports = [];
  const unsupportedImports = [];
  const unresolved = [];
  const moduleSourceHash = crypto.createHash('sha256');
  const candidatesFor = target => [target, target + '.cjs', target + '.js', target + '.mjs', target + '.json',
    path.join(target, 'index.cjs'), path.join(target, 'index.js'), path.join(target, 'index.mjs')];
  function resolveLocal(file, specifier) {
    if (!specifier.startsWith('.')) return null;
    const base = path.resolve(ROOT, path.dirname(file), specifier);
    for (const candidate of candidatesFor(base)) {
      if (!candidate.startsWith(ROOT + path.sep)) continue;
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return path.relative(ROOT, candidate).replace(/\\/g, '/');
      }
    }
    return null;
  }
  for (const file of javascriptFiles) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    moduleSourceHash.update(file).update('\0').update(source).update('\0');
    const extension = path.extname(file).toLowerCase();
    const sourceType = extension === '.mjs' ? 'module' : 'script';
    let ast;
    try {
      ast = acorn.parse(source, {ecmaVersion: 'latest', sourceType, locations: true});
    } catch (error) {
      throw new Error('JavaScript module AST parse failed in ' + file + ':' +
        error.loc?.line + ':' + error.loc?.column + ' ' + error.message);
    }
    const moduleRecord = {file, format: extension === '.cjs' ? 'commonjs' : sourceType};
    modules.push(moduleRecord);
    const moduleNodes = [];
    const moduleImports = collectModuleImportRecords(ast, file, resolveLocal, (node, ancestors) => {
      moduleNodes.push({node, ancestors});
      visitModuleInventoryNode(node);
    });
    importBindings.push(...moduleImports.importBindings);
    dynamicImports.push(...moduleImports.dynamicImports);
    unsupportedImports.push(...moduleImports.unsupportedImports);
    function visitModuleInventoryNode(node) {
      if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
      if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' &&
          node.callee.name === 'require' && node.arguments?.length === 1 &&
          node.arguments[0].type === 'Literal' && typeof node.arguments[0].value === 'string') {
        const specifier = node.arguments[0].value;
        const targetFile = resolveLocal(file, specifier);
        const record = {from: file, specifier, kind: 'require', line: node.loc.start.line,
          column: node.loc.start.column, start: node.start, end: node.end,
          resolution: targetFile ? 'resolved-local' : specifier.startsWith('.') ? 'unresolved-local' : 'external-package'};
        if (targetFile) record.to = targetFile;
        imports.push(record);
        if (record.resolution === 'unresolved-local') unresolved.push(record);
      }
      if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' ||
          node.type === 'ExportAllDeclaration') {
        const specifier = node.source?.value;
        if (typeof specifier === 'string') {
          const targetFile = resolveLocal(file, specifier);
          const record = {from: file, specifier, kind: node.type, line: node.loc.start.line,
            column: node.loc.start.column, start: node.start, end: node.end,
            resolution: targetFile ? 'resolved-local' : specifier.startsWith('.') ? 'unresolved-local' : 'external-package'};
          if (targetFile) record.to = targetFile;
          imports.push(record);
          if (record.resolution === 'unresolved-local') unresolved.push(record);
        }
      }
      if (node.type === 'AssignmentExpression') {
        const left = node.left;
        let exportedName = null;
        if (left?.type === 'MemberExpression' && !left.computed &&
            left.object?.type === 'Identifier' && left.object.name === 'exports') {
          exportedName = left.property.name;
        } else if (left?.type === 'MemberExpression' && !left.computed &&
            left.object?.type === 'MemberExpression' && !left.object.computed &&
            left.object.object?.type === 'Identifier' && left.object.object.name === 'module' &&
            left.object.property.name === 'exports') {
          exportedName = left.property.name;
        } else if (left?.type === 'MemberExpression' && !left.computed &&
            left.object?.type === 'Identifier' && left.object.name === 'module' &&
            left.property.name === 'exports') {
          exportedName = '*';
        }
        if (exportedName === '*' && node.right?.type === 'ObjectExpression') {
          for (const property of node.right.properties) {
            if (property.type !== 'Property' || property.computed) continue;
            const name = property.key.type === 'Identifier' ? property.key.name :
              property.key.type === 'Literal' ? String(property.key.value) : null;
            if (name) exports.push({file, name, kind: 'commonjs-object-export',
              line: property.loc.start.line, column: property.loc.start.column,
              start: property.start, end: property.end});
          }
        } else if (exportedName) {
          exports.push({file, name: exportedName, kind: 'commonjs-assignment',
            line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end});
        }
      }
      if (node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration') {
        const declaration = node.declaration;
        const names = [];
        if (node.type === 'ExportDefaultDeclaration') names.push('default');
        else if (declaration?.id?.name) names.push(declaration.id.name);
        else if (declaration?.type === 'VariableDeclaration') {
          declaration.declarations.forEach(item => {
            if (item.id.type === 'Identifier') names.push(item.id.name);
          });
        }
        (node.specifiers || []).forEach(item => {
          if (item.exported) names.push(item.exported.name || item.exported.value);
        });
        names.forEach(name => exports.push({file, name, kind: 'esm-export',
          line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end}));
      }
    }
    const moduleExports = collectModuleExportRecords(ast, file, resolveLocal, moduleNodes);
    exportRecords.push(...moduleExports.exportRecords);
    unsupportedExports.push(...moduleExports.unsupportedExports);
  }
  const sortBy = (a, b) => a.from.localeCompare(b.from) ||
    (a.line || 0) - (b.line || 0) || (a.start || 0) - (b.start || 0) ||
    String(a.name || a.specifier || '').localeCompare(String(b.name || b.specifier || ''));
  imports.sort(sortBy);
  exports.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.start - b.start || a.name.localeCompare(b.name));
  importBindings.sort((a, b) => a.from.localeCompare(b.from) || a.start - b.start ||
    a.localName.localeCompare(b.localName) || a.importedName.localeCompare(b.importedName));
  dynamicImports.sort(sortBy);
  unsupportedImports.sort((a, b) => a.from.localeCompare(b.from) ||
    a.line - b.line || a.start - b.start || a.reason.localeCompare(b.reason));
  unresolved.sort(sortBy);
  modules.sort((a, b) => a.file.localeCompare(b.file));
  return {scope: 'JavaScript module-local inventory only; no cross-module CALL edges are inferred.',
    sourceFingerprint: moduleSourceHash.digest('hex'),
    counts: {modules: modules.length, imports: imports.length, resolvedLocalImports: imports.filter(item => item.resolution === 'resolved-local').length,
      externalImports: imports.filter(item => item.resolution === 'external-package').length,
      unresolvedLocalImports: unresolved.length, exports: exports.length,
      importBindings: importBindings.length, dynamicImports: dynamicImports.length,
      unsupportedImports: unsupportedImports.length, exportRecords: exportRecords.length,
      unsupportedExports: unsupportedExports.length},
    modules, imports, importBindings, dynamicImports, unsupportedImports, exports,
    exportRecords, unsupportedExports, unresolvedLocalImports: unresolved};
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

function staticCallMemberPath(node) {
  const parts = [];
  let current = node;
  while (current && current.type === 'MemberExpression') {
    if (current.computed && current.property.type !== 'Literal') return null;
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

function staticMemberCallInfo(node, source) {
  if (!node || node.type !== 'MemberExpression') return null;
  if (node.computed && node.property.type !== 'Literal') return null;
  const method = propertyName(node.property);
  if (method === null) return null;
  const receiverExpression = source.slice(node.object.start, node.object.end);
  const rootedPath = staticCallMemberPath(node);
  return {
    method,
    calleePath: rootedPath || source.slice(node.start, node.end),
    receiverPath: memberPath(node.object),
    receiverExpression,
    expression: source.slice(node.start, node.end),
    computed: Boolean(node.computed)
  };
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
  // Resolve lexical bindings that can shadow a project-global direct call.
  // Program scope is excluded because Apps Script files share a global namespace.
  // Returns call node -> {fn} (proven local function), {global} (alias of a
  // program-level name) or {reason} (the target cannot be proven statically).
  const callScopes = [];
  const writes = [];
  function makeScope(type, parent) { return {type, parent, names: new Map()}; }
  function declare(scope, name, binding) {
    if (!scope || !name) return;
    const previous = scope.names.get(name);
    scope.names.set(name, previous ? {kind: 'redeclared', scope} : {...binding, scope});
  }
  function nearestFunction(scope) {
    let current = scope;
    while (current && !['function', 'program'].includes(current.type)) current = current.parent;
    return current || scope;
  }
  function lookup(name, scope) {
    let current = scope;
    while (current && current.type !== 'program') {
      if (current.names.has(name)) return current.names.get(name);
      current = current.parent;
    }
    return null;
  }
  function visit(node, scope) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    let current = scope;
    if (['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(node.type)) {
      if (node.type === 'FunctionDeclaration' && node.id) declare(scope, node.id.name, {kind: 'function', fn: node});
      current = makeScope('function', scope);
      for (const param of node.params || []) collectPatternNames(param).forEach(name => declare(current, name, {kind: 'param'}));
      // A parameter shadows the expression's own name.
      if (node.type === 'FunctionExpression' && node.id && !current.names.has(node.id.name)) {
        declare(current, node.id.name, {kind: 'function', fn: node});
      }
    } else if (node.type === 'BlockStatement' || node.type === 'CatchClause' ||
               ['ForStatement','ForInStatement','ForOfStatement','SwitchStatement'].includes(node.type)) {
      current = makeScope('block', scope);
      if (node.type === 'CatchClause') collectPatternNames(node.param).forEach(name => declare(current, name, {kind: 'catch'}));
    }
    if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        const target = node.kind === 'var' ? nearestFunction(current) : current;
        const init = declaration.id.type === 'Identifier' ? declaration.init : null;
        collectPatternNames(declaration.id).forEach(name => declare(target, name, {kind: node.kind, init}));
      }
    }
    if (node.type === 'ClassDeclaration' && node.id) declare(current, node.id.name, {kind: 'class'});
    if (node.type === 'AssignmentExpression') collectPatternNames(node.left).forEach(name => writes.push([name, current]));
    if (node.type === 'UpdateExpression' && node.argument.type === 'Identifier') writes.push([node.argument.name, current]);
    if ((node.type === 'ForInStatement' || node.type === 'ForOfStatement') && node.left.type !== 'VariableDeclaration') {
      collectPatternNames(node.left).forEach(name => writes.push([name, current]));
    }
    if ((node.type === 'CallExpression' || node.type === 'NewExpression') && node.callee?.type === 'Identifier') {
      callScopes.push([node, current]);
    }
    for (const [key, value] of Object.entries(node)) {
      if (['start','end','loc'].includes(key)) continue;
      if (Array.isArray(value)) value.forEach(child => visit(child, current));
      else if (value && typeof value === 'object') visit(value, current);
    }
  }
  visit(ast, makeScope('program', null));
  for (const [name, scope] of writes) {
    const binding = lookup(name, scope);
    if (binding) binding.reassigned = true;
  }
  function resolve(binding, seen) {
    if (binding.reassigned || binding.kind === 'redeclared') return {reason: 'reassigned-binding'};
    if (binding.kind === 'param') return {reason: 'parameter-binding'};
    if (binding.kind === 'function') return {fn: binding.fn};
    const init = binding.init;
    if (init && ['FunctionExpression', 'ArrowFunctionExpression'].includes(init.type)) return {fn: init};
    if (init?.type === 'Identifier' && !seen.has(binding)) {
      seen.add(binding);
      const next = lookup(init.name, binding.scope);
      return next ? resolve(next, seen) : {global: init.name};
    }
    return {reason: 'unresolved-local-value'};
  }
  const locallyBound = new WeakMap();
  for (const [call, scope] of callScopes) {
    const binding = lookup(call.callee.name, scope);
    if (binding) locallyBound.set(call, resolve(binding, new Set()));
  }
  return locallyBound;
}

function functionOwnerName(functionNode, ancestors, file = '<source>') {
  if (functionNode?.id?.name) return functionNode.id.name;
  const parent = ancestors.length ? ancestors[ancestors.length - 1] : null;
  if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') return parent.id.name;
  if (parent?.type === 'AssignmentExpression') {
    if (parent.left?.type === 'Identifier') return parent.left.name;
    const assignedPath = memberPath(parent.left);
    if (assignedPath) return assignedPath;
  }
  if (parent?.type === 'Property' || parent?.type === 'MethodDefinition') {
    const key = propertyName(parent.key);
    if (key) return key;
  }
  if (parent?.type === 'CallExpression' || parent?.type === 'NewExpression') {
    const callee = parent.callee?.type === 'MemberExpression'
      ? memberPath(parent.callee)
      : parent.callee?.name;
    if (callee) return 'callback:' + callee + '@' + functionNode.loc.start.line;
  }
  return '<anonymous:' + file + ':' + functionNode.loc.start.line + '>';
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

function sourceFingerprint(parsed) {
  const mask = 0xffffffffffffffffn;
  const seeds = [0xcbf29ce484222325n, 0x84222325cbf29ce4n];
  const input = parsed.slice().sort((a, b) => a.file.localeCompare(b.file))
    .map(item => item.file + '\0' + item.source + '\0').join('');
  return seeds.map(seed => {
    let hash = seed;
    for (let i = 0; i < input.length; i++) {
      hash ^= BigInt(input.charCodeAt(i));
      hash = (hash * 0x100000001b3n) & mask;
    }
    return hash.toString(16).padStart(16, '0');
  }).join('');
}

// Graph identity of every function in one file. Nested functions that share a
// name get an @line suffix so that each call can point at its exact target.
function functionIds(ast, file, globalNames) {
  const functions = [];
  walk(ast, (node, parent, ancestors) => {
    if (!['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)) return;
    const name = functionOwnerName(node, ancestors, file);
    const nested = ancestors.some(item => /Function/.test(item.type));
    functions.push({node, name, nested});
  });
  const count = new Map();
  for (const item of functions) count.set(item.name, (count.get(item.name) || 0) + 1);
  return new Map(functions.map(({node, name, nested}) => [node,
    nested && (count.get(name) > 1 || globalNames.has(name)) ? name + '@' + node.loc.start.line : name]));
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
  const localShadowedCalls = [];
  const unresolved = [];
  const knownBuiltinCalls = [];
  const dynamicCalls = [];
  const callbacks = [];
  const memberCalls = [];
  const configAccesses = [];
  const localCalls = [];
  const globals = [];
  const projectNames = new Set(parsed.flatMap(({ast}) => ast.body.flatMap(statement =>
    statement.type === 'FunctionDeclaration' ? [statement.id.name]
      : statement.type === 'VariableDeclaration' ? statement.declarations.flatMap(d => collectPatternNames(d.id)) : [])));

  for (const item of parsed) {
    const {file, source, ast} = item;
    const localShadowed = resolveLocalCallBindings(ast);
    const ids = functionIds(ast, file, projectNames);
    for (const statement of ast.body) {
      if (statement.type === 'FunctionDeclaration' && statement.id) {
        addDefinition(definitions, statement.id.name, {name: statement.id.name, kind: 'function', file, line: statement.loc.start.line});
        if (SIMPLE_TRIGGER_NAMES.has(statement.id.name)) {
          callbacks.push({kind: 'SIMPLE_TRIGGER', target: statement.id.name, from: '<platform-event>', file, line: statement.loc.start.line, column: statement.loc.start.column, start: statement.start, end: statement.end});
        } else if (WEB_APP_ENTRYPOINT_NAMES.has(statement.id.name)) {
          callbacks.push({kind: 'WEB_APP_ENTRYPOINT', target: statement.id.name, from: '<web-app-request>', file, line: statement.loc.start.line, column: statement.loc.start.column, start: statement.start, end: statement.end});
        }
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
        const callerIndex = ancestors.findLastIndex(item =>
          item.type === 'FunctionDeclaration' || item.type === 'FunctionExpression' || item.type === 'ArrowFunctionExpression');
        const callerNode = callerIndex >= 0 ? ancestors[callerIndex] : null;
        // Pass the caller function's own ancestors, not the call expression's
        // ancestors. Otherwise a call assigned to a variable can be mistaken
        // for a function assigned to that variable (e.g. const result = foo()).
        const caller = callerNode ? ids.get(callerNode) : '<top-level>';
        if (node.callee.type === 'Identifier') {
          const record = {from: caller, to: node.callee.name, file, line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end, kind: node.type === 'NewExpression' ? 'NEW' : 'CALL'};
          if (!localShadowed.has(node)) calls.push(record);
          else {
            localShadowedCalls.push(record);
            const target = localShadowed.get(node);
            if (target.fn) localCalls.push({...record, to: ids.get(target.fn), binding: record.to});
            else if (target.global && projectNames.has(target.global)) localCalls.push({...record, to: target.global, binding: record.to, global: true});
            else dynamicCalls.push({caller, file, line: record.line, column: record.column, start: node.start, end: node.end, expression: node.callee.name, reason: target.reason || 'unresolved-local-value'});
          }
        } else if (node.callee.type === 'MemberExpression') {
          const memberInfo = staticMemberCallInfo(node.callee, source);
          const method = memberInfo?.method || null;
          if (memberInfo) {
            memberCalls.push({
              from: caller,
              ...memberInfo,
              file,
              line: node.loc.start.line,
              column: node.loc.start.column,
              start: node.start,
              end: node.end
            });
          } else {
            dynamicCalls.push({caller, file, line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end, expression: source.slice(node.callee.start, node.callee.end)});
          }
          const callbackSpec = CALLBACK_ARGUMENTS.get(method);
          if (callbackSpec) {
            const callbackArg = node.arguments[callbackSpec.index];
            let target = null;
            let dynamic = false;
            if (callbackArg?.type === 'Literal' && typeof callbackArg.value === 'string') target = callbackArg.value;
            else if (callbackArg?.type === 'Identifier') target = callbackArg.name;
            else dynamic = true;
            callbacks.push({kind: callbackSpec.kind, target, from: caller, file, line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end, ...(dynamic ? {dynamic: true} : {})});
          }
        } else {
          dynamicCalls.push({caller, file, line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end, expression: source.slice(node.callee.start, node.callee.end)});
        }
      }
      if (node.type === 'MemberExpression') {
        const access = memberPath(node);
        if (access && access.startsWith('CONFIG.')) configAccesses.push({path: access, file, line: node.loc.start.line, column: node.loc.start.column, start: node.start, end: node.end});
      }
    });
  }

  for (const [name, records] of definitions) {
    records.forEach(record => globals.push(record));
  }
  const unique = new Set(definitions.keys());
  const resolvedCalls = calls.filter(call => unique.has(call.to));
  calls.filter(call => !unique.has(call.to)).forEach(call => {
    if (KNOWN_JS_GLOBAL_CALLS.has(call.to)) knownBuiltinCalls.push(call);
    else unresolved.push(call);
  });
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

  const moduleInventory = collectModuleInventory(collectProjectFileInventory());

  return {
    schemaVersion: 1,
    moduleInventory,
    parser: {name: 'acorn', version: require('acorn/package.json').version, ecmaVersion: 'latest', sourceType: 'script'},
    scope: 'Apps Script .gs files share a global project namespace; directory paths are labels only.',
    sourceFingerprint: sourceFingerprint(parsed),
    sourceExtensions: ['.gs'],
    projectFileInventory: collectProjectFileInventory(),
    counts: {sourceFiles: files.length, globalDefinitions: globals.length, uniqueGlobalNames: unique.size, directCalls: calls.length, localCalls: localCalls.length, resolvedCalls: resolvedCalls.length, unresolvedIdentifierCalls: unresolved.length, dynamicCalls: dynamicCalls.length, callbacks: callbacks.length, callbackKinds: Object.fromEntries([...new Set(callbacks.map(item => item.kind))].sort().map(kind => [kind, callbacks.filter(item => item.kind === kind).length]))},
    files,
    globals,
    duplicateGlobals,
    calls: resolvedCalls,
    localShadowedCalls,
    localCalls,
    unresolvedCalls: unresolved,
    knownBuiltinCalls,
    dynamicCalls,
    callbacks,
    memberCalls,
    callbackTargetsUnresolved: callbacks.filter(item => item.target && !unique.has(item.target) && !['SIMPLE_TRIGGER', 'WEB_APP_ENTRYPOINT'].includes(item.kind)),
    configAccesses,
    cycles,
    entrypoints: entrypointCandidates,
    entrypointsMentionedInTests: testedEntrypoints,
    entrypointsNotMentionedInTests: entrypointCandidates.filter(item => !testedEntrypoints.includes(item.name)),
    customFunctionReferencesInFixtures: formulas,
    limitations: [
      'Calls through local bindings are linked only when the binding is provably one function; parameters and reassigned values stay dynamic. Cross-file global resolution remains name-based.',
      'Member-expression calls are inventoried as static paths only; targets are not asserted to be Apps Script APIs or project functions.',
      'Callback registry covers Menu.addItem(), ScriptApp.newTrigger(), google.script.run success/failure handlers, simple trigger declarations, and web-app entrypoints; other callback APIs may remain unclassified.',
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
const unresolvedFrequency = new Map();
for (const call of inventory.unresolvedCalls) {
  const current = unresolvedFrequency.get(call.to) || {name: call.to, count: 0, examples: []};
  current.count++;
  if (current.examples.length < 3) current.examples.push({file: call.file, line: call.line});
  unresolvedFrequency.set(call.to, current);
}
const topUnresolvedNames = [...unresolvedFrequency.values()]
  .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  .slice(0, 40);
process.stdout.write(JSON.stringify({
  counts: inventory.counts,
  duplicateGlobals: inventory.duplicateGlobals,
  unresolvedCount: inventory.unresolvedCalls.length,
  knownBuiltinCallCount: inventory.knownBuiltinCalls.length,
  localShadowedCallCount: inventory.localShadowedCalls.length,
  callbacks: inventory.callbacks,
  topUnresolvedNames,
  cycles: inventory.cycles,
  unresolvedCallbacks: inventory.callbackTargetsUnresolved,
  entrypointsNotMentionedInTests: inventory.entrypointsNotMentionedInTests.map(item => item.name)
}, null, 2) + '\n');

}

module.exports = {buildInventory, resolveLocalCallBindings, functionOwnerName, staticCallMemberPath, staticMemberCallInfo, collectModuleImportRecords, collectModuleExportRecords};
