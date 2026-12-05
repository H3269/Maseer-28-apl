#!/usr/bin/env python3
"""Make the Android-native launch handoff completely blank and transparent."""
from pathlib import Path
import re
import sys

resource_root = Path(sys.argv[1] if len(sys.argv) > 1 else "android/app/src/main/res")
if not resource_root.is_dir():
    raise SystemExit(f"Android resources not found: {resource_root}")

# Remove every image/drawable previously generated specifically for the
# native splash. The app's HTML loading screen and launcher icon are separate.
for pattern in ("path28_splash*.png", "splash.png"):
    for asset in resource_root.rglob(pattern):
        asset.unlink()

gradient_background = resource_root / "drawable" / "path28_splash_background.xml"
if gradient_background.exists():
    gradient_background.unlink()

# Android 12+ system splash: transparent background and no animated icon.
v31_styles = resource_root / "values-v31" / "styles.xml"
v31_styles.parent.mkdir(parents=True, exist_ok=True)
v31_styles.write_text("""<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBarLaunch">
        <item name="android:windowSplashScreenBackground">@android:color/transparent</item>
        <item name="android:windowSplashScreenAnimatedIcon">@null</item>
        <item name="android:windowBackground">@android:color/transparent</item>
    </style>
</resources>
""", encoding="utf-8")

# Pre-Android 12 Capacitor splash themes use this color resource.
colors = resource_root / "values" / "colors.xml"
if colors.exists():
    source = colors.read_text(encoding="utf-8")
    source, count = re.subn(
        r'(<color\s+name="splashscreen_background"\s*>)[^<]*(</color>)',
        r'\g<1>#00000000\g<2>', source
    )
    if count:
        colors.write_text(source, encoding="utf-8")

print("Removed native splash images and set the Android-native launch screen to transparent with no logo.")
