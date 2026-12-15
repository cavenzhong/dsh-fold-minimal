#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const releaseRoot = path.join(root, '.release');
const realRoot = fs.realpathSync(root);
const packageRoot = path.join(releaseRoot, 'npm');
const checkOnly = process.argv.includes('--check');
const runtimeFiles = ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json'];
const packageFiles = [...runtimeFiles, 'LICENSE', 'package.json'].sort();

assert.ok(process.argv.slice(2).every((argument) => argument === '--check'), 'unknown packaging argument');
if (process.env.npm_lifecycle_event === 'prepack') {
  assert.match(process.env.npm_config_user_agent ?? '', /^pnpm\//, 'use pnpm pack or pnpm publish for the configured publish directory');
}

const publishedFiles = new Map();
for (const file of [...runtimeFiles, 'LICENSE']) {
  const source = path.join(root, file);
  assert.ok(fs.lstatSync(source).isFile(), `${file} must be a regular file`);
  assert.equal(fs.realpathSync(source), path.join(realRoot, file), `${file} must stay inside the repository`);
  publishedFiles.set(file, fs.readFileSync(source));
}
execFileSync(process.execPath, ['scripts/build-client.mjs', '--check'], {
  cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
});
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.deepEqual(manifest.files, packageFiles, 'package.json files must match the runtime whitelist');
assert.equal(manifest.publishConfig.directory, '.release/npm');
assert.equal(manifest.publishConfig.linkDirectory, false);
assert.equal(manifest.publishConfig.registry, 'https://registry.npmjs.org/');
assert.equal(manifest.main, 'index.js');
assert.deepEqual(manifest.exports, {
  '.': './index.js',
  './client': './client.js',
  './cordis.patch.yml': './cordis.patch.yml',
  './locale/*.json': './locale/*.json',
  './icon': './icon.svg',
  './package.json': './package.json',
});
assert.equal(manifest.dsh.manifestVersion, 1);
assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
assert.deepEqual(manifest.dsh.bundle.platforms, ['darwin']);
assert.equal(manifest.dsh.client.platform, 'web');
assert.equal(manifest.dsh.client.immediately, true);
assert.deepEqual(manifest.dsh.client.inject, ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-sidebar']);
const patch = publishedFiles.get('cordis.patch.yml').toString('utf8');
assert.match(patch, /^\s+- id: fold-minimal\s*$/m);
assert.equal(/^\s+name:\s*['"]?([\w-]+)['"]?\s*$/m.exec(patch)?.[1], manifest.name);
const icon = publishedFiles.get('icon.svg');
assert.ok(icon.length <= 256 * 1024, 'icon.svg must be at most 256 KiB');
assert.match(icon.toString(), /<svg\b[\s\S]*<\/svg>\s*$/);
assert.doesNotMatch(icon.toString(), /\b(?:href|src)\s*=\s*['"](?!#)/i, 'icon.svg must be self-contained');
for (const language of ['en', 'zh']) {
  const { meta } = JSON.parse(publishedFiles.get(`locale/${language}.json`).toString('utf8'));
  for (const key of ['title', 'description']) {
    assert.equal(typeof meta?.[key], 'string', `locale/${language}.json meta.${key}`);
    assert.ok(meta[key].trim(), `locale/${language}.json meta.${key} must not be empty`);
  }
}
assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
assert.deepEqual(Object.keys(manifest.optionalDependencies ?? {}), []);

const publishedManifest = {};
for (const key of ['name', 'version', 'description', 'engines', 'type', 'main', 'exports', 'dsh',
  'author', 'repository', 'homepage', 'bugs', 'keywords', 'license']) {
  if (Object.hasOwn(manifest, key)) publishedManifest[key] = manifest[key];
}
publishedManifest.files = packageFiles;
publishedManifest.publishConfig = { registry: manifest.publishConfig.registry };

fs.mkdirSync(releaseRoot, { recursive: true });
assert.equal(fs.realpathSync(releaseRoot), path.join(realRoot, '.release'), '.release must be a local directory');
const temporaryRoot = fs.mkdtempSync(path.join(releaseRoot, 'npm-'));
try {
  for (const [file, contents] of publishedFiles) {
    const target = path.join(temporaryRoot, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  fs.writeFileSync(path.join(temporaryRoot, 'package.json'), `${JSON.stringify(publishedManifest, null, 2)}\n`);
  fs.rmSync(packageRoot, { recursive: true, force: true });
  fs.renameSync(temporaryRoot, packageRoot);
} finally {
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}

if (checkOnly) {
  const packed = JSON.parse(execFileSync('pnpm', ['pack', '--config.ignore-scripts=true', '--dry-run', '--json'], {
    cwd: root,
    encoding: 'utf8',
  }));
  assert.equal(packed.name, manifest.name);
  assert.equal(packed.version, manifest.version);
  assert.deepEqual(packed.files.map(({ path: file }) => file).sort(), packageFiles, 'tarball contents must match the runtime whitelist');
  console.log(`check-package: ${manifest.name}@${manifest.version} (${packageFiles.length} files)`);
}
