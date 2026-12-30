"""Turn a trained YOLO model into the file the app uses.
Usage: pip install ultralytics onnx onnxslim
       python tools/export_model.py path/to/best.pt
Then check that CLASSES in js/detector.js matches the names printed below,
and change VERSION in sw.js so that phones fetch the new model."""
import pathlib, shutil, sys
from ultralytics import YOLO
m = YOLO(sys.argv[1])
out = m.export(format="onnx", imgsz=640)
dst = pathlib.Path(__file__).resolve().parent.parent / "model" / "leak-detector.onnx"
shutil.copy(out, dst)
print("Classes, in order:", [m.names[i] for i in sorted(m.names)])
print("Saved", dst)
