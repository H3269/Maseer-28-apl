import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppIcon from './shared/components/AppIcon.jsx';
import GlobalAssistantLauncher from './features/assistant/GlobalAssistantLauncher.jsx';
import { accessStateReady, getAccessSnapshot, getStoredActivationCode, subscribeAccessState } from './features/access/accessService.js';
import { buildFreeAccessPolicy, canAccessResource, getFreeBookPageLimit, isFullAccessEntitlement } from './features/access/accessPolicy.js';
import { legacySourceLabel } from './features/library/legacyLibraryMeta.js';
import { ensureSeedBookContent, purgeLegacySeedBookContent, useLibrary } from './features/library/useLibrary.js';
import { createVersionRecord, normalizeBookContent } from './features/library/bookUtils.js';
import { libraryRepository } from './features/library/libraryRepository.js';
import { fetchFreeBookPreviewContent, fetchFreeTopicPreviewContent, fetchPremiumBookContent, fetchPremiumTopicContent, inspectPremiumCatalogOfflineReadiness, syncPremiumCatalogOffline } from './features/content/contentApi.js';
import {
  APP_CONFIG,
  COPYRIGHT_KEY,
  burdenScoreFromAnswers,
  canOpenPendingFirstDay,
  cloneForArchive,
  executeArchivedJourneyDeletion,
  MAX_ARCHIVED_JOURNEYS,
  createClientCode,
  createPathId,
  defaultJourneyState,
  executeJourneyPrivacyMigration,
  getTrustedNowMs,
  isDayUnlockedAt,
  loadJourneyState,
  loadOnboardingComplete,
  loadUserProfile,
  migrateUserProfileFromJourney,
  migrateUserProfileToV2,
  removeLegacyUserProfileAfterVerifiedMigration,
  nextRequiredDay,
  recordTrustedStart,
  reconcilePendingTimeLock,
  saveJourneyState,
  saveOnboardingComplete,
  saveUserProfile,
} from './features/journey/journeyStore.js';
import {
  Archive,
  AssessmentScreen,
  BookPreviewModal,
  BottomNav,
  CopyrightModal,
  DailyResult,
  Dashboard,
  DayScreen,
  splitDayContent,
  Done,
  FinalAssessment,
  Header,
  Home,
  HowWorks,
  AboutProgram,
  PathSetupScreen,
  ProfileScreen,
  Report,
  Support,
  ValidationModal,
} from './features/journey/JourneyScreens.jsx';
import { getCanonicalTopicIdForCategory, getRelationshipSafetyGate, isRelationshipSafetyConfirmed } from './features/journey/relationshipSafetyGate.js';
import { isCompleteDailyContentCategory, selectCanonicalDailyRecord, selectDailyContentCategory } from './features/content/dailyContentSelector.js';
import { createRuntimeContentRepository } from './features/content/runtimeContentRepository.js';
import { fa } from './shared/utils.js';
import { buttonLabel } from './shared/buttonLabel.jsx';

const ALLOW_PREVIEW_RELEASE_ANNOUNCEMENTS = shouldAllowPreviewReleaseAnnouncements({
  testMode: APP_CONFIG.TEST_MODE,
  androidBuild: import.meta.env?.VITE_ANDROID_BUILD === 'true',
});

// Keep premium book payloads only in volatile memory for cold/warm reader reuse.
// Never persist server-delivered paid content to IndexedDB, CacheStorage, or localStorage.
const PREMIUM_BOOK_CONTENT_CACHE = new Map();
import VersionFooter from './shared/components/VersionFooter.jsx';
import ReleaseNotesModal from './shared/components/ReleaseNotesModal.jsx';
import { acknowledgeReleaseAnnouncement, canRenderReleaseAnnouncement, shouldAllowPreviewReleaseAnnouncements, shouldShowReleaseAnnouncement } from './shared/releaseAcknowledgement.js';
const loadLibraryPage = () => import('./features/library/LibraryPage.jsx');
const loadReader = () => import('./features/library/Reader.jsx');
const UpgradeScreen = lazy(() => import('./features/access/UpgradeScreen.jsx'));
const LibraryPage = lazy(loadLibraryPage);
const Reader = lazy(loadReader);

function isPathSetupComplete(state, topics = null) {
  const data = state?.profileData;
  const years = Number(data?.durationYears);
  const months = Number(data?.durationMonths);
  const knownTopic = !Array.isArray(topics)
    || topics.some((topic) => topic?.key === data?.problem);
  return Boolean(
    state?.profile
    && knownTopic
    && typeof data?.problem === 'string'
    && data.problem.trim()
    && typeof data?.goal === 'string'
    && data.goal.trim()
    && Number.isInteger(years) && years >= 0 && years <= 100
    && Number.isInteger(months) && months >= 0 && months <= 11
  );
}

function initialSnapshot() {
  let state = loadJourneyState();
  const legacyUser = migrateUserProfileFromJourney(state) || loadUserProfile();
  const profileMigration = migrateUserProfileToV2(state);
  const user = profileMigration.profile || legacyUser;
  // Execute only after the independent profile is available; failed preflight
  // or storage verification leaves the legacy journey record untouched.
  const privacyMigration = executeJourneyPrivacyMigration({ canonicalProfile: user });
  if (privacyMigration.migrated) {
    if (privacyMigration.reason === 'verified') state = loadJourneyState();
    // The v1 profile is removed only after the v2 record and the journey
    // privacy cleanup have both passed their read-back verification.
    removeLegacyUserProfileAfterVerifiedMigration();
  }
  // Restart policy: after onboarding is complete, every fresh app launch opens
  // the dashboard. An unfinished path setup always takes priority over baseline.
  let screen = 'dashboard';
  if (!state.started) screen = 'home';
  else if (!user) screen = 'profile';
  else if (!isPathSetupComplete(state)) screen = 'pathSetup';
  else if (!state.assessment) screen = 'assessment';
  const onboardingComplete = loadOnboardingComplete(state, user);
  return { state, user, screen, onboardingComplete };
}

export default function App() {
  return <MainApp />;
}

