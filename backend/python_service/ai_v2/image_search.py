import base64
import io
import json
import os
from pathlib import Path
from threading import Lock

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image, UnidentifiedImageError
from transformers import CLIPModel, CLIPProcessor

MODEL_ID = "openai/clip-vit-base-patch32"
INDEX_PATH = Path(os.getenv("AI_V2_IMAGE_INDEX", str(Path(__file__).resolve().parent / "models" / "image_index.json")))
MIN_LOCATIONS = int(os.getenv("AI_V2_IMAGE_MIN_LOCATIONS", "25"))
_lock, _model, _processor = Lock(), None, None

def _load_model():
    global _model, _processor
    with _lock:
        if _model is None:
            _processor = CLIPProcessor.from_pretrained(MODEL_ID)
            dtype = torch.float16 if torch.cuda.is_available() else torch.float32
            _model = CLIPModel.from_pretrained(MODEL_ID, torch_dtype=dtype)
            if torch.cuda.is_available(): _model = _model.to("cuda")
            _model.eval()
    return _processor, _model

def _open_query(data_url):
    try:
        _, encoded = data_url.split(',', 1)
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > 5 * 1024 * 1024: raise ValueError("image too large")
        image = Image.open(io.BytesIO(raw)).convert("RGB")
        if image.width > 6000 or image.height > 6000: raise ValueError("image dimensions too large")
        return image
    except (ValueError, UnidentifiedImageError, OSError) as exc: raise ValueError("invalid image") from exc

def _embedding(image):
    processor, model = _load_model()
    batch = processor(images=image, return_tensors="pt")
    if torch.cuda.is_available(): batch = {key: value.to("cuda") for key, value in batch.items()}
    with torch.inference_mode(): return F.normalize(model.get_image_features(**batch).float(), p=2, dim=-1)[0].cpu().numpy()

def search_image(data_url, limit=10, region=None, category=None, query=None):
    if not INDEX_PATH.exists(): raise RuntimeError("IMAGE_SEARCH_UNAVAILABLE")
    index = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    locations = index.get("locations") or []
    if index.get("model") != MODEL_ID or len({item.get("stableId") for item in locations}) < MIN_LOCATIONS: raise RuntimeError("IMAGE_SEARCH_UNAVAILABLE")
    vectors = np.asarray(index.get("vectors"), dtype=np.float32)
    if vectors.ndim != 2 or vectors.shape != (len(locations), 512): raise RuntimeError("IMAGE_INDEX_INVALID")
    scores = vectors @ _embedding(_open_query(data_url))
    ranked = []
    for item, score in zip(locations, scores.tolist()):
        if region and region.casefold() not in " ".join(str(item.get(k) or "") for k in ("region", "city", "province")).casefold(): continue
        if category and category.casefold() not in " ".join(str(item.get(k) or "") for k in ("category", "subcategory")).casefold(): continue
        ranked.append({**item, "score": round(float(score), 6), "matchReason": "Độ tương đồng ảnh CLIP; hãy xác nhận địa điểm trước khi thêm."})
    ranked.sort(key=lambda item: (-item["score"], str(item.get("stableId"))))
    return {"results": ranked[:limit], "model": MODEL_ID, "indexedLocationCount": len({item.get("stableId") for item in locations})}
