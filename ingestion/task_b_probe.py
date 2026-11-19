import sqlite3, re, time, socket, urllib.request, urllib.error, ssl, json
from urllib.parse import urlparse

# Connect to content.db to grab 5 URLs for each host
conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()

hosts = [
    'www.thepunditsofficial.in',
    'thepunditstesting.hranker.com',
    'englishmadhyam.info'
]

host_urls = {h: [] for h in hosts}

c.execute("SELECT question_en, question_hi, options_json, solution_html FROM questions")
for r in c:
    for h in hosts:
        if len(host_urls[h]) >= 5:
            continue
        for fld in r:
            if not fld or h not in fld:
                continue
            matches = re.findall(r'https?://' + re.escape(h) + r'[^\s"\'<>]+', fld)
            for u in matches:
                # clean trailing punctuation
                u = u.rstrip('.,;)]}')
                if u not in host_urls[h]:
                    host_urls[h].append(u)
                    if len(host_urls[h]) >= 5:
                        break

print("Found URLs to probe:")
for h in hosts:
    print(f"\n{h} ({len(host_urls[h])} URLs):")
    for u in host_urls[h]:
        print(" ", u)

# Unverified SSL context to handle certificate quirks
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"

results = []

for h in hosts:
    print(f"\n--- Probing host: {h} ---")
    # Check DNS first
    try:
        ip = socket.gethostbyname(h)
        dns_res = f"Resolved to {ip}"
    except Exception as e:
        dns_res = f"DNS resolution failed: {e}"
    print(f"DNS Result for {h}: {dns_res}")
    
    origin = f"https://{h}/"
    
    for u in host_urls[h]:
        time.sleep(1.0) # serial 1 request/sec
        req = urllib.request.Request(
            u,
            headers={
                "User-Agent": ua,
                "Referer": origin,
                "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8"
            }
        )
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, context=ctx, timeout=10) as resp:
                elapsed = time.time() - t0
                body = resp.read()
                redirect_url = resp.geturl() if resp.geturl() != u else None
                status = resp.status
                content_type = resp.headers.get("Content-Type", "")
                res_entry = {
                    "url": u,
                    "host": h,
                    "dns": dns_res,
                    "status": status,
                    "redirect_to": redirect_url,
                    "body_size_bytes": len(body),
                    "content_type": content_type,
                    "elapsed_sec": round(elapsed, 2)
                }
                print(f"  {u} -> Status {status}, Size {len(body)} bytes, Redirect: {redirect_url}, Content-Type: {content_type}")
                results.append(res_entry)
        except urllib.error.HTTPError as e:
            elapsed = time.time() - t0
            body = e.read() if hasattr(e, 'read') else b""
            redirect_url = e.geturl() if hasattr(e, 'geturl') and e.geturl() != u else None
            res_entry = {
                "url": u,
                "host": h,
                "dns": dns_res,
                "status": e.code,
                "redirect_to": redirect_url,
                "body_size_bytes": len(body),
                "content_type": e.headers.get("Content-Type", "") if hasattr(e, 'headers') else "",
                "elapsed_sec": round(elapsed, 2)
            }
            print(f"  {u} -> HTTP {e.code}, Size {len(body)} bytes, Redirect: {redirect_url}")
            results.append(res_entry)
        except Exception as e:
            elapsed = time.time() - t0
            res_entry = {
                "url": u,
                "host": h,
                "dns": dns_res,
                "status": f"Error: {type(e).__name__}",
                "error": str(e),
                "redirect_to": None,
                "body_size_bytes": 0,
                "content_type": "",
                "elapsed_sec": round(elapsed, 2)
            }
            print(f"  {u} -> Error: {e}")
            results.append(res_entry)

with open("ingestion/reports/dead_hosts_probe_results.json", "w", encoding="utf-8") as f:
    json.dump(results, f, indent=2)

print("\nDone probing dead hosts.")
