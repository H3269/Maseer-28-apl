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
if not branded_splash.is_file() or branded_splash.stat().st_size < 1024:
    raise SystemExit("Branded Path 28 splash artwork was not generated")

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
        r'(<color\\s+name=["\\']splashscreen_background["\\']\\s*>)[^<]*(</color>)',
        r'\\g<1>#E9EEE6\\g<2>', source
    )
    if count:
        colors.write_text(source, encoding="utf-8")
print(f"Installed branded artwork in {len(splash_files)} native splash resource(s); retained the animated in-app splash.")
