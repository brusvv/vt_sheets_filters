#!/usr/bin/env node
'use strict';

/**
 * Render every Mermaid fence in the generated graph Markdown files.
 *
 * Mermaid CLI supports Markdown input and replaces each Mermaid fence with
 * an SVG reference in the output Markdown. This validates the real fences
 * using the same parser/renderer used by GitHub-compatible Mermaid tooling.
 *
 * Usage: node tools/validate-mermaid.cjs [mmdc executable path]
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs', 'graphs');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-mermaid-'));
const PUPPETEER_CONFIG = path.join(TEMP, 'puppeteer.json');
fs.writeFileSync(PUPPETEER_CONFIG, JSON.stringify({args: ['--no-sandbox', '--disable-setuid-sandbox']}));

function countMermaidBlocks(markdown) {
  return (markdown.match(/^\s*```mermaid\s*$/gm) || []).length;
}

function fail(message) {
  throw new Error(message);
}

let totalDiagrams = 0;
let totalRendered = 0;
try {
  function markdownFiles(directory, relative = '') {
    return fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
      const absolute = path.join(directory, entry.name), name = path.join(relative, entry.name);
      if (entry.isDirectory()) return markdownFiles(absolute, name);
      return entry.isFile() && name.endsWith('.md') && name !== 'README.md' ? [name] : [];
    }).sort();
  }
  const files = markdownFiles(DOCS);

  if (!files.length) fail('No generated graph Markdown files found in ' + DOCS);

  const executable = process.argv[2] || 'mmdc';

  for (const name of files) {
    const sourcePath = path.join(DOCS, name);
    const markdown = fs.readFileSync(sourcePath, 'utf8');
    const expected = countMermaidBlocks(markdown);
    if (!expected) continue;

    totalDiagrams += expected;
    const outputDir = path.join(TEMP, path.basename(name, '.md'));
    fs.mkdirSync(outputDir, {recursive: true});
    const outputMarkdown = path.join(outputDir, 'rendered.md');

    const result = spawnSync(executable,
      ['-i', sourcePath, '-o', outputMarkdown, '-q', '-p', PUPPETEER_CONFIG],
      {cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 8 * 1024 * 1024});

    if (result.error || result.status !== 0) {
      const details = result.stderr || result.stdout || String(result.error || 'Mermaid CLI failed');
      process.stderr.write(details + '\n');
      fail('Mermaid rendering failed for docs/graphs/' + name +
        ' (' + expected + ' diagram(s), exit ' + result.status + ').');
    }

    const rendered = fs.readdirSync(outputDir)
      .filter(file => file.endsWith('.svg')).length;

    if (rendered !== expected) {
      fail('Mermaid rendered ' + rendered + ' of ' + expected +
        ' diagrams in docs/graphs/' + name + '.');
    }

    totalRendered += rendered;
    process.stdout.write('Validated docs/graphs/' + name + ': ' +
      rendered + ' diagram(s).\n');
  }

  if (!totalDiagrams) fail('No Mermaid blocks found in ' + DOCS);
  if (totalRendered !== totalDiagrams) {
    fail('Rendered ' + totalRendered + ' of ' + totalDiagrams + ' Mermaid diagrams.');
  }

  process.stdout.write('Successfully rendered all ' + totalRendered +
    ' Mermaid diagrams across ' + files.length + ' Markdown files.\n');
} finally {
  fs.rmSync(TEMP, {recursive: true, force: true});
}
