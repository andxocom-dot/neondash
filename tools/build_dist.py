#!/usr/bin/env python3
"""Build the CrazyGames upload package.

Creates dist/neondash-crazygames.zip with the game at the archive root
(index.html + src/* + favicon.svg) and verifies the build is clean:
no AdSense, no external links, no analytics, no dev leftovers.
"""

import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
OUT = os.path.join(DIST, "neondash-crazygames.zip")

FILES = [
    "index.html",
    "favicon.svg",
    "src/styles.css",
    "src/game.js",
    "src/sdk.js",
    "src/audio.js",
    "src/i18n.js",
    "src/locales/en.js",
    "src/locales/ko.js",
    "src/ships.js",
    "src/store.js",
]

# Anything matching these is a submission blocker.
FORBIDDEN = [
    r"adsbygoogle",
    r"googlesyndication",
    r"google-analytics",
    r"googletagmanager",
    r"andxo\.com",
    r"andxocom",
    r"github\.io",
    r"localhost",
]

ALLOWED_URLS = [
    r"^https://sdk\.crazygames\.com/crazygames-sdk-v3\.js$",
    r"^http://www\.w3\.org/2000/svg$",
]
ALLOWED_URL = re.compile("|".join("(?:%s)" % u for u in ALLOWED_URLS))


def fail(msg):
    print("BUILD FAILED:", msg)
    sys.exit(1)


def main():
    if not os.path.isdir(DIST):
        os.makedirs(DIST, exist_ok=True)

    missing = [f for f in FILES if not os.path.isfile(os.path.join(ROOT, f))]
    if missing:
        fail("missing files: " + ", ".join(missing))

    # ---- lint the payload ----
    problems = []
    for f in FILES:
        path = os.path.join(ROOT, f)
        text = open(path, encoding="utf-8").read()
        for pat in FORBIDDEN:
            for m in re.finditer(pat, text, re.I):
                line = text.count("\n", 0, m.start()) + 1
                problems.append(f"{f}:{line}: forbidden '{pat}'")
        for url in re.findall(r"https?://[^\s\"'<>)]+", text):
            if not ALLOWED_URL.match(url):
                problems.append(f"{f}: external url {url}")
        if re.search(r"<a\s[^>]*href=", text, re.I):
            problems.append(f"{f}: contains an anchor tag")

    if problems:
        fail("\n  " + "\n  ".join(problems))

    # ---- write zip (deflated, game at archive root) ----
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in FILES:
            path = os.path.join(ROOT, f)
            data = open(path, "rb").read()
            if f == "src/game.js":
                text = data.decode("utf-8")
                cleaned = re.sub(r"\n\s*// expose for debugging[^\n]*\n[^\n]*__neondash[^\n]*\n", "\n", text)
                if "__neondash" in cleaned:
                    fail("debug hook could not be stripped from src/game.js")
                data = cleaned.encode("utf-8")
            z.writestr(f, data)

    size = os.path.getsize(OUT)
    raw = sum(os.path.getsize(os.path.join(ROOT, f)) for f in FILES)
    print(f"built {os.path.relpath(OUT, ROOT)}")
    print(f"  files: {len(FILES)}  raw: {raw/1024:.1f} KiB  zip: {size/1024:.1f} KiB")
    print(f"  limit: 20 MiB -> {'OK' if size < 20*1024*1024 else 'TOO BIG'}")
    if size >= 20 * 1024 * 1024:
        sys.exit(1)


if __name__ == "__main__":
    main()
