import json, os, sys, urllib.request
meta, root = sys.argv[1], sys.argv[2]
for m in sys.argv[3:]:
    d = json.load(open(os.path.join(meta, m + '.json')))
    for key in ('Diffuse', 'Alpha'):
        e = d[key]['2k']
        fmt = 'jpg' if 'jpg' in e else 'png'
        out = os.path.join(root, m, 'maps', f'{key.lower()}_2k.{fmt}')
        if not os.path.exists(out):
            os.makedirs(os.path.dirname(out), exist_ok=True)
            req = urllib.request.Request(e[fmt]['url'], headers={'User-Agent': 'Mozilla/5.0'})
            open(out, 'wb').write(urllib.request.urlopen(req, timeout=180).read())
        print(m, key, fmt, os.path.getsize(out), flush=True)
