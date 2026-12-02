#!/usr/bin/env python3
"""Build LeapPulse (零脉) brand icons, vendor Apache ECharts 5, and compile Tailwind CSS."""
from __future__ import annotations

import io
import os
import pathlib
import shutil
import subprocess
import sys
import tarfile
import urllib.request

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATIC = ROOT / "web" / "static"
VENDOR = STATIC / "vendor"
STYLES = ROOT / "web" / "styles"

LEAPPULSE_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="lpGrad" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0d9488"/>
      <stop offset="100%" stop-color="#10b981"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#lpGrad)"/>
  <path d="M12 34h10.5l4.2-11.5 6.8 21 5.2-14.5 3.6 5H52" stroke="#ffffff" stroke-width="4.5"
        stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="52" cy="34" r="2.8" fill="#ffffff"/>
</svg>
"""


def generate_icons() -> None:
    STATIC.mkdir(parents=True, exist_ok=True)
    svg_path = STATIC / "leappulse-icon.svg"
    svg_path.write_text(LEAPPULSE_SVG, encoding="utf-8")
    (STATIC / "mate-icon.svg").write_text(LEAPPULSE_SVG, encoding="utf-8")

    # Render high-res supersampled square icon (opaque square for iOS apple-touch-icon & PWA)
    for size in (180, 192, 512):
        scale = 4
        S = size * scale
        img = Image.new("RGBA", (S, S), (13, 148, 136, 255))
        draw = ImageDraw.Draw(img)
        # Subtle vertical/diagonal gradient
        for y in range(S):
            t = y / max(1, S - 1)
            r = int(13 + (16 - 13) * t)
            g = int(148 + (185 - 148) * t)
            b = int(136 + (129 - 136) * t)
            draw.line([(0, y), (S, y)], fill=(r, g, b, 255))

        # Pulse polyline scaled to 64x64 viewBox
        k = S / 64.0
        pts = [
            (12 * k, 34 * k),
            (22.5 * k, 34 * k),
            (26.7 * k, 22.5 * k),
            (33.5 * k, 43.5 * k),
            (38.7 * k, 29 * k),
            (42.3 * k, 34 * k),
            (52 * k, 34 * k),
        ]
        w = max(2, int(round(4.5 * k)))
        draw.line(pts, fill=(255, 255, 255, 255), width=w, joint="curve")
        # Round caps & end node
        cap_r = w / 2.0
        for px, py in pts:
            draw.ellipse((px - cap_r, py - cap_r, px + cap_r, py + cap_r), fill=(255, 255, 255, 255))
        node_r = 3.0 * k
        nx, ny = pts[-1]
        draw.ellipse((nx - node_r, ny - node_r, nx + node_r, ny + node_r), fill=(255, 255, 255, 255))

        out = img.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        out.save(STATIC / f"leappulse-icon-{size}.png", format="PNG", optimize=True)
        print(f"Generated leappulse-icon-{size}.png ({size}x{size})")


def fetch_echarts() -> None:
    VENDOR.mkdir(parents=True, exist_ok=True)
    target = VENDOR / "echarts.min.js"
    if target.exists() and target.stat().st_size > 200_000:
        print(f"ECharts already present: {target} ({target.stat().st_size} bytes)")
        return

    urls = [
        "https://registry.npmmirror.com/echarts/-/echarts-5.6.0.tgz",
        "https://registry.npmjs.org/echarts/-/echarts-5.6.0.tgz",
    ]
    for url in urls:
        try:
            print(f"Downloading ECharts 5.6.0 from {url} ...")
            req = urllib.request.Request(url, headers={"User-Agent": "LeapPulse-AssetBuilder/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read()
            with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tf:
                member = tf.getmember("package/dist/echarts.min.js")
                f = tf.extractfile(member)
                assert f is not None
                data = f.read()
            target.write_bytes(data)
            print(f"Saved {target} ({len(data)} bytes)")
            return
        except Exception as exc:
            print(f"Failed {url}: {exc}")

    # Direct CDN fallback
    for cdn in (
        "https://cdn.staticfile.net/echarts/5.6.0/echarts.min.js",
        "https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js",
    ):
        try:
            print(f"Downloading ECharts 5.6.0 from {cdn} ...")
            req = urllib.request.Request(cdn, headers={"User-Agent": "LeapPulse-AssetBuilder/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            if len(data) > 200_000:
                target.write_bytes(data)
                print(f"Saved {target} ({len(data)} bytes)")
                return
        except Exception as exc:
            print(f"Failed {cdn}: {exc}")

    raise RuntimeError("Could not download echarts.min.js from any mirror")


def compile_css() -> None:
    input_css = STYLES / "input.css"
    output_css = STATIC / "leappulse.css"
    if not input_css.exists():
        print(f"Skipping CSS compile (not yet created: {input_css})")
        return
    try:
        import pytailwindcss
    except ImportError:
        print("Installing pytailwindcss into current venv...")
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "pytailwindcss"])
    cmd = [
        sys.executable,
        "-m",
        "pytailwindcss",
        "-i",
        str(input_css),
        "-o",
        str(output_css),
        "--minify",
    ]
    print("Compiling Tailwind CSS:", " ".join(cmd))
    subprocess.check_call(cmd, cwd=str(ROOT))
    print(f"Compiled {output_css} ({output_css.stat().st_size} bytes)")


if __name__ == "__main__":
    only = set(sys.argv[1:])
    if not only or "icons" in only:
        generate_icons()
    if not only or "echarts" in only:
        fetch_echarts()
    if not only or "css" in only:
        compile_css()
