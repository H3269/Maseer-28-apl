import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';

test('Android native splash explicitly overrides AndroidX fallback on every supported API path', async () => {
  const workflow = await fs.promises.readFile(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');
  const nativeScript = await fs.promises.readFile(new URL('../scripts/neutralize-android-system-splash.py', import.meta.url), 'utf8');
  assert.match(workflow, /ic_launcher_art\.png/);
  assert.match(workflow, /public\/assets\/splash-logo\.webp/);
  assert.match(workflow, /neutralize-android-system-splash\.py/);
  assert.doesNotMatch(workflow, /prepare-native-splash\.mjs|public\/Label\.png/);
  assert.match(nativeScript, /windowSplashScreenAnimatedIcon/);
  assert.match(nativeScript, /path28_transparent_splash_icon/);
  assert.match(nativeScript, /windowSplashScreenIconBackgroundColor/);
  assert.match(nativeScript, /android:windowSplashScreenBrandingImage/);
  assert.match(nativeScript, /Theme\.SplashScreen/);
  assert.match(nativeScript, /postSplashScreenTheme/);
  assert.match(nativeScript, /sym_def_app_icon/);
  assert.match(nativeScript, /platform_api_31=False/);
  assert.match(nativeScript, /platform_api_31=True/);
  assert.doesNotMatch(nativeScript, /windowSplashScreenAnimatedIcon[^\n]*@null/);
  assert.match(nativeScript, /@android:color\/transparent/);
  assert.match(nativeScript, /path28_splash\*\.png/);
  assert.match(nativeScript, /def transparent_png/);
  assert.match(nativeScript, /asset\.write_bytes\(transparent_png\(\)\)/);
});

test('generated Android 11 and older and Android 12+ themes use a transparent icon and background', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'path28-native-splash-'));
  const resources = path.join(root, 'res');
  try {
    fs.mkdirSync(path.join(resources, 'drawable'), { recursive: true });
    fs.mkdirSync(path.join(resources, 'values-v31'), { recursive: true });
    fs.mkdirSync(path.join(resources, 'values'), { recursive: true });
    fs.writeFileSync(path.join(resources, 'drawable', 'splash.png'), 'old splash artwork');
    fs.writeFileSync(path.join(resources, 'drawable', 'ic_launcher_art.png'), 'launcher artwork');
    fs.writeFileSync(path.join(resources, 'values', 'styles.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
    <item name="windowSplashScreenAnimatedIcon">@android:drawable/sym_def_app_icon</item>
    <item name="android:background">@drawable/splash</item>
    <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
  </style>
</resources>`);
    fs.writeFileSync(path.join(resources, 'values-v31', 'styles.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
    <item name="android:windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>
    <item name="android:windowSplashScreenBackground">@color/splashscreen_background</item>
    <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
  </style>
</resources>`);
    fs.writeFileSync(path.join(resources, 'values', 'colors.xml'), '<resources><color name="splashscreen_background">#ffffff</color></resources>');
    execFileSync('python3', [
      new URL('../scripts/neutralize-android-system-splash.py', import.meta.url).pathname,
      resources,
    ]);
    const png = fs.readFileSync(path.join(resources, 'drawable', 'splash.png'));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    const imageData = [];
    while (offset < png.length) {
      const length = png.readUInt32BE(offset);
      const type = png.toString('ascii', offset + 4, offset + 8);
      const data = png.subarray(offset + 8, offset + 8 + length);
      if (type === 'IHDR') {
        width = data.readUInt32BE(0);
        height = data.readUInt32BE(4);
        bitDepth = data[8];
        colorType = data[9];
      } else if (type === 'IDAT') imageData.push(data);
      offset += 12 + length;
      if (type === 'IEND') break;
    }
    assert.deepEqual({ width, height, bitDepth, colorType }, { width: 1, height: 1, bitDepth: 8, colorType: 6 });
    assert.deepEqual([...inflateSync(Buffer.concat(imageData))], [0, 0, 0, 0, 0]);

    const baseStyles = fs.readFileSync(path.join(resources, 'values', 'styles.xml'), 'utf8');
    assert.match(baseStyles, /parent="Theme\.SplashScreen"/);
    assert.match(baseStyles, /name="windowSplashScreenAnimatedIcon">@drawable\/path28_transparent_splash_icon/);
    assert.match(baseStyles, /name="windowSplashScreenBackground">@android:color\/transparent/);
    assert.match(baseStyles, /name="windowSplashScreenIconBackgroundColor">@android:color\/transparent/);\n    assert.doesNotMatch(baseStyles, /name="windowSplashScreenBrandingImage"/);
    assert.match(baseStyles, /name="android:windowBackground">@android:color\/transparent/);
    assert.match(baseStyles, /name="android:background">@android:color\/transparent/);
    assert.match(baseStyles, /postSplashScreenTheme">@style\/AppTheme\.NoActionBar/);
    assert.doesNotMatch(baseStyles, /sym_def_app_icon|@mipmap\/ic_launcher/);

    const styles = fs.readFileSync(path.join(resources, 'values-v31', 'styles.xml'), 'utf8');
    assert.match(styles, /parent="Theme\.SplashScreen"/);
    assert.match(styles, /windowSplashScreenAnimatedIcon">@drawable\/path28_transparent_splash_icon/);
    assert.match(styles, /windowSplashScreenBackground">@android:color\/transparent/);
    assert.match(styles, /windowSplashScreenIconBackgroundColor">@android:color\/transparent/);
    assert.match(styles, /windowSplashScreenBrandingImage">@drawable\/path28_transparent_splash_icon/);
    assert.match(styles, /postSplashScreenTheme">@style\/AppTheme\.NoActionBar/);
    assert.doesNotMatch(styles, /@mipmap\/ic_launcher/);
    assert.match(styles, /windowBackground">@android:color\/transparent/);
    const iconDrawable = fs.readFileSync(path.join(resources, 'drawable', 'path28_transparent_splash_icon.xml'), 'utf8');
    assert.match(iconDrawable, /#00000000/);
    assert.equal(fs.readFileSync(path.join(resources, 'drawable', 'ic_launcher_art.png'), 'utf8'), 'launcher artwork');
    assert.match(fs.readFileSync(path.join(resources, 'values', 'colors.xml'), 'utf8'), /#00000000/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the redundant HTML preboot splash is removed while the React loading screen remains', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /path28-preboot-splash|path28PrebootLogoBloom|path28PrebootProgress|PATH28_SPLASH_DURATION_MS/);
  assert.doesNotMatch(html, /assets\/splash-logo\.webp/);
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /<script type="module" src="\/src\/main\.jsx"><\/script>/);
  assert.match(html, /path28-boot-recovery/,
    'startup recovery must remain available when the React entry module fails');
});
