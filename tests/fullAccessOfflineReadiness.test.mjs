import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('verified full entitlement bypasses the free assistant quota on every app screen', async () => {
  const app = await read('src/App.jsx');
  assert.match(app, /const assistantAccessAllowed = hasFullCatalogAccess\(\)/);
  assert.match(app, /function hasFullCatalogAccess\(\)[\s\S]*?isFullAccessEntitlement\(accessSnapshot\.entitlement\)/);
  assert.match(app, /fullAccess: hasFullCatalogAccess\(\)/);
  const dialog = await read('src/features/assistant/GlobalAssistantDialog.jsx');
  assert.match(dialog, /Number\(dailyContext\?\.day\) <= 3 && dailyContext\?\.fullAccess !== true/);
});

test('a verified full entitlement can never be redirected to payment/upgrade again', async () => {
  const app = await read('src/App.jsx');
  const requestUpgrade = app.slice(app.indexOf('function requestUpgrade()'), app.indexOf('function showValidation'));
  assert.match(requestUpgrade, /if \(hasFullCatalogAccess\(\)\)/);
  assert.ok(requestUpgrade.indexOf('if (hasFullCatalogAccess())') < requestUpgrade.indexOf("navigate('upgrade')"));
  assert.match(requestUpgrade, /صفحه ارتقا لازم نیست/);
});

test('full offline status is shown only after a fresh 39-record Keystore read-back audit', async () => {
  const app = await read('src/App.jsx');
  const api = await read('src/features/content/contentApi.js');
  assert.match(app, /inspectPremiumCatalogOfflineReadiness\(\)/);
  assert.match(app, /offlineCatalogStatus === 'ready'[\s\S]*?دسترسی آفلاین فعال است/);
  assert.match(app, /offlineCatalogStatus !== 'ready'[\s\S]*?محتوای پایه نصب‌شده برای استفاده آفلاین آماده است/);
  assert.match(api, /export async function inspectPremiumCatalogOfflineReadiness/);
  assert.match(api, /manifest\.records/);
  assert.match(api, /readEncryptedOfflineRecord\(\{ contentId: item\.contentId, revision: item\.revision \}\)/);
  assert.match(api, /assertCompletePaidContentPayload\(payload, item\)/);
  assert.match(api, /failures\.length === 0 && completed === total/);
});

test('the upgrade screen returns to the app only after the same vault audit succeeds', async () => {
  const app = await read('src/App.jsx');
  const screen = await read('src/features/access/UpgradeScreen.jsx');
  assert.match(app, /onOfflineReady=\{\(\) => navigate\(upgradeReturnScreen/);
  assert.match(screen, /const readiness = await inspectPremiumCatalogOfflineReadiness\(\)/);
  assert.match(screen, /if \(!readiness\.ready\)/);
  assert.match(screen, /if \(offlineReady\) onOfflineReady\?\.\(\)/);
});
