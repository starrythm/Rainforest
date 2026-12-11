# strip.py <out.jpg> <x0,y0,x1,y1> <cols> <width of one> <file> ...   cut the same window out of many pictures and lay them side by side
import sys
from PIL import Image, ImageDraw
out, box, cols, w = sys.argv[1], tuple(map(int, sys.argv[2].split(','))), int(sys.argv[3]), int(sys.argv[4]); fs = sys.argv[5:]
h = round(w * (box[3] - box[1]) / (box[2] - box[0])); rows = -(-len(fs) // cols); S = Image.new('RGB', (cols * w, rows * h)); d = ImageDraw.Draw(S)
for i, f in enumerate(fs):
    S.paste(Image.open(f).convert('RGB').crop(box).resize((w, h), Image.LANCZOS), (i % cols * w, i // cols * h)); d.text((i % cols * w + 6, i // cols * h + 4), str(i), fill=(255, 220, 0))
S.save(out, quality=90); print(out, S.size)
