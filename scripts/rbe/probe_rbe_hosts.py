import re
import json
import urllib.request
import urllib.error
from pathlib import Path
from collections import defaultdict

REPO_ROOT = Path(__file__).resolve().parent.parent
RBE_DIR = REPO_ROOT / "RBE MOCKS"

TARGET_HOSTS = {
    "static-appxdb-v2.akamai.net.in": [],
    "appx-db.akamai.net.in": [],
    "appxcontent.kaxa.in": []
}

files = sorted(RBE_DIR.glob("*.html"))
URL_PATTERN = re.compile(r'https?://([^\s"\'<>]+)')

for f in files:
    content = f.read_text(encoding="utf-8", errors="ignore")
    for m in URL_PATTERN.finditer(content):
        url = m.group(0)
        host = url.split("://")[1].split("/")[0].lower()
        if host in TARGET_HOSTS and len(TARGET_HOSTS[host]) < 50:
            if url not in TARGET_HOSTS[host]:
                TARGET_HOSTS[host].append(url)
    if all(len(urls) >= 50 for urls in TARGET_HOSTS.values()):
        break

print(f"Collected URLs to probe:")
for host, urls in TARGET_HOSTS.items():
    print(f"  {host}: {len(urls)} URLs")

probe_results = {}
headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

for host, urls in TARGET_HOSTS.items():
    print(f"\nProbing {host} ({len(urls)} URLs)...")
    status_counts = defaultdict(int)
    content_types = defaultdict(int)
    errors = []
    
    for url in urls:
        # Try HEAD first, fallback to GET (range 0-1024)
        req = urllib.request.Request(url, headers=headers)
        req.get_method = lambda: "HEAD"
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                status = resp.status
                ct = resp.headers.get("Content-Type", "unknown")
                status_counts[status] += 1
                content_types[ct] += 1
        except urllib.error.HTTPError as e:
            if e.code == 405: # Method Not Allowed, try GET
                try:
                    req_get = urllib.request.Request(url, headers=headers)
                    with urllib.request.urlopen(req_get, timeout=5) as resp:
                        status = resp.status
                        ct = resp.headers.get("Content-Type", "unknown")
                        status_counts[status] += 1
                        content_types[ct] += 1
                except urllib.error.HTTPError as e2:
                    status_counts[e2.code] += 1
                    errors.append((url, e2.code, str(e2.reason)))
                except Exception as e2:
                    status_counts[f"err_{type(e2).__name__}"] += 1
                    errors.append((url, 0, str(e2)))
            else:
                status_counts[e.code] += 1
                errors.append((url, e.code, str(e.reason)))
        except Exception as e:
            status_counts[f"err_{type(e).__name__}"] += 1
            errors.append((url, 0, str(e)))

    probe_results[host] = {
        "tested": len(urls),
        "status_counts": dict(status_counts),
        "content_types": dict(content_types),
        "errors": errors[:5]
    }
    print(f"  Result for {host}: statuses={dict(status_counts)}, types={dict(content_types)}")

# Save probe report
with open(REPO_ROOT / "ingestion" / "reports" / "rbe_host_probe_results.json", "w", encoding="utf-8") as f_out:
    json.dump(probe_results, f_out, indent=2)

print("\nProbe complete! Saved to ingestion/reports/rbe_host_probe_results.json")
