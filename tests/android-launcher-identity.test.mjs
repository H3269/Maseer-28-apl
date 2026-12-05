import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const capacitor = JSON.parse(readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
const workflow = readFileSync(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');

test('Android launcher label uses the approved app name', () => {
  assert.equal(capacitor.appName, 'مسیر ۲۸ من');
});

test('Android build generates adaptive launcher icons from the original logo', () => {
  assert.match(workflow, /drawable-nodpi\/ic_launcher_art\.png/);
  assert.match(workflow, /drawable\/ic_launcher_foreground_inset\.xml/);
  assert.match(workflow, /android:drawable="@drawable\/ic_launcher_art"/);
  assert.match(workflow, /android:inset="16\.6667%"/);
  assert.match(workflow, /mipmap-anydpi-v26\/ic_launcher\.xml/);
  assert.match(workflow, /mipmap-anydpi-v26\/ic_launcher_round\.xml/);
  assert.match(workflow, /ic_launcher_art\.png[\s\S]*?public\/assets\/splash-logo\.webp/);
  assert.match(workflow, /neutralize-android-system-splash\.py/);
  assert.doesNotMatch(workflow, /path28_splash_icon\.png/);
  const splashFix = readFileSync(new URL('../scripts/neutralize-android-system-splash.py', import.meta.url), 'utf8');
  assert.match(splashFix, /windowSplashScreenAnimatedIcon/);
  assert.match(splashFix, /@drawable\\/splash/);
  assert.match(splashFix, /windowSplashScreenIconBackgroundColor/);
  assert.doesNotMatch(splashFix, /windowSplashScreenAnimatedIcon[^\\n]*@null/);
  assert.match(splashFix, /@android:color\/transparent/);
  assert.match(splashFix, /path28_splash\*\.png/);
  assert.match(splashFix, /values-v31/);
  assert.equal((workflow.match(/android:drawable="@drawable\/ic_launcher_foreground_inset"/g) || []).length, 2);
  assert.doesNotMatch(workflow, /rm -f android\/app\/src\/main\/res\/mipmap-anydpi-v26\/ic_launcher/);
});

test('Android APK delivery validates package identity, version, minimum SDK and signing certificate', () => {
  const validator = readFileSync(new URL('../scripts/validate-android-apk.mjs', import.meta.url), 'utf8');
  assert.equal(capacitor.appId, 'ir.maseer28.mobile');
  assert.ok(workflow.includes('node scripts/validate-android-apk.mjs'));
  assert.ok(validator.includes('expectedApplicationId = config.appId'));
  assert.ok(validator.includes('expectedVersionCode = Number(process.env.GITHUB_RUN_NUMBER)'));
  assert.ok(validator.includes('minimumSupportedApi = 30'));
  assert.ok(validator.includes('19:AB:81:29:93:04:00:7F:55:64:4E:42:F1:73:35:55:FE:23:A1:23:38:02:CB:FE:27:45:17:C6:1E:6D:FE:09'));
  assert.ok(validator.includes('unzip'));
  assert.ok(validator.includes('aapt'));
});
