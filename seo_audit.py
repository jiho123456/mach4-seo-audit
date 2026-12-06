#!/usr/bin/env python3
"""
seo_audit.py — 공개 페이지만으로 기술 SEO·성능 기초를 측정하는 스크립트
사용법:
    python3 seo_audit.py https://example.com [--pages / /about /contact] [--out result.json]

원칙:
- 로그인·결제·비공개 페이지는 건드리지 않는다.
- 측정값만 출력한다. 추정은 'estimated'로 표시한다.
- 표준 라이브러리만 사용한다(설치 불필요).
"""
import sys, re, json, time, gzip, io, argparse, statistics
import urllib.request, urllib.error, urllib.parse
from html import unescape

UA = "Mozilla/5.0 (compatible; SEOAudit/1.0; +contact via site owner)"

def fetch(url, timeout=25, samples=1):
    """(status, headers, body_bytes, timings) 반환. 리다이렉트는 따라간다."""
    timings = []
    last = None
    for _ in range(samples):
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                ttfb = time.time() - t0
                hdrs = dict(r.headers)
                status = r.status
                final = r.geturl()
        except urllib.error.HTTPError as e:
            raw = e.read() if e.fp else b""
            hdrs = dict(e.headers or {})
            status = e.code
            final = url
            ttfb = time.time() - t0
        except Exception as e:
            return None, {}, b"", {"error": str(e)}
        enc = (hdrs.get("Content-Encoding") or "").lower()
        body = raw
        if enc == "gzip":
            try:
                body = gzip.decompress(raw)
            except Exception:
                pass
        timings.append(ttfb)
        last = (status, hdrs, body, final, len(raw))
    status, hdrs, body, final, wire = last
    return status, hdrs, body, {
        "ttfb_s": round(statistics.median(timings), 3),
        "ttfb_samples": [round(t, 3) for t in timings],
        "wire_bytes": wire,
        "decoded_bytes": len(body),
        "final_url": final,
        "content_encoding": hdrs.get("Content-Encoding"),
    }

def text_of(html):
    h = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", html)
    h = re.sub(r"(?s)<[^>]+>", " ", h)
    return re.sub(r"\s+", " ", unescape(h)).strip()

def tag_attr(tag, name):
    m = re.search(r'%s\s*=\s*"([^"]*)"' % re.escape(name), tag, re.I)
    if not m:
        m = re.search(r"%s\s*=\s*'([^']*)'" % re.escape(name), tag, re.I)
    return m.group(1) if m else None

