#!/usr/bin/env python3
"""Make the Android-native launch handoff completely blank and transparent."""
from pathlib import Path
import re
import sys

resource_root = Path(sys.argv[1] if len(sys.argv) > 1 else "android/app/src/main/res")
if not resource_root.is_dir():
    raise SystemExit(f"Android resources not found: {resource_root}")

# Remove separately generated splash-only artwork, but leave the app launcher
# icons untouched. Android 12+ must receive a valid transparent Drawable here:
# a missing/null splash icon can make the platform fall back to the app icon.
for asset in resource_root.rglob("path28_splash*.png"):
    asset.unlink()

transparent_icon = resource_root / "drawable" / "path28_transparent_splash_icon.xml"
transparent_icon.parent.mkdir(parents=True, exist_ok=True)
transparent_icon.write_text("""<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <size android:width="1dp" android:height="1dp" />
    <solid android:color="#00000000" />
</shape>
""", encoding="utf-8")

# Retain the generated Capacitor theme structure and parent. Replacing the
# whole styles-v31.xml can discard Theme.SplashScreen inheritance and cause
# Android to display its default application icon during the launch handoff.
v31_styles = resource_root / "values-v31" / "styles.xml"
v31_styles.parent.mkdir(parents=True, exist_ok=True)
if v31_styles.exists():
    styles = v31_styles.read_text(encoding="utf-8")
else:
    styles = '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n'

style_pattern = re.compile(
    r'(<style\\b(?=[^>]*\\bname="AppTheme\\.NoActionBarLaunch")[^>]*>)([\\s\\S]*?)(</style>)'
)
match = style_pattern.search(styles)
if match:
    opening, body, closing = match.groups()
else:
    opening = '<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">'
    body = ""
    closing = "</style>"
    if "</resources>" not in styles:
        styles = '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n'
    styles = styles.replace("</resources>", opening + "\\n" + body + closing + "\\n</resources>")

# Replace only the launch-splash properties, leaving the inherited launch
# theme and unrelated generated style attributes intact.
for attr in (
    "windowSplashScreenBackground",
    "windowSplashScreenAnimatedIcon",
    "windowSplashScreenIconBackgroundColor",
    "windowSplashScreenBrandingImage",
    "windowBackground",
    "postSplashScreenTheme",
):
    body = re.sub(
        rf'\\s*<item name="{attr}">[\\s\\S]*?</item>',
        "",
        body,
    )

body += """
        <item name="android:windowSplashScreenBackground">@android:color/transparent</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/path28_transparent_splash_icon</item>
        <item name="android:windowSplashScreenIconBackgroundColor">@android:color/transparent</item>
        <item name="android:windowSplashScreenBrandingImage">@drawable/path28_transparent_splash_icon</item>
        <item name="android:windowBackground">@android:color/transparent</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
"""
styles = styles[:match.start()] + opening + body + closing + styles[match.end():] if match else styles
v31_styles.write_text(styles, encoding="utf-8")

# Pre-Android 12 Capacitor splash themes use this color resource.
colors = resource_root / "values" / "colors.xml"
if colors.exists():
    source = colors.read_text(encoding="utf-8")
    source, count = re.subn(
        r'(<color\\s+name="splashscreen_background"\\s*>)[^<]*(</color>)',
        r'\\g<1>#00000000\\g<2>', source
    )
    if count:
        colors.write_text(source, encoding="utf-8")

# Ensure any bitmap splash reference remains visually empty on older Android.
for asset in resource_root.rglob("splash.png"):
    # A fully transparent PNG is retained for resource references used by
    # generated pre-Android-12 themes; launcher mipmaps are not touched.
    asset.write_bytes(
        bytes.fromhex(
            "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
            "0000000b49444154789c636000020000050001a5f645400000000049454e44ae426082"
        )
    )

print("Configured a transparent Android-native splash drawable while preserving the generated launch theme.")
