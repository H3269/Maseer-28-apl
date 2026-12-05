export const RELEASE_ACKNOWLEDGEMENT_KEY = 'maseer28_release_ack_v1';

export function shouldAllowPreviewReleaseAnnouncements({ testMode = false, androidBuild = false } = {}) {
  return Boolean(testMode || androidBuild);
}

export function getReleaseAnnouncementId(metadata, { allowPreview = false } = {}) {
  const allowedChannel = metadata?.channel === 'production'
    || (allowPreview && metadata?.channel === 'preview');
  if (!metadata || !allowedChannel
    || typeof metadata.version !== 'string'
    || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(metadata.version)
    || typeof metadata.sourceCommit !== 'string'
    || !/^[a-f0-9]{40}$/i.test(metadata.sourceCommit)
    || !Array.isArray(metadata.releaseNotes)
    || metadata.releaseNotes.length < 1
    || metadata.releaseNotes.length > 11
    || metadata.releaseNotes.some((note) => typeof note !== 'string' || !note.trim() || note.length > 220)) {
    return null;
  }
  return `${metadata.version}:${metadata.sourceCommit.toLowerCase()}`;
}

export function shouldShowReleaseAnnouncement(metadata, storage = globalThis.localStorage, options = {}) {
  const releaseId = getReleaseAnnouncementId(metadata, options);
  if (!releaseId) return false;
  try {
    return storage?.getItem(RELEASE_ACKNOWLEDGEMENT_KEY) !== releaseId;
  } catch {
    // Fail open: a storage restriction must not hide an important release notice.
    return true;
  }
}

// The release notice belongs only on the first usable app screen. A first-time
// visitor must finish the copyright gate first; returning users land on dashboard.
export function canRenderReleaseAnnouncement({ metadata, copyrightOpen, validation, screen }) {
  return Boolean(metadata && !copyrightOpen && !validation && ['home', 'dashboard'].includes(screen));
}

export function acknowledgeReleaseAnnouncement(metadata, storage = globalThis.localStorage, options = {}) {
  const releaseId = getReleaseAnnouncementId(metadata, options);
  if (!releaseId || !storage) return false;
  try {
    storage.setItem(RELEASE_ACKNOWLEDGEMENT_KEY, releaseId);
    return storage.getItem(RELEASE_ACKNOWLEDGEMENT_KEY) === releaseId;
  } catch {
    return false;
  }
}
