"""Does the detector react to the leak, or to a square pasted over it?
Some training images had brightness changed only inside the label box. That leaves
a visible square, and a model can learn the square in place of the leak.

Usage: pip install ultralytics pillow numpy
       python tools/check_square_shortcut.py best.pt photo1.jpg photo2.jpg ...
Use clean photos of real leaks that were never edited. A sound model scores about
the same on both versions. A large jump with the square means it must be retrained."""
import sys
import numpy as np
from PIL import Image
from ultralytics import YOLO

m = YOLO(sys.argv[1])
def top(im):
    r = m.predict(im, conf=.05, imgsz=640, verbose=False)[0]
    hits = [(round(float(b.conf), 2), m.names[int(b.cls)]) for b in r.boxes if m.names[int(b.cls)] != "no leak"]
    return max(hits, default=(0.0, "nothing"))
for f in sys.argv[2:]:
    im = Image.open(f).convert("RGB"); w, h = im.size; a = np.asarray(im).astype(float)
    x0, x1, y0, y1 = int(w * .3), int(w * .62), int(h * .1), int(h * .55)
    a[y0:y1, x0:x1] = a[y0:y1, x0:x1] * .6 + 255 * .4
    print(f"{f}: clean {top(im)}, with a pale square {top(Image.fromarray(a.astype('uint8')))}")
