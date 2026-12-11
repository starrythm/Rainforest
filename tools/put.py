# put.py <conf.json> <local>=<remote> ...   send small files to the render machine
import base64, json, sys, time, urllib.request

conf = json.load(open(sys.argv[1])); H = {'X-Colab-Runtime-Proxy-Token': conf['token'], 'Content-Type': 'application/json'}
for a in sys.argv[2:]:
    src, dst = a.split('='); d = open(src, 'rb').read()
    for k in range(6):
        try:
            q = urllib.request.Request(conf['url'] + '/api/contents/' + dst, data=json.dumps({'type': 'file', 'format': 'base64', 'content': base64.b64encode(d).decode()}).encode(), headers=H, method='PUT')
            with urllib.request.urlopen(q, timeout=90) as r:
                print(src, '->', dst, r.status, len(d)); break
        except Exception as e:
            print('again', repr(e)[:120]); time.sleep(2 ** k)
