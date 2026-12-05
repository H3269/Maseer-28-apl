#!/usr/bin/env python3
"""Make the Android-native launch handoff completely blank and transparent."""
from pathlib import Path
import re
import struct
import sys
import zlib

resource_root = Path(sys.argv[1] if len(sys.argv) > 1 else "android/app/src/main/res")
if not resource_root.is_dir():
    raise SystemExit(f"Android resources not found: {resource_root}")


def png_chunk(kind: bytes, data: bytes) -> bytes:
    payload = kind + data
    return struct.pack(">I", len(data)) + payload + struct.pack(">I", zlib.crc32(payload) & 0xFFFFFFFF)


def transparent_png() -> bytes:
    header = struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", header)
        + png_chunk(b"IDAT", zlib.compress(b"\x00\x00\x00\x00\x00"))
        + png_chunk(b"IEND", b"")
    )


def configure_launch_theme(styles_path: Path, *, platform_api_31: bool) -> None:
    """Override both AndroidX compatibility and Android 12+ splash attributes."""
    styles_path.parent.mkdir(parents=True, exist_ok=True)
    if styles_path.exists():
        styles = styles_path.read_text(encoding="utf-8")
    else:
        styles = '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n'

    pattern = re.compile(
        r'(<style\b(?=[^>]*\bname="AppTheme\.NoActionBarLaunch")[^>]*>)([\s\S]*?)(</style>)'
    )
    match = pattern.search(styles)
    if match:
        opening, body, closing = match.groups()
        if not re.search(r'\bparent\s*=', opening):
            opening = opening[:-1] + ' parent="Theme.SplashScreen">'
    else:
        opening = '<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">'
        body = ""
        closing = "</style>"
        styles = styles.replace("</resources>", opening + "\n" + closing + "\n</resources>")

    # Remove prior values (including Capacitor's splash bitmap and any launcher
    # fallback) before inserting one authoritative, transparent configuration.
    attrs = (
        "android:background",
        "android:windowBackground",
        "windowBackground",
        "windowSplashScreenBackground",
        "windowSplashScreenAnimatedIcon",
        "windowSplashScreenIconBackgroundColor",
        "windowSplashScreenBrandingImage",
        "android:windowSplashScreenBackground",
        "android:windowSplashScreenAnimatedIcon",
        "android:windowSplashScreenIconBackgroundColor",
        "android:windowSplashScreenBrandingImage",
        "postSplashScreenTheme",
    )
    for attr in attrs:
        body = re.sub(
            rf'\s*<item\s+name="{re.escape(attr)}">[\s\S]*?</item>',
            "",
            body,
        )

    if platform_api_31:
        body += """
        <item name="android:windowSplashScreenBackground">@android:color/transparent</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/path28_transparent_splash_icon</item>
        <item name="android:windowSplashScreenIconBackgroundColor">@android:color/transparent</item>
        <item name="android:windowSplashScreenBrandingImage">@drawable/path28_transparent_splash_icon</item>
        <item name="android:windowBackground">@android:color/transparent</item>
        <item name="android:background">@android:color/transparent</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
"""
    else:
        # AndroidX defines these unprefixed attributes for its pre-12
        # compatibility splash. Its default icon is sym_def_app_icon; override
        # that fallback explicitly rather than relying on a transparent bitmap.
        body += """
        <item name="windowSplashScreenBackground">@android:color/transparent</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/path28_transparent_splash_icon</item>
        <item name="windowSplashScreenIconBackgroundColor">@android:color/transparent</item>
        <item name="windowSplashScreenBrandingImage">@drawable/path28_transparent_splash_icon</item>
        <item name="android:windowBackground">@android:color/transparent</item>
        <item name="android:background">@android:color/transparent</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
"""
    if match:
        styles = styles[:match.start()] + opening + body + closing + styles[match.end():]
    else:
        styles = styles.replace(opening + "\n" + closing, opening + body + closing)

    styles_path.write_text(styles, encoding="utf-8")


for asset in resource_root.rglob("path28_splash*.png"):
    asset.unlink()

# A real Drawable resource is used instead of @null: AndroidX and Android 12+
# must never fall back to the application icon or sym_def_app_icon.
transparent_icon = resource_root / "drawable" / "path28_transparent_splash_icon.xml"
transparent_icon.parent.mkdir(parents=True, exist_ok=True)
transparent_icon.write_text("""<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <size android:width="1dp" android:height="1dp" />
    <solid android:color="#00000000" />
</shape>
""", encoding="utf-8")

# Capacitor's base theme is used by Android 11 and older. AndroidX's
# Theme.SplashScreen defaults windowSplashScreenAnimatedIcon to
# @android:drawable/sym_def_app_icon on this path, so override its *unprefixed*
# compatibility attributes as well as the platform attributes below.
configure_launch_theme(resource_root / "values" / "styles.xml", platform_api_31=False)
configure_launch_theme(resource_root / "values-v31" / "styles.xml", platform_api_31=True)

# Pre-Android 12 Capacitor splash themes also reference this background color.
colors = resource_root / "values" / "colors.xml"
if colors.exists():
    source = colors.read_text(encoding="utf-8")
    source, count = re.subn(
        r'(<color\s+name="splashscreen_background"\s*>)[^<]*(</color>)',
        r'\g<1>#00000000\g<2>', source
    )
    if count:
        colors.write_text(source, encoding="utf-8")

# Keep Capacitor's referenced bitmap resource present but completely invisible.
for asset in resource_root.rglob("splash.png"):
    asset.write_bytes(transparent_png())

print("Configured transparent AndroidX compatibility and Android 12+ splash themes; launcher and web loading assets are untouched.")
