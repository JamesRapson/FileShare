'use strict';

/**
 * Prepare a clean Lambda deployment directory at build/lambda containing only
 * the runtime files and production dependencies. Terraform's archive_file data
 * source then zips this directory (see terraform/main.tf).
 *
 * Run: npm run build
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const buildDir = path.join(root, 'build');
const lambdaDir = path.join(buildDir, 'lambda');

const INCLUDE = ['src', 'public', 'lambda.js', 'package.json', 'package-lock.json'];

function rimraf(target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

console.log('Cleaning build directory…');
rimraf(buildDir);
fs.mkdirSync(lambdaDir, { recursive: true });

console.log('Copying application files…');
for (const item of INCLUDE) {
  const src = path.join(root, item);
  if (!fs.existsSync(src)) {
    if (item === 'package-lock.json') continue; // optional
    throw new Error(`Expected file/dir missing: ${item}`);
  }
  copyRecursive(src, path.join(lambdaDir, item));
}

console.log('Installing production dependencies…');
const hasLock = fs.existsSync(path.join(lambdaDir, 'package-lock.json'));
execSync(hasLock ? 'npm ci --omit=dev' : 'npm install --omit=dev', {
  cwd: lambdaDir,
  stdio: 'inherit',
});

console.log(`\nBuild complete: ${lambdaDir}`);
console.log('Now run Terraform (cd terraform && terraform apply) to deploy.');
