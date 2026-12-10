import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AppIcon from '../../shared/components/AppIcon.jsx';
import { fa } from '../../shared/utils.js';
import { libraryRepository } from './libraryRepository.js';
import {
  READER_LINES_PER_PAGE,
  buildLegacyReaderLayout,
  currentChapter,
  endsSentence,
  pageForSource,
  pageForAnchor,
} from './readerEngine.js';

const READER_SETTINGS_KEY = 'maseer28_reader_settings_v64';
const READER_PROGRESS_KEY = 'maseer28_reader_progress_v66';
const READER_SOUND_KEY = 'maseer28_reader_sound_v2';
const PAGE_FLIP_SOUND_PATH = 'assets/sounds/page-flip-professional.mp3';
// The current physical-page sound has ~304ms of leading silence and ends at ~1.645s.
// Start at the first audible paper movement so the visual turn and sound begin together.
const PAGE_FLIP_AUDIO_START = 0.304;
const PAGE_FLIP_AUDIO_END = 1.645;

// Keep only the two most recently used layouts in memory. Reopening a recently
// read book avoids repeating the full pagination pass, while the strict cap
// prevents unbounded memory growth on mobile browsers.
const READER_LAYOUT_CACHE = new Map();
const READER_LAYOUT_CACHE_LIMIT = 3;

function readerLayoutCacheKey(version, book, metrics) {
  const coverKey = book.coverDataUrl
    ? `custom:${book.updatedAt || ''}`
    : (book.coverUrl || '');
  return [
    version?.id || version?.createdAt || 'legacy',
    book?.id || book?.legacyId || '',
    book?.legacyId || '',
    coverKey,
    Math.round(metrics.width * 10) / 10,
    metrics.linePx,
    metrics.fontPx,
    metrics.family,
  ].join('|');
}

const LEGACY_META = {
  1: { title: 'از حقیقت تا واقعیت', subtitle: 'جلد اول' },
  2: { title: 'از حقیقت تا واقعیت', subtitle: 'جلد دوم · دگردیسی' },
  3: { title: 'از حقیقت تا واقعیت', subtitle: 'جلد سوم · موانع پنهان تحقق' },
  4: { title: 'کتابچه تکمیلی جلد سوم', subtitle: 'دفتر کار ۲۸ روزه · نقشه تغییر' },
  5: { title: 'هنر شناخت و دگرگونی احساسات', subtitle: 'از واکنش‌های ناخودآگاه تا آرامش درونی' },
};

function loadSettings() {
  try {
    const x = JSON.parse(localStorage.getItem(READER_SETTINGS_KEY) || '{}');
    return {
      fontStep: Math.max(-2, Math.min(4, Number(x.fontStep) || 0)),
      theme: ['light', 'sepia', 'night'].includes(x.theme) ? x.theme : 'light',
    };
  } catch {
    return { fontStep: 0, theme: 'light' };
  }
}

function progressMap() {
  try { return JSON.parse(localStorage.getItem(READER_PROGRESS_KEY) || '{}') || {}; }
  catch { return {}; }
}

function bookKey(book) { return book.legacyId || book.id; }

function soundMap() {
  try { return JSON.parse(localStorage.getItem(READER_SOUND_KEY) || '{}') || {}; }
  catch { return {}; }
}

function loadBookSoundEnabled(book) {
  return soundMap()[bookKey(book)] !== false;
}

function saveBookSoundEnabled(book, enabled) {
  try {
    const map = soundMap();
    map[bookKey(book)] = Boolean(enabled);
    localStorage.setItem(READER_SOUND_KEY, JSON.stringify(map));
  } catch { /* noop */ }
}

function pageFlipSoundUrl() {
  try {
    // Relative to the current GitHub Pages deployment, so it also works
    // when the repository name is Maseer28-V1 instead of Maseer28.
    return new URL(PAGE_FLIP_SOUND_PATH, document.baseURI).href;
  } catch {
    return PAGE_FLIP_SOUND_PATH;
  }
}

