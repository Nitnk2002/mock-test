#!/usr/bin/env python3
"""
Task 1: Read-only probe of 200 sampled media URLs across 7 hosts.
Strictly polite: 1 request per second, serial execution, no parallelism.
Tests HEAD (fallback GET if HEAD fails/disallowed), no-referrer headers.
"""

import sys
import json
import time
import urllib.request
import urllib.error
from pathlib import Path
from collections import defaultdict

SAMPLE_FILE = Path(__file__).resolve().parent / "sample_200_urls.json"
REPORT_FILE = Path(__file__).resolve().parent / "reports" / "sample_probe_results.json"

if not SAMPLE_FILE.exists():
    sys.exit(f"Sample file {SAMPLE_FILE} not found.")

with open(SAMPLE_FILE, 'r', encoding='utf-8') as f:
    sample_data = json.load(f)

# Flatten
all_urls = []
for host, urls in sample_data.items():
    for u in urls:
        all_urls.append((host, u))

print(f"Loaded {len(all_urls)} URLs across {len(sample_data)} hosts.")
print("Beginning polite probe (1 req/sec, serial, no referrer)...")

results = []
host_stats = defaultdict(lambda: {
    "total": 0,
    "success_200": 0,
    "redirect_3xx": 0,
    "forbidden_403": 0,
    "not_found_404": 0,
    "other_status": defaultdict(int),
    "content_types": defaultdict(int),
    "sizes": [],
    "methods_used": defaultdict(int),
    "errors": []
})

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

for idx, (host, url) in enumerate(all_urls, 1):
    stat = host_stats[host]
    stat["total"] += 1

    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        # Explicitly NO Referer header to test no-referrer policy
    }

    status_code = None
    content_type = None
    content_length = None
    method_used = "HEAD"
    error_msg = None

    # 1. Try HEAD request first
    req = urllib.request.Request(url, headers=headers, method="HEAD")
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            status_code = response.getcode()
            content_type = response.headers.get("Content-Type", "").split(";")[0].strip()
            cl = response.headers.get("Content-Length")
            if cl and cl.isdigit():
                content_length = int(cl)
    except urllib.error.HTTPError as e:
        status_code = e.code
        # If HEAD returned 405 Method Not Allowed or 403, try GET fallback
        if status_code in (403, 405, 501):
            method_used = "GET"
            req_get = urllib.request.Request(url, headers=headers, method="GET")
            try:
                with urllib.request.urlopen(req_get, timeout=10) as response_get:
                    status_code = response_get.getcode()
                    content_type = response_get.headers.get("Content-Type", "").split(";")[0].strip()
                    cl = response_get.headers.get("Content-Length")
                    if cl and cl.isdigit():
                        content_length = int(cl)
                    else:
                        # Read body to measure length if Content-Length header missing
                        body = response_get.read()
                        content_length = len(body)
            except urllib.error.HTTPError as e_get:
                status_code = e_get.code
                error_msg = f"HTTP {e_get.code}: {e_get.reason}"
            except Exception as e_get:
                error_msg = f"GET Exception: {str(e_get)}"
        else:
            error_msg = f"HTTP {e.code}: {e.reason}"
    except Exception as e:
        error_msg = f"HEAD Exception: {str(e)}"

    stat["methods_used"][method_used] += 1

    if status_code == 200:
        stat["success_200"] += 1
    elif status_code and 300 <= status_code < 400:
        stat["redirect_3xx"] += 1
    elif status_code == 403:
        stat["forbidden_403"] += 1
    elif status_code == 404:
        stat["not_found_404"] += 1
    elif status_code:
        stat["other_status"][status_code] += 1

    if content_type:
        stat["content_types"][content_type] += 1
    if content_length is not None:
        stat["sizes"].append(content_length)
    if error_msg:
        stat["errors"].append({"url": url, "error": error_msg, "status": status_code})

    res_entry = {
        "host": host,
        "url": url,
        "status": status_code,
        "method": method_used,
        "content_type": content_type,
        "size_bytes": content_length,
        "error": error_msg
    }
    results.append(res_entry)

    if idx % 10 == 0 or idx == len(all_urls):
        sz_str = f"{content_length} bytes" if content_length is not None else "no-size"
        print(f"  [{idx:3d}/{len(all_urls)}] {host[:25]:25s} -> HTTP {status_code} ({content_type or 'no-type'}, {sz_str})")

    # Polite rate limit: 1 request per second
    time.sleep(1.0)

REPORT_FILE.parent.mkdir(parents=True, exist_ok=True)
with open(REPORT_FILE, 'w', encoding='utf-8') as f:
    json.dump({
        "total_probed": len(results),
        "host_stats": {
            h: {
                "total": s["total"],
                "success_200": s["success_200"],
                "redirect_3xx": s["redirect_3xx"],
                "forbidden_403": s["forbidden_403"],
                "not_found_404": s["not_found_404"],
                "other_status": dict(s["other_status"]),
                "content_types": dict(s["content_types"]),
                "size_count": len(s["sizes"]),
                "size_min_bytes": min(s["sizes"]) if s["sizes"] else 0,
                "size_avg_bytes": round(sum(s["sizes"]) / len(s["sizes"]), 1) if s["sizes"] else 0,
                "size_median_bytes": sorted(s["sizes"])[len(s["sizes"])//2] if s["sizes"] else 0,
                "size_max_bytes": max(s["sizes"]) if s["sizes"] else 0,
                "methods_used": dict(s["methods_used"]),
                "sample_errors": s["errors"][:5]
            }
            for h, s in host_stats.items()
        },
        "raw_results": results
    }, f, indent=2)

print(f"\nProbe complete! Saved detailed results to {REPORT_FILE}")
