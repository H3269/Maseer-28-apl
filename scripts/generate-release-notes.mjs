const TITLES = Object.freeze({
  ui: 'بهبود عملکرد رابط کاربری',
  daily: 'بهبود کیفیت روزانه مسیر ۲۸',
  newBook: 'کتاب جدید منتشر شد',
  library: 'به‌روزرسانی محتوای کتابخانه',
  privacy: 'ارتقای امنیت و حفاظت از اطلاعات کاربران',
  guide: 'بهبود عملکرد دستیار راهنما',
  education: 'بهبود کیفیت محتوای آموزشی و راهنمایی‌ها',
  performance: 'بهبود سرعت و عملکرد اپ',
  offline: 'بهبود دسترسی آفلاین برنامه',
  fixes: 'رفع اشکالات و بهبود پایداری اپ',
  general: 'بهبود عملکرد برنامه',
});
const INTERNAL_PATH = /^(?:tests?|scripts?|\.github|artifacts?|docs?)(?:\/|$)|(?:^|\/)(?:README|CHANGELOG|CHANGES)(?:-[^/]*)?\.md$|^src\/shared\/releaseMetadata\.js$|\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/i;

function normalizedChange(change) {
  if (typeof change === 'string') return { path: change, status: 'M' };
  return { path: String(change?.path || change?.filename || ''), status: String(change?.status || 'M').toUpperCase() };
}

export function generateReleaseNotes({ changedFiles = [], commitSubjects = [] } = {}) {
  const changes = changedFiles.map(normalizedChange).filter(({ path }) => path && (!INTERNAL_PATH.test(path) || path === 'scripts/neutralize-android-system-splash.py' || path === '.github/workflows/android-debug-apk.yml'));
  const notes = [];
  const add = (key) => { if (!notes.includes(TITLES[key])) notes.push(TITLES[key]); };
  let hasRuntimeChange = false;
  let hasDaily = false;
  let hasAssistant = false;
  let hasPrivacy = false;
  let hasUi = false;
  let hasLibrary = false;
  let hasNewBook = false;
  let hasEducation = false;
  let hasOffline = false;
  let hasPerformance = false;
  let hasGeneral = false;

  for (const { path, status } of changes) {
    const p = path.replaceAll('\\', '/');
    if (/^public\/assistant\/privacy\/|^src\/features\/privacy\/|privacy/i.test(p)) { hasPrivacy = true; hasRuntimeChange = true; continue; }
    if (/^public\/content\/(?:path-content\.json|daily-text-overrides\.v1\.json|runtime-v1\/topics\/)/.test(p) || /^src\/features\/content\/(?:dailyContentPresentation|dailySafety|dailyTextOverrides)\.js$/.test(p) || /^src\/features\/journey\//.test(p)) { hasDaily = true; hasRuntimeChange = true; continue; }
    if (/^public\/content\/books\/[^/]+\.json$/.test(p)) {
      hasLibrary = true;
      hasRuntimeChange = true;
      if (status === 'A' || status === 'ADDED') hasNewBook = true;
      continue;
    }
    if (p === 'public/content/library.seed.json') { hasLibrary = true; hasRuntimeChange = true; continue; }
    if (/^src\/features\/assistant\/|^public\/assistant\//.test(p)) { hasAssistant = true; hasRuntimeChange = true; continue; }
    if (/^public\/content\/(?:help|education|guides?)\//.test(p) || /^src\/features\/(?:help|education)\//.test(p)) { hasEducation = true; hasRuntimeChange = true; continue; }
    if (/^public\/(?:sw\.js|offline-assets\.json)$/.test(p) || /offline/i.test(p) || p === 'src/features/content/runtimeContentRepository.js' || p === 'src/features/content/contentApi.js' || /^src\/features\/access\/(?:accessPolicy|accessService|activationCode|nativeOfflineVault)\.js$/.test(p) || p === 'android-native/src/main/java/ir/maseer28/mobile/Path28OfflineVaultPlugin.java') { hasOffline = true; hasRuntimeChange = true; continue; }
    if (p === 'scripts/neutralize-android-system-splash.py' || p === '.github/workflows/android-debug-apk.yml') { hasPerformance = true; hasRuntimeChange = true; continue; }
    if (/performance|startup/i.test(p)) { hasPerformance = true; hasRuntimeChange = true; continue; }
    if (/^src\/styles\//.test(p) || /^src\/shared\/components\//.test(p) || /^src\/features\/(?:library|access)\//.test(p) || /^src\/shared\/buttonLabel\./.test(p) || p === 'src/shared/releaseAcknowledgement.js' || p === 'src/App.jsx' || p === 'src/main.jsx' || p === 'index.html' || p === 'capacitor.config.json' || p === 'public/manifest.webmanifest') { hasUi = true; hasRuntimeChange = true; continue; }
    if (/^(?:src|public)\//.test(p) && p !== 'public/version.json') { hasGeneral = true; hasRuntimeChange = true; continue; }
  }

  if (hasUi) add('ui');
  if (hasDaily) add('daily');
  if (hasNewBook) add('newBook');
  else if (hasLibrary) add('library');
  if (hasPrivacy) add('privacy');
  if (hasAssistant) add('guide');
  if (hasEducation) add('education');
  if (hasPerformance) add('performance');
  if (hasOffline) add('offline');
  if (hasGeneral) add('general');

  const fixCommit = commitSubjects.some((subject) =>
    /(?:^|\s)(?:fix|bugfix|hotfix)(?:\s|:|$)|رفع\s+(?:اشکال|خطا)|اصلاح\s+خطا/i.test(String(subject))
  );
  if (fixCommit && hasRuntimeChange) add('fixes');
  else if (hasRuntimeChange && notes.length === 0) add('general');

  return notes;
}