def audit_page(base, path):
    url = urllib.parse.urljoin(base, path)
    status, hdrs, body, timing = fetch(url, samples=3)
    out = {"url": url, "path": path, "status": status, **timing}
    if status is None:
        return out
    html = body.decode("utf-8", "ignore")
    head = html.split("</head>")[0] if "</head>" in html else html[:20000]

    def meta(pattern):
        m = re.search(pattern, head, re.I | re.S)
        return unescape(m.group(1)).strip() if m else None

    title = meta(r"<title[^>]*>(.*?)</title>")
    desc_name = meta(r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)')
    if not desc_name:
        desc_name = meta(r'<meta[^>]+content=["\']([^"\']*)["\'][^>]+name=["\']description')
    og_title = meta(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']*)')
    og_desc = meta(r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']*)')
    og_img = meta(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']*)')
    og_url = meta(r'<meta[^>]+property=["\']og:url["\'][^>]+content=["\']([^"\']*)')
    og_locale = meta(r'<meta[^>]+property=["\']og:locale["\'][^>]+content=["\']([^"\']*)')
    twitter = meta(r'<meta[^>]+name=["\']twitter:card["\'][^>]+content=["\']([^"\']*)')
    robots = meta(r'<meta[^>]+name=["\']robots["\'][^>]+content=["\']([^"\']*)')
    lang = meta(r"<html[^>]+lang=[\"']([^\"']+)")
    canonical = meta(r'<link[^>]+rel=["\']canonical["\'][^>]+href=["\']([^"\']*)')
    hreflang = re.findall(r'<link[^>]+hreflang=["\']([^"\']+)["\'][^>]*>', head, re.I)
    viewport = meta(r'<meta[^>]+name=["\']viewport["\'][^>]+content=["\']([^"\']*)')
    jsonld = len(re.findall(r'<script[^>]+application/ld\+json', html, re.I))

    imgs = re.findall(r"<img\b[^>]*>", html, re.I)
    imgs_no_alt = [i for i in imgs if tag_attr(i, "alt") in (None, )]
    imgs_empty_alt = [i for i in imgs if tag_attr(i, "alt") == ""]
    imgs_no_dims = [i for i in imgs if not (tag_attr(i, "width") and tag_attr(i, "height"))]
    imgs_lazy = [i for i in imgs if (tag_attr(i, "loading") or "").lower() == "lazy"]

    h1 = len(re.findall(r"<h1\b", html, re.I))
    h2 = len(re.findall(r"<h2\b", html, re.I))
    h3 = len(re.findall(r"<h3\b", html, re.I))
    links = re.findall(r'<a\b[^>]*href=["\']([^"\']+)["\']', html, re.I)
    internal = [l for l in links if l.startswith("/") or base in l]
    external = [l for l in links if l.startswith("http") and base not in l]
    body_text = text_of(html)

    out.update({
        "title": title, "title_len": len(title or ""),
        "description": desc_name, "description_len": len(desc_name or ""),
        "description_equals_title": bool(desc_name and title and desc_name.strip() == title.strip()),
        "lang": lang, "canonical": canonical, "hreflang": hreflang,
        "og_title": og_title, "og_description": og_desc, "og_image": og_img,
        "og_url": og_url, "og_locale": og_locale, "twitter_card": twitter,
        "robots_meta": robots, "viewport": viewport, "jsonld_blocks": jsonld,
        "h1_count": h1, "h2_count": h2, "h3_count": h3,
        "images": len(imgs), "images_missing_alt": len(imgs_no_alt),
        "images_empty_alt": len(imgs_empty_alt), "images_missing_dimensions": len(imgs_no_dims),
        "images_lazy": len(imgs_lazy),
        "internal_links": len(internal), "external_links": len(external),
        "text_chars": len(body_text),
    })

    # 자산 크기 (JS/CSS)
    assets = []
    for m in re.finditer(r'<(script|link)\b[^>]*>', head, re.I):
        tag = m.group(0)
        if m.group(1).lower() == "script":
            u = tag_attr(tag, "src")
        else:
            rel = (tag_attr(tag, "rel") or "").lower()
            u = tag_attr(tag, "href") if rel in ("stylesheet", "preload", "modulepreload") else None
        if not u:
            continue
        full = urllib.parse.urljoin(url, u)
        s, h, b, t = fetch(full, samples=1)
        assets.append({
            "url": full, "status": s,
            "decoded_bytes": len(b) if b else 0,
            "wire_bytes": t.get("wire_bytes") if isinstance(t, dict) else None,
            "content_encoding": (h.get("Content-Encoding") if h else None),
            "cache_control": (h.get("Cache-Control") if h else None),
        })
    out["assets"] = assets
    out["assets_decoded_total"] = sum(a["decoded_bytes"] for a in assets)
    return out

def check_robots_sitemap(base):
    out = {}
    for name in ("robots.txt", "sitemap.xml"):
        url = urllib.parse.urljoin(base, "/" + name)
        status, hdrs, body, timing = fetch(url, samples=1)
        rec = {"url": url, "status": status}
        if status == 200:
            txt = body.decode("utf-8", "ignore")
            rec["bytes"] = len(body)
            rec["content_type"] = (hdrs.get("Content-Type") or "")
            if name == "robots.txt":
                rec["has_sitemap_directive"] = "sitemap:" in txt.lower()
                rec["disallow_all"] = bool(re.search(r"(?im)^\s*user-agent:\s*\*.*?^\s*disallow:\s*/\s*$", txt))
            else:
                rec["url_count"] = len(re.findall(r"<loc>", txt))
        out[name] = rec
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("--pages", nargs="*", default=["/"])
    ap.add_argument("--out", default="audit_result.json")
    a = ap.parse_args()
    base = a.url.rstrip("/")
    result = {"base": base, "checked_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
              "robots_sitemap": check_robots_sitemap(base), "pages": []}
    for p in a.pages:
        result["pages"].append(audit_page(base, p))
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)

    # 사람이 읽는 요약
    print(f"# {base} — {result['checked_at']}")
    for k, v in result["robots_sitemap"].items():
        print(f"{k:12s} status={v['status']}" + (f" sitemap지시={'예' if v.get('has_sitemap_directive') else '아니오'}" if k == "robots.txt" else ""))
    for pg in result["pages"]:
        print(f"\n[{pg['path']}] status={pg['status']} TTFB={pg.get('ttfb_s')}s")
        print(f"  title({pg.get('title_len')}): {pg.get('title')}")
        print(f"  desc({pg.get('description_len')}) 중복={pg.get('description_equals_title')} | lang={pg.get('lang')} canonical={'있음' if pg.get('canonical') else '없음'} hreflang={len(pg.get('hreflang') or [])} JSON-LD={pg.get('jsonld_blocks')}")
        print(f"  h1={pg.get('h1_count')} imgs={pg.get('images')} (alt없음 {pg.get('images_missing_alt')}, 크기없음 {pg.get('images_missing_dimensions')}) 본문={pg.get('text_chars')}자")
        print(f"  자산 {len(pg.get('assets', []))}개 / 합계 {pg.get('assets_decoded_total', 0):,} B")
    print(f"\n저장: {a.out}")

if __name__ == "__main__":
    main()
