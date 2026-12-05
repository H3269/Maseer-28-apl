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
    """Return a valid 1x1 fully transparent RGBA PNG for referenced splash resources."""
    header = struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)
    pixel = zlib.compress(b"\x00\x00\x00\x00\x00")
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", header)
        + png_chunk(b"IDAT", pixel)
        + png_chunk(b"IEND", b"")
    )


TRANSPARENT_SPLASH_PNG = transparent_png()

# Remove any separately generated splash-only artwork. Keep Capacitor's
# drawable/splash.png resource present, because its generated theme references
# @drawable/splash even when the image itself must be visually blank.
for asset in resource_root.rglob("path28_splash*.png"):
    asset.unlink()

for asset in resource_root.rglob("splash.png"):
    asset.write_bytes(TRANSPARENT_SPLASH_PNG)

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
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/splash</item>
        <item name="android:windowSplashScreenIconBackgroundColor">@android:color/transparent</item>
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

print("Removed branded native splash artwork and retained transparent placeholders for Android splash resources.")
