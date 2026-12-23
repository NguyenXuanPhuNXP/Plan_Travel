"""Tiny trained semantic classifier for current-message place reference mode."""
import hashlib
import json
from pathlib import Path

import torch
from torch import nn

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "models" / "place-reference-classifier"
NUM_BUCKETS = 16384
LABELS = ("explicit", "ambiguous", "follow_up", "missing")


def feature_ids(question: str, context_place: str | None) -> list[int]:
    text = (str(question or "").lower().strip() + " [context] " + str(context_place or "").lower().strip())
    features = ["w:" + word for word in text.split()]
    padded = "^" + text + "$"
    for n in (2, 3, 4):
        features.extend("c" + str(n) + ":" + padded[i:i + n] for i in range(max(0, len(padded) - n + 1)))
    ids = []
    for feature in features:
        digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
        ids.append(int.from_bytes(digest, "little") % NUM_BUCKETS)
    return ids or [0]


class PlaceReferenceClassifier(nn.Module):
    def __init__(self):
        super().__init__()
        self.embedding = nn.EmbeddingBag(NUM_BUCKETS, len(LABELS), mode="sum", include_last_offset=False)
        self.bias = nn.Parameter(torch.zeros(len(LABELS)))

    def forward(self, indices, offsets):
        return self.embedding(indices, offsets) + self.bias


def load_place_reference_model():
    weights = MODEL_DIR / "model.pt"
    if not weights.is_file():
        raise RuntimeError("PLACE_REFERENCE_MODEL_UNAVAILABLE")
    model = PlaceReferenceClassifier()
    state = torch.load(weights, map_location="cpu", weights_only=True)
    model.load_state_dict(state)
    model.eval()
    return model


def classify_place_reference(question: str, context_place: str | None) -> dict:
    model = load_place_reference_model()
    ids = feature_ids(question, context_place)
    logits = model(torch.tensor(ids, dtype=torch.long), torch.tensor([0], dtype=torch.long))[0]
    probabilities = torch.softmax(logits, dim=0)
    index = int(torch.argmax(probabilities))
    return {"mode": LABELS[index], "confidence": float(probabilities[index])}


if __name__ == "__main__":
    report = json.loads((MODEL_DIR / "metrics.json").read_text(encoding="utf-8"))
    print(json.dumps(report, ensure_ascii=False, indent=2))
