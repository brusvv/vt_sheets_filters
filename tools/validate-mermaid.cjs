#!/usr/bin/env node
'use strict';

/**
 * Validate every generated Mermaid fenced block with the Mermaid CLI.
 * Requires @mermaid-js/mermaid-cli to be available through npx.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs', 'graphs');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-mermaid-'));
const fence = '```mermaid';
let blocks = 0;
let failed = 0;

function collect(file) {
  const text = fs.readFileSync(file, 'utf8');
  const chunks = text.split(fence).slice(1);
  chunks.forEach((chunk, index) => {
    const body = chunk.split('\n```')[0].trim();
    if (!body) return;
    blocks += 1;
    const input = path.join(TEMP, String(blocks).padStart(4, '0') + '.mmd');
    const output = path.join(TEMP, String(blocks).padStart(4, '0') + '.svg');
    fs.writeFileSync(input, body + '\n');
    const result = spawnSync('npx', [
      '--yes', '@mermaid-js/mermaid-cli@11.4.2',
      '-i', input, '-o', output, '-q'
    ], {cwd: ROOT, encoding: 'utf8', timeout: 120000});
    if (result.status !== 0 || !fs.existsSync(output)) {
      failed += 1;
      process.stderr.write(
        'Mermaid parse/render failed: ' + path.relative(ROOT, file) +
        ' block ' + (index + 1) + '\n' +
        (result.stderr || result.stdout || 'No renderer output') + '\n'
      );
    }
  });
}

for (const name of fs.readdirSync(DOCS).filter(name => name.endsWith('.md')).sort()) {
  collect(path.join(DOCS, name));
}
fs.rmSync(TEMP, {recursive: true, force: true});
process.stdout.write('Validated ' + blocks + ' Mermaid diagrams; failures: ' + failed + '.\n');
if (failed) process.exitCode = 1;
