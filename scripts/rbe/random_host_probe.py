import os
import glob
import re
import random
import urllib.request
import urllib.error
from urllib.parse import urlparse
import json

rbe_dir = "RBE MOCKS"
files = glob.glob(f"{rbe_dir}/**/*.html", recursive=True) + glob.glob(f"{rbe_dir}/*.html")
print(f"Scanning {len(files)} RBE HTML files for image URLs...")

url_pattern = re.compile(r'https?://(?:static-appxdb-v2\.akamai\.net\.in|appx-db\.akamai\.net\.in|appxcontent\.kaxa\.in)[^\s"\'<>)]+')

urls_by_host = {
    'static-appxdb-v2.akamai.net.in': set(),
    'appx-db.akamai.net.in': set(),
    'appxcontent.kaxa.in': set()
}

for fpath in files:
    try:
        with open(fpath, 'r', encoding='utf-8', errors='ignore') as f:
            text = f.read()
        for u in url_pattern.findall(text):
            parsed = urlparse(u)
            host = parsed.netloc.lower()
            if host in urls_by_host:
                urls_by_host[host].add(u)
    except Exception as e:
        pass

print("\n--- Image URLs Discovered Across All RBE Files ---")
for host, u_set in urls_by_host.items():
    print(f"  {host}: {len(u_set)} distinct URLs")

# Pick 50 random URLs per host
random.seed(12345)
sampled_by_host = {}
for host, u_set in urls_by_host.items():
    u_list = sorted(list(u_set))
    if len(u_list) <= 50:
        sampled_by_host[host] = u_list
    else:
        sampled_by_host[host] = random.sample(u_list, 50)

print(f"\nProbing {sum(len(s) for s in sampled_by_host.values())} randomly sampled URLs...")

probe_results = {}
headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
}

for host, urls in sampled_by_host.items():
    print(f"\nProbing {len(urls)} URLs on {host}...")
    host_stats = {'200_ok': 0, '403_forbidden': 0, '404_not_found': 0, 'other_error': 0}
    status_samples = []

    for idx, u in enumerate(urls, 1):
        req = urllib.request.Request(u, headers=headers, method='HEAD')
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                code = resp.getcode()
                if code == 200:
                    host_stats['200_ok'] += 1
                else:
                    host_stats['other_error'] += 1
                if len(status_samples) < 3:
                    status_samples.append((u[:60], code))
        except urllib.error.HTTPError as e:
            if e.code == 403:
                host_stats['403_forbidden'] += 1
            elif e.code == 404:
                host_stats['404_not_found'] += 1
            else:
                host_stats['other_error'] += 1
            if len(status_samples) < 3:
                status_samples.append((u[:60], e.code))
        except Exception as e:
            host_stats['other_error'] += 1
            if len(status_samples) < 3:
                status_samples.append((u[:60], str(e)))

    probe_results[host] = {
        'total_sampled': len(urls),
        'stats': host_stats,
        'samples': status_samples
    }
    print(f"Results for {host}: {host_stats}")

# Save report
out_path = 'ingestion/reports/rbe_host_probe_results.json'
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(probe_results, f, indent=2)

print(f"\nSaved probe results to {out_path}")
