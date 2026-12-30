# SpillMark demo

A phone web app that turns one photo of an oil spill or pipeline leak into an incident record: measured area, location, evidence checklist, draft report and a fingerprint of the photo. Everything runs on the device. No server, no account and no paid service.

**Research prototype. Do not use it for real incident decisions.**

## What works

| Part | State |
| --- | --- |
| Area in m² from one photo and an A4 sheet | Works. 3% to 7% too high on three simulated scenes of known area. Not yet tested in the field |
| Error range | Covers corner placement, lens and outline edge. Does not cover sloping or rough ground |
| Evidence checklist, report, map, photo check | Works |
| Offline use | Works after the first visit |
| Automatic leak detector | Experimental hint only. See below |

## Known problem with the detector

The bundled model (`model/leak-detector.onnx`) is the earlier 20-epoch YOLO11n model. It responds strongly to a square patch in the picture. On one steam-leak photo it gave 0.13 for "gas" on the clean picture and 0.96 on a copy with a square over the leak. Some training images contain such squares, most likely from brightness changes applied only inside the label box.

To fix it: rebuild the dataset without box-level augmentation, split by source photo, retrain, then run `tools/check_square_shortcut.py`.

The area measurement does not use this model.

## Run it on your computer

```
python -m http.server 8000
```

Open `http://localhost:8000`. Opening `index.html` directly from a folder does not work.

## Test the measurement

```
npm i --no-save sharp
node tools/test_measure.mjs
```

## Files

- `js/measure.js`: ground area and error range
- `js/detector.js`: runs the YOLO model in the browser
- `js/store.js`: storage and fingerprints
- `js/app.js`: screens
- `sw.js`: offline copy. Change `VERSION` after every edit
- `tools/make_scenes.py`: draws the simulated scenes
- `tools/export_model.py`: installs a retrained model

## Limits

It does not estimate spilled volume, find buried leaks, see invisible gas or state the cause of a spill. The fingerprint proves a file is unchanged only if the original record is kept somewhere safe.

## Licence

AGPL-3.0, because the detector was trained with Ultralytics YOLO11. ONNX Runtime Web (MIT), Leaflet (BSD-2-Clause), Archivo and Atkinson Hyperlegible Next (OFL), and Natural Earth country outlines (public domain) keep their own licences.
