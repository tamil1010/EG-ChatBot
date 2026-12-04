# YOLO Model Weights

Place your Google Colab fine-tuned YOLO weights file here as:

```text
backend/weights/best.pt
```

And set in `.env`:

```env
YOLO_WEIGHTS_PATH=backend/weights/best.pt
YOLO_CONFIDENCE_THRESHOLD=0.25
```

If `best.pt` is not present yet, the pluggable detector in `backend/app/services/detector.py` logs a warning and falls back to pretrained `yolov8n.pt` (configured via `YOLO_FALLBACK_WEIGHTS`). It never fabricates detections.
