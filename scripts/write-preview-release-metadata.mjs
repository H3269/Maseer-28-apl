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
const hasCommit = (sha) => {
  if (!validCommit(sha)) return false;
  try {
    execFileSync('git', ['-C', sourceRoot, 'cat-file', '-e', `${sha}^{commit}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
if (!hasCommit(comparisonCommit)) throw new Error('current_preview_comparison_commit_is_not_available_in_checkout');
let previousComparison = previousMetadata?.comparisonCommit;
if (!validCommit(previousComparison)) previousComparison = previousMetadata?.sourceCommit;

let changedFiles = [];
let commitSubjects = [];
const sameSource = previousMetadata?.comparisonCommit === comparisonCommit
  || (!previousMetadata?.comparisonCommit && previousMetadata?.sourceCommit === sourceCommit);
let comparedRemotely = false;
if (!sameSource && !hasCommit(previousComparison)
  && validCommit(previousComparison)
  && process.env.GITHUB_REPOSITORY
  && process.env.GH_TOKEN) {
  // A prior PR merge commit can be absent from local refs while remaining
  // available on GitHub. Compare it remotely to preserve the true prior-APK baseline.
  const endpoint = `repos/${process.env.GITHUB_REPOSITORY}/compare/${previousComparison}...${comparisonCommit}`;
  const comparison = JSON.parse(execFileSync('gh', ['api', endpoint], { encoding: 'utf8' }));
  if (Array.isArray(comparison.files) && Array.isArray(comparison.commits)) {
    const statuses = { added: 'A', modified: 'M', removed: 'D', renamed: 'R' };
    changedFiles = comparison.files.map((file) => ({
      status: statuses[file.status] || 'M',
      path: file.filename || file.previous_filename || '',
    }));
    commitSubjects = comparison.commits
      .map((commit) => String(commit.commit?.message || '').split(/\r?\n/)[0])
      .filter(Boolean);
    comparedRemotely = true;
  }
}
if (!sameSource && !comparedRemotely) {
  if (!hasCommit(previousComparison)) previousComparison = process.env.GITHUB_BASE_SHA;
  if (!hasCommit(previousComparison)) {
    previousComparison = execFileSync('git', ['-C', sourceRoot, 'rev-parse', `${comparisonCommit}^`], { encoding: 'utf8' }).trim();
  }
  if (!hasCommit(previousComparison)) throw new Error('could_not_resolve_available_previous_preview_commit');
  const diff = execFileSync('git', ['-C', sourceRoot, 'diff', '--name-status', '--find-renames', `${previousComparison}...${comparisonCommit}`], { encoding: 'utf8' });
  changedFiles = diff.split(/\r?\n/).filter(Boolean).map((line) => {
    const [status, ...paths] = line.split('\t');
    return { status, path: paths.at(-1) || '' };
  });
  commitSubjects = execFileSync('git', ['-C', sourceRoot, 'log', '--format=%s', `${previousComparison}..${comparisonCommit}`], { encoding: 'utf8' })
    .split(/\r?\n/).filter(Boolean);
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
