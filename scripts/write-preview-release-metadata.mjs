import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createPreviewReleaseMetadata } from './preview-release-metadata.mjs';

const [packagePath, previousMetadataPath, outputPath, sourceRootArg] = process.argv.slice(2);
if (!packagePath || !previousMetadataPath || !outputPath) {
  throw new Error('usage: node scripts/write-preview-release-metadata.mjs <package.json> <previous-version.json> <output-version.json> [source-root]');
}
const sourceRoot = path.resolve(sourceRootArg || path.dirname(packagePath));
const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const previousMetadata = JSON.parse(fs.readFileSync(previousMetadataPath, 'utf8'));
const sourceCommit = process.env.GITHUB_SHA || execFileSync('git', ['-C', sourceRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const comparisonCommit = process.env.GITHUB_COMPARISON_SHA || sourceCommit;
const validCommit = (value) => /^[a-f0-9]{40}$/i.test(value || '');
let previousComparison = previousMetadata?.comparisonCommit;
if (!validCommit(previousComparison)) previousComparison = previousMetadata?.sourceCommit;
if (!validCommit(previousComparison)) previousComparison = process.env.GITHUB_BASE_SHA;
if (!validCommit(previousComparison)) {
  previousComparison = execFileSync('git', ['-C', sourceRoot, 'rev-parse', `${comparisonCommit}^`], { encoding: 'utf8' }).trim();
}
execFileSync('git', ['-C', sourceRoot, 'cat-file', '-e', `${comparisonCommit}^{commit}`]);
execFileSync('git', ['-C', sourceRoot, 'cat-file', '-e', `${previousComparison}^{commit}`]);

let changedFiles = [];
let commitSubjects = [];
const sameSource = previousMetadata?.comparisonCommit === comparisonCommit
  || (!previousMetadata?.comparisonCommit && previousMetadata?.sourceCommit === sourceCommit);
if (!sameSource) {
  const diff = execFileSync('git', ['-C', sourceRoot, 'diff', '--name-status', '--find-renames', `${previousComparison}...${comparisonCommit}`], { encoding: 'utf8' });
  changedFiles = diff.split(/\r?\n/).filter(Boolean).map((line) => {
    const [status, ...paths] = line.split('\t');
    return { status, path: paths.at(-1) || '' };
  });
  commitSubjects = execFileSync('git', ['-C', sourceRoot, 'log', '--format=%s', `${previousComparison}..${comparisonCommit}`], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
}
const metadata = createPreviewReleaseMetadata({
  packageVersion: packageJson.version,
  previousMetadata,
  buildAt: new Date(),
  sourceCommit,
  comparisonCommit,
  changedFiles,
  commitSubjects,
});
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
process.stdout.write(`Prepared preview metadata ${metadata.version}; ${metadata.releaseNotes.length} user-facing note(s)\n`);
