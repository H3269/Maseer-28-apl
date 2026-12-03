#!/usr/bin/env python3
"""Make Capacitor's mandatory native launch surface visually blend into Path 28's in-app splash."""
from pathlib import Path
import re
import struct
import zlib
import sys

resource_root = Path(sys.argv[1] if len(sys.argv) > 1 else "android/app/src/main/res")
if not resource_root.is_dir():
    raise SystemExit(f"Android resources not found: {resource_root}")

# Solid #E9EEE6 is the edge tone of the intended Path 28 loading gradient.
rgba = bytes((233, 238, 230, 255))
def chunk(kind: bytes, data: bytes) -> bytes:
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xffffffff)

png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">2I5B", 1, 1, 8, 6, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(b"\x00" + rgba))
       + chunk(b"IEND", b""))

splash_files = list(resource_root.rglob("splash.png"))
if not splash_files:
    raise SystemExit("Capacitor splash.png resource was not generated")
for splash in splash_files:
    splash.write_bytes(png)

colors = resource_root / "values" / "colors.xml"
if colors.exists():
    source = colors.read_text(encoding="utf-8")
    source, count = re.subn(
        r'(<color\s+name=["\']splashscreen_background["\']\s*>)[^<]*(</color>)',
        r'\g<1>#E9EEE6\g<2>', source
    )
    if count:
        colors.write_text(source, encoding="utf-8")
print(f"Neutralized {len(splash_files)} native splash drawable(s); retained the in-app animated splash.")
