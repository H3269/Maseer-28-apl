import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const capacitor = JSON.parse(readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
const workflow = readFileSync(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');
const splashFixPath = new URL('../scripts/neutralize-android-system-splash.py', import.meta.url);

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
  const splashFix = readFileSync(splashFixPath, 'utf8');
  assert.match(splashFix, /windowSplashScreenAnimatedIcon/);
  assert.match(splashFix, /path28_transparent_splash_icon/);
  assert.match(splashFix, /windowSplashScreenIconBackgroundColor/);
  assert.match(splashFix, /windowSplashScreenBrandingImage/);
  assert.match(splashFix, /Theme\.SplashScreen/);
  assert.match(splashFix, /postSplashScreenTheme/);
  assert.match(splashFix, /@android:color\/transparent/);
  assert.match(splashFix, /path28_splash\*\.png/);
  assert.match(splashFix, /values-v31/);
  assert.match(splashFix, /platform_api_31=False/);
  assert.match(splashFix, /sym_def_app_icon/);
  assert.equal((workflow.match(/android:drawable="@drawable\/ic_launcher_foreground_inset"/g) || []).length, 2);
  assert.doesNotMatch(workflow, /rm -f android\/app\/src\/main\/res\/mipmap-anydpi-v26\/ic_launcher/);
});

test('native splash neutralizer makes both AndroidX compatibility and Android 12+ themes transparent without altering launcher icons', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'path28-native-splash-'));
  const resources = path.join(root, 'res');
  const drawable = path.join(resources, 'drawable');
  const valuesV31 = path.join(resources, 'values-v31');
  mkdirSync(drawable, { recursive: true });
  mkdirSync(valuesV31, { recursive: true });
  mkdirSync(path.join(resources, 'values'), { recursive: true });
  writeFileSync(path.join(drawable, 'splash.png'), 'original splash bitmap');
  writeFileSync(path.join(drawable, 'ic_launcher_art.png'), 'launcher artwork');
  writeFileSync(path.join(resources, 'values', 'styles.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenAnimatedIcon">@android:drawable/sym_def_app_icon</item>
        <item name="android:background">@drawable/splash</item>
    </style>
</resources>`);
  writeFileSync(path.join(valuesV31, 'styles.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>
        <item name="android:windowSplashScreenBackground">@color/splashscreen_background</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>`);
  try {
    execFileSync('python3', [splashFixPath.pathname, resources], { stdio: 'pipe' });
    const baseStyles = readFileSync(path.join(resources, 'values', 'styles.xml'), 'utf8');
    assert.match(baseStyles, /windowSplashScreenAnimatedIcon">@drawable\/path28_transparent_splash_icon/);
    assert.match(baseStyles, /windowSplashScreenBackground">@android:color\/transparent/);
    assert.match(baseStyles, /windowSplashScreenIconBackgroundColor">@android:color\/transparent/);
    assert.match(baseStyles, /android:windowBackground">@android:color\/transparent/);
    assert.match(baseStyles, /android:background">@android:color\/transparent/);
    assert.doesNotMatch(baseStyles, /sym_def_app_icon|@mipmap\/ic_launcher/);
    const styles = readFileSync(path.join(valuesV31, 'styles.xml'), 'utf8');
    assert.match(styles, /parent="Theme\.SplashScreen"/);
    assert.match(styles, /android:windowSplashScreenAnimatedIcon">@drawable\/path28_transparent_splash_icon/);
    assert.match(styles, /android:windowSplashScreenBackground">@android:color\/transparent/);
    assert.match(styles, /android:windowSplashScreenIconBackgroundColor">@android:color\/transparent/);
    assert.match(styles, /android:windowSplashScreenBrandingImage">@drawable\/path28_transparent_splash_icon/);
    assert.match(styles, /postSplashScreenTheme">@style\/AppTheme\.NoActionBar/);
    assert.doesNotMatch(styles, /@mipmap\/ic_launcher/);
    assert.match(styles, /windowBackground">@android:color\/transparent/);
    assert.equal(readFileSync(path.join(drawable, 'ic_launcher_art.png'), 'utf8'), 'launcher artwork');
    const transparentPng = readFileSync(path.join(drawable, 'splash.png'));
    assert.deepEqual(transparentPng.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    assert.match(readFileSync(path.join(drawable, 'path28_transparent_splash_icon.xml'), 'utf8'), /#00000000/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
