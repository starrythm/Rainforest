"""render.py [folder] [sub-frames] [from] [to]      draws the film into shots/<folder>/0000.png, 0001.png …

The server has to be running: node tools/server.mjs
About 1.6 s a frame with 96 sub-frames on an NVIDIA L4; 48 minutes for all 1800."""
import os, sys, time
from browser import Tab, launch

folder, n, a, b = (sys.argv[1:] + ['frames', '96', '0', '1800'][len(sys.argv) - 1:])[:4]
port = int(os.environ.get('CHROME_PORT', 9222))
chrome = launch(port)
try:
    tab = Tab(port)
    tab.goto(os.environ.get('FILM_URL', 'http://localhost:8765/film.html'))
    # building the place takes a minute or two; while the leaves' contacts are worked out the page does not answer
    while True:
        time.sleep(4)
        s = tab.js('window.__take ? { ready: !!__take.ready, phase: __take.phase } : null') or {}
        print('loading', s.get('phase', ''), flush=True)
        if s.get('ready'):
            break
    tab.js(f"__take.go(() => __take.rollFilm({{ from: {int(a)}, to: {int(b)}, n: {int(n)}, dir: '{folder}', ext: 'png' }}))")
    while True:
        time.sleep(10 if int(b) - int(a) > 60 else 2)
        s = tab.js('({ i: __take.roll ? __take.roll.i : 0, ms: __take.roll ? __take.roll.ms : 0, err: __take.err, done: !!__take.res })')
        print('frame', s['i'], 'of', b, s['ms'], 'ms', flush=True)
        if s['err']:
            sys.exit(s['err'])
        if s['done']:
            break
    for line in tab.log:
        print(line)
finally:
    chrome.terminate()
