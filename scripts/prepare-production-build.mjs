import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const basePath = process.env.VITE_BASE_PATH || process.env.PATH28_DEPLOY_BASE || './';
if (basePath !== './' && basePath !== '/' && !/^\/[A-Za-z0-9/_-]*\/$/.test(basePath)) {
  throw new Error('VITE_BASE_PATH must be ./, /, or a safe absolute path ending in /.');
}

function replaceExactlyOnce(filePath, pattern, replacer, label) {
  const absolute = path.join(root, filePath);
  let source = fs.readFileSync(absolute, 'utf8');
  const globalPattern = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const matches = [...source.matchAll(globalPattern)];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one ${label} setting in ${filePath}; found ${matches.length}.`);
  }
  source = source.replace(pattern, replacer);
  fs.writeFileSync(absolute, source, 'utf8');
}

replaceExactlyOnce(
  'src/features/journey/journeyStore.js',
  /(\bTEST_MODE\s*:\s*)(?:true|false)\b/,
  (_match, prefix) => `${prefix}false`,
  'TEST_MODE'
);
replaceExactlyOnce(
  'src/features/journey/journeyStore.js',
  /(\bTIME_LOCK_ENABLED\s*:\s*)(?:true|false)\b/,
  (_match, prefix) => `${prefix}true`,
  'TIME_LOCK_ENABLED'
);
replaceExactlyOnce(
  'vite.config.js',
  /(const basePath = )[^;]+;/,
  (_match, prefix) => `${prefix}'${basePath}';`,
  'Vite base path'
);

const journey = fs.readFileSync(path.join(root, 'src/features/journey/journeyStore.js'), 'utf8');
const vite = fs.readFileSync(path.join(root, 'vite.config.js'), 'utf8');
if (!/\bTEST_MODE\s*:\s*false\b/.test(journey)) throw new Error('Production TEST_MODE validation failed.');
if (!/\bTIME_LOCK_ENABLED\s*:\s*true\b/.test(journey)) throw new Error('Production time-lock validation failed.');
if (!vite.includes(`const basePath = '${basePath}';`)) throw new Error('Production Vite base-path validation failed.');
console.log(`Prepared production build: TEST_MODE=false, TIME_LOCK_ENABLED=true, base=${basePath}`);