function saveProgress(book, page, total, source, anchor = null) {
  try {
    const map = progressMap();
    const numericSource = Number(source);
    map[bookKey(book)] = {
      page: Math.max(0, Number(page) || 0),
      total: Math.max(1, Number(total) || 1),
      source: Number.isFinite(numericSource) ? numericSource : 1,
      anchor: anchor && typeof anchor === 'object' ? anchor : null,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(READER_PROGRESS_KEY, JSON.stringify(map));
  } catch { /* storage can be unavailable in embedded browsers */ }
}


function sourceLabel(book, content) {
  const id = Number(book.legacyId) || 0;
  const legacy = LEGACY_META[id];
  const title = legacy?.title || book.title || content?.title || 'از حقیقت تا واقعیت';
  const subtitle = legacy?.subtitle || book.subtitle || content?.subtitle || '';
  if (id >= 1 && id <= 3) return `منبع: ${title} — ${subtitle || `جلد ${fa(id)}`}`;
  if (id === 4 || id === 5) return `منبع: ${title}${subtitle ? ` — ${subtitle}` : ''}`;
  return `منبع: ${title}`;
}

function calcMetrics(root, article, fontStep, targetVisible) {
  if (!root || !article) return null;
  const selectors = ['.readerTopbar', '.readerProgressTrack', '.readerTools', '.readerBottombar'];
  let fixed = 0;
  selectors.forEach((selector) => {
    const el = root.querySelector(selector);
    if (el) fixed += el.getBoundingClientRect().height;
  });
  const target = root.querySelector('#bookTarget');
  if (targetVisible && target) fixed += target.getBoundingClientRect().height + 5;
  const rootStyle = getComputedStyle(root);
  const verticalPadding = (parseFloat(rootStyle.paddingTop) || 0) + (parseFloat(rootStyle.paddingBottom) || 0);
  const availableHeight = Math.max(0, root.clientHeight - verticalPadding - fixed);
  const linePx = Math.max(18, Math.min(52, Math.floor(availableHeight / READER_LINES_PER_PAGE)));
  const base = Math.max(15, Math.min(22, Math.round(linePx * 0.47)));
  const fontPx = Math.max(13, base + fontStep);
  root.style.setProperty('--reader-line-px', `${linePx}px`);
  root.style.setProperty('--reader-font-size', `${fontPx}px`);
  article.style.height = `${linePx * READER_LINES_PER_PAGE}px`;
  const family = getComputedStyle(root).fontFamily || 'Tahoma, Arial, sans-serif';
  return { width: Math.max(1, article.clientWidth), linePx, fontPx, family };
}

function lineClass(line) {
  const classes = ['readerFixedLine', line?.kind || 'blank'];
  if (line?.paraStart) classes.push('paraStart');
  if (line?.justifyLine && !line?.paraEnd) classes.push('justifyLine');
  if (line?.paraEnd) classes.push('lineEnd');
  else if (line?.sentenceEnd || endsSentence(line?.text)) classes.push('sentenceEnd');
  else if (line?.lineContinue) classes.push('lineContinue');
  return classes.join(' ');
}

export default function Reader({ book, onClose, initialVersion = null, initialSourcePage = null, target = null, initialPage = null, accessLimited = false, onAccessDenied = null }) {
  const [version, setVersion] = useState(initialVersion);
  const [layout, setLayout] = useState(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [targetReasonExpanded, setTargetReasonExpanded] = useState(false);
  const [settings, setSettings] = useState(loadSettings);
  const [soundEnabled, setSoundEnabled] = useState(() => loadBookSoundEnabled(book));
  const [error, setError] = useState('');
  const rootRef = useRef(null);
  const articleRef = useRef(null);
  const touchRef = useRef(null);
  const suppressClickUntil = useRef(0);
  const activePointer = useRef(null);
  const preserveAnchorRef = useRef(null);
  const firstLayoutRef = useRef(true);
  const pageFlipAudioRef = useRef(null);
  const flipSheetRef = useRef(null);
  const flipCleanupRef = useRef(null);
  const flipCleanupTimerRef = useRef(null);

  // Release transient animation/audio resources when Reader leaves the tree.
  // Without this, closing during a page turn can leave work alive until its
  // fallback timeout and retain the decoded audio element across reader sessions.
  useEffect(() => () => {
    if (flipCleanupRef.current) flipCleanupRef.current();
    if (flipCleanupTimerRef.current !== null) {
      window.clearTimeout(flipCleanupTimerRef.current);
      flipCleanupTimerRef.current = null;
    }
    const audio = pageFlipAudioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
        audio.removeAttribute('src');
        audio.load();
      } catch { /* Media cleanup is best-effort on older WebViews. */ }
      pageFlipAudioRef.current = null;
    }
    if (flipSheetRef.current) {
      flipSheetRef.current.remove();
      flipSheetRef.current = null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    // A fresh Reader mount already starts with layout=null. Do not clear layout
    // from this passive effect: the layout effect may have built it first.
    setVersion(initialVersion || null); setError(''); firstLayoutRef.current = true;
    setSoundEnabled(loadBookSoundEnabled(book));
    if (flipCleanupRef.current) flipCleanupRef.current();
    if (initialVersion?.content) {
      return () => { alive = false; };
    }
    libraryRepository.getVersion(book.activeVersionId).then((row) => {
      if (!row) throw new Error('نسخه فعال کتاب پیدا نشد.');
      if (alive) setVersion(row);
    }).catch((e) => { if (alive) setError(e?.message || 'متن کتاب بارگذاری نشد.'); });
    return () => { alive = false; };
  }, [book, initialVersion]);

  const rebuild = useCallback((preserveAnchor = null) => {
    if (!version?.content || !rootRef.current || !articleRef.current) return;
    const metrics = calcMetrics(rootRef.current, articleRef.current, settings.fontStep, Boolean(target));
    if (!metrics) return;
    const cacheKey = readerLayoutCacheKey(version, book, metrics);
    let nextLayout = READER_LAYOUT_CACHE.get(cacheKey);
    if (nextLayout) {
      // Refresh insertion order for a small least-recently-used cache.
      READER_LAYOUT_CACHE.delete(cacheKey);
      READER_LAYOUT_CACHE.set(cacheKey, nextLayout);
    } else {
      // Canvas text metrics can be a little narrower than Android WebView's
      // final Persian glyph shaping. Reserve an additional 4% (at least 16px)
      // so no line is packed right up against the rendered page's side gutters.
      const viewportWidth = /bale/i.test(navigator.userAgent || '')
        ? metrics.width * 0.94
        : metrics.width;
      const paginationWidth = Math.max(1, viewportWidth - Math.max(16, viewportWidth * 0.04));
      nextLayout = buildLegacyReaderLayout({
        book: version.content,
        bookId: book.legacyId || book.id,
        cover: book.coverDataUrl || book.coverUrl || '',
        width: paginationWidth,
        fontPx: metrics.fontPx,
        fontFamily: metrics.family,
      });
      READER_LAYOUT_CACHE.set(cacheKey, nextLayout);
      while (READER_LAYOUT_CACHE.size > READER_LAYOUT_CACHE_LIMIT) {
        READER_LAYOUT_CACHE.delete(READER_LAYOUT_CACHE.keys().next().value);
      }
    }
    setLayout(nextLayout);

    let nextPage = 0;
    if (firstLayoutRef.current) {
      const explicit = Number(initialSourcePage);
      if (target?.sourcePage) nextPage = pageForSource(nextLayout, target.sourcePage);
      else if (Number.isFinite(explicit) && explicit > 1) nextPage = pageForSource(nextLayout, explicit);
      else if (initialPage != null && Number.isFinite(Number(initialPage))) nextPage = Math.max(0, Math.min(nextLayout.pageCount - 1, Number(initialPage)));
      else {
        const stored = progressMap()[bookKey(book)];
        if (stored) {
          // Prefer the saved reading anchor so a font/layout change can still
          // reopen at the same passage. Fall back to the exact reader page
          // for the common case where the layout has not changed.
          const anchoredPage = stored.anchor
            ? pageForAnchor(nextLayout, stored.anchor)
            : null;
          const hasExactPage = Number.isFinite(Number(stored.page))
            && Number(stored.page) >= 0
            && Number(stored.page) < nextLayout.pageCount;
          if (stored.anchor && anchoredPage != null) nextPage = anchoredPage;
          else if (hasExactPage) nextPage = Number(stored.page);
          else if (stored.source != null) nextPage = pageForSource(nextLayout, stored.source);
        }
      }
      firstLayoutRef.current = false;
    } else if (preserveAnchor) {
  nextPage = pageForAnchor(nextLayout, preserveAnchor);
} else {
  nextPage = 0;
}
    setPageIndex(Math.max(0, Math.min(nextLayout.pageCount - 1, nextPage)));
  }, [version, settings.fontStep, target, initialSourcePage, initialPage, book]);

  useLayoutEffect(() => {
    if (!version) return undefined;

    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const buildAfterFonts = () => {
        if (cancelled) return;
        const anchor = preserveAnchorRef.current;
        preserveAnchorRef.current = null;
        rebuild(anchor);
      };

      // Android WebView can mount the reader before the Persian webfont is
      // ready. Measuring with the fallback font creates lines that are wider
      // than the final glyphs and clips the RTL text at the page's right edge.
      const fontsReady = document.fonts?.ready;
      if (fontsReady && typeof fontsReady.then === 'function') {
        fontsReady.then(buildAfterFonts, buildAfterFonts);
      } else {
        buildAfterFonts();
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [version, settings.fontStep, rebuild]);
  useEffect(() => {
    const onResize = () => {
      clearTimeout(onResize.timer);
      onResize.timer = setTimeout(() => {
        const current = layout?.pages?.[pageIndex];
        preserveAnchorRef.current = getReaderAnchor(current);
rebuild(preserveAnchorRef.current);
      }, 160);
    };
    window.addEventListener('resize', onResize);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', onResize);
    const resizeObserver = typeof ResizeObserver === 'function' && rootRef.current ? new ResizeObserver(onResize) : null;
    if (rootRef.current) resizeObserver?.observe(rootRef.current);
    return () => {
      window.removeEventListener('resize', onResize);
      viewport?.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();
      clearTimeout(onResize.timer);
    };
  }, [layout, pageIndex, rebuild]);

  useEffect(() => {
    try { localStorage.setItem(READER_SETTINGS_KEY, JSON.stringify(settings)); } catch { /* noop */ }
  }, [settings]);

  const current = layout?.pages?.[pageIndex] || null;
  const chapter = useMemo(() => currentChapter(layout, pageIndex), [layout, pageIndex]);

  useEffect(() => {
    if (!layout || !current) return;
    const source = ['cover', 'frontispiece'].includes(current.type) ? 0 : Number(current.sourcePage) || 1;
    saveProgress(book, pageIndex, layout.pageCount, source, getReaderAnchor(current));
  }, [book, layout, current, pageIndex]);

  const playPageFlipSound = useCallback(() => {
    if (!soundEnabled) return 0;
    try {
      if (!pageFlipAudioRef.current) {
        pageFlipAudioRef.current = new Audio(pageFlipSoundUrl());
        pageFlipAudioRef.current.preload = 'auto';
        pageFlipAudioRef.current.volume = 0.58;
      }
      const audio = pageFlipAudioRef.current;
      audio.pause();
      audio.currentTime = PAGE_FLIP_AUDIO_START;
      const promise = audio.play();
      if (promise?.catch) promise.catch(() => {});
      return (PAGE_FLIP_AUDIO_END - PAGE_FLIP_AUDIO_START) * 1000;
    } catch {
      return 0;
    }
  }, [soundEnabled]);

  const togglePageSound = useCallback(() => {
    setSoundEnabled((enabled) => {
      const nextEnabled = !enabled;
      if (!nextEnabled && pageFlipAudioRef.current) {
        try { pageFlipAudioRef.current.pause(); pageFlipAudioRef.current.currentTime = 0; } catch {}
      }
      saveBookSoundEnabled(book, nextEnabled);
      return nextEnabled;
    });
  }, [book]);

  const turnPage = useCallback((direction, targetPage) => {
    if (!layout) return;
    if (accessLimited && direction === 'next' && pageIndex >= layout.pageCount - 1) {
      onAccessDenied?.();
      return;
    }
    const destination = targetPage == null
      ? (direction === 'next' ? pageIndex + 1 : pageIndex - 1)
      : Math.max(0, Math.min(layout.pageCount - 1, Number(targetPage)));
    if (destination === pageIndex || destination < 0 || destination >= layout.pageCount) return;
    if (flipCleanupRef.current) flipCleanupRef.current();

    // Start the sound first and use its audible duration for the exact same turn.
    const soundDuration = playPageFlipSound();
    const duration = soundDuration || 760;
    const article = articleRef.current;
    const root = rootRef.current;

    if (article && root) {
      const rootRect = root.getBoundingClientRect();
      const pageRect = article.getBoundingClientRect();
      const sheet = article.cloneNode(true);
      sheet.removeAttribute('id');
      sheet.className = `${article.className} readerFlipSheet`;
      sheet.setAttribute('aria-hidden', 'true');
      sheet.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      Object.assign(sheet.style, {
        top: `${pageRect.top - rootRect.top}px`,
        left: `${pageRect.left - rootRect.left}px`,
        width: `${pageRect.width}px`,
        height: `${pageRect.height}px`,
        margin: '0',
        padding: getComputedStyle(article).padding,
        zIndex: '9999',
        position: 'absolute',
        pointerEvents: 'none',
        // Persian reader: the next sheet is turned from LEFT to RIGHT.
        transformOrigin: direction === 'next' ? '100% 50%' : '0% 50%',
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden'
      });
      root.appendChild(sheet);
      flipSheetRef.current = sheet;

      const sign = direction === 'next' ? 1 : -1;
      const animation = sheet.animate([
        { transform: 'perspective(1600px) rotateY(0deg)', opacity: 1, filter: 'brightness(1)', boxShadow: '0 4px 14px rgba(0,0,0,.08)' },
        { transform: `perspective(1600px) rotateY(${sign * 92}deg) translateZ(18px)`, opacity: .97, filter: 'brightness(.94)', boxShadow: `${sign * 24}px 12px 40px rgba(0,0,0,.24)`, offset: .48 },
        { transform: `perspective(1600px) rotateY(${sign * 180}deg)`, opacity: 0, filter: 'brightness(1)', boxShadow: '0 0 0 rgba(0,0,0,0)' }
      ], { duration, easing: 'cubic-bezier(.18,.72,.25,1)', fill: 'both' });

      let finished = false;
      const cleanup = () => {
        if (finished) return;
        finished = true;
        if (flipCleanupTimerRef.current !== null) {
          window.clearTimeout(flipCleanupTimerRef.current);
          flipCleanupTimerRef.current = null;
        }
        try { animation.cancel(); } catch {}
        sheet.remove();
        if (flipSheetRef.current === sheet) flipSheetRef.current = null;
        if (flipCleanupRef.current === cleanup) flipCleanupRef.current = null;
      };
      flipCleanupRef.current = cleanup;
      animation.finished.then(cleanup).catch(cleanup);
      flipCleanupTimerRef.current = window.setTimeout(cleanup, duration + 100);
    }

    // Persist the destination synchronously as well as in the React effect
    // below. This prevents the last turn from being lost if the user exits
    // immediately after turning the page.
    const destinationPage = layout.pages?.[destination] || null;
    const destinationSource = ['cover', 'frontispiece'].includes(destinationPage?.type)
      ? 0
      : Number(destinationPage?.sourcePage) || 1;
    saveProgress(
      book,
      destination,
      layout.pageCount,
      destinationSource,
      getReaderAnchor(destinationPage),
    );
    setPageIndex(destination);
  }, [accessLimited, book, layout, onAccessDenied, pageIndex, playPageFlipSound]);

  const next = useCallback(() => turnPage('next'), [turnPage]);
  const prev = useCallback(() => turnPage('prev'), [turnPage]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const node = e.target;
      const tag = String(node?.tagName || '').toLowerCase();
      if (node?.isContentEditable || tag === 'textarea' || tag === 'select') return;
      if (tag === 'input' && node?.id !== 'readerPageRange') return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); next(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); prev(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [next, prev]);
  
function getReaderAnchor(page) {
  if (!page || ['cover', 'frontispiece'].includes(page.type)) {
    return null;
  }

  const lines = Array.isArray(page.lines) ? page.lines : [];

  const texts = lines
    .map((line) => String(line?.text || '').replace(/\s+/gu, ' ').trim())
    .filter(Boolean);

  if (!texts.length) {
    return {
      sourcePage: Number(page.sourcePage) || 1,
      text: ''
    };
  }

  return {
    sourcePage: Number(page.sourcePage) || 1,
    text: texts.slice(0, 3).join(' ').slice(0, 120)
  };
}
  function changeFont(delta) {
  preserveAnchorRef.current = getReaderAnchor(current);

  setSettings((s) => ({
    ...s,
    fontStep: Math.max(
      -2,
      Math.min(4, s.fontStep + Number(delta || 0))
    )
  }));
}

  function cycleTheme() {
    setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'sepia' : s.theme === 'sepia' ? 'night' : 'light' }));
  }

  const handleClose = useCallback(() => {
    if (layout && current) {
      const source = ['cover', 'frontispiece'].includes(current.type) ? 0 : Number(current.sourcePage) || 1;
      saveProgress(book, pageIndex, layout.pageCount, source, getReaderAnchor(current));
    }
    onClose();
  }, [book, current, layout, onClose, pageIndex]);

  if (error) {
    return <section id="bookReader" className="bookReaderFull"><div className="validationModal"><div className="validationCard"><span className="badge">خطا در کتابخانه</span><h2>خطا در کتابخانه</h2><ul><li>{error}</li></ul><button className="primary" onClick={handleClose}><AppIcon name="check" size={17} /> متوجه شدم</button></div></div></section>;
  }

  const total = layout?.pageCount || 1;
  const pct = layout ? ((pageIndex + 1) / total) * 100 : 0;
  const source = ['cover', 'frontispiece'].includes(current?.type) ? 0 : Number(current?.sourcePage) || 1;
  const title = version?.content?.title || book.title || '-';
  const meta = current?.type === 'cover'
    ? `${fa(pageIndex + 1)} از ${fa(total)} · جلد اصلی`
    : current?.type === 'frontispiece'
      ? `${fa(pageIndex + 1)} از ${fa(total)} · صفحه آغازین`
      : `${fa(pageIndex + 1)} از ${fa(total)} · مرجع ${fa(source)}`;
  const chapterLabel = current?.type === 'cover'
    ? 'جلد کتاب'
    : current?.type === 'frontispiece'
      ? 'صفحه آغازین'
      : (chapter?.title || version?.content?.subtitle || book.subtitle || 'مطالعه');
  const rootClass = `bookReaderFull${settings.theme === 'sepia' ? ' theme-sepia' : ''}${settings.theme === 'night' ? ' theme-night' : ''}`;

  return (
    <section id="bookReader" ref={rootRef} className={rootClass}>
      <span id="bookReaderBadge" className="hidden">کتاب‌خوان</span>
      <div className="readerTopbar">
        <button className="readerIcon" onClick={handleClose} aria-label="خروج از مطالعه"><AppIcon name="x" size={18} /></button>
        <div className="readerTitleWrap"><b id="bookReaderTitle">{title}</b><small id="bookReaderMeta">{layout ? meta : ''}</small></div>
        <button className="readerIcon" onClick={() => setTocOpen((value) => !value)} aria-label="فهرست مطالب"><AppIcon name="list" size={18} /></button>
      </div>
      <div className="readerProgressTrack" aria-hidden="true"><span id="readerProgressBar" style={{ width: `${pct}%` }} /></div>
      <div className="readerTools">
        <button type="button" onClick={() => changeFont(-1)} aria-label="کوچک کردن متن"><span>A</span><AppIcon name="minus" size={13} /></button>
        <div id="readerChapterLabel" className="readerChapterLabel">{layout ? chapterLabel : 'مطالعه'}</div>
        <button type="button" onClick={() => changeFont(1)} aria-label="بزرگ کردن متن"><span>A</span><AppIcon name="plus" size={13} /></button>
        <button
          id="readerSoundButton"
          type="button"
          className={soundEnabled ? 'readerSoundButton soundOn' : 'readerSoundButton soundOff'}
          onClick={togglePageSound}
          aria-label={soundEnabled ? 'خاموش کردن صدای ورق زدن' : 'روشن کردن صدای ورق زدن'}
          title={soundEnabled ? 'صدای ورق زدن: روشن' : 'صدای ورق زدن: خاموش'}
        ><AppIcon name={soundEnabled ? 'volume' : 'volumeX'} size={17} /></button>
        <button id="readerThemeButton" type="button" onClick={cycleTheme} aria-label="تغییر زمینه مطالعه"><AppIcon name={settings.theme === 'light' ? 'contrast' : settings.theme === 'sepia' ? 'sun' : 'moon'} size={17} /></button>
      </div>
      <div
        id="bookTarget"
        className={`readerTarget${target ? '' : ' hidden'}${targetReasonExpanded ? ' isExpanded' : ''}`}
        role={target && String(target.reason || '').trim().length > 0 ? 'button' : undefined}
        tabIndex={target && String(target.reason || '').trim().length > 0 ? 0 : undefined}
        aria-expanded={target && String(target.reason || '').trim().length > 0 ? targetReasonExpanded : undefined}
        onClick={() => {
          if (String(target?.reason || '').trim().length > 0) {
            setTargetReasonExpanded((expanded) => !expanded);
          }
        }}
        onKeyDown={(event) => {
          if ((event.key === 'Enter' || event.key === ' ') && String(target?.reason || '').trim().length > 0) {
            event.preventDefault();
            setTargetReasonExpanded((expanded) => !expanded);
          }
        }}
      >
        {target && <>
          <span className="readerSourceTitle">{target.sourceTitle || sourceLabel(book, version?.content)}</span>
          <b className="readerTargetHeading">📌 مطالعه پیشنهادی روز {fa(target.day)}</b>
          {targetReasonExpanded && <div className="readerTargetReason isExpanded">
            {target.reason || 'این بخش برای تعمیق موضوع امروز پیشنهاد شده است.'}
          </div>}
        </>}
      </div>
      <article
        id="bookReaderText"
        ref={articleRef}
        className={`bookPage${current?.type === 'table' ? ' tablePageActive' : ''}`}
        aria-label="صفحه کتاب"
        style={{ touchAction: current?.type === 'table' ? 'auto' : 'pan-y' }}
        onPointerDown={(e) => {
          if (e.target.closest?.('.readerTableScroll')) return;
          if (e.button !== undefined && e.button !== 0) return;
          activePointer.current = e.pointerId;
          touchRef.current = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, horizontal: false };
          try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* noop */ }
        }}
        onPointerMove={(e) => {
          const touch = touchRef.current;
          if (!touch || (activePointer.current !== null && e.pointerId !== activePointer.current)) return;
          touch.lastX = e.clientX; touch.lastY = e.clientY;
          const dx = touch.lastX - touch.x; const dy = touch.lastY - touch.y;
          if (!touch.horizontal && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.05) touch.horizontal = true;
          if (touch.horizontal) e.preventDefault();
        }}
        onPointerUp={(e) => {
          const touch = touchRef.current;
          if (!touch || (activePointer.current !== null && e.pointerId !== activePointer.current)) return;
          const dx = (e.clientX ?? touch.lastX) - touch.x; const dy = (e.clientY ?? touch.lastY) - touch.y;
          touchRef.current = null; activePointer.current = null;
          if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.12) {
            suppressClickUntil.current = Date.now() + 500;
            if (dx > 0) next(); else prev();
          }
        }}
        onPointerCancel={() => { touchRef.current = null; activePointer.current = null; }}
        onClick={(e) => {
          if (Date.now() < suppressClickUntil.current || e.target.closest?.('.bookTocPanel') || e.target.closest?.('.readerTableScroll')) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          if (x > rect.width * 0.78) next(); else if (x < rect.width * 0.22) prev();
        }}
      >
        {!layout && <div className="readerFixedLine body">در حال بارگذاری کتاب…</div>}
        {layout && current?.type === 'cover' && <section className="readerCoverPage"><img src={current.cover || book.coverDataUrl || book.coverUrl || ''} alt={`جلد اصلی ${title}`} decoding="async" /></section>}
        {layout && current?.type === 'frontispiece' && <section className="readerFrontispiecePage"><img src={current.image} alt={current.alt || 'صفحه آغازین کتاب'} decoding="async" /></section>}
        {layout && current?.type === 'chapter' && <section className={`readerChapterPage${current.chapterKind === 'section' ? ' readerSectionPage' : ''}`}><div className="chapterEyebrow">{current.chapter.eyebrow}</div><div className="chapterTitle">{current.chapter.title}</div><div className="chapterRule" /></section>}
        {layout && current?.type === 'text' && current.lines.map((line, index) => <div className={lineClass(line)} key={`${pageIndex}-${index}`}>{line?.text || '\u00a0'}</div>)}
        {layout && current?.type === 'table' && <section className="readerTablePage" aria-label="جدول کتاب">
          <div className="readerTableHeader"><b>{current.title || 'جدول'}</b>{current.continued ? <span>ادامه جدول</span> : <span>برای دیدن همه ستون‌ها، جدول را افقی جابه‌جا کن</span>}</div>
          <div className="readerTableScroll" role="region" aria-label="جدول قابل پیمایش" tabIndex="0">
            <table style={{ minWidth: `${Math.max(300, Number(current.columns || 1) * 128)}px` }}>
              <tbody>
                {(current.rows || []).map((row, rowIndex) => <tr key={`${pageIndex}-r-${rowIndex}`}>
                  {(row || []).map((cell, cellIndex) => rowIndex === 0
                    ? <th scope="col" key={`${pageIndex}-c-${rowIndex}-${cellIndex}`}>{cell || '—'}</th>
                    : <td key={`${pageIndex}-c-${rowIndex}-${cellIndex}`}>{cell || '—'}</td>)}
                </tr>)}
              </tbody>
            </table>
          </div>
        </section>}
        {layout && current?.type !== 'table' && <><span className="readerSwipeCue next">‹</span><span className="readerSwipeCue prev">›</span></>}
      </article>
      {tocOpen && <div id="bookTocPanel" className="bookTocPanel open">
        <h3>{Number(book.legacyId) === 4 ? 'پیوست‌ها' : 'فهرست مطالب'}</h3>
        {(layout?.chapterAnchors || []).map((entry) => <div className="bookTocEntry" key={`${entry.page}-${entry.title}`} onClick={() => {
            if (entry.page !== pageIndex) turnPage(entry.page > pageIndex ? 'next' : 'prev', entry.page);
            setTocOpen(false);
          }}><b>{entry.title}</b><span>صفحه {fa(entry.page + 1)}</span></div>)}
        {layout && !(layout.chapterAnchors || []).length && <p className="muted">فهرست مطالب در دسترس نیست.</p>}
        <button className="bookTocClose" onClick={() => setTocOpen(false)}><AppIcon name="x" size={17} /> بستن فهرست</button>
      </div>}
      <div className="readerBottombar">
        <button className="readerPageArrow readerNextArrow" type="button" onClick={next} disabled={!layout || (pageIndex >= total - 1 && !accessLimited)} aria-label="صفحه بعد" title="صفحه بعد"><AppIcon name="chevronLeft" size={18} /></button>
        <button className="readerBottomIcon" onClick={() => setTocOpen((value) => !value)} aria-label="فهرست مطالب"><AppIcon name="list" size={17} /></button>
        <input id="readerPageRange" dir="rtl" style={{ direction: 'rtl' }} className="readerPageRange" type="range" min="1" max={Math.max(1, total)} value={Math.min(total, pageIndex + 1)} step="1" onChange={(e) => {
          const destination = Math.max(0, Math.min(total - 1, Number(e.target.value) - 1));
          turnPage(destination > pageIndex ? 'next' : 'prev', destination);
        }} aria-label="جابجایی بین صفحات" />
        <button id="readerPageCounter" className="readerPageCounter" onClick={() => setTocOpen((value) => !value)}><AppIcon name="fileText" size={14} /> <span>{fa(pageIndex + 1)} / {fa(total)}</span></button>
        <button className="readerPageArrow readerPrevArrow" type="button" onClick={prev} disabled={!layout || pageIndex <= 0} aria-label="صفحه قبل" title="صفحه قبل"><AppIcon name="chevronRight" size={18} /></button>
      </div>
    </section>
  );
}
