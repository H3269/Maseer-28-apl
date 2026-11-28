// Keep the mandatory release announcement enabled in the app while allowing
// unrelated browser scenarios to start from an acknowledged test profile.
// The dedicated release-notes and copyright browser tests intentionally do not
// load this helper and continue to verify the real first-run announcement flow.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const metadataPath = path.resolve(process.cwd(), 'dist/version.json');
const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
if (metadata.channel !== 'preview' || !/^[a-f0-9]{40}$/i.test(metadata.sourceCommit || '')) {
  throw new Error('Browser test setup requires valid preview release metadata.');
}
const acknowledgementId = `${metadata.version}:${metadata.sourceCommit.toLowerCase()}`;

const originalLaunch = chromium.launch.bind(chromium);
chromium.launch = async (...launchArgs) => {
  const browser = await originalLaunch(...launchArgs);

  const installAcknowledgement = async (page) => {
    await page.addInitScript((id) => {
      localStorage.setItem('maseer28_release_ack_v1', id);
    }, acknowledgementId);
    return page;
  };

  const originalNewPage = browser.newPage.bind(browser);
  browser.newPage = async (...pageArgs) => installAcknowledgement(await originalNewPage(...pageArgs));

  const originalNewContext = browser.newContext.bind(browser);
  browser.newContext = async (...contextArgs) => {
    const context = await originalNewContext(...contextArgs);
    const originalContextNewPage = context.newPage.bind(context);
    context.newPage = async (...pageArgs) => installAcknowledgement(await originalContextNewPage(...pageArgs));
    return context;
  };

  return browser;
};
