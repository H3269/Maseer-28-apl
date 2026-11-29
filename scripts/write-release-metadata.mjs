import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createReleaseMetadata } from '../src/shared/releaseMetadata.js';
import { generateReleaseNotes } from './generate-release-notes.mjs';

const [packagePath, previousMetadataPath, outputPath, sourceRootArg] = process.argv.slice(2);
if (!packagePath || !previousMetadataPath || !outputPath) throw new Error('usage: node scripts/write-release-metadata.mjs <package.json> <previous-version.json> <output-version.json> [source-root]');
const sourceRoot = path.resolve(sourceRootArg || path.dirname(packagePath));
const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const previousMetadata = JSON.parse(fs.readFileSync(previousMetadataPath, 'utf8'));
let previousCommit = previousMetadata?.sourceCommit;

function hasCommit(commit) {
  try {
    execFileSync('git', ['-C', sourceRoot, 'cat-file', '-e', \`\${commit}^{commit}\`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function resolveCommitFromPublicationDate() {
  const publishedAt = Date.parse(previousMetadata?.publishedAt || '');
  if (!Number.isFinite(publishedAt)) {
    throw new Error('last_published_version_has_no_source_commit_or_valid_publication_date');
  }
  const cutoff = new Date(publishedAt).toISOString();
  return execFileSync('git', ['-C', sourceRoot, 'log', '--first-parent', \`--before=\${cutoff}\`, '-1', '--format=%H'], { encoding: 'utf8' }).trim();
}

if (!/^[a-f0-9]{40}$/i.test(previousCommit || '')) {
  previousCommit = resolveCommitFromPublicationDate();
}

const sourceCommit = process.env.GITHUB_SHA || execFileSync('git', ['-C', sourceRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/i.test(previousCommit || '')) throw new Error('could_not_resolve_last_published_source_commit_from_release_metadata_and_history');
if (!/^[a-f0-9]{40}$/i.test(sourceCommit)) throw new Error('current_source_commit_is_invalid');

// The published source commit may exist on GitHub but be absent from this
// checkout's object database. Fetch that exact baseline before diffing.
if (!hasCommit(previousCommit)) {
  try {
    execFileSync('git', ['-C', sourceRoot, 'fetch', '--no-tags', 'origin', previousCommit], { stdio: 'inherit' });
  } catch {
    // Keep the release blocked: substituting a date-derived baseline for a
    // valid published SHA could create inaccurate or duplicate release notes.
  }
}
if (!hasCommit(previousCommit)) {
  throw new Error('last_published_source_commit_not_available_locally_or_fetchable_from_origin; refusing_to_generate_an_unreliable_release_diff');
}

const actualHead = execFileSync('git', ['-C', sourceRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (actualHead !== sourceCommit) throw new Error('checked_out_source_does_not_match_publication_commit');
try {
  execFileSync('git', ['-C', sourceRoot, 'merge-base', '--is-ancestor', previousCommit, sourceCommit], { stdio: 'ignore' });
} catch {
  throw new Error('last_published_source_commit_is_not_an_ancestor_of_the_tested_source; refusing_to_generate_an_unreliable_release_diff');
}

const diff = execFileSync('git', ['-C', sourceRoot, 'diff', '--name-status', '--find-renames', \`\${previousCommit}...\${sourceCommit}\`], { encoding: 'utf8' });
const changedFiles = diff.split(/\r?\n/).filter(Boolean).map(line => { const [status, ...paths] = line.split('\t'); return { status, path: paths.at(-1) || '' }; });
const commitSubjects = execFileSync('git', ['-C', sourceRoot, 'log', '--format=%s', \`\${previousCommit}..\${sourceCommit}\`], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
const releaseNotes = generateReleaseNotes({ changedFiles, commitSubjects });
const metadata = createReleaseMetadata({ packageVersion: packageJson.version, previousMetadata, publishedAt: new Date(), sourceCommit, releaseNotes });
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, \`\${JSON.stringify(metadata, null, 2)}\n\`, 'utf8');
process.stdout.write(\`Prepared release metadata \${metadata.version}; \${releaseNotes.length} user-facing note(s)\n\`);
