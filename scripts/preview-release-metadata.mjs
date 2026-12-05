import { nextReleaseVersion, normalizeReleaseNotes } from '../src/shared/releaseMetadata.js';
import { generateReleaseNotes } from './generate-release-notes.mjs';

const COMMIT = /^[a-f0-9]{40}$/i;

export function createPreviewReleaseMetadata({
  packageVersion,
  previousMetadata = null,
  buildAt = new Date(),
  sourceCommit,
  comparisonCommit = sourceCommit,
  changedFiles = [],
  commitSubjects = [],
}) {
  if (!COMMIT.test(sourceCommit || '') || !COMMIT.test(comparisonCommit || '')) {
    throw new TypeError('preview_source_and_comparison_commits_must_be_full_sha');
  }
  const timestamp = new Date(buildAt);
  if (!Number.isFinite(timestamp.getTime())) throw new TypeError('preview_build_at_must_be_valid');

  const sameSource = previousMetadata?.comparisonCommit === comparisonCommit
    || (!previousMetadata?.comparisonCommit && previousMetadata?.sourceCommit === sourceCommit);
  const version = sameSource && typeof previousMetadata?.version === 'string'
    ? previousMetadata.version
    : nextReleaseVersion(packageVersion, previousMetadata?.version);
  const releaseNotes = sameSource
    ? normalizeReleaseNotes(previousMetadata?.releaseNotes || [])
    : generateReleaseNotes({ changedFiles, commitSubjects });

  return {
    version,
    publishedAt: null,
    buildAt: timestamp.toISOString(),
    channel: 'preview',
    sourceCommit: sourceCommit.toLowerCase(),
    comparisonCommit: comparisonCommit.toLowerCase(),
    releaseNotes,
  };
}
