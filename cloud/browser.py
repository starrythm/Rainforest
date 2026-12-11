"""A headless Chrome with a real graphics card behind it, spoken to over its debugging port."""
import collections, itertools, json, subprocess, time, urllib.request
import websocket

# ANGLE over EGL works on NVIDIA server cards. Over Vulkan the page lost its context and fell back to the processor
FLAGS = ['--headless=new', '--no-sandbox', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-watchdog',
         '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
         '--window-size=1920,1080', '--no-first-run', '--disable-extensions', '--mute-audio', '--js-flags=--max-old-space-size=16000']


def launch(port=9222):
    log = open(f'/tmp/chrome{port}.log', 'w')
    p = subprocess.Popen(['google-chrome', *FLAGS, f'--remote-debugging-port={port}', '--remote-allow-origins=*', f'--user-data-dir=/tmp/profile{port}', 'about:blank'],
                         stdout=log, stderr=log, start_new_session=True)
    for _ in range(100):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version', timeout=2).read()
            return p
        except Exception:
            time.sleep(0.2)
    raise RuntimeError('Chrome did not start, see ' + log.name)


class Tab:
    def __init__(self, port=9222):
        q = urllib.request.Request(f'http://127.0.0.1:{port}/json/new?about:blank', method='PUT')
        self.ws = websocket.create_connection(json.load(urllib.request.urlopen(q))['webSocketDebuggerUrl'], timeout=600)
        self.n, self.log = itertools.count(1), collections.deque(maxlen=400)
        for m in ('Runtime.enable', 'Log.enable', 'Page.enable'):
            self.call(m)

    def call(self, method, **params):
        i = next(self.n)
        self.ws.send(json.dumps({'id': i, 'method': method, 'params': params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == i:
                if 'error' in m:
                    raise RuntimeError(m['error'])
                return m['result']
            self.note(m)

    def note(self, m):
        k, p = m.get('method'), m.get('params', {})
        if k == 'Runtime.exceptionThrown':
            d = p['exceptionDetails']
            self.log.append('exception: ' + (d.get('exception', {}).get('description') or d.get('text', ''))[:900])
        elif k == 'Log.entryAdded' and p['entry']['level'] == 'error' and not p['entry'].get('url', '').endswith('favicon.ico'):
            self.log.append('error: ' + p['entry']['text'][:400] + ' ' + p['entry'].get('url', ''))
        elif k == 'Runtime.consoleAPICalled' and p['type'] in ('error', 'warning'):
            self.log.append(p['type'] + ': ' + ' '.join(str(a.get('value', a.get('description', ''))) for a in p['args'])[:600])

    def js(self, code):
        r = self.call('Runtime.evaluate', expression=code, awaitPromise=True, returnByValue=True, replMode=True)
        if 'exceptionDetails' in r:
            d = r['exceptionDetails']
            raise RuntimeError(d.get('exception', {}).get('description') or d.get('text', ''))
        return r['result'].get('value')

    def goto(self, url):
        return self.call('Page.navigate', url=url)
