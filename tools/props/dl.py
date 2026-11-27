import json, os, sys, urllib.request
root = sys.argv[1]; res = sys.argv[2]
def get(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0: return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=120) as r, open(path + '.part', 'wb') as f:
        while True:
            b = r.read(1 << 20)
            if not b: break
            f.write(b)
    os.rename(path + '.part', path)
for m in sys.argv[3:]:
    req = urllib.request.Request('https://api.polyhaven.com/files/' + m, headers={'User-Agent': 'Mozilla/5.0'})
    d = json.load(urllib.request.urlopen(req, timeout=60))
    g = d['gltf'][res]['gltf']
    base = os.path.join(root, m)
    get(g['url'], os.path.join(base, m + '.gltf'))
    tot = 0
    for rel, inc in g['include'].items():
        rel = os.path.normpath(rel)
        assert not rel.startswith('..') and not os.path.isabs(rel)
        get(inc['url'], os.path.join(base, rel)); tot += inc.get('size', 0)
    print(m, round(tot / 1e6, 1), 'MB', flush=True)
