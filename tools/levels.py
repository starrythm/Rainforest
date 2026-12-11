# brightness of pictures, without numpy (the laptop is short of memory): python tools/levels.py a.jpg b.jpg
import sys
from PIL import Image
for f in sys.argv[1:]:
    h=Image.open(f).convert('L').histogram(); n=sum(h); q=[]
    for p in (0.5,2,10,50,90,99):
        c=0
        for v,k in enumerate(h):
            c+=k
            if c>=n*p/100: q.append(v); break
    print(f.split('/')[-1], q, 'mean %.1f'%(sum(v*k for v,k in enumerate(h))/n), '%.1f%%<10'%(100*sum(h[:10])/n))
