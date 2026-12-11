# get.py <conf.json> <remote>=<local> ...   fetch files from the render machine, in pieces, several at a time
import concurrent.futures as cf, json, os, sys, time, urllib.request

conf = json.load(open(sys.argv[1])); H = {'X-Colab-Runtime-Proxy-Token': conf['token']}; P = 4 << 20
def ask(path, a=None, b=None):
    for k in range(6):
        try:
            h = dict(H); h.update({'Range': f'bytes={a}-{b}'} if a is not None else {})
            with urllib.request.urlopen(urllib.request.Request(conf['url'] + '/files/' + path, headers=h), timeout=120) as r: return r.status, r.headers.get('Content-Range'), r.read()
        except Exception as e: err = e; time.sleep(2 ** k)
    raise err
for a in sys.argv[2:]:
    src, dst = a.split('='); t = time.time(); st, cr, d0 = ask(src, 0, P - 1)
    if st == 206 and cr: n = int(cr.split('/')[1])
    else: n = len(d0)
    out = bytearray(n); out[:len(d0)] = d0
    if n > len(d0):
        with cf.ThreadPoolExecutor(8) as ex:
            js = {ex.submit(ask, src, o, min(n, o + P) - 1): o for o in range(P, n, P)}
            for j in cf.as_completed(js): o = js[j]; d = j.result()[2]; assert len(d) == min(P, n - o), (o, len(d)); out[o:o + len(d)] = d
    open(dst, 'wb').write(out); print(dst, '%.2f MB in %.0f s' % (n / 1e6, time.time() - t))
