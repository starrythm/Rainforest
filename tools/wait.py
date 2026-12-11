# wait.py <conf.json> <remote file> <words> [minutes]   ends when the file on the render machine holds these words
import json, sys, time, urllib.request
t0 = time.time(); last = ''
while time.time() - t0 < (float(sys.argv[4]) if len(sys.argv) > 4 else 60) * 60:
    try:
        conf = json.load(open(sys.argv[1])); q = urllib.request.Request(conf['url'] + '/files/' + sys.argv[2], headers={'X-Colab-Runtime-Proxy-Token': conf['token']})
        with urllib.request.urlopen(q, timeout=30) as r: txt = '\n'.join(x for x in r.read().decode('utf8', 'replace').splitlines() if not x.startswith('Svt'))
        if txt != last: last = txt; print(time.strftime('%H:%M:%S'), txt[-600:], flush=True)
        if sys.argv[3] in txt: sys.exit(0)
    except Exception as e: print(repr(e)[:140], flush=True)
    time.sleep(20)
print('time is up'); sys.exit(2)
