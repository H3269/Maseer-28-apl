#!/usr/bin/env python3
"""Install the branded Path 28 launch artwork and align the native launch color."""
from pathlib import Path
import shutil
import re
import sys

resource_root = Path(sys.argv[1] if len(sys.argv) > 1 else "android/app/src/main/res")
if not resource_root.is_dir():
    raise SystemExit(f"Android resources not found: {resource_root}")

branded_splash = resource_root / "drawable-nodpi" / "path28_splash.png"
if not branded_splash.is_file() or branded_splash.stat().st_size < 256:
    raise SystemExit("Branded Path 28 splash artwork was not generated")

# Android 12+ uses the theme-level system splash icon, not drawable/splash.png.
# Point that first native frame at the exact in-app Path 28 logo so the launcher
# robot/default icon cannot flash before the branded HTML splash takes over.
splash_icon = resource_root / "drawable-nodpi" / "path28_splash_icon.png"
if not splash_icon.is_file() or splash_icon.stat().st_size < 256:
    raise SystemExit("Path 28 Android 12 splash icon was not generated")

# Android's system SplashScreen API only accepts a solid color for its
# first-frame background. Use the exact radial gradient for the native app
# window immediately after handoff, and match the system color to the gradient
# edge so the centered splash artwork blends into the surrounding screen.
background_drawable = resource_root / "drawable" / "path28_splash_background.xml"
background_drawable.parent.mkdir(parents=True, exist_ok=True)
background_drawable.write_text("""<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android">
    <gradient
        android:type="radial"
        android:centerX="50%"
        android:centerY="42%"
        android:gradientRadius="78%"
        android:startColor="#F8F7F0"
        android:centerColor="#E9EEE6"
        android:endColor="#DFE8E0" />
</shape>
""", encoding="utf-8")

v31_styles = resource_root / "values-v31" / "styles.xml"
v31_styles.parent.mkdir(parents=True, exist_ok=True)
styles_xml = """<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <style name="AppTheme.NoActionBarLaunch">\n        <item name="android:windowSplashScreenBackground">#DFE8E0</item>\n        <item name="android:windowSplashScreenAnimatedIcon">@drawable/path28_splash_icon</item>\n        <item name="android:windowBackground">@drawable/path28_splash_background</item>\n    </style>\n</resources>\n"""
v31_styles.write_text(styles_xml, encoding="utf-8")

splash_files = list(resource_root.rglob("splash.png"))
if not splash_files:
    target = resource_root / "drawable" / "splash.png"
    target.parent.mkdir(parents=True, exist_ok=True)
    splash_files = [target]
for splash in splash_files:
    shutil.copyfile(branded_splash, splash)

colors = resource_root / "values" / "colors.xml"
if colors.exists():
    source = colors.read_text(encoding="utf-8")
    source, count = re.subn(
        r'(<color\s+name="splashscreen_background"\s*>)[^<]*(</color>)',
        r'\g<1>#DFE8E0\g<2>', source
    )
    if count:
        colors.write_text(source, encoding="utf-8")
print(f"Installed branded artwork in {len(splash_files)} native splash resource(s); retained the animated in-app splash.")
