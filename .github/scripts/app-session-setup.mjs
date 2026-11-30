#!/usr/bin/env node
// Prepares a journey folder for a GitHub Copilot app session. The app runs it from the
// workspace's .github/github-app.yml when a session starts. For each package folder that
// exists (the journey root, api/, client/, src/api/), it copies local.settings.example.json
// to local.settings.json when that file is missing, and runs `npm ci` when node_modules is
// missing. It never changes tracked files: without a package-lock.json it skips the install.
// Usage: node .github/scripts/app-session-setup.mjs <journey-dir> [--build]

import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fail, main, run } from './_utils.mjs';

const PACKAGE_FOLDERS = ['.', 'api', 'client', path.join('src', 'api')];

main(async () => {
  const args = process.argv.slice(2);
  const target = args.find((arg) => !arg.startsWith('--'));
  if (!target) fail('Usage: node .github/scripts/app-session-setup.mjs <journey-dir> [--build]');
  const journeyDir = path.resolve(target);
  if (!existsSync(journeyDir)) fail(`${journeyDir} doesn't exist. Create it first, then run this script again.`);
  const build = args.includes('--build');

  for (const folder of PACKAGE_FOLDERS) {
    const dir = path.join(journeyDir, folder);
    const manifest = path.join(dir, 'package.json');
    if (!existsSync(manifest)) continue;
    const label = path.relative(process.cwd(), dir) || '.';

    const example = path.join(dir, 'local.settings.example.json');
    const settings = path.join(dir, 'local.settings.json');
    if (existsSync(example) && !existsSync(settings)) {
      copyFileSync(example, settings);
      console.log(`${label}: copied local.settings.example.json to local.settings.json`);
    }

    if (existsSync(path.join(dir, 'node_modules'))) {
      console.log(`${label}: dependencies already installed`);
    } else if (existsSync(path.join(dir, 'package-lock.json'))) {
      console.log(`${label}: npm ci`);
      run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, timeout: 600000 });
    } else {
      console.log(`${label}: no package-lock.json, so dependencies weren't installed. Run npm install there.`);
    }

    const scripts = JSON.parse(readFileSync(manifest, 'utf8')).scripts ?? {};
    if (build && scripts.build) {
      console.log(`${label}: npm run build`);
      run('npm', ['run', 'build'], { cwd: dir, timeout: 600000 });
    }
  }
  console.log(`PASS: ${path.relative(process.cwd(), journeyDir) || '.'} is ready`);
});
