#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.join(root, 'src');
const target = path.join(root, 'client.js');
const checkOnly = process.argv.includes('--check');

function fail(message) {
  console.error(`build-client: ${message}`);
  process.exit(1);
}

const manifestPath = path.join(sourceDir, 'manifest.json');
if (!fs.existsSync(manifestPath)) fail('missing src/manifest.json');

let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (error) {
  fail(`cannot parse src/manifest.json: ${error.message}`);
}
if (!manifest || !Array.isArray(manifest.modules) || manifest.modules.length === 0) {
  fail('src/manifest.json must contain a non-empty "modules" array');
}
if (manifest.modules.at(-1)?.file !== '99-exports.js') {
  fail('99-exports.js must be the last manifest module');
}

const seen = new Set();
const fragments = [];
for (const entry of manifest.modules) {
  if (!entry || typeof entry.file !== 'string' || !/^[a-z0-9][a-z0-9-]*\.js$/.test(entry.file)) {
    fail('every manifest module must name a JavaScript file directly in src/');
  }
  if (seen.has(entry.file)) fail(`duplicate module: ${entry.file}`);
  seen.add(entry.file);
  const file = path.join(sourceDir, entry.file);
  if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) fail(`missing regular module: src/${entry.file}`);
  const source = fs.readFileSync(file, 'utf8');
  if (/^\s*(?:import|export)\s/m.test(source)) {
    fail(`src/${entry.file} contains import/export; modules are concatenated into one factory`);
  }
  const body = source.replace(/\s+$/, '');
  if (body.length === 0) fail(`src/${entry.file} is empty`);
  const description = typeof entry.description === 'string' && entry.description.length > 0
    ? ` — ${entry.description}`
    : '';
  fragments.push(`    /* ── src/${entry.file}${description} ── */\n${body}`);
}

for (const name of fs.readdirSync(sourceDir).sort()) {
  if (name.endsWith('.js') && !seen.has(name)) fail(`unlisted module: src/${name}`);
}

const output = `/**
 * dsh-fold-minimal — browser half.
 *
 * GENERATED FILE — edit src/*.js and run \`pnpm build\`.
 * The shipped artifact is still one zero-dependency client.js.
 */
window.__ModuleLoader__.load({
  id: 'dsh-fold-minimal',
  factory: function (require) {
${fragments.join('\n\n')}
  },
});
`;

try {
  new Script(output, { filename: 'client.js' });
} catch (error) {
  fail(error.stack);
}

if (checkOnly) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (current !== output) {
    fail('client.js is stale; run `pnpm build` and commit the generated file');
  }
  console.log(`build-client: client.js is current (${manifest.modules.length} modules)`);
  process.exit(0);
}

fs.writeFileSync(target, output);
console.log(`build-client: wrote client.js (${manifest.modules.length} modules, ${output.length} bytes)`);
