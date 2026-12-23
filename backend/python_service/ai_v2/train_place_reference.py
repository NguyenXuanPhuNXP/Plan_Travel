"""Create, train, and evaluate a small supervised place-reference model."""
import json
import random
import unicodedata
from pathlib import Path

import torch
from torch import nn
from torch.utils.data import DataLoader, Dataset

from place_reference_model import LABELS, MODEL_DIR, NUM_BUCKETS, PlaceReferenceClassifier, feature_ids

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "datasets"
PLACES = ["Vũng Tàu", "Đà Lạt", "Đà Nẵng", "Hà Nội", "Nha Trang", "Huế", "Hội An", "Phú Quốc", "Sa Pa", "Tây Ninh",
          "Ninh Bình", "Bình Thuận", "Long An", "Hòa Bình", "Đồng Nai", "An Giang", "Yên Bái", "Mỹ Tho",
          "Gia Lai", "Đức Trọng", "Thành phố Hồ Chí Minh", "Quảng Ninh", "Bình Dương", "Ninh Thuận"]
FRAGMENTS = ["Ninh", "Bình", "Phú", "Long", "Hòa", "Đồng", "An", "Yên", "Mỹ", "Tân", "Đức", "Gia"]
EXPLICIT = ["Thời tiết ở {place} ngày mai thế nào?", "Thời tiết {place} ngày mai.",
            "Thời tiết {place} ngày mai thế nào?", "THời tiết {place} ngày mai.",
            "Cho mình xem dự báo {place} cuối tuần này.",
            "Tìm địa điểm tham quan tại {place}.", "Đi {place} ba ngày thì nên ghé đâu?",
            "Ở {place} hôm nay có mưa không?", "Tôi muốn lên lịch đi {place}.",
            "Ngày mai tại {place} nhiệt độ bao nhiêu?", "Gợi ý quán ăn ngon ở {place}.",
            "Tìm khách sạn gần trung tâm {place}.", "Tôi đang hỏi về {place}, xem giúp thời tiết.",
            "Thời tiết khu vực {place} 3 ngày tới ra sao?", "Đến {place} thì nên đi đâu chơi?",
            "Tìm hoạt động buổi tối ở {place}.", "Điểm du lịch nổi bật tại {place} là gì?",
            "Cho tôi lịch trình ở {place} trong hai ngày.", "Ngày mai {place} có mưa không?",
            "Thời tiết tại {place} 3 ngày tới?", "Cho tôi biết thời tiết ở {place}.",
            "Ngày mai đi {place} có cần áo mưa không?", "Tìm địa điểm ở {place} cho gia đình.",
            "Cuối tuần ở {place} có gì chơi?", "Tôi sẽ đến {place}, xem giúp lịch trình.",
            "Nhiệt độ {place} hôm nay ra sao?"]
AMBIGUOUS = ["Thời tiết tại {fragment} 3 ngày tới thế nào?", "Ngày mai ở {fragment} có mưa không?",
             "Thời tiết tại {fragment} ngày mai thế nào?", "Thời tiết tại {fragment} ngày mai?",
             "Cho mình xem dự báo khu vực {fragment}.", "Tìm địa điểm tại {fragment} giúp mình.",
             "Đi {fragment} cuối tuần này có gì?", "Thời tiết chỗ {fragment} ra sao?",
             "Tôi muốn đi {fragment}, tư vấn giúp.", "Có điểm tham quan nào ở {fragment}?",
             "Ngày mai {fragment} trời có nắng không?", "Gợi ý quán ăn ở {fragment}.",
             "Tìm khách sạn tại {fragment}.", "{fragment} tuần sau thế nào?",
             "Cho hỏi thời tiết {fragment}.", "Tôi cần thông tin du lịch {fragment}.",
             "Ở {fragment} có gì vui?", "Thời tiết khu vực {fragment} trong vài ngày tới.",
             "Ngày mai {fragment} mưa không?", "Tại {fragment} có điểm nào đẹp?",
             "Thời tiết {fragment} 3 ngày tới ra sao?", "Mình muốn tới {fragment}."]
FOLLOWUP = ["Ở đó ngày mai có mưa không?", "Thời tiết chỗ ấy 3 ngày tới thế nào?",
            "Ngày mai ở thành phố đó có nắng không?", "Ở đó có địa điểm nào đáng đi?",
            "Cho tôi xem dự báo nơi ấy cuối tuần này.", "Tìm quán ăn gần đó.",
            "Chỗ đó cách trung tâm bao xa?", "Còn khách sạn gần đấy thì sao?",
            "Ngày mai ở đây thời tiết thế nào?", "Cho mình biết nhiệt độ tại đó.",
            "Ở thành phố này có chỗ vui chơi không?", "Nơi ấy có mưa không?",
            "Thời tiết chỗ ấy ra sao?", "Ngày mai ở đó mưa không?",
            "Có điểm nào đáng đi ở thành phố ấy?", "Tìm quán ăn ở chỗ đó."]
