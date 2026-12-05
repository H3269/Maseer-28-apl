import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseURL = process.env.PATH28_BASE_URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ headless: true });

const makeState = () => {
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  return {
    schema: 7, started: true, profile: true, assessment: true,
    completed: [], answers: {}, daily: {},
    profileData: { problem: 'خشم', durationYears: 1, durationMonths: 0, goal: 'هدف آزمایشی', code: 'M28-READER-PERF' },
    assessmentData: { answers: [2, 2, 2, 2, 2], total: 8, score: 4, motivation: 2, scaleMax: 4, version: 2 },
    final: null, archive: [], pathId: 'reader-performance-direct', startedAt: old, lastView: 'dashboard',
  };
};

async function waitForReadablePage(page) {
  console.log('PHASE: waiting for first visible reader content');
  await page.waitForFunction(() => {
    const article = document.querySelector('#bookReaderText');
    if (!article || article.getClientRects().length === 0) return false;
    const loadedImage = [...article.querySelectorAll('img')].some((image) => image.complete && image.naturalWidth > 0);
    const text = String(article.innerText || '').replace(/\s+/g, ' ').trim();
    const readableText = text.length > 0 && !text.includes('در حال بارگذاری کتاب');
    return loadedImage || readableText;
  }, null, { timeout: 45000 });
  return page.evaluate(() => ({
    elapsedMs: Number((performance.now() - window.__readerPerfStartedAt).toFixed(2)),
    contentType: document.querySelector('#bookReaderText img') ? 'image-or-cover' : 'text',
    pageTextLength: String(document.querySelector('#bookReaderText')?.innerText || '').trim().length,
    pageCounter: document.querySelector('#readerPageCounter')?.innerText || '',
    pageRangeMax: Number(document.querySelector('#readerPageRange')?.max || 0),
  }));
}

async function waitForFirstBodyParagraph(page) {
  // Book 1 has a long front matter and contents section. Do not assume its
  // first body paragraph must appear in the first 12 physical reader pages.
  // The Reader can show its cover/title before pagination metadata is ready.
  // Wait for the real page count instead of accidentally treating the initial
  // placeholder max=1 as the complete book length.
  await page.waitForFunction(() => {
    const range = document.querySelector('#readerPageRange');
    return Number(range?.max || 0) > 1;
  }, null, { timeout: 15000 });
  const totalPages = Number(await page.locator('#readerPageRange').getAttribute('max') || 1);
  const scanLimit = Math.min(totalPages, 32);
  for (let attempt = 0; attempt < scanLimit; attempt += 1) {
    const paragraph = await page.evaluate(() => {
      const article = document.querySelector('#bookReaderText');
      const line = [...(article?.querySelectorAll('.readerFixedLine.body.paraStart') || [])]
        .find((item) => String(item.innerText || '').replace(/\s+/g, ' ').trim().length >= 20);
      return line ? String(line.innerText || '').replace(/\s+/g, ' ').trim() : '';
    });
    if (paragraph) {
      return page.evaluate((text) => ({
        elapsedMs: Number((performance.now() - window.__readerPerfStartedAt).toFixed(2)),
        paragraphLength: text.length,
        pageCounter: document.querySelector('#readerPageCounter')?.innerText || '',
      }), paragraph);
    }
    const counter = await page.locator('#readerPageCounter').innerText();
    const next = page.locator('.readerNextArrow');
    if (await next.isDisabled()) break;
    await next.click();
    await page.waitForFunction((previous) => (
      String(document.querySelector('#readerPageCounter')?.innerText || '') !== previous
    ), counter, { timeout: 15000 });
  }
  const diagnostics = await page.evaluate(() => ({
    pageCounter: document.querySelector('#readerPageCounter')?.innerText || '',
    pageRangeMax: Number(document.querySelector('#readerPageRange')?.max || 0),
    visibleBodyLines: [...(document.querySelectorAll('#bookReaderText .readerFixedLine.body') || [])]
      .map((line) => String(line.innerText || '').replace(/\\s+/g, ' ').trim())
      .filter(Boolean).slice(0, 5),
    visibleLineClasses: [...(document.querySelectorAll('#bookReaderText .readerFixedLine') || [])]
      .slice(0, 8).map((line) => line.className),
  }));
  throw new Error(`Reader opened, but no first readable body paragraph was found within ${scanLimit} scanned pages (total=${totalPages}). diagnostics=${JSON.stringify(diagnostics)}`);
}