function MainApp() {
  // Notify the document-start recovery guard only after React has committed.
  useEffect(() => {
    window.__PATH28_MARK_READY__?.();
  }, []);
  const initial = useMemo(initialSnapshot, []);
  const runtimeRepository = useMemo(() => createRuntimeContentRepository({ baseUrl: import.meta.env.BASE_URL }), []);
  useEffect(() => {
    // Remove old full built-in seed books left by previous app builds.
    // User-imported library versions and personal archives are not touched.
    purgeLegacySeedBookContent().catch(() => {});
  }, []);
  const [content, setContent] = useState(null);
  const [accessSnapshot, setAccessSnapshot] = useState(getAccessSnapshot);
  useEffect(() => { PREMIUM_BOOK_CONTENT_CACHE.clear(); }, [accessSnapshot]);
  const [upgradeReturnScreen, setUpgradeReturnScreen] = useState('dashboard');
  const [upgradeMessage, setUpgradeMessage] = useState('');
  const [topicLoadState, setTopicLoadState] = useState({ key: '', status: 'idle', error: '' });
  const [loadError, setLoadError] = useState('');
  const [startupAttempt, setStartupAttempt] = useState(0);
  // Start the visual gate when React actually mounts the visible splash.
  // Document-start elapsed time can consume the animation before the user sees it
  // on slower WebViews or devices that delay the application bundle.
  const [splashLogoRevealComplete, setSplashLogoRevealComplete] = useState(false);
  const [splashProgressComplete, setSplashProgressComplete] = useState(false);


  const [offlineCatalogRevision, setOfflineCatalogRevision] = useState(0);
  const [offlineStatus, setOfflineStatus] = useState('checking');
  const [offlineCatalogStatus, setOfflineCatalogStatus] = useState('checking');
  const [offlineContentWarning, setOfflineContentWarning] = useState('');

  const [journey, setJourney] = useState(initial.state);
  const [userProfile, setUserProfileState] = useState(initial.user);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(initial.onboardingComplete);
  const [screen, setScreen] = useState(initial.screen);
  const [profileReturn, setProfileReturn] = useState('dashboard');
  const [profileEditing, setProfileEditing] = useState(false);
  const [libraryReturn, setLibraryReturn] = useState('dashboard');
  const [supportReturn, setSupportReturn] = useState('dashboard');
  const [currentDay, setCurrentDay] = useState(() => Math.min(28, nextRequiredDay(initial.state)));
  const [relationshipSafetyState, setRelationshipSafetyState] = useState({ dayKey: null, response: '' });
  const [resultDay, setResultDay] = useState(() => initial.screen === 'dailyResult' ? initial.state.completed.length : null);
  const [validation, setValidation] = useState(null);
  const [incompleteArchiveNoticeOpen, setIncompleteArchiveNoticeOpen] = useState(false);
  const [allowArchiveRestartAfterNotice, setAllowArchiveRestartAfterNotice] = useState(false);
  const [archiveResetNoticeOpen, setArchiveResetNoticeOpen] = useState(false);
  const [copyrightOpen, setCopyrightOpen] = useState(() => {
    try { return localStorage.getItem(COPYRIGHT_KEY) !== '1'; } catch { return true; }
  });
  const [releaseNotice, setReleaseNotice] = useState(null);
  const [readerState, setReaderState] = useState(null);
  const [preview, setPreview] = useState(null);
  const [openingBook, setOpeningBook] = useState(false);
  const libraryNeeded = screen === 'books' || screen === 'bookReader' || screen === 'dailyResult';
  const { books, loading: libraryLoading, error: libraryError, refresh: refreshLibrary } = useLibrary(libraryNeeded);
  const freeAccessPolicy = useMemo(() => {
    const registeredTopicKeys = content?.topics?.map((topic) => topic.key).filter(Boolean) || [];
    const topicKeys = registeredTopicKeys.length ? registeredTopicKeys : Object.keys(content?.categories || {});
    return buildFreeAccessPolicy({ topicKeys, bookPageLimits: content?.free_book_page_limits });
  }, [content]);

  useEffect(() => {
    const unsubscribe = subscribeAccessState(setAccessSnapshot);
    accessStateReady.then(setAccessSnapshot);
    return unsubscribe;
  }, []);

  // Verify the actual Keystore records on every upgraded Android launch.
  // The localStorage marker is never accepted as proof: it can be stale or
  // survive a partial/corrupt vault. Repair missing records in the background.
  useEffect(() => {
    let cancelled = false;
    if (globalThis.Capacitor?.isNativePlatform?.() !== true
      || accessSnapshot.status !== 'verified'
      || !accessSnapshot.installationId) return () => { cancelled = true; };
    void inspectPremiumCatalogOfflineReadiness().then((readiness) => {
      if (cancelled || readiness.ready) return;
      return syncPremiumCatalogOffline({
        credentials: {
          installationId: accessSnapshot.installationId,
          activationCode: getStoredActivationCode(),
        },
        force: true,
      }).catch((error) => {
        if (!cancelled) console.warn('Offline catalogue recovery did not complete', error);
      });
    }).catch((error) => {
      if (!cancelled) console.warn('Offline catalogue verification did not complete', error);
    });
    return () => { cancelled = true; };
  }, [accessSnapshot.status, accessSnapshot.installationId]);

  useEffect(() => {
    const handleOfflineCatalogReady = () => {
      setOfflineCatalogRevision((revision) => revision + 1);
      setOfflineContentWarning('');
    };
    window.addEventListener('path28-offline-catalog-ready', handleOfflineCatalogReady);
    return () => window.removeEventListener('path28-offline-catalog-ready', handleOfflineCatalogReady);
  }, []);

  // A localStorage counter is only a hint, never proof of premium offline
  // readiness. Re-open every encrypted record from Android Keystore and
  // validate its revision and complete payload before showing the full badge.
  useEffect(() => {
    let cancelled = false;
    if (globalThis.Capacitor?.isNativePlatform?.() !== true) {
      setOfflineCatalogStatus('not-applicable');
      return () => { cancelled = true; };
    }
    if (accessSnapshot.status !== 'verified' || !accessSnapshot.installationId) {
      setOfflineCatalogStatus('not-entitled');
      return () => { cancelled = true; };
    }
    setOfflineCatalogStatus('checking');
    inspectPremiumCatalogOfflineReadiness().then((result) => {
      if (!cancelled) setOfflineCatalogStatus(result.ready ? 'ready' : 'incomplete');
    }).catch(() => {
      if (!cancelled) setOfflineCatalogStatus('incomplete');
    });
    return () => { cancelled = true; };
  }, [accessSnapshot.status, accessSnapshot.installationId, offlineCatalogRevision]);

  // Production metadata is written only by the explicit Publish action.
  // Preview builds may show their own release notes; production builds accept production metadata only.
  useEffect(() => {
    let cancelled = false;
    const url = `${import.meta.env.BASE_URL}version.json?refresh=${Date.now()}`;
    fetch(url, { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('release_metadata_unavailable');
        return response.json();
      })
      .then((metadata) => {
        // Test deployments on V1 main must show their own release-notes preview
        // automatically. Production builds still accept only channel=production.
        const allowPreview = ALLOW_PREVIEW_RELEASE_ANNOUNCEMENTS;
        if (!cancelled && shouldShowReleaseAnnouncement(metadata, globalThis.localStorage, { allowPreview })) setReleaseNotice(metadata);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!content) return undefined;
    void Promise.allSettled([loadLibraryPage(), loadReader()]);
    return undefined;
  }, [content]);

  useEffect(() => {
    // The APK carries its web shell and public free content inside the local bundle.
    // This status does not include protected paid books or remote premium content.
    // The local free-content cache is independent from activation and entitlement state.
    if (window.Capacitor?.isNativePlatform?.()) {
      setOfflineStatus('ready');
      return undefined;
    }
    if (!('serviceWorker' in navigator)) return undefined;
    const handleOfflineStatus = (event) => {
      if (event.data?.type === 'PATH28_OFFLINE_STATUS'
        && ['ready', 'downloading', 'pending'].includes(event.data.status)) {
        setOfflineStatus(event.data.status);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleOfflineStatus);
    const requestOfflineStatus = () => {
      navigator.serviceWorker.ready.then((registration) => {
        registration.active?.postMessage({ type: 'PATH28_GET_OFFLINE_STATUS' });
      }).catch(() => setOfflineStatus('pending'));
    };
    const requestOfflinePrefetch = () => {
      setOfflineStatus('downloading');
      navigator.serviceWorker.ready.then((registration) => {
        registration.active?.postMessage({ type: 'PATH28_PREFETCH_OFFLINE' });
      }).catch(() => setOfflineStatus('pending'));
    };
    // Ask the browser to retain this app's offline cache when supported.
    // This is a best-effort request; the browser may still enforce its own quota.
    try { navigator.storage?.persist?.().catch(() => {}); } catch { /* optional API */ }
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).then(() => {
      requestOfflinePrefetch();
    }).catch(() => {
      // Service-worker failure must never prevent normal online startup.
    });
    requestOfflineStatus();
    window.addEventListener('online', requestOfflinePrefetch);
    return () => {
      window.removeEventListener('online', requestOfflinePrefetch);
      navigator.serviceWorker.removeEventListener('message', handleOfflineStatus);
    };
  }, []);

  useEffect(() => {
    if (!loadError || content) return undefined;
    const retryWhenOnline = () => {
      if (navigator.onLine === false) return;
      setLoadError('');
      setStartupAttempt((attempt) => attempt + 1);
    };
    window.addEventListener('online', retryWhenOnline);
    return () => window.removeEventListener('online', retryWhenOnline);
  }, [loadError, content]);

  useEffect(() => {
    let cancelled = false;
    setLoadError('');

    // Startup downloads only the compact free-preview index. Full source files
    // are never used as a fallback because they must not be part of the app bundle.
    runtimeRepository.loadContentIndex()
      .then((index) => {
        if (cancelled) return;
        setContent({ ...(index.metadata || {}), categories: {}, topics: index.topics, free_book_page_limits: index.free_book_page_limits });
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error?.message || 'فهرست محتوای رایگان بارگذاری نشد.');
      });

    return () => { cancelled = true; };
  }, [runtimeRepository, startupAttempt]);

  useEffect(() => {
    // The lightweight runtime index is the canonical source of valid topic
    // keys. A non-empty but unknown legacy topic must never unlock the
    // dashboard or assessment merely because the other setup fields exist.
    if (!Array.isArray(content?.topics) || !userProfile || !journey.started) return;
    if (isPathSetupComplete(journey, content.topics)
      || screen === 'pathSetup' || screen === 'profile') return;
    setProfileEditing(false);
    setScreen('pathSetup');
  }, [content, journey, userProfile, screen]);

  useEffect(() => {
    saveJourneyState({ ...journey, lastView: screen });
  }, [journey, screen]);

  useEffect(() => {
    document.body.classList.toggle('reader-mode', screen === 'bookReader');
    return () => document.body.classList.remove('reader-mode');
  }, [screen]);

  // Ask supported Android browsers to enter immersive fullscreen on the first
  // real interaction. Installed PWAs also use display=fullscreen from manifest.
  useEffect(() => {
    let requested = false;
    const enterFullscreen = () => {
      if (requested) return;
      requested = true;
      const root = document.documentElement;
      if (!document.fullscreenElement && typeof root.requestFullscreen === 'function') {
        Promise.resolve(root.requestFullscreen({ navigationUI: 'hide' })).catch(() => {});
      }
      window.removeEventListener('pointerdown', enterFullscreen, true);
      window.removeEventListener('touchstart', enterFullscreen, true);
      window.removeEventListener('keydown', enterFullscreen, true);
    };
    if (window.matchMedia?.('(display-mode: fullscreen)').matches || document.fullscreenElement) requested = true;
    else {
      window.addEventListener('pointerdown', enterFullscreen, { capture: true, passive: true });
      window.addEventListener('touchstart', enterFullscreen, { capture: true, passive: true });
      window.addEventListener('keydown', enterFullscreen, true);
    }
    return () => {
      window.removeEventListener('pointerdown', enterFullscreen, true);
      window.removeEventListener('touchstart', enterFullscreen, true);
      window.removeEventListener('keydown', enterFullscreen, true);
    };
  }, []);

  const problemKey = journey.profileData?.problem;
  const loadTopicForScreen = useCallback(async (topicKey) => {
    const fullAccess = hasFullCatalogAccess();
    const useBundledPaidContent = fullAccess
      && globalThis.Capacitor?.isNativePlatform?.() === true;

    // On an upgraded Android install, load the complete encrypted topic
    // directly from the APK. Do not make paid/offline access depend on first
    // loading the separate free-preview runtime file.
    if (useBundledPaidContent) {
      try {
        const paid = await fetchPremiumTopicContent(topicKey, {
          installationId: accessSnapshot.installationId,
          activationCode: getStoredActivationCode(),
        });
        if (!paid?.category || paid.topicKey !== topicKey || paid.access?.tier !== 'full') {
          throw new Error('محتوای کامل آفلاین موضوع معتبر یا کامل نیست.');
        }
        setContent((previous) => previous ? {
          ...previous,
          categories: { ...(previous.categories || {}), [topicKey]: paid.category },
        } : previous);
        return paid.category;
      } catch (paidError) {
        // A paid-catalog import failure must not take the separately bundled
        // free preview away from an already-upgraded user.
        const preview = await fetchFreeTopicPreviewContent(topicKey);
        setOfflineContentWarning('مجوز کامل تأیید شده است، اما محتوای کامل این موضوع هنوز از مخزن امن بازیابی نشده؛ فعلاً سه روز پیش‌نمایش رایگان در دسترس است.');
        setContent((previous) => previous ? {
          ...previous,
          categories: { ...(previous.categories || {}), [topicKey]: preview.category },
        } : previous);
        return preview.category;
      }
    }

    const freePreview = await runtimeRepository.loadTopicContent(topicKey);
    setContent((previous) => previous ? {
      ...previous,
      categories: { ...(previous.categories || {}), [topicKey]: freePreview },
    } : previous);
    if (!fullAccess) return freePreview;

    const remote = await fetchPremiumTopicContent(topicKey, {
      installationId: accessSnapshot.installationId,
      activationCode: getStoredActivationCode(),
    }, {
      testFullAccess: APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true',
    });
    if (!remote?.category || remote.topicKey !== topicKey || remote.access?.tier !== 'full') {
      throw new Error('محتوای کامل موضوع از سرویس امن معتبر دریافت نشد.');
    }
    setContent((previous) => previous ? {
      ...previous,
      categories: { ...(previous.categories || {}), [topicKey]: remote.category },
    } : previous);
    return remote.category;
  }, [runtimeRepository, accessSnapshot]);
  // Treat the online event as a retry signal only; the content request itself
  // must succeed before the app is considered recovered.
  useEffect(() => {
    const retryAfterReconnect = () => {
      if (!content || loadError) {
        setLoadError('');
        setStartupAttempt((attempt) => attempt + 1);
        return;
      }
      const existingCategory = content.categories?.[problemKey];
      const needsProtectedReload = hasFullCatalogAccess()
        && existingCategory?.days?.slice(3).some((day) => day?.locked === true);
      if (problemKey && (!existingCategory || needsProtectedReload)) {
        setTopicLoadState({ key: problemKey, status: 'loading', error: '' });
        loadTopicForScreen(problemKey)
          .then(() => setTopicLoadState({ key: problemKey, status: 'loaded', error: '' }))
          .catch((error) => setTopicLoadState({ key: problemKey, status: 'error', error: error?.message || 'بارگذاری محتوای موضوع انجام نشد.' }));
      }
    };
    window.addEventListener('online', retryAfterReconnect);
    return () => window.removeEventListener('online', retryAfterReconnect);
  }, [content, loadError, problemKey, loadTopicForScreen]);

  useEffect(() => {
    if (!content || !problemKey) return undefined;
    const existing = content.categories?.[problemKey];
    const hasPaidDayPlaceholders = Array.isArray(existing?.days)
      && existing.days.slice(3).some((day) => day?.locked === true);
    const needsAccessRefresh = existing
      && (hasFullCatalogAccess() ? hasPaidDayPlaceholders : !hasPaidDayPlaceholders);
    if (existing && !needsAccessRefresh) return undefined;
    let cancelled = false;
    setTopicLoadState({ key: problemKey, status: 'loading', error: '' });
    loadTopicForScreen(problemKey)
      .then(() => { if (!cancelled) setTopicLoadState({ key: problemKey, status: 'loaded', error: '' }); })
      .catch((error) => { if (!cancelled) setTopicLoadState({ key: problemKey, status: 'error', error: error?.message || 'بارگذاری محتوای موضوع انجام نشد.' }); });
    return () => { cancelled = true; };
  }, [content, problemKey, loadTopicForScreen, accessSnapshot]);

  const categoryCandidate = selectDailyContentCategory(content?.categories, problemKey);
  const category = categoryCandidate && isCompleteDailyContentCategory(content?.categories, problemKey) ? categoryCandidate : null;
  const activeDay = selectCanonicalDailyRecord(category, Number(currentDay));
  const relationshipSafetyDayKey = `${activeDay?.topic_id || ''}:${activeDay?.id || activeDay?.day || currentDay}`;
  const relationshipSafetyResponse = relationshipSafetyState.dayKey === relationshipSafetyDayKey ? relationshipSafetyState.response : '';
  const relationshipSafetyConfirmed = isRelationshipSafetyConfirmed(activeDay, relationshipSafetyResponse);
  const resultNumber = Number(resultDay || currentDay);
  const resultData = selectCanonicalDailyRecord(category, resultNumber);
  const headerDay = screen === 'day' ? currentDay : screen === 'dailyResult' ? (resultDay || journey.completed.length) : journey.completed.length;

  function hasResourceAccess(resource) {
    // CI-only override keeps legacy full-catalog browser regressions meaningful.
    // The production APK build does not set this Vite flag.
    if (APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true') return true;
    const entitlement = hasFullCatalogAccess() ? accessSnapshot.entitlement : null;
    return canAccessResource({ policy: freeAccessPolicy, entitlement, resource }).allowed;
  }

  // A verified, installation-bound entitlement unlocks the complete catalogue
  // immediately. Offline preparation is independent and continues record by record.
  function hasFullCatalogAccess() {
    return isFullAccessEntitlement(accessSnapshot.entitlement)
      || (APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true');
  }

  function getAccessibleBookVersion(version, bookId = null) {
    if (!version?.content || !Array.isArray(version.content.pages)) return version;
    if (version.content.access?.tier === 'free-preview' || hasFullCatalogAccess()) return version;
    const totalPages = Number(version.content.access?.totalPages) || version.content.pages.length;
    const freePageLimit = getFreeBookPageLimit(totalPages, freeAccessPolicy.freePercent, bookId, freeAccessPolicy.free.bookPageLimits);
    return {
      ...version,
      content: {
        ...version.content,
        pages: version.content.pages.slice(0, freePageLimit),
        access: {
          ...version.content.access,
          tier: 'free-preview',
          totalPages,
          accessiblePages: freePageLimit,
        },
      },
    };
  }

  function isBookPageFree(bookId, version, pageNumber) {
    const pageCount = Number(version?.content?.access?.totalPages) || version?.content?.pages?.length || 0;
    return canAccessResource({
      policy: freeAccessPolicy,
      entitlement: hasFullCatalogAccess() ? accessSnapshot.entitlement : null,
      resource: { type: 'book-page', bookId: Number(bookId), pageNumber: Number(pageNumber), pageCount },
    }).allowed;
  }

  async function loadBookContent(book) {
    const legacyId = Number(book?.legacyId);
    const isBuiltInBook = Number.isInteger(legacyId) && legacyId >= 1 && legacyId <= 5;
    if (!isBuiltInBook) {
      const localVersion = book?.activeVersionId
        ? await libraryRepository.getVersion(book.activeVersionId)
        : null;
      if (!localVersion?.content) throw new Error('نسخه محلی این کتاب پیدا نشد.');
      return { book, version: localVersion };
    }
    if (!hasResourceAccess({ type: 'book', bookId: legacyId })) {
      throw new Error('این کتاب در سهمیه رایگان قرار ندارد.');
    }
    if (!hasFullCatalogAccess()) return ensureSeedBookContent(book);

    const premiumCacheKey = `${accessSnapshot.installationId || 'installation'}:${legacyId}`;
    const cachedPremiumBook = PREMIUM_BOOK_CONTENT_CACHE.get(premiumCacheKey);
    if (cachedPremiumBook?.version?.content?.pages?.length) {
      PREMIUM_BOOK_CONTENT_CACHE.delete(premiumCacheKey);
      PREMIUM_BOOK_CONTENT_CACHE.set(premiumCacheKey, cachedPremiumBook);
      return cachedPremiumBook;
    }

    let response;
    try {
      response = await fetchPremiumBookContent(legacyId, {
        installationId: accessSnapshot.installationId,
        activationCode: getStoredActivationCode(),
      }, {
        testFullAccess: APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true',
      });
      if (Number(response?.bookId) !== legacyId || !response?.content?.pages?.length
        || response?.access?.tier !== 'full') {
        throw new Error('سرویس امن، نسخه کامل کتاب را تأیید نکرد.');
      }
    } catch (paidError) {
      if (globalThis.Capacitor?.isNativePlatform?.() !== true) throw paidError;
      const preview = await fetchFreeBookPreviewContent(legacyId);
      if (!Array.isArray(preview?.content?.pages) || preview.content.access?.tier !== 'free-preview') {
        throw new Error('نسخه کامل و پیش‌نمایش رایگان این کتاب قابل بازیابی نیست.');
      }
      setOfflineContentWarning('مجوز کامل تأیید شده است، اما متن کامل این کتاب هنوز از مخزن امن بازیابی نشده؛ فعلاً پیش‌نمایش رایگان کتاب در دسترس است.');
      const previewContent = normalizeBookContent(preview.content, book.title);
      const previewVersion = createVersionRecord({
        bookId: book.id,
        versionLabel: previewContent.version || '1.0',
        filename: `book${legacyId}-free-preview.json`,
        mimeType: 'application/json',
        content: previewContent,
        source: 'free-preview',
      });
      return { book, version: previewVersion };
    }
    const normalized = normalizeBookContent(response.content, book.title);
    const version = createVersionRecord({
      bookId: book.id,
      versionLabel: normalized.version || '1.0',
      filename: `book${legacyId}.json`,
      mimeType: 'application/json',
      content: normalized,
      source: 'remote',
    });
    const loadedPremiumBook = { book, version };
    PREMIUM_BOOK_CONTENT_CACHE.set(premiumCacheKey, loadedPremiumBook);
    while (PREMIUM_BOOK_CONTENT_CACHE.size > 2) {
      PREMIUM_BOOK_CONTENT_CACHE.delete(PREMIUM_BOOK_CONTENT_CACHE.keys().next().value);
    }
    return loadedPremiumBook;
  }

  // If activation finishes while a free preview is already open, replace that
  // reader's clipped seed version with the decrypted full book immediately.
  useEffect(() => {
    const current = readerState;
    const legacyId = Number(current?.book?.legacyId);
    if (!current || legacyId < 1 || legacyId > 5
      || current.version?.content?.access?.tier !== 'free-preview'
      || !hasFullCatalogAccess()) return undefined;
    let active = true;
    loadBookContent(current.book).then(({ book: readyBook, version }) => {
      if (!active || version?.content?.access?.tier !== 'full') return;
      setReaderState((previous) => previous?.book?.id === current.book.id
        ? { ...previous, book: readyBook, version }
        : previous);
    }).catch((error) => {
      console.error('Full offline book could not replace its free preview', error);
    });
    return () => { active = false; };
  }, [readerState, offlineCatalogRevision, accessSnapshot]);

  function requestUpgrade() {
    // A verified full entitlement must never be sent back through payment or
    // activation. If content is missing, report a content-recovery problem.
    if (hasFullCatalogAccess()) {
      setOfflineContentWarning('دسترسی کامل این نصب معتبر است؛ محتوای لازم برای این بخش هنوز آماده یا بازیابی نشده است. صفحه ارتقا لازم نیست.');
      return;
    }
    setUpgradeReturnScreen(screen === 'upgrade' ? 'dashboard' : screen);
    setUpgradeMessage('در حال حاضر از نسخه رایگان استفاده می‌کنی. برای دسترسی به تمامی امکانات اپلیکیشن، درخواست ارتقا ثبت کن.');
    navigate('upgrade');
  }

  function showValidation(items, title = 'چند بخش هنوز نیاز به تکمیل دارد') {
    setValidation({ title, items: Array.isArray(items) ? items : [items] });
  }

  
function navigate(next) {
  // اجازه شروع مسیر تازه فقط تا زمانی معتبر است
  // که کاربر در صفحه آرشیو باقی مانده باشد.
  if (screen === 'archive' && next !== 'archive') {
    setAllowArchiveRestartAfterNotice(false);
  }

  if (next !== 'day') setRelationshipSafetyState({ dayKey: null, response: '' });
  setScreen(next);

  if (next !== 'bookReader') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

  function patchJourney(updater) {
    setJourney((previous) => typeof updater === 'function' ? updater(previous) : { ...previous, ...updater });
  }

  function start() {
    const nextState = { ...journey, started: true, pathId: journey.pathId || createPathId() };
    const nextScreen = !userProfile
      ? 'profile'
      : !isPathSetupComplete(nextState, content?.topics)
        ? 'pathSetup'
        : !nextState.assessment
          ? 'assessment'
          : 'dashboard';
    const persistedState = { ...nextState, lastView: nextScreen };
    try {
      saveJourneyState(persistedState);
    } catch {
      return showValidation(['ذخیره وضعیت مسیر انجام نشد.', 'لطفاً فضای ذخیره‌سازی دستگاه را بررسی و دوباره تلاش کن.'], 'امکان ادامه مسیر نیست');
    }
    setJourney(persistedState);
    if (!userProfile) {
      setProfileEditing(false);
      setProfileReturn('pathSetup');
      navigate('profile');
    } else {
      navigate(nextScreen);
    }
  }

  function openProfileEditor(returnTo = 'dashboard') {
    // فقط بعد از تکمیل اولین پروفایل اجازه ویرایش و برگشت داده می‌شود
    setProfileEditing(Boolean(userProfile));
    setProfileReturn(returnTo === 'profile' ? 'dashboard' : (returnTo || 'dashboard'));
    navigate('profile');
  }

  function saveProfile(profile) {
    saveUserProfile(profile);
    try { localStorage.setItem('profile_completed', '1'); } catch {}
    setUserProfileState(profile);
    const wasEditing = profileEditing;
    const currentPath = journey.profileData || {};
    const nextJourney = journey.profileData
      ? {
          ...journey,
          profileData: {
            problem: currentPath.problem || '',
            durationYears: currentPath.durationYears || 0,
            durationMonths: currentPath.durationMonths || 0,
            goal: currentPath.goal || '',
            code: currentPath.code || createClientCode(),
          },
        }
      : journey;
    setJourney(nextJourney);
    setProfileEditing(false);
    if (wasEditing && nextJourney.profile) navigate(profileReturn || 'dashboard');
    else navigate('pathSetup');
  }

  function savePathSetup(path) {
    if (!userProfile) return showValidation(['پروفایل شخصی'], 'اطلاعات مسیر هنوز کامل نشده است');
    const nextJourney = {
      ...journey,
      started: true,
      profile: true,
      profileData: {
        problem: path.problem || '',
        durationYears: path.durationYears || 0,
        durationMonths: path.durationMonths || 0,
        goal: path.goal || '',
        code: journey.profileData?.code || createClientCode(),
      },
      pathId: journey.pathId || createPathId(),
      lastView: 'assessment',
    };
    if (!isPathSetupComplete(nextJourney, content?.topics)) {
      return showValidation(['موضوع مسیر', 'مدت درگیری', 'نتیجه ارزشمند مورد انتظار'], 'اطلاعات مسیر هنوز کامل نشده است');
    }
    // Persist the completed path setup before allowing the baseline assessment.
    try {
      saveJourneyState(nextJourney);
    } catch {
      return showValidation(['ذخیره اطلاعات مسیر انجام نشد.', 'تا زمان ثبت موفق، ارزیابی اولیه باز نمی‌شود.'], 'ثبت انتخاب مشکل انجام نشد');
    }
    setJourney(nextJourney);
    navigate('assessment');
  }

  async function saveAssessment(answers) {
    if (!isPathSetupComplete(journey, content?.topics)) {
      navigate('pathSetup');
      return showValidation(['ابتدا موضوع مسیر را انتخاب و ثبت کن.'], 'مرحله انتخاب موضوع هنوز معتبر نیست');
    }
    const trustedNow = APP_CONFIG.TIME_LOCK_ENABLED ? await getTrustedNowMs() : Date.now();
    // The local APK may not have a reachable HTTP Date header on first launch.
    // Let the user finish onboarding and begin day 1, but keep the time lock
    // pending: day 2+ stays locked until a trusted server time can be established.
    const timeLockPendingVerification = trustedNow == null;
    const effectiveStartTime = trustedNow ?? Date.now();

    const score = burdenScoreFromAnswers(answers);
    const pathId = journey.pathId || createPathId();
    const startedAt = journey.startedAt || new Date(effectiveStartTime).toISOString();
    if (!journey.startedAt && !timeLockPendingVerification) recordTrustedStart(pathId, effectiveStartTime);

    const nextJourney = {
      ...journey,
      timeLockPendingVerification,
      assessment: true,
      assessmentData: { ...(journey.assessmentData || {}), answers, total: answers.slice(0, 4).reduce((a, b) => a + b, 0), score, motivation: answers[4], scaleMax: 4, version: 2 },
      pathId,
      startedAt,
      lastView: 'dashboard',
    };
    // Persist the completed baseline before setting the durable onboarding flag.
    // This prevents a partial write from exposing navigation on an unfinished first run.
    try {
      saveJourneyState(nextJourney);
    } catch {
      return showValidation(['ذخیره اطلاعات کامل نشد.', 'لطفاً دوباره تلاش کن.'], 'ثبت ارزیابی انجام نشد');
    }
    setJourney(nextJourney);
    saveOnboardingComplete();
    setHasCompletedOnboarding(true);
    setCurrentDay(1);
    navigate('dashboard');
  }

  async function openDay(value) {
    // The baseline assessment must never open until the current path setup
    // has been completed and persisted, including when resuming from the dashboard.
    if (!isPathSetupComplete(journey)) {
      navigate(userProfile ? 'pathSetup' : 'profile');
      return showValidation(['موضوع مسیر معتبر نیست.'], 'ادامه مسیر ممکن نیست');
    }
    if (!journey.assessment) return navigate('assessment');
    const day = Number(value), required = nextRequiredDay(journey);
    const allowed = !journey.completed.includes(day) && day === required;
    if (!allowed) return showValidation([journey.completed.includes(day) ? 'این روز قبلاً ثبت نهایی شده و امکان ویرایش آن وجود ندارد.' : `روز ${fa(required)} هنوز باید تکمیل شود.`], 'این روز در دسترس نیست');
    if (!hasResourceAccess({ type: 'topic-day', topicKey: journey.profileData?.problem, day })) {
      requestUpgrade('تمرین‌های این روز');
      return;
    }
    let trustedNow = APP_CONFIG.TIME_LOCK_ENABLED ? await getTrustedNowMs() : Date.now();
    let effectiveJourney = journey;
    const pendingFirstDay = trustedNow == null && canOpenPendingFirstDay(journey, day);
    if (trustedNow != null && journey.timeLockPendingVerification) {
      effectiveJourney = reconcilePendingTimeLock(journey, trustedNow) || journey;
      try {
        saveJourneyState(effectiveJourney);
        recordTrustedStart(effectiveJourney.pathId, trustedNow);
        setJourney(effectiveJourney);
      } catch {
        return showValidation(['زمان معتبر مسیر ذخیره نشد.', 'لطفاً دوباره تلاش کن.'], 'بررسی زمان مسیر ناموفق بود');
      }
    }
    if (trustedNow == null && !pendingFirstDay) {
      return showValidation(
        ['فعلاً امکان بررسی این مرحله وجود ندارد.', 'برای ادامه روزهای بعد باید اتصال و زمان معتبر سرور در دسترس باشد.'],
        'امکان ادامه مسیر نیست'
      );
    }
    const selectedDayRecord = selectCanonicalDailyRecord(category, day);
    if (!selectedDayRecord || selectedDayRecord.locked) {
      return showValidation(['محتوای کامل این روز از سرویس امن دریافت نشده است. اتصال را بررسی کن و دوباره تلاش کن.'], 'محتوای روز هنوز در دسترس نیست');
    }
    if (!pendingFirstDay && !isDayUnlockedAt(effectiveJourney, day, trustedNow)) {
      return showValidation(
        ['هر روز فقط یک مرحله از مسیر باز می‌شود.', 'فردا دوباره برگرد و مسیرت را ادامه بده.'],
        'این روز هنوز فعال نشده است'
      );
    }
    setCurrentDay(day);
    navigate('day');
  }

  function normalizeSearchText(value) {
    return String(value || '').toLowerCase().replace(/[\u0640\u200c]/g, ' ').replace(/[ي]/g, 'ی').replace(/[ك]/g, 'ک').replace(/[^\u0600-\u06ff\d\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  async function findRelevantBook(dayData, answer, feedback, score) {
    // Never recommend the same source page or a page containing a paragraph
    // already recommended in this user's current or archived paths.
    const usedKeys = new Set();
    const usedParagraphs = new Set();
    const availableBooks = books.length ? books : await refreshLibrary();
    const eligibleBooks = availableBooks.filter((book) => hasResourceAccess({
      type: 'book', bookId: Number(book.legacyId),
    }));
    if (!eligibleBooks.length) return null;
    const versions = await Promise.all(eligibleBooks.map(async (book) => {
      try {
        const { version } = hasFullCatalogAccess()
          ? await loadBookContent(book)
          : await ensureSeedBookContent(book);
        return getAccessibleBookVersion(version, book.legacyId);
      } catch { return null; }
    }));
    const normalizeParagraph = (value) => normalizeSearchText(value).replace(/\s+/g, ' ').trim();
    const pageText = (page) => normalizeParagraph(`${page?.title || ''} ${(page?.blocks || []).map((b) => `${b.text || ''} ${(b.rows || []).flat().join(' ')}`).join(' ')} ${page?.text || ''}`);
    const addUsedRecommendation = async (recommendation) => {
      if (!recommendation) return;
      const bookId = Number(recommendation.bookId), pageNo = Number(recommendation.page);
      if (!Number.isInteger(bookId) || bookId < 1 || bookId > 5 || !Number.isInteger(pageNo) || pageNo < 1) return;
      usedKeys.add(`${bookId}:${pageNo}`);
      const bookIndex = eligibleBooks.findIndex((item) => Number(item.legacyId) === bookId);
      if (bookIndex < 0) return;
      const version = versions[bookIndex];
      const page = version?.content?.pages?.find((row) => Number(row.sourcePage || row.page) === pageNo);
      if (!page) return;
      const rawParts = [page.title, page.text, ...(page.blocks || []).map((block) => block.text || ''), ...(page.blocks || []).flatMap((block) => block.rows || []).flat()];
      for (const part of rawParts) {
        const paragraph = normalizeParagraph(part);
        if (paragraph.length >= 35) usedParagraphs.add(paragraph);
      }
    };
    const paths = [journey, ...(journey.archive || [])];
    for (const path of paths) {
      const daily = path?.daily || {};
      for (const record of Object.values(daily)) {
        if (record?.bookRec) await addUsedRecommendation(record.bookRec);
      }
      // Older versions showed authored recommendations when no dynamic result
      // existed. Include those completed days, even in legacy states with no
      // daily record, so an old suggestion cannot reappear.
      const problemKey = path?.profileData?.problem;
      const completedWithoutDynamicRecommendation = (path?.completed || []).filter((dayNumber) => !daily[dayNumber]?.bookRec);
      let authoredCategory = content?.categories?.[problemKey];
      if (completedWithoutDynamicRecommendation.length && !authoredCategory && problemKey) {
        try { authoredCategory = await loadTopicForScreen(problemKey); } catch { /* Keep the existing recommendation history even if a legacy topic shard is unavailable. */ }
      }
      for (const dayNumber of completedWithoutDynamicRecommendation) {
        const authoredDay = authoredCategory?.days?.find((row) => Number(row.day) === Number(dayNumber));
        const authored = authoredDay?.legacyBookRec || authoredDay?.bookRec;
        if (authored) await addUsedRecommendation(authored);
      }
    }

    const stop = new Set('برای از به با که را این آن در و یا اگر اما چون تا روی یک هم من تو ما شما او آنها است بود شد می شود خیلی بیشتر کمتر امروز دیروز خود خودم'.split(' '));
    const feedbackContext = feedback === 'better' ? 'پیشرفت عامل کمک کننده حفظ مهارت' : feedback === 'worse' ? 'فشار کاهش شدت امنیت کمک تخصصی تنظیم هیجان' : feedback === 'hard' ? 'گام کوچک تمرین تدریجی تحمل دشواری' : 'مانع تداوم تغییر مشاهده';
    const scoreContext = score >= 8 ? 'شدت بالا تنظیم فشار آرام سازی ایمنی' : score <= 3 ? 'پایداری تعمیم مهارت پیشگیری' : 'خودمشاهده شناخت رفتار';
    const topicText = normalizeSearchText(`${journey.profileData?.problem || ''} ${dayData?.title || ''} ${dayData?.exercise || ''}`);
    const queryText = normalizeSearchText(`${topicText} ${answer || ''} ${journey.profileData?.goal || ''} ${feedbackContext} ${scoreContext}`);
    const tokens = [...new Set(queryText.split(' ').filter((w) => w.length >= 3 && !stop.has(w)))].slice(0, 80);
    const topicTokens = [...new Set(topicText.split(' ').filter((w) => w.length >= 3 && !stop.has(w)))];
    const candidates = [];
    // Build this once, not once per page: the old placement multiplied work by every book page.
    const priorParagraphs = [...usedParagraphs];
    for (let bookIndex = 0; bookIndex < eligibleBooks.length; bookIndex += 1) {
      const book = eligibleBooks[bookIndex];
      try {
        const version = versions[bookIndex];
        const pages = version?.content?.pages || [];
        for (const page of pages) {
          const pageNo = Number(page.sourcePage || page.page) || 1;
          const key = `${Number(book.legacyId)}:${pageNo}`;
          if (usedKeys.has(key)) continue;
          const text = pageText(page);
          if (text.length < 100) continue;
          const paragraphs = [page.title, page.text, ...(page.blocks || []).map((block) => block.text || ''), ...(page.blocks || []).flatMap((block) => block.rows || []).flat()]
            .map(normalizeParagraph).filter((part) => part.length >= 35);
          // A source page is unavailable if it repeats any substantial paragraph
          // that has already been offered, even when the book/page number differs.
          if (paragraphs.some((paragraph) => priorParagraphs.some((prior) => paragraph === prior || paragraph.includes(prior) || prior.includes(paragraph)))) continue;
          let scoreMatch = 0;
          let matchCount = 0;
          let topicMatchCount = 0;
          for (const token of tokens) {
            if (text.includes(token)) {
              scoreMatch += token.length >= 5 ? 2 : 1;
              matchCount += 1;
            }
          }
          for (const token of topicTokens) if (text.includes(token)) topicMatchCount += 1;
          // A long page alone is not evidence of relevance. Require a topic match
          // and at least two distinct matching terms before considering a passage.
          if (topicMatchCount > 0 && matchCount >= 2) {
            scoreMatch += Math.min(3, Math.floor(text.length / 1800));
            candidates.push({ bookId: Number(book.legacyId), page: pageNo, scoreMatch, title: book.title });
          }
        }
      } catch { /* A missing local book must not block daily completion. */ }
    }
    candidates.sort((a, b) => b.scoreMatch - a.scoreMatch || a.bookId - b.bookId || a.page - b.page);
    const best = candidates[0];
    if (best) return { bookId: best.bookId, page: best.page, reason: `این بخش از «${best.title}» با موضوع روز، هدف مسیر و نوشته ثبت‌شده امروز ارتباط بیشتری دارد. این پیشنهاد از بخش‌هایی انتخاب شده که قبلاً در مسیرهای ثبت‌شده به تو پیشنهاد نشده‌اند.` };
    // No fallback to authored suggestions here: repeating a suggestion is worse
    // than showing no book suggestion when every eligible source was used.
    return null;
  }

  async function completeDay({ answer, score, feedback }) {
    if (!hasResourceAccess({ type: 'topic-day', topicKey: journey.profileData?.problem, day: currentDay })) {
      requestUpgrade('ثبت و تکمیل تمرین این روز');
      return;
    }
    const alreadyCompleted = (journey.completed || []).includes(currentDay);
    if (alreadyCompleted) return showValidation(['نتیجه این روز قبلاً ثبت نهایی شده و قابل ویرایش نیست.'], 'این روز قبلاً تکمیل شده است');
    if (currentDay !== nextRequiredDay(journey)) {
      return showValidation(['روزهای مسیر باید به ترتیب تکمیل شوند.'], 'ثبت روز مجاز نیست');
    }

    let trustedNow = APP_CONFIG.TIME_LOCK_ENABLED ? await getTrustedNowMs() : Date.now();
    let effectiveJourney = journey;
    const pendingFirstDay = trustedNow == null && canOpenPendingFirstDay(journey, currentDay);
    if (trustedNow != null && journey.timeLockPendingVerification) {
      effectiveJourney = reconcilePendingTimeLock(journey, trustedNow) || journey;
      try {
        saveJourneyState(effectiveJourney);
        recordTrustedStart(effectiveJourney.pathId, trustedNow);
        setJourney(effectiveJourney);
      } catch {
        return showValidation(['زمان معتبر مسیر ذخیره نشد.', 'لطفاً دوباره تلاش کن.'], 'بررسی زمان مسیر ناموفق بود');
      }
    }
    if (trustedNow == null && !pendingFirstDay) {
      return showValidation(
        ['فعلاً امکان ثبت این مرحله وجود ندارد.', 'برای ادامه روزهای بعد باید اتصال و زمان معتبر سرور در دسترس باشد.'],
        'امکان ثبت مرحله نیست'
      );
    }
    if (!pendingFirstDay && !isDayUnlockedAt(effectiveJourney, currentDay, trustedNow)) {
      return showValidation(
        ['هر روز فقط یک مرحله از مسیر قابل انجام است.', 'فردا دوباره برگرد و مسیرت را ادامه بده.'],
        'این مرحله هنوز فعال نشده است'
      );
    }

    const chosen = activeDay;
    if (!chosen || chosen.locked) {
      return showValidation(['محتوای کامل روز جاری دریافت نشده است.'], 'ثبت تمرین ممکن نیست');
    }
    const completedDay = currentDay;
    const activePathId = journey.pathId;
    // Persist the user's result and open it immediately. Book-page matching is
    // expensive, so it runs after the result screen is painted.
    const hasFreeReadingRecommendation = hasResourceAccess({ type: 'reading-recommendation-day', topicKey: journey.profileData?.problem, day: completedDay });
    const record = { score: Number(score), feedback, feedbackText: makeFeedback(feedback, score, chosen, category?.name, completedDay), exerciseId: chosen?.id || '', bookRecPending: hasFreeReadingRecommendation, updatedAt: new Date(trustedNow ?? Date.now()).toISOString() };
    patchJourney((previous) => ({ ...previous, completed: [...new Set([...(previous.completed || []), completedDay])].sort((a, b) => a - b), answers: { ...(previous.answers || {}), [completedDay]: answer }, daily: { ...(previous.daily || {}), [completedDay]: record } }));
    setResultDay(completedDay);
    navigate('dailyResult');
    if (hasFreeReadingRecommendation) {
      setTimeout(() => {
        findRelevantBook(chosen, answer, feedback, Number(score))
          .then((bookRec) => patchJourney((previous) => {
            if (previous.pathId !== activePathId || !previous.daily?.[completedDay]) return previous;
            return { ...previous, daily: { ...previous.daily, [completedDay]: { ...previous.daily[completedDay], bookRec: bookRec || undefined, bookRecPending: false } } };
          }))
          .catch(() => patchJourney((previous) => {
            if (previous.pathId !== activePathId || !previous.daily?.[completedDay]) return previous;
            return { ...previous, daily: { ...previous.daily, [completedDay]: { ...previous.daily[completedDay], bookRecPending: false } } };
          }));
      }, 0);
    }
  }



  function openCurrentDay() {
    if (journey.completed.length === 28) return navigate(journey.final ? 'report' : 'final');
    openDay(nextRequiredDay(journey));
  }

  function openBooks(returnTo = 'dashboard') {
    setLibraryReturn(returnTo || 'dashboard');
    void loadLibraryPage();
    navigate('books');
  }

  function openSupport(returnTo = 'dashboard') {
    setSupportReturn(returnTo || 'dashboard');
    navigate('support');
  }

  async function openBook(book, sourcePage = null, target = null) {
    const legacyBookId = Number(book?.legacyId);
    const isBuiltInBook = Number.isInteger(legacyBookId) && legacyBookId >= 1 && legacyBookId <= 5;
    if (isBuiltInBook && !hasResourceAccess({ type: 'book', bookId: legacyBookId })) {
      requestUpgrade('این کتاب و کتاب‌خوان آن');
      return;
    }
    setOpeningBook(true);
    try {
      // Start the reader chunk while the selected book is being prepared.
      // The same dynamic import is cached by React.lazy, so Reader can mount
      // without waiting for a second network round trip.
      const [{ book: readyBook, version }] = await Promise.all([
        loadBookContent(book),
        loadReader(),
      ]);
      if (!version?.content) throw new Error('متن کتاب آماده نشد.');
      const accessibleVersion = getAccessibleBookVersion(version, readyBook.legacyId);
      const requestedPage = Number(target?.sourcePage || sourcePage || 1);
      if (!hasFullCatalogAccess()
        && requestedPage > 1 && !isBookPageFree(readyBook.legacyId, version, requestedPage)) {
        requestUpgrade('این بخش از کتاب در پیش‌نمایش رایگان نیست');
        return;
      }
      // Free readers receive only the first 10% of source pages from each book.
      // This also clamps restored reader progress to the free preview boundary.
      setReaderState({ book: readyBook, version: accessibleVersion, sourcePage, target });
      navigate('bookReader');
    } catch (error) {
      console.error('Book content failed to load', error);
      showValidation([error?.message || 'متن کتاب بارگذاری نشد. اتصال را بررسی کن و دوباره تلاش کن.'], 'خطا در کتابخانه');
    } finally {
      setOpeningBook(false);
    }
  }

  async function openRecommendedBook(day, recommendation) {
    if (!recommendation?.bookId) return;
    if (!hasResourceAccess({ type: 'book', bookId: Number(recommendation.bookId) })) {
      requestUpgrade('کتاب پیشنهادی و پیش‌نمایش آن');
      return;
    }
    setOpeningBook(true);
    try {
      const availableBooks = books.length ? books : await refreshLibrary();
      const book = availableBooks.find((item) => Number(item.legacyId) === Number(recommendation.bookId)) || availableBooks[Number(recommendation.bookId) - 1];
      if (!book) throw new Error('book missing');
      const [{ book: readyBook, version }, { previewPageText }] = await Promise.all([
        loadBookContent(book),
        import('./features/library/readerEngine.js'),
      ]);
      if (!version?.content) throw new Error('book missing');
      const sourcePage = Number(recommendation.page) || 1;
      if (!hasFullCatalogAccess()
        && !isBookPageFree(readyBook.legacyId, version, sourcePage)) {
        requestUpgrade('این پیشنهاد مطالعه در بخش پولی کتاب قرار دارد');
        return;
      }
      const accessibleVersion = getAccessibleBookVersion(version, readyBook.legacyId);
      const page = accessibleVersion.content.pages?.find((row) => Number(row.sourcePage || row.page) === sourcePage);
      if (!page) {
        requestUpgrade('این بخش از کتاب در پیش‌نمایش رایگان نیست');
        return;
      }
      const sourceTitle = legacySourceLabel(readyBook, accessibleVersion.content);
      setPreview({
        day,
        book: readyBook,
        sourcePage,
        reason: recommendation.reason || 'این بخش برای تعمیق موضوع امروز پیشنهاد شده است.',
        sourceTitle,
        meta: `${sourceTitle} · صفحه مرجع ${fa(sourcePage)}`,
        text: previewPageText(page),
      });
    } catch {
      showValidation(['متن کتاب بارگذاری نشد.'], 'خطا در کتابخانه');
    } finally {
      setOpeningBook(false);
    }
  }

  function finishFinal({ answers, progress, changes, awareness, actions, remaining }) {
    if (journey.completed.length !== 28 || nextRequiredDay(journey) !== 29) return showValidation(['تمام ۲۸ روز باید به ترتیب کامل شده باشد.'], 'ارزیابی نهایی هنوز فعال نیست');
    const score = burdenScoreFromAnswers(answers), total = answers.slice(0, 4).reduce((a, b) => a + b, 0);
    patchJourney((previous) => ({ ...previous, final: { score, total, answers, progress, progressScaleMax: 4, scaleMax: 4, version: 3, f1: changes.join('\n---\n'), f2: awareness.join('\n---\n'), f3: actions.join('\n---\n'), f4: remaining, completedAt: new Date().toISOString() } }));
    navigate('done');
  }

  function startNewPath(archiveOverride = null) {
    const hasCurrentPath = Boolean(journey.started && (journey.profile || journey.assessment || journey.completed.length || journey.final));
    const pathIsComplete = journey.completed?.length === 28 && Boolean(journey.final);
    // Test builds may archive incomplete paths; live builds archive completed paths only.
    const shouldArchiveCurrentPath = hasCurrentPath && (APP_CONFIG.TEST_MODE || pathIsComplete);
    const existingArchive = journey.archive || [];
    const archive = Array.isArray(archiveOverride)
      ? archiveOverride
      : shouldArchiveCurrentPath
        ? [cloneForArchive(journey), ...existingArchive]
        : existingArchive;
    if (archive.length > MAX_ARCHIVED_JOURNEYS) {
      navigate('archive');
      setArchiveResetNoticeOpen(true);
      return;
    }
    const fresh = defaultJourneyState();
    fresh.archive = archive;
    fresh.started = true;
    fresh.pathId = createPathId();
    fresh.startedAt = null;
    fresh.lastView = 'pathSetup';
    // The new path must be durable before leaving the archive or showing setup.
    try {
      saveJourneyState(fresh);
    } catch {
      showValidation(['ذخیره مسیر تازه انجام نشد.', 'آرشیو و مسیر فعلی بدون تغییر باقی ماندند.'], 'شروع مسیر تازه انجام نشد');
      return;
    }
    setJourney(fresh);
    setCurrentDay(1);
    setResultDay(null);
    setProfileEditing(false);
    navigate('pathSetup');
  }

  function startNewPathFromArchive() {
    if (journey.archiveRecoveryRequired !== undefined && journey.archiveRecoveryRequired !== null) {
      return showValidation(
        ['ساختار آرشیو قدیمی قابل‌خواندن نیست و داده خام آن برای جلوگیری از حذف حفظ شده است.', 'ابتدا از بخش پشتیبانی نسخه پشتیبان JSON بگیر و تا بررسی/بازیابی، مسیر تازه نساز.'],
        'بازیابی آرشیو لازم است'
      );
    }
    const hasCurrentPath = Boolean(journey.started && (journey.profile || journey.assessment || journey.completed.length || journey.final));
    const pathIsComplete = journey.completed?.length === 28 && Boolean(journey.final);
    // Keep the existing incomplete-path warning and its test/live archive policy.
    if (hasCurrentPath && !pathIsComplete && !allowArchiveRestartAfterNotice) {
      setIncompleteArchiveNoticeOpen(true);
      return;
    }

    const archive = journey.archive || [];
    const currentPathAlreadyArchived = Boolean(journey.pathId) && archive.some((item) => item.pathId === journey.pathId);
    const shouldArchiveCurrentPath = hasCurrentPath && (APP_CONFIG.TEST_MODE || pathIsComplete);
    const archiveWithCurrent = shouldArchiveCurrentPath && !currentPathAlreadyArchived
      ? [cloneForArchive(journey), ...archive]
      : archive;
    // Keep the configured archive capacity. Never silently discard the oldest
    // psychological record to make room for a new path.
    if (archiveWithCurrent.length > MAX_ARCHIVED_JOURNEYS) {
      setAllowArchiveRestartAfterNotice(false);
      navigate('archive');
      setArchiveResetNoticeOpen(true);
      return;
    }

    setAllowArchiveRestartAfterNotice(false);
    startNewPath(archiveWithCurrent);
  }

  function closeIncompleteArchiveNotice() {
    setIncompleteArchiveNoticeOpen(false);
    setAllowArchiveRestartAfterNotice(true);
  }

  function closeArchiveResetNotice() {
    setArchiveResetNoticeOpen(false);
  }

  function deleteSingleArchive(index) {
    const result = executeArchivedJourneyDeletion({ state: journey, index });
    if (!result.removed) {
      const message = result.reason === 'recovery_required'
        ? 'تأیید حذف ناموفق بود و بازگردانی خودکار نیز تأیید نشد. پیش از ادامه، وضعیت ذخیره محلی باید بررسی شود.'
        : 'حذف آرشیو در حافظه دستگاه تأیید نشد؛ هیچ موفقیتی ثبت نشده است.';
      showValidation([message], 'حذف آرشیو تأیید نشد');
      return false;
    }
    setJourney(result.state);
    return true;
  }

  function acceptCopyright() {
    try { localStorage.setItem(COPYRIGHT_KEY, '1'); } catch { /* storage unavailable */ }
    setCopyrightOpen(false);
  }

  function acceptReleaseNotice() {
    const allowPreview = ALLOW_PREVIEW_RELEASE_ANNOUNCEMENTS;
    const saved = acknowledgeReleaseAnnouncement(releaseNotice, globalThis.localStorage, { allowPreview });
    setReleaseNotice(null);
    if (!saved) {
      showValidation(['تأیید این نسخه در حافظه این دستگاه ذخیره نشد؛ در صورت بارگذاری دوباره ممکن است پیام دوباره نمایش داده شود.'], 'ذخیره تأیید انجام نشد');
    }
  }

  if (!content || !splashLogoRevealComplete || !splashProgressComplete || loadError) return (
    <div className="app appLoading" role="status" aria-live="polite" aria-busy="true" data-content-ready={content ? 'true' : 'false'} data-reveal-complete={splashLogoRevealComplete && splashProgressComplete ? 'true' : 'false'} data-logo-reveal-complete={splashLogoRevealComplete ? 'true' : 'false'} data-progress-complete={splashProgressComplete ? 'true' : 'false'}>
      <div className="loadingBrand">
        <img
          src={`${import.meta.env.BASE_URL}assets/splash-logo.webp`}
          alt="لوگوی برنامه مسیر"
          width="174"
          height="174"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onAnimationEnd={(event) => {
            if (event.animationName === 'loadingLogoBloom') setSplashLogoRevealComplete(true);
          }}
          onError={(event) => {
            // A missing optimized logo must never block content readiness.
            event.currentTarget.hidden = true;
            setSplashLogoRevealComplete(true);
          }}
        />
        <h1>مسیر ۲۸ روزه بازسازی ذهن</h1>
        <p>{loadError ? 'آماده‌سازی برنامه کامل نشد.' : 'در حال آماده‌سازی مسیر تو…'}</p>
        {loadError && <div className="loadingError" role="alert"><p>{loadError}</p><button className="primary" type="button" onClick={() => { setLoadError(''); setStartupAttempt((attempt) => attempt + 1); }}>بررسی اتصال و تلاش دوباره</button></div>}
        <div className="loadingProgress" role="progressbar" aria-label="پیشرفت نمایش لوگو" aria-valuemin="0" aria-valuemax="100" aria-valuenow={splashProgressComplete ? 100 : 0}>
          <span className="loadingProgressFill" onAnimationEnd={(event) => {
            if (event.animationName === 'loadingProgressFill') setSplashProgressComplete(true);
          }} />
        </div>
      </div>
    </div>
  );

  const onboardingComplete = Boolean(userProfile && hasCompletedOnboarding);
  if (screen === 'bookReader' && readerState) {
    // The immersive reader hides only the bottom navigation; the global assistant stays present.
    return <>
      <Suspense fallback={<div className="app appLoading" role="status">در حال آماده‌سازی صفحه مطالعه…</div>}><Reader book={readerState.book} initialVersion={readerState.version} initialSourcePage={readerState.sourcePage} initialPage={readerState.initialPage} target={readerState.target} accessLimited={Number(readerState.book?.legacyId) >= 1 && Number(readerState.book?.legacyId) <= 5 && (!hasFullCatalogAccess() || readerState.version?.content?.access?.tier === 'free-preview')} onAccessDenied={() => requestUpgrade('ادامه مطالعه این کتاب خارج از پیش‌نمایش رایگان است')} returnTo={libraryReturn} onClose={() => { setReaderState(null); navigate('books'); }} /></Suspense>
      {onboardingComplete && <GlobalAssistantLauncher
        screen={screen}
        visible={onboardingComplete}
        accessAllowed={hasFullCatalogAccess()}
        accessCredentials={{ installationId: accessSnapshot.installationId, activationCode: getStoredActivationCode() }}
        testFullAccess={APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true'}
        onAccessDenied={() => requestUpgrade('دستیار هوشمند این بخش')}
      />}
    </>;
  }

  // Navigation becomes available only after the first profile and baseline
  // assessment are complete, then remains independent of the active journey.
  const navVisible = onboardingComplete;
  // Keep the existing day/library behavior; expose page help during onboarding only.
  const assistantVisible = navVisible || ['home', 'howWorks', 'about', 'profile', 'pathSetup', 'assessment'].includes(screen);
  const assistantAccessAllowed = hasFullCatalogAccess()
    || (APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true')
    || (screen === 'day'
      ? hasResourceAccess({ type: 'assistant-day', topicKey: journey.profileData?.problem, day: currentDay })
      : screen === 'books'
        ? hasResourceAccess({ type: 'book', bookId: 1 })
        : false);
  const archiveEntries = journey.archive || [];
  const currentPathAlreadyArchived = Boolean(journey.pathId) && archiveEntries.some((item) => item.pathId === journey.pathId);
  const resultBookRec = journey.daily?.[resultDay || currentDay]?.bookRec || null;
  const recommendationSource = resultBookRec ? legacySourceLabel(resultBookRec.bookId) : '';

  return (
    <div className="app">
      <Header activeDay={headerDay} />
      {offlineCatalogStatus === 'ready' && <div role="status" aria-live="polite" className="offlineReadyNotice">دسترسی آفلاین فعال است.</div>}
      {offlineCatalogStatus !== 'ready' && offlineStatus === 'ready' && <div role="status" aria-live="polite" className="offlineReadyNotice">محتوای پایه نصب‌شده برای استفاده آفلاین آماده است.</div>}
      {offlineContentWarning && <div role="status" aria-live="polite" className="feedback offlineContentWarning">{offlineContentWarning}</div>}
      {screen === 'home' && <Home onStart={start} onHow={() => navigate('howWorks')} onAbout={() => navigate('about')} />}
      {screen === 'howWorks' && <HowWorks onBack={() => navigate('home')} />}
      {screen === 'about' && <AboutProgram onBack={() => navigate('home')} />}
      {screen === 'profile' && <ProfileScreen initial={userProfile || journey.profileData} editing={profileEditing} onSave={saveProfile} onCancel={() => navigate(profileReturn || 'dashboard')} onValidation={showValidation} />}
      {screen === 'pathSetup' && <PathSetupScreen initial={journey.profileData} problems={content.topics?.map((topic) => topic.key) || Object.keys(content.categories || {})} onSave={savePathSetup} onEditProfile={() => openProfileEditor('pathSetup')} onValidation={showValidation} />}
      {screen === 'assessment' && <AssessmentScreen initial={journey.assessmentData?.answers} onSave={saveAssessment} onValidation={showValidation} />}
      {screen === 'dashboard' && <Dashboard journey={journey} userProfile={userProfile} onCurrent={openCurrentDay} />}
      {screen === 'day' && (activeDay ? <>
        <DayScreen day={currentDay} problem={journey.profileData?.problem || ''} data={activeDay} record={journey.daily?.[currentDay]} savedAnswer={journey.answers?.[currentDay] || ''} previousRecord={journey.daily?.[currentDay - 1]} previousAnswer={journey.answers?.[currentDay - 1] || ''} history={journey.daily || {}} onDashboard={() => navigate('dashboard')} onPrevious={() => currentDay <= 1 ? navigate('dashboard') : openDay(currentDay - 1)} onComplete={completeDay} onNext={() => openDay(currentDay + 1)} completed={journey.completed.includes(currentDay)} onValidation={showValidation} />
      </> : topicLoadState.key === problemKey && topicLoadState.status === 'loading' ? <section className="card dayCard" role="status"><p>در حال دریافت محتوای موضوع انتخاب‌شده…</p></section> : <section className="card dayCard" role="alert"><h2>محتوای دقیق این روز در دسترس نیست</h2><p>{topicLoadState.error || 'موضوع یا شماره روز با داده اصلی تطبیق قطعی ندارد؛ برای جلوگیری از نمایش تمرین اشتباه، راهنمایی این روز متوقف شده است.'}</p><button className="secondary" onClick={() => navigate('dashboard')}>{buttonLabel('بازگشت')}</button>{topicLoadState.status === 'error' && <button className="secondary" onClick={() => { setTopicLoadState({ key: problemKey, status: 'loading', error: '' }); loadTopicForScreen(problemKey).then(() => setTopicLoadState({ key: problemKey, status: 'loaded', error: '' })).catch((error) => setTopicLoadState({ key: problemKey, status: 'error', error: error?.message || 'بارگذاری محتوا انجام نشد.' })); }}>تلاش دوباره</button>}</section>)}
      {screen === 'dailyResult' && <DailyResult day={resultDay || journey.completed.length || currentDay} journey={journey} data={resultData} problem={category?.name} sourceLabel={recommendationSource} onDashboard={() => navigate('dashboard')} onNext={openDay} onFinal={() => navigate('final')} onBook={(rec) => openRecommendedBook(resultDay || currentDay, rec)} />}
      {screen === 'books' && <Suspense fallback={<section className="card libraryShell"><p className="muted">در حال آماده‌سازی کتابخانه…</p></section>}><LibraryPage books={books} loading={libraryLoading} error={libraryError} isBookAccessible={(book) => {
          const legacyId = Number(book?.legacyId);
          return !Number.isInteger(legacyId) || legacyId < 1 || legacyId > 5
            || hasResourceAccess({ type: 'book', bookId: legacyId });
        }} onUpgrade={() => requestUpgrade('کتابخانه کامل')} onOpenBook={(book) => openBook(book)} onBack={() => navigate(libraryReturn)} /></Suspense>}
      {screen === 'support' && <Support content={content} onBack={() => navigate(supportReturn)} />}
      {screen === 'final' && <FinalAssessment initial={journey.final} onSave={finishFinal} onValidation={showValidation} />}
      {screen === 'done' && <Done journey={journey} onReport={() => navigate('report')} onBooks={() => openBooks('done')} onSupport={() => openSupport('done')} onArchive={() => navigate('archive')} onNew={startNewPathFromArchive} />}
      {screen === 'report' && (category ? <Report journey={journey} userProfile={userProfile} content={content} onBooks={() => openBooks('report')} onSupport={() => openSupport('report')} onDashboard={() => navigate('dashboard')} onArchive={() => navigate('archive')} onNew={startNewPathFromArchive} /> : <section className="card" role="status"><h2>در حال آماده‌سازی گزارش</h2><p>{topicLoadState.error || 'عنوان روزهای مسیر در حال دریافت است…'}</p></section>)}
      {screen === 'archive' && <Archive journey={journey} content={content} onLoadTopic={loadTopicForScreen} onDeleteArchive={deleteSingleArchive} onBack={() => navigate('dashboard')} onNew={startNewPathFromArchive} />}
      {screen === 'upgrade' && <Suspense fallback={<section className="card"><p>در حال آماده‌سازی صفحه ارتقا…</p></section>}><UpgradeScreen notice={upgradeMessage} onOfflineReady={() => navigate(upgradeReturnScreen || (onboardingComplete ? 'dashboard' : 'home'))} onBack={() => navigate(upgradeReturnScreen || (onboardingComplete ? 'dashboard' : 'home'))} /></Suspense>}
      <div className="appBottomDock" aria-label="پایین صفحه برنامه">
        {navVisible && <BottomNav screen={screen} onHome={() => navigate('dashboard')} onProfile={() => openProfileEditor(screen)} onBooks={() => openBooks(screen)} onSupport={() => openSupport(screen)} onArchive={() => navigate('archive')} />}
        <VersionFooter />
      </div>
      {assistantVisible && <GlobalAssistantLauncher
        screen={screen}
        visible={assistantVisible}
        accessAllowed={assistantAccessAllowed}
        accessCredentials={{ installationId: accessSnapshot.installationId, activationCode: getStoredActivationCode() }}
        testFullAccess={APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true'}
        onAccessDenied={() => requestUpgrade('دستیار هوشمند این بخش')}
        dailyContext={screen === 'day' && activeDay ? {
          day: currentDay,
          fullAccess: hasFullCatalogAccess(),
          problem: journey.profileData?.problem || '',
          // Attach the canonical topic identity from the selected profile key.
          // Some legacy daily records predate topic_id; safety classification must
          // not silently fall back to routine when their topic key is known.
          data: { ...activeDay, topic_id: getCanonicalTopicIdForCategory(journey.profileData?.problem || '') || activeDay.topic_id },
          relationshipSafetyConfirmed,
          relationshipSafetyResponse,
          guidanceData: splitDayContent(activeDay, journey.profileData?.problem || '', journey.daily?.[currentDay - 1], journey.daily || {}),
        } : null}
        libraryContext={screen === 'books' ? { titles: books.map((book) => book.title).filter(Boolean), freeBookIds: hasFullCatalogAccess() || (APP_CONFIG.TEST_MODE && import.meta.env.VITE_ACCESS_TEST_FULL_ENTITLEMENT === 'true') ? [1, 2, 3, 4, 5] : freeAccessPolicy.free.bookIds, freeBookPercent: freeAccessPolicy.freePercent, freeBookPageLimits: freeAccessPolicy.free.bookPageLimits, fullAccess: hasFullCatalogAccess(), loadBooks: refreshLibrary, loadBookContent: async (book) => {
          const { book: readyBook, version } = await loadBookContent(book);
          return version?.content ? { title: readyBook.title, legacyId: readyBook.legacyId, content: version.content } : null;
        } } : null}
        onRelationshipSafetyResponse={(response) => setRelationshipSafetyState({ dayKey: relationshipSafetyDayKey, response })}
      />}
      {openingBook && <div className="validationModal" role="status" aria-live="polite"><div className="validationCard"><h2>در حال آماده‌سازی کتاب</h2><p className="muted">متن این کتاب در حال دریافت و آماده‌سازی است…</p></div></div>}
      {preview && <BookPreviewModal preview={preview} onClose={() => setPreview(null)} onOpen={() => { const item = preview; setPreview(null); openBook(item.book, item.sourcePage, { day: item.day, sourcePage: item.sourcePage, reason: item.reason, sourceTitle: item.sourceTitle }); }} />}
      {copyrightOpen && <CopyrightModal onAccept={acceptCopyright} />}
      {canRenderReleaseAnnouncement({ metadata: releaseNotice, copyrightOpen, validation, screen }) && <ReleaseNotesModal metadata={releaseNotice} onAcknowledge={acceptReleaseNotice} />}
      {validation && <ValidationModal data={validation} onClose={() => setValidation(null)} />}
      {incompleteArchiveNoticeOpen && <div className="validationModal" role="dialog" aria-modal="true" aria-labelledby="incompleteArchiveNoticeTitle"><section className="validationCard"><span className="badge">یادآوری مهم</span><h2 id="incompleteArchiveNoticeTitle">مسیر ناتمام</h2><p className="muted">{APP_CONFIG.TEST_MODE ? 'مسیر قبلی هنوز کامل نشده است؛ در نسخه آزمایشی ممکن است برای بررسی در آرشیو ذخیره شود. اگر می‌خواهی مسیر تازه‌ای آغاز کنی، پس از بستن این پیام دوباره دکمه شروع مسیر تازه را بزن.' : 'مسیر قبلی هنوز کامل نشده است؛ بنابراین در آرشیو ذخیره نمی‌شود. اگر می‌خواهی مسیر تازه‌ای آغاز کنی، پس از بستن این پیام دوباره دکمه شروع مسیر تازه را بزن.'}</p><button className="primary" onClick={closeIncompleteArchiveNotice}><AppIcon name="check" size={17} /> متوجه شدم</button></section></div>}
      {archiveResetNoticeOpen && <div className="validationModal" role="dialog" aria-modal="true" aria-labelledby="archiveResetNoticeTitle"><section className="validationCard"><span className="badge">تکمیل اطلاعات</span><h2 id="archiveResetNoticeTitle">ظرفیت آرشیو تکمیل شده است</h2><p className="muted">آرشیو به سقف {MAX_ARCHIVED_JOURNEYS} مسیر رسیده است. برای جلوگیری از حذف خودکار پاسخ‌ها و گزارش‌های حساس، مسیر تازه شروع نشد. اگر به مسیر جدید نیاز داری، ابتدا یک آرشیو مشخص را با انتخاب خودت حذف کن. مسیر فعال و سایر آرشیوها حفظ شده‌اند.</p><button className="primary" onClick={closeArchiveResetNotice}><AppIcon name="check" size={17} /> متوجه شدم</button></section></div>}
    </div>
  );
}

function makeFeedback(feedback, score, dayData, problem, day) {
  const topic = String(problem || 'موضوع امروز').trim();
  const title = String(dayData?.title || 'تمرین امروز').split('·')[0].trim();
  const stage = Number(day) <= 7
    ? 'فعلاً هدف اصلی شناخت دقیق الگوست، نه تغییر فوری آن.'
    : Number(day) <= 14
      ? 'یک تغییر کوچک و قابل مشاهده را امتحان کن.'
      : Number(day) <= 21
        ? 'بررسی کن این مهارت در موقعیت دیگری هم به کارت می‌آید یا نه.'
        : 'روی حفظ مهارت و برنامه‌ریزی برای روزهای دشوار تمرکز کن.';
  const messages = {
    better: 'نشانه‌ای از بهبود ثبت کردی. بررسی کن چه رفتار یا شرایطی احتمالاً به آن کمک کرد؛ نتیجه را به یک علت قطعی نسبت نده.',
    same: 'فعلاً تغییر محسوسی ثبت نشده است. یک مانع مشخص را جدا کن و ببین چه چیزی هنوز مثل قبل پیش می‌رود.',
    worse: 'دشواری بیشتر را جدی بگیر و فشار تمرین را بالا نبر. به گام کوچک‌تر و امن‌تر برگرد؛ اگر بدترشدن ادامه دارد یا نگران‌کننده است، کمک حرفه‌ای بگیر.',
    hard: 'شاید اندازه یا زمان تمرین مناسب نبوده است. فعلاً به مشاهده و نوشتن کوتاه بسنده کن و خودت را مجبور به موقعیت دشوار نکن.',
  };
  return `در مسیر «${topic}»، تمرین «${title}» را با امتیاز ${fa(score)} از ۱۰ ثبت کردی. ${messages[feedback] || 'نتیجه امروز را بدون قضاوت ثبت کن.'} ${stage}`;
}
