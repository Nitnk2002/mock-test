import gzip, json, glob, re
from collections import Counter, defaultdict
from urllib.parse import urlparse

img_src_re = re.compile(r'<img[^>]+src=["\']([^"\']+)["\']', re.I)
source_src_re = re.compile(r'<source[^>]+src=["\']([^"\']+)["\']', re.I)
video_src_re = re.compile(r'<video[^>]+src=["\']([^"\']+)["\']', re.I)
css_url_re = re.compile(r'url\(["\']?([^"\')]+)["\']?\)', re.I)

domain_q_counts = Counter()
domain_test_counts = defaultdict(set)
domain_urls = defaultdict(set)

test_files = sorted(glob.glob('public/data/tests/*/*/*.json.gz'))
print(f"Scanning {len(test_files)} compiled tests for external media hosts...")

test_has_ext_img = {}

for p in test_files:
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    tid = d['id']
    test_urls = set()
    
    for q in d.get('questions', []):
        q_urls = set()
        # Collect all HTML text for this question
        html_fields = []
        if q.get('question'):
            html_fields.extend([q['question'].get('en') or '', q['question'].get('hi') or ''])
        for opt in q.get('options', []):
            if isinstance(opt, dict):
                html_fields.extend([opt.get('en') or '', opt.get('hi') or ''])
            else:
                html_fields.append(str(opt))
        if q.get('solution'):
            html_fields.append(str(q['solution']))
            
        combined = " ".join(html_fields)
        
        matches = (img_src_re.findall(combined) +
                   source_src_re.findall(combined) +
                   video_src_re.findall(combined) +
                   css_url_re.findall(combined))
                   
        for u in matches:
            if u.startswith('data:'):
                continue
            parsed = urlparse(u)
            host = parsed.netloc.lower()
            if host:
                q_urls.add(host)
                domain_urls[host].add(u)
                
        for host in q_urls:
            domain_q_counts[host] += 1
            domain_test_counts[host].add(tid)
            
        test_urls.update(q_urls)
        
    test_has_ext_img[tid] = len(test_urls) > 0

print("\n=== PER-DOMAIN MEDIA COUNTS ===")
print(f"{'Domain':45s} | {'Questions':10s} | {'Tests':6s} | {'Unique URLs':12s}")
print("-" * 80)
for host, q_cnt in domain_q_counts.most_common():
    t_cnt = len(domain_test_counts[host])
    u_cnt = len(domain_urls[host])
    print(f"{host:45s} | {q_cnt:10d} | {t_cnt:6d} | {u_cnt:12d}")

total_unique_urls = sum(len(urls) for urls in domain_urls.values())
total_tests_with_media = sum(1 for has_img in test_has_ext_img.values() if has_img)
print("-" * 80)
print(f"Total tests with external media : {total_tests_with_media}")
print(f"Total unique media URLs         : {total_unique_urls}")