async function setViewportSizeForRegression(page, width, height) {
  // Avoid Browser.setWindowBounds: Chromium CI can reject resizing when its
  // headless window has entered a maximized/fullscreen state. CDP device
  // metrics update the CSS viewport without changing host window bounds.
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false,
    });
  } finally {
    await session.detach();
  }
}

async function assertNoReaderTextOverflow(page, scenario) {
  const diagnostics = await page.evaluate(() => {
    const article = document.querySelector('#bookReaderText');
    if (!article) return { missingArticle: true, offenders: [] };
    const offenders = [...article.querySelectorAll('.readerFixedLine')].flatMap((line, index) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      const textRect = range.getBoundingClientRect();
      if (!textRect.width || !textRect.height) return [];
      const lineRect = line.getBoundingClientRect();
      const style = getComputedStyle(line);
      const leftInset = Number.parseFloat(style.paddingLeft) || 0;
      const rightInset = Number.parseFloat(style.paddingRight) || 0;
      const contentLeft = lineRect.left + leftInset;
      const contentRight = lineRect.right - rightInset;
      const leftOverflow = Math.max(0, contentLeft - textRect.left);
      const rightOverflow = Math.max(0, textRect.right - contentRight);
      const scrollOverflow = Math.max(0, line.scrollWidth - line.clientWidth);
      return leftOverflow > 1 || rightOverflow > 1 || scrollOverflow > 1
        ? [{ index, text: String(line.innerText || '').slice(0, 90), leftOverflow, rightOverflow, scrollOverflow }]
        : [];
    });
    return {
      articleWidth: article.clientWidth,
      viewportWidth: document.documentElement.clientWidth,
      fontSize: getComputedStyle(article.querySelector('.readerFixedLine') || article).fontSize,
      offenders: offenders.slice(0, 8),
      totalOffenders: offenders.length,
    };
  });
  assert.equal(diagnostics.missingArticle, undefined, `${scenario}: reader article must exist`);
  assert.equal(diagnostics.totalOffenders, 0,
    `${scenario}: no rendered Persian line may cross its right/left text inset: ${JSON.stringify(diagnostics)}`);
}

