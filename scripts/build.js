'use strict';

/**
 * Build the Lambda deployment bundle:
 *   1. Compile TypeScript (tsc) -> dist/
 *   2. Assemble build/lambda from the compiled JS + the non-TS runtime assets
 *      (EJS views and the public/ client assets, which tsc does not copy).
 *   3. Install production dependencies into build/lambda.
 *
 * Terraform's archive_file data source then zips build/lambda. The compiled
 * lambda.js sits at the bundle root, so the Lambda handler stays "lambda.handler".
 *
 * Run: npm run build
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const distDir = path.join(root, 'dist');
const buildDir = path.join(root, 'build');
const lambdaDir = path.join(buildDir, 'lambda');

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

console.log('Cleaning build/ and dist/ …');
rimraf(buildDir);
rimraf(distDir);

console.log('Compiling TypeScript (tsc) …');
execSync('npx tsc --project tsconfig.json', { cwd: root, stdio: 'inherit' });

console.log('Assembling Lambda bundle …');
fs.mkdirSync(lambdaDir, { recursive: true });

// Compiled JS (lambda.js at root, plus src/**/*.js).
copyRecursive(distDir, lambdaDir);

// Non-TS runtime assets that tsc does not emit.
copyRecursive(path.join(root, 'src', 'views'), path.join(lambdaDir, 'src', 'views'));
copyRecursive(path.join(root, 'public'), path.join(lambdaDir, 'public'));

// Dependency manifests, then production install.
for (const file of ['package.json', 'package-lock.json']) {
  const src = path.join(root, file);
  if (fs.existsSync(src)) copyRecursive(src, path.join(lambdaDir, file));
}

console.log('Installing production dependencies …');
const hasLock = fs.existsSync(path.join(lambdaDir, 'package-lock.json'));
execSync(hasLock ? 'npm ci --omit=dev' : 'npm install --omit=dev', {
  cwd: lambdaDir,
  stdio: 'inherit',
});

console.log(`\nBuild complete: ${lambdaDir}`);
console.log('Now run Terraform (cd terraform && terraform apply) to deploy.');
