#!/usr/bin/env python3
"""
Nullholt Stage 0.5 Automated Scientific & Real-World Visual Reference Fetcher (v6.0)
Queries Wikimedia Commons API for real photos, anatomical/scientific cross-section
diagrams, and microscopic images, downloading clean PNG/JPG references into <out-dir>.

Usage:
  python3 fetch_refs.py --out ./project/refs --queries "human tooth diagram" "dental caries cross section"
"""
import argparse
import json
import os
import re
import urllib.parse
import urllib.request

UA = "NullholtPixelScienceBot/6.0 (educational micro-science reference lookup; https://nullholt.com)"


def api_get(params):
    url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    with open(dest, "wb") as f:
        f.write(data)
    return len(data)


def sanitize_name(title):
    base = title.replace("File:", "")
    base = re.sub(r"[^A-Za-z0-9._-]+", "_", base)
    return base[:64]


def main():
    ap = argparse.ArgumentParser(description="Fetch real Wikimedia Commons scientific visual references")
    ap.add_argument("--out", required=True, help="Output directory (e.g. ./project/refs)")
    ap.add_argument("--queries", nargs="+", required=True, help="Search queries (exterior, cross-section, micro)")
    ap.add_argument("--per-query", type=int, default=2, help="Max references per query (default 2)")
    ap.add_argument("--max-total", type=int, default=6, help="Max total references to download (default 6)")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    seen = set()
    saved = []

    for q in args.queries:
        if len(saved) >= args.max_total:
            break
        print(f"[Stage 0.5] Searching Wikimedia Commons: {q!r}")
        res = api_get({
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrsearch": q,
            "gsrnamespace": "6",
            "gsrlimit": str(max(6, args.per_query * 3)),
            "prop": "imageinfo",
            "iiprop": "url|mime|size",
            "iiurlwidth": "1200"
        })
        pages = list(res.get("query", {}).get("pages", {}).values())
        pages.sort(key=lambda p: p.get("index", 999))
        taken = 0
        for p in pages:
            if taken >= args.per_query or len(saved) >= args.max_total:
                break
            title = p.get("title", "")
            if title in seen:
                continue
            infos = p.get("imageinfo") or []
            if not infos:
                continue
            ii = infos[0]
            mime = ii.get("mime", "")
            if not any(k in mime for k in ("image/png", "image/jpeg", "image/svg")):
                continue
            dl_url = ii.get("thumburl") or ii.get("url")
            if not dl_url:
                continue
            ext = ".png" if ("svg" in mime or "png" in mime) else ".jpg"
            idx = len(saved) + 1
            fname = f"ref_{idx}_{sanitize_name(title)}"
            if not fname.lower().endswith((".png", ".jpg", ".jpeg")):
                fname += ext
            dest = os.path.join(args.out, fname)
            try:
                nbytes = download_file(dl_url, dest)
                if nbytes < 4000:
                    os.remove(dest)
                    continue
                seen.add(title)
                saved.append({
                    "index": idx,
                    "query": q,
                    "title": title,
                    "mime": mime,
                    "url": dl_url,
                    "file": fname,
                    "bytes": nbytes
                })
                taken += 1
                print(f"  Saved {fname} ({nbytes // 1024} KB)")
            except Exception as exc:
                print(f"  Skipped {title}: {exc}")

    meta_path = os.path.join(args.out, "wiki_meta.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump({"references": saved}, f, indent=2)
    print(f"[Stage 0.5] Done: {len(saved)} visual references saved in {args.out}")


if __name__ == "__main__":
    main()