try {
  const results = [];
  const entryPoints = [
    { id: 'dashboard-bottom-navigation-study-button', open: async (page) => page.locator('#bottomNav button[data-view="books"]').click() },
    { id: 'day-bottom-navigation-study-button', open: async (page) => {
      await page.locator('#dashboard .heroAction').click();
      await page.locator('#day').waitFor({ state: 'visible' });
      await page.locator('#bottomNav button[data-view="books"]').click();
    } },
  ];

  // Three independent browser contexts per entry point/book provide repeated cold samples;
  // each context is reopened once to capture its paired warm sample.
  for (let repetition = 1; repetition <= 3; repetition += 1) {
    for (const entryPoint of entryPoints) {
    for (let bookId = 1; bookId <= 5; bookId += 1) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
      const errors = [];
      const requestedBookContent = [];
      const expectedBookPath = `/v1/books/${bookId}`;
      page.on('request', (request) => {
        try {
          const pathname = new URL(request.url()).pathname;
          if (/\/v1\/books\/[1-5]$/.test(pathname)) requestedBookContent.push(pathname);
        } catch { /* ignore non-URL requests */ }
      });
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.addInitScript((state) => {
        localStorage.setItem('maseer28_onboarding_complete_v1', '1');
        localStorage.setItem('maseer28_state', JSON.stringify(state));
        localStorage.setItem('maseer28_user_profile_v2', JSON.stringify({
          version: 2, name: 'کاربر آزمایشی', age: 35, gender: 'زن', phone: '09123456789',
          medical: 'none', medicalNote: '', medication: 'no', medicationRisk: 'no',
        }));
      }, makeState());
      await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
      await page.locator('#copyrightModal').waitFor({ state: 'visible' });
      await page.locator('#copyrightModal').getByRole('button', { name: /متوجه شدم و ورود به مسیر را ادامه می‌دهم/ }).click();
      await page.locator('#dashboard').waitFor({ state: 'visible' });

      await entryPoint.open(page);
      await page.locator('#books').waitFor({ state: 'visible' });
      const book = page.locator('#books .libraryBook').nth(bookId - 1);
      await book.waitFor({ state: 'visible' });

      console.log(`START reader scenario: repetition=${repetition}, entryPoint=${entryPoint.id}, book=${bookId}, phase=cold`);
      await page.evaluate(() => { window.__readerPerfStartedAt = performance.now(); });
      await book.locator('button').click();
      let cold;
      try {
        await page.locator('#bookReader').waitFor({ state: 'visible', timeout: 30000 });
        cold = await waitForReadablePage(page);
      } catch (error) {
        const diagnostics = await page.evaluate(() => ({
          url: location.href,
          readerVisible: Boolean(document.querySelector('#bookReader')?.getClientRects().length),
          readerTextExists: Boolean(document.querySelector('#bookReaderText')),
          readerText: String(document.querySelector('#bookReaderText')?.innerText || '').slice(0, 300),
          pageCounter: document.querySelector('#readerPageCounter')?.innerText || '',
        })).catch(() => ({}));
        throw new Error(`Cold reader open failed (${entryPoint.id}, book ${bookId}, repetition ${repetition}): ${error.message}; diagnostics=${JSON.stringify(diagnostics)}; browserErrors=${JSON.stringify(errors)}`);
      }
      const coldFirstBodyParagraph = await waitForFirstBodyParagraph(page);
      await assertNoReaderTextOverflow(page, `cold book ${bookId}, repetition ${repetition}`);

      // One narrow-screen / maximum-font sample per canonical book is a
      // deliberate clipping regression gate, not just a page-count check.
      if (repetition === 1 && entryPoint.id === 'dashboard-bottom-navigation-study-button') {
        const increaseFont = page.locator('#bookReader button[aria-label="بزرگ کردن متن"]');
        for (let step = 0; step < 4; step += 1) await increaseFont.click();
        await page.waitForTimeout(350);
        await assertNoReaderTextOverflow(page, `maximum font book ${bookId}`);
        await setViewportSizeForRegression(page, 320, 844);
        await page.waitForTimeout(500);
        await assertNoReaderTextOverflow(page, `320px maximum-font book ${bookId}`);
        await setViewportSizeForRegression(page, 390, 844);
        await page.waitForTimeout(350);
      }

      await page.locator('#bookReader').getByRole('button', { name: 'خروج از مطالعه' }).click();
      await page.locator('#books').waitFor({ state: 'visible' });
      const reopenedBook = page.locator('#books .libraryBook').nth(bookId - 1);
      console.log(`START reader scenario: repetition=${repetition}, entryPoint=${entryPoint.id}, book=${bookId}, phase=warm`);
      await page.evaluate(() => { window.__readerPerfStartedAt = performance.now(); });
      await reopenedBook.locator('button').click();
      let warm;
      try {
        await page.locator('#bookReader').waitFor({ state: 'visible', timeout: 30000 });
        warm = await waitForReadablePage(page);
      } catch (error) {
        const diagnostics = await page.evaluate(() => ({
          url: location.href,
          readerVisible: Boolean(document.querySelector('#bookReader')?.getClientRects().length),
          readerTextExists: Boolean(document.querySelector('#bookReaderText')),
          readerText: String(document.querySelector('#bookReaderText')?.innerText || '').slice(0, 300),
          pageCounter: document.querySelector('#readerPageCounter')?.innerText || '',
        })).catch(() => ({}));
        throw new Error(`Warm reader open failed (${entryPoint.id}, book ${bookId}, repetition ${repetition}): ${error.message}; diagnostics=${JSON.stringify(diagnostics)}; browserErrors=${JSON.stringify(errors)}`);
      }
      const warmFirstBodyParagraph = await waitForFirstBodyParagraph(page);
      await assertNoReaderTextOverflow(page, `warm book ${bookId}, repetition ${repetition}`);

      assert.equal(await page.locator('#bookReaderText').count(), 1, `${entryPoint.id}, book ${bookId}: reader text article must exist`);
      assert.ok(coldFirstBodyParagraph.paragraphLength >= 20, `${entryPoint.id}, book ${bookId}: cold open must reach a real body paragraph`);
      assert.ok(warmFirstBodyParagraph.paragraphLength >= 20, `${entryPoint.id}, book ${bookId}: warm open must reach a real body paragraph`);
      assert.equal(requestedBookContent.length, 1, `${entryPoint.id}, book ${bookId}: exactly one book-content request is allowed across cold and warm opens; got ${JSON.stringify(requestedBookContent)}`);
      assert.ok(requestedBookContent[0].endsWith(expectedBookPath), `${entryPoint.id}, book ${bookId}: only the selected book may be fetched; got ${requestedBookContent[0]}`);
      assert.deepEqual(errors, [], `${entryPoint.id}, book ${bookId}: no browser errors during cold/warm open`);

      if (repetition === 1 && bookId === 1) {
        await page.locator('#bookReader').getByRole('button', { name: 'خروج از مطالعه' }).click();
        await page.locator('#books').waitFor({ state: 'visible' });
        const nextBook = page.locator('#books .libraryBook').nth(1);
        await nextBook.locator('button').click();
        await page.locator('#bookReader').waitFor({ state: 'visible', timeout: 30000 });
        const switchedBookParagraph = await waitForFirstBodyParagraph(page);
        assert.ok(switchedBookParagraph.paragraphLength >= 20, `${entryPoint.id}: switching from the first book to the second after closing Reader must show real body content`);
        assert.deepEqual(errors, [], `${entryPoint.id}: close-and-switch book flow must not raise browser errors`);
        await page.locator('#bookReader').getByRole('button', { name: 'خروج از مطالعه' }).click();
        await page.locator('#books').waitFor({ state: 'visible' });
      }

      let repeatedReopen = null;
      if (repetition === 1 && bookId === 1) {
        const repeatedSamples = [];
        // Exercise the exact user-reported pattern in one live page/context:
        // close and reopen the same book repeatedly without refreshing the app.
        for (let cycle = 1; cycle <= 8; cycle += 1) {
          await page.evaluate(() => { window.__readerPerfStartedAt = performance.now(); });
          const sameBook = page.locator('#books .libraryBook').nth(0);
          await sameBook.locator('button').click();
          await page.locator('#bookReader').waitFor({ state: 'visible', timeout: 30000 });
          const sample = await waitForReadablePage(page);
          assert.equal(await page.locator('#bookReaderText').count(), 1, `${entryPoint.id}: cycle ${cycle} must mount exactly one Reader text surface`);
          assert.ok(sample.pageTextLength > 0, `${entryPoint.id}: cycle ${cycle} must render readable content`);
          repeatedSamples.push(sample.elapsedMs);
          await page.locator('#bookReader').getByRole('button', { name: 'خروج از مطالعه' }).click();
          await page.locator('#books').waitFor({ state: 'visible' });
          assert.equal(await page.locator('#bookReader').count(), 0, `${entryPoint.id}: cycle ${cycle} must fully unmount Reader`);
        }
        const sorted = [...repeatedSamples].sort((a, b) => a - b);
        repeatedReopen = {
          cycles: repeatedSamples.length,
          samplesMs: repeatedSamples,
          p50Ms: sorted[Math.floor(sorted.length / 2)],
          firstMs: repeatedSamples[0],
          lastMs: repeatedSamples[repeatedSamples.length - 1],
        };
        console.log(`Repeated same-book reopen stress (${entryPoint.id}, no app refresh): ${JSON.stringify(repeatedReopen)}`);
        assert.equal(errors.length, 0, `${entryPoint.id}: repeated same-book open/close must not create browser errors: ${JSON.stringify(errors)}`);
      }

      results.push({ repetition, entryPoint: entryPoint.id, bookId, cold, coldFirstBodyParagraph, warm, warmFirstBodyParagraph, repeatedReopen });
      await page.close();
    }
    }
  }

  const percentile = (values, p) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
  };
  const coldSamples = results.map((item) => item.coldFirstBodyParagraph.elapsedMs);
  const warmSamples = results.map((item) => item.warmFirstBodyParagraph.elapsedMs);
  const summary = {
    independentRepetitionsPerEntryPointAndBook: 3,
    coldBodyParagraphMs: { samples: coldSamples.length, p50: percentile(coldSamples, 50), p95: percentile(coldSamples, 95), min: Math.min(...coldSamples), max: Math.max(...coldSamples) },
    warmBodyParagraphMs: { samples: warmSamples.length, p50: percentile(warmSamples, 50), p95: percentile(warmSamples, 95), min: Math.min(...warmSamples), max: Math.max(...warmSamples) },
  };
  console.log('PASS: dashboard-library and bottom-navigation study entry points each completed 3 independent cold/warm reader opens for all five canonical books.');
  console.log('Both entry points are clicked independently. Timing includes click-to-first-readable-content and click-to-first-real-body-paragraph; measurements are headless Chromium, not physical Android results.');
  console.log('Repeated first-body-paragraph timing summary (headless Chromium):');
  console.log(JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
