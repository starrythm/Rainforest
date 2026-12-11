"""sound.py      mixes the sound of the film into shots/film/sound.wav: thirty seconds, made of recordings only

The server has to be running: node tools/server.mjs"""
import os, sys, time
from browser import Tab, launch

port = int(os.environ.get('CHROME_PORT', 9222))
chrome = launch(port)
try:
    tab = Tab(port)
    tab.goto('http://localhost:8765/sound.html')
    for _ in range(180):
        time.sleep(1)
        s = tab.js('window.__s')
        if s:
            print(s)
            sys.exit(1 if 'err' in s else 0)
    sys.exit('no answer from the page')
finally:
    chrome.terminate()
