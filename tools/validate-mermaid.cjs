#!/usr/bin/env node
'use strict';

/**
 * Render all generated Mermaid blocks through one Mermaid CLI process.
 * Usage: node tools/validate-mermaid.cjs [mmdc executable path]
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs', 'graphs');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-mermaid-'));
const inputDir = path.join(TEMP, 'input');
const outputDir = path.join(TEMP, 'output');
fs.mkdirSync(inputDir, {recursive: true});
fs.mkdirSync(outputDir, {recursive: true});
let count = 0;
try {
  for (const name of fs.readdirSync(DOCS).filter(name => name.endsWith('.md')).sort()) {
    const source = fs.readFileSync(path.join(DOCS, name), 'utf8');
    source.split('```mermaid').slice(1).forEach(part => {
      const body = part.split('\n```')[0].trim();
      if (!body) return;
      count += 1;
      fs.writeFileSync(path.join(inputDir, String(count).padStart(4, '0') + '.mmd'), body + '\n');
    });
  }
  if (!count) throw new Error('No Mermaid blocks found in ' + DOCS);
  const executable = process.argv[2] || 'mmdc';
  const result = spawnSync(executable, ['-i', inputDir, '-o', outputDir, '-e', 'svg', '-q'],
    {cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 8 * 1024 * 1024});
  if (result.error || result.status !== 0) {
    process.stderr.write((result.stderr || result.stdout || String(result.error || 'Mermaid CLI failed')) + '\n');
    throw new Error('Mermaid CLI rejected generated diagram blocks.');
  }
  const rendered = fs.readdirSync(outputDir).filter(name => name.endsWith('.svg'));
  if (rendered.length !== count) throw new Error('Mermaid rendered ' + rendered.length + ' of ' + count + ' diagrams.');
  process.stdout.write('Successfully rendered ' + count + ' Mermaid diagrams.\n');
} finally {
  fs.rmSync(TEMP, {recursive: true, force: true});
}