MISSING = ["Ngày mai có mưa không?", "Cho mình biết thời tiết 3 ngày tới.",
           "Tìm địa điểm tham quan phù hợp.", "Lên giúp tôi một kế hoạch du lịch.",
           "Có hoạt động nào thú vị không?", "Tư vấn ngân sách cho chuyến đi.",
           "Nên mang gì khi đi du lịch?", "Tìm một quán ăn ngon giúp mình.",
           "Tôi muốn lập lịch trình hai ngày.", "Địa điểm nào đang đông khách?",
           "Cho tôi biết nhiệt độ ngày mai.", "Nên nghỉ ngơi vào khung giờ nào?"]


def strip_accents(value):
    return "".join(c for c in unicodedata.normalize("NFD", value) if unicodedata.category(c) != "Mn")


def build_rows(per_label=5000):
    rows = []
    for label, templates in (("explicit", EXPLICIT), ("ambiguous", AMBIGUOUS), ("follow_up", FOLLOWUP), ("missing", MISSING)):
        for i in range(per_label):
            template = templates[i % len(templates)]
            place = PLACES[(i // len(templates)) % len(PLACES)]
            context = PLACES[(i + 3) % len(PLACES)]
            if label == "explicit":
                question = template.format(place=place)
                context_place = context
            elif label == "ambiguous":
                fragment = FRAGMENTS[(i // len(templates)) % len(FRAGMENTS)]
                question = template.format(fragment=fragment)
                context_place = "Vũng Tàu" if i % 2 == 0 else context
            elif label == "follow_up":
                question, context_place = template, place
            else:
                question, context_place = template, None if i % 3 else place
            if i % 7 == 0:
                question = question.lower()
            if i % 11 == 0:
                question = strip_accents(question)
            if i % 13 == 0:
                question = "Mình hỏi nhé, " + question
            rows.append({"question": question, "contextPlace": context_place, "label": label})
    random.Random(2081).shuffle(rows)
    return rows


def collate(rows):
    offsets = [0]
    indices = []
    labels = []
    for row in rows:
        indices.extend(feature_ids(row["question"], row["contextPlace"]))
        offsets.append(len(indices))
        labels.append(LABELS.index(row["label"]))
    return (torch.tensor(indices, dtype=torch.long), torch.tensor(offsets[:-1], dtype=torch.long),
            torch.tensor(labels, dtype=torch.long))


class Rows(Dataset):
    def __init__(self, values): self.values = values
    def __len__(self): return len(self.values)
    def __getitem__(self, index): return self.values[index]


def accuracy(model, rows, device):
    correct, total = 0, 0
    per_label = {label: [0, 0] for label in LABELS}
    model.eval()
    with torch.no_grad():
        for start in range(0, len(rows), 128):
            batch = rows[start:start + 128]
            indices, offsets, targets = collate(batch)
            logits = model(indices.to(device), offsets.to(device))
            predicted = logits.argmax(dim=1).cpu().tolist()
            for row, guess in zip(batch, predicted):
                per_label[row["label"]][1] += 1
                per_label[row["label"]][0] += int(LABELS[guess] == row["label"])
                correct += int(LABELS[guess] == row["label"])
                total += 1
    return {"accuracy": correct / max(total, 1),
            "perLabel": {label: hits / max(count, 1) for label, (hits, count) in per_label.items()}}


def main():
    torch.manual_seed(2081)
    rows = build_rows()
    train, validation, test = rows[:14000], rows[14000:17000], rows[17000:]
    DATA.mkdir(parents=True, exist_ok=True)
    for name, values in (("train", train), ("validation", validation), ("test", test)):
        (DATA / f"place_reference_{name}.jsonl").write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in values) + "\n", encoding="utf-8")
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = PlaceReferenceClassifier().to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.025, weight_decay=0.0001)
    loss_fn = nn.CrossEntropyLoss()
    loader = DataLoader(Rows(train), batch_size=128, shuffle=True, collate_fn=collate)
    model.train()
    for epoch in range(18):
        running, batches = 0.0, 0
        for indices, offsets, labels in loader:
            optimizer.zero_grad(set_to_none=True)
            logits = model(indices.to(device), offsets.to(device))
            loss = loss_fn(logits, labels.to(device))
            loss.backward()
            optimizer.step()
            running += float(loss.detach())
            batches += 1
        if epoch % 3 == 2:
            print(f"epoch {epoch + 1}: loss={running / batches:.5f}", flush=True)
    model.cpu().eval()
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), MODEL_DIR / "model.pt")
    report = {"trainRows": len(train), "validationRows": len(validation), "testRows": len(test),
              "validation": accuracy(model, validation, torch.device("cpu")),
              "test": accuracy(model, test, torch.device("cpu")), "labels": list(LABELS), "featureBuckets": NUM_BUCKETS}
    (MODEL_DIR / "metrics.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__": main()
