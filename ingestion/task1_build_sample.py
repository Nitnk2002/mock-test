import gzip
import json
import glob
import re
from urllib.parse import urlparse
from collections import defaultdict

img_src_re = re.compile(r'<img[^>]+src=["\']([^"\']+)["\']', re.I)
source_src_re = re.compile(r'<source[^>]+src=["\']([^"\']+)["\']', re.I)
video_src_re = re.compile(r'<video[^>]+src=["\']([^"\']+)["\']', re.I)
css_url_re = re.compile(r'url\(["\']?([^"\')]+)["\']?\)', re.I)

host_urls = defaultdict(set)

for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for q in d.get('questions', []):
        parts = []
        if q.get('question'):
            parts.extend([q['question'].get('en') or '', q['question'].get('hi') or ''])
        for opt in q.get('options', []):
            if isinstance(opt, dict):
                parts.extend([opt.get('en') or '', opt.get('hi') or ''])
            else:
                parts.append(str(opt))
        if q.get('solution'):
            parts.append(str(q['solution']))
        combined = ' '.join(parts)
        for u in (img_src_re.findall(combined) + source_src_re.findall(combined) + video_src_re.findall(combined) + css_url_re.findall(combined)):
            if not u.startswith('data:'):
                parsed = urlparse(u)
                if parsed.scheme in ('http', 'https') and parsed.netloc:
                    host_urls[parsed.netloc.lower()].add(u)

print("Unique URLs per host:")
for h in sorted(host_urls.keys()):
    print(f"  {h:32s}: {len(host_urls[h]):6d} unique URLs")

# Proportional sampling to get exactly 200 URLs
sample_targets = {
    'englishmadhyam.info': 2,        # all 2
    'hranker.com': 15,               # out of 87
    'thepunditstesting.hranker.com': 20, # out of 162
    's1.practicemock.com': 25,       # out of 477
    'cms-cdn.classplus.co': 45,      # out of 12,899
    'u1.oliveboard.in': 45,          # out of 14,824
    'www.thepunditsofficial.in': 48, # out of 21,178
}

sample_urls = {}
total_sample = 0
for h, target in sample_targets.items():
    urls = sorted(list(host_urls[h]))
    # Pick evenly spaced URLs
    if len(urls) <= target:
        picked = urls
    else:
        step = len(urls) / target
        picked = [urls[int(i * step)] for i in range(target)]
    sample_urls[h] = picked
    total_sample += len(picked)

print(f"\nSample of 200 URLs built across 7 hosts (Total: {total_sample}):")
for h, urls in sample_urls.items():
    print(f"  {h:32s}: {len(urls):3d} URLs sampled")

with open('ingestion/sample_200_urls.json', 'w', encoding='utf-8') as f:
    json.dump(sample_urls, f, indent=2)

print("\nSaved to ingestion/sample_200_urls.json")
