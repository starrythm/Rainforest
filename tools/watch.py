# watch.py <conf.json> <remote dir> <last frame> [minutes]   ends when that frame is there, or when nothing new has come for three minutes
import json, sys, time, urllib.request
conf = json.load(open(sys.argv[1])); d, last, mins = sys.argv[2], int(sys.argv[3]), float(sys.argv[4]) if len(sys.argv) > 4 else 60
def there(k):
    conf = json.load(open(sys.argv[1]))       # the key to the machine is renewed now and then
    q = urllib.request.Request(f"{conf['url']}/files/{d}/{k:04d}.png", headers={'X-Colab-Runtime-Proxy-Token': conf['token'], 'Range': 'bytes=0-15'})
    try:
        with urllib.request.urlopen(q, timeout=30) as r: return len(r.read()) > 0
    except urllib.error.HTTPError as e:
        if e.code in (404, 500): return False
        raise
t0 = time.time(); k = 0; seen = t0
while time.time() - t0 < mins * 60:
    try:
        step = 64; moved = False
        while step and k <= last:
            if k + step - 1 <= last and there(k + step - 1): k += step; moved = True
            else: step //= 2
        if moved: seen = time.time(); print(time.strftime('%H:%M:%S'), 'frames so far', k, flush=True)
        if k > last: print('frame', last, 'is there'); sys.exit(0)
        if time.time() - seen > 180: print('no new frame for three minutes; stopped at', k); sys.exit(1)
    except Exception as e: print(repr(e)[:140], flush=True)
    time.sleep(20)
print('time is up at', k); sys.exit(2)
