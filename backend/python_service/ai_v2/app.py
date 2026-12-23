import json
import logging
import re
from pathlib import Path
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parents[2] / ".env")
from fastapi import FastAPI, HTTPException
from .model_runtime import (IMAGE_INDEX, SYSTEM_ASSISTANT_ANSWER, SYSTEM_ASSISTANT_TRIAGE,
    SYSTEM_PLANNER, generate_json, model_status, rank_candidates, norm_text)
from .image_search import search_image
from .schemas import AssistantRequest, ImageSearchRequest, PlannerRequest, RankRequest
from .place_reference_model import classify_place_reference

app = FastAPI(title="PlanTravel independent local AI v2", version="2.0.0")

def _unavailable(error: Exception):
    reason = str(error)
    if "_MODEL_UNAVAILABLE" in reason or "RANKER_MODEL_UNAVAILABLE" in reason:
        raise HTTPException(status_code=503, detail={"code": reason, "message": "Model local chưa được huấn luyện hoặc chưa được cài."})
    if isinstance(error, ValueError) or reason == "MODEL_INVALID_JSON":
        raise HTTPException(status_code=502, detail={"code": reason, "message": "Model trả cấu trúc JSON không hợp lệ; chưa tạo bản nháp."})
    raise HTTPException(status_code=503, detail={"code": "AI_V2_UNAVAILABLE", "message": "Model local chưa sẵn sàng."})

def _validated_plan(result: dict, req: PlannerRequest):
    canonical = {loc.id: loc for loc in req.candidateLocations}
    days = result.get("days") if isinstance(result, dict) else None
    if not isinstance(days, list): raise HTTPException(502, detail={"code": "INVALID_PLAN_SCHEMA", "message": "Kế hoạch không có danh sách ngày hợp lệ."})
    if len(days) != req.days: raise HTTPException(502, detail={"code": "INVALID_PLAN_DAYS", "message": "Model không trả đủ số ngày yêu cầu."})
    seen, output = set(), []
    for index, day in enumerate(days, 1):
        if not isinstance(day, dict) or not isinstance(day.get("items"), list):
            raise HTTPException(502, detail={"code": "INVALID_PLAN_SCHEMA", "message": "Ngày trong lịch không hợp lệ."})
        items = []
        for item in day["items"]:
            if not isinstance(item, dict): continue
            location_id = str(item.get("locationId") or "")
            loc = canonical.get(location_id)
            if not loc: raise HTTPException(502, detail={"code": "UNKNOWN_LOCATION_ID", "message": "Model tham chiếu địa điểm ngoài danh sách đầu vào."})
            if location_id in req.dropIds or location_id in seen: continue
            seen.add(location_id)
            start, end = item.get("startTime"), item.get("endTime")
            if not (isinstance(start, str) and len(start) == 5 and start[2] == ':' and start[:2].isdigit() and start[3:].isdigit() and 0 <= int(start[:2]) <= 23 and 0 <= int(start[3:]) <= 59 and isinstance(end, str) and len(end) == 5 and end[2] == ':' and end[:2].isdigit() and end[3:].isdigit() and 0 <= int(end[:2]) <= 23 and 0 <= int(end[3:]) <= 59):
                raise HTTPException(502, detail={"code": "INVALID_PLAN_TIME", "message": "Giờ hoạt động không đúng HH:mm."})
            items.append({**item, "locationId": loc.id, "locationName": loc.name, "travelMinutesToNext": item.get("travelMinutesToNext")})
        if len(items) > req.maxStopsPerDay: raise HTTPException(502, detail={"code": "DAILY_STOP_LIMIT_EXCEEDED", "message": "Model vượt quá số điểm tối đa trong ngày."})
        output.append({**day, "dayNumber": index, "items": items})
    missing_kept = [item for item in req.keepIds if item not in seen]
    if missing_kept: raise HTTPException(502, detail={"code": "KEPT_LOCATION_MISSING", "message": "Bản xem trước không giữ đủ địa điểm đã chọn."})
    result["days"] = output
    result.setdefault("generationMethod", "local-model-v2")
    return result

def _materialize_model_schedule(result: dict, req: PlannerRequest):
    """Expand the model's compact ID schedule into the unchanged public plan schema."""
    days = result.get("days") if isinstance(result, dict) else None
    if not isinstance(days, list) or len(days) != req.days:
        raise ValueError("INVALID_COMPACT_PLAN_DAYS")
    by_id = {loc.id: loc for loc in req.candidateLocations}
    excluded = set(req.dropIds) | set(req.similarIds)
    seen, output_days = set(), []
    try:
        hour, minute = map(int, req.departureTime.split(":"))
        start_minutes = hour * 60 + minute
        if not (0 <= hour <= 23 and 0 <= minute <= 59): start_minutes = 8 * 60
    except (ValueError, AttributeError): start_minutes = 8 * 60
    for day_index, day in enumerate(days, 1):
        ids = day.get("locationIds") if isinstance(day, dict) else None
        if not isinstance(ids, list) or len(ids) > req.maxStopsPerDay:
            raise ValueError(f"INVALID_COMPACT_PLAN_STOPS count={len(ids) if isinstance(ids,list) else type(ids).__name__} limit={req.maxStopsPerDay}")
        items = []
        for slot, raw_id in enumerate(ids):
            location_id = str(raw_id)
            if location_id not in by_id or location_id in excluded or location_id in seen:
                raise ValueError("INVALID_COMPACT_PLAN_LOCATION")
            seen.add(location_id)
            start = start_minutes + slot * 120
            loc = by_id[location_id]
            items.append({"locationId": loc.id, "locationName": loc.name,
                "startTime": f"{(start // 60) % 24:02d}:{start % 60:02d}",
                "endTime": f"{((start + 90) // 60) % 24:02d}:{(start + 90) % 60:02d}",
                "note": "Khung giờ tham khảo; giờ mở cửa và thời lượng thực tế cần xác minh.",
                "travelMinutesToNext": None})
        output_days.append({"dayNumber": day_index, "title": f"Ngày {day_index} - {req.region}", "items": items})
    # Small models can put every stop on day one and leave later days empty.
    # Rebalance those drafts using only validated candidate IDs from this request.
    eligible_ids = [loc.id for loc in req.candidateLocations if loc.id not in excluded]
    for empty_index, empty_day in enumerate(output_days):
        if empty_day["items"] or len(eligible_ids) < req.days:
            continue
        donor_index = max(range(len(output_days)), key=lambda index: len(output_days[index]["items"]))
        donor = output_days[donor_index]["items"]
        movable = next((index for index in range(len(donor) - 1, -1, -1)
                        if donor[index]["locationId"] not in req.keepIds and donor[index]["locationId"] != req.focusId), None)
        if movable is not None and len(donor) > 1:
            moved = donor.pop(movable)
            moved["startTime"] = f"{(start_minutes // 60) % 24:02d}:{start_minutes % 60:02d}"
            end = start_minutes + 90
            moved["endTime"] = f"{(end // 60) % 24:02d}:{end % 60:02d}"
            empty_day["items"].append(moved)
        else:
            candidate = next((loc for loc in req.candidateLocations
                              if loc.id not in seen and loc.id not in excluded), None)
            if candidate:
                seen.add(candidate.id)
                end = start_minutes + 90
                empty_day["items"].append({"locationId": candidate.id, "locationName": candidate.name,
                    "startTime": f"{(start_minutes // 60) % 24:02d}:{start_minutes % 60:02d}",
                    "endTime": f"{(end // 60) % 24:02d}:{end % 60:02d}",
                    "note": "Được bổ sung để mỗi ngày có ít nhất một điểm; giờ mở cửa và thời lượng cần xác minh.",
                    "travelMinutesToNext": None})
    if not set(req.keepIds).issubset(seen):
        raise ValueError("COMPACT_PLAN_MISSING_KEPT_LOCATION")
    selected = set(req.selectedIds)
    if len(selected) <= req.days * req.maxStopsPerDay and not selected.issubset(seen):
        raise ValueError("COMPACT_PLAN_MISSING_SELECTED_LOCATION")
    return {"planName": f"Lịch tham khảo {req.region} ({req.days} ngày)", "region": req.region,
        "description": "Lịch tham khảo sử dụng địa điểm từ dữ liệu PlanTravel. Các thông tin chưa được xác minh được để trống.",
        "transport": None, "accommodation": None,
        "costAllocation": {"transport": None, "accommodation": None, "meals": None, "attractions": None, "contingency": None},
        "costBreakdown": [], "risks": ["Giờ mở cửa, chi phí, thời tiết và thời gian di chuyển chưa được xác minh."],
        "weather": None, "recommendedStopsPerDay": max((len(day["items"]) for day in output_days), default=0),
        "days": output_days, "startLocation": req.startLocation, "generationMethod": "local-model-v2"}

@app.get("/health")
def health():
    status = model_status()
    ready = status["plannerReady"] or status["assistantReady"] or status["rankerReady"]
    return {"service": "plantravel-ai-v2", "status": "ready" if ready else "models_missing", "models": status}

@app.post("/planner/generate")
def generate_plan(req: PlannerRequest):
    available = {loc.id for loc in req.candidateLocations}
    if any(value not in available for value in req.selectedIds + ([req.focusId] if req.focusId else [])):
        raise HTTPException(400, detail={"code": "UNKNOWN_INPUT_LOCATION_ID"})
    try:
        result = generate_json("planner", SYSTEM_PLANNER, req.model_dump(exclude_none=True), 700)
        return _validated_plan(_materialize_model_schedule(result, req), req)
    except HTTPException:
        logging.exception("Planner validation failed")
        raise
    except Exception as exc:
        logging.exception("Planner generation failed")
        _unavailable(exc)

@app.post("/planner/revise")
def revise_plan(req: PlannerRequest):
    if not req.currentPlan: raise HTTPException(400, detail={"code": "CURRENT_PLAN_REQUIRED"})
    ids = {loc.id for loc in req.candidateLocations}
    if any(value not in ids for value in req.keepIds + req.similarIds + req.selectedIds): raise HTTPException(400, detail={"code": "UNKNOWN_REVISION_LOCATION_ID"})
    if set(req.keepIds) & (set(req.dropIds) | set(req.similarIds)) or set(req.dropIds) & set(req.similarIds):
        raise HTTPException(400, detail={"code": "CONFLICTING_LOCATION_STATE"})
    payload = req.model_dump(exclude_none=True)
    payload["revisionInstruction"] = "Tạo bản nháp mới, không ghi dữ liệu thật. Giữ keepIds, loại dropIds, thay thế similarIds nếu có ứng viên. Ưu tiên focusId và giữ thứ tự selectedIds trong ngày đầu."
    try:
        result = generate_json("planner", SYSTEM_PLANNER, payload, 700)
        return _validated_plan(_materialize_model_schedule(result, req), req)
    except HTTPException:
        logging.exception("Planner validation failed")
        raise
    except Exception as exc:
        logging.exception("Planner generation failed")
        _unavailable(exc)

@app.post("/assistant/triage")
def triage_assistant(req: AssistantRequest):
    from datetime import datetime, timedelta, timezone
    payload = {"task": "assistant_triage", "question": req.question, "context": {key: value for key, value in req.context.items() if value not in (None, "", [], {})},
        # Vietnam has a fixed UTC+7 offset. Using a fixed offset avoids requiring
        # the external tzdata package on Windows Python installations.
        "today": datetime.now(timezone(timedelta(hours=7))).date().isoformat(),
        "latestMessageOverridesHistory": True, "evidence": []}
    try:
        result = generate_json("assistant", SYSTEM_ASSISTANT_TRIAGE, payload, 400)
        if not isinstance(result.get("inScope"), bool) or not isinstance(result.get("intent"), str): raise ValueError("invalid triage shape")
        reference = classify_place_reference(req.question, req.context.get("place"))
        result["placeReferenceMode"] = reference["mode"]
        place = str(result.get("place") or "").strip().casefold()
        grounded = len(place.split()) >= 2 and re.search(r"(?<!\w)" + re.escape(place) + r"(?!\w)", req.question.casefold())
        if grounded:
            result["placeReferenceMode"] = "explicit"
            result["missing"] = [field for field in result.get("missing", []) if field != "place"]
        elif reference["mode"] == "ambiguous" and reference["confidence"] >= 0.65:
            result["place"] = None
            result["missing"] = list(dict.fromkeys([*(result.get("missing") or []), "place"]))
        return result
    except Exception as exc: _unavailable(exc)

@app.post("/assistant/respond")
def respond_assistant(req: AssistantRequest):
    payload = {"question": req.question, "context": req.context, "evidence": req.evidence[-30:]}
    try:
        intent = req.context.get("intent")
        if intent == "place":
            rows = [row for row in req.evidence if row.get("name") and row.get("stableId")][:5]
            return {"inScope": True, "intent": intent, "needsClarification": False,
                    "answer": (("Nếu muốn tránh mưa, bạn có thể cân nhắc " if req.context.get("indoorPreferred") else "Theo dữ liệu PlanTravel: ") + "; ".join(row["name"] for row in rows) + (". Đây là gợi ý theo loại địa điểm; cần xác nhận khu vực có mái che và giờ mở cửa trước khi đi." if req.context.get("indoorPreferred") else ".")
                               if rows else "Chưa có dữ liệu địa điểm phù hợp cho khu vực bạn hỏi."),
                    "sources": [{"stableId": row["stableId"], "fields": ["name"]} for row in rows],
                    "placeIds": [row["stableId"] for row in rows], "missing": [] if rows else ["places"]}
        result = generate_json("assistant", SYSTEM_ASSISTANT_ANSWER, payload, 700)
        allowed = {str(item.get("stableId") or item.get("id")) for item in req.evidence}
        sources = result.get("sources", [])
        if any(str(source.get("stableId")) not in allowed for source in sources if isinstance(source, dict)):
            raise HTTPException(502, detail={"code": "UNKNOWN_ASSISTANT_SOURCE"})
        result["sources"] = [source for source in sources if isinstance(source, dict) and str(source.get("stableId")) in allowed]
        intent = str(result.get("intent") or "clarification")
        if intent in {"place", "plan"}:
            rows = [item for item in req.evidence if item.get("name")]
            if rows:
                result["answer"] = "Theo dữ liệu PlanTravel, một số địa điểm phù hợp là: " + "; ".join(
                    str(item["name"]) for item in rows[:5]) + ". Mức độ đông khách chưa được xác minh từ dữ liệu hiện có."
                result["placeIds"] = [str(item.get("stableId") or item.get("id")) for item in rows[:5]]
                result["sources"] = [{"stableId": str(item.get("stableId") or item.get("id")), "fields": ["name"]} for item in rows[:5]]
            else:
                result["answer"] = "Mình chưa tìm thấy dữ liệu địa điểm phù hợp để xác minh câu trả lời. Bạn cho biết tỉnh/thành hoặc khu vực cụ thể nhé."
                result["needsClarification"] = True
                result["sources"] = []
                result["placeIds"] = []
        elif intent == "weather":
            forecasts = [item for item in req.evidence if item.get("verified") and (isinstance(item.get("summary"), dict) or isinstance(item.get("forecasts"), list))]
            if forecasts:
                item = forecasts[0]
                summary = item.get("summary")
                if isinstance(summary, dict):
                    low, high = summary.get("minTemperatureC"), summary.get("maxTemperatureC")
                    temperature = f"Nhiệt độ khoảng {low}–{high}°C" if low is not None and high is not None else ""
                    conditions = ", ".join(str(value) for value in (summary.get("conditions") or [])[:2])
                    rain = f"Lượng mưa cao nhất khoảng {summary.get('maxRainMm3h')} mm/3 giờ" if summary.get("maxRainMm3h") is not None else ""
                    details = "; ".join(value for value in (temperature, conditions, rain) if value)
                    result["answer"] = f"Dự báo tại {item.get('place', 'địa điểm đã hỏi')} ngày {item.get('date')}: {details or 'nguồn chưa có đủ chi tiết'} (OpenWeatherMap, cập nhật {item.get('observedAt')})."
                    result["sources"] = [{"stableId": item["stableId"], "fields": ["summary", "observedAt"]}]
                else:
                    result["answer"] = "Nguồn thời tiết đã xác minh nhưng dữ liệu chưa có bản tóm tắt an toàn để hiển thị."
                    result["sources"] = []
            else:
                result["answer"] = next((item.get("message") for item in req.evidence if item.get("message")), "Chưa có nguồn dự báo thời tiết đã xác minh cho yêu cầu này.")
                result["needsClarification"] = False
                result["sources"] = []
                result["missing"] = ["verified_weather_source"]
        elif intent == "system_help":
            result["answer"] = "PlanTravel hỗ trợ tạo lịch trình và tìm địa điểm trong phần lập kế hoạch. Bạn muốn hướng dẫn thao tác nào?"
        elif intent == "out_of_scope":
            result["answer"] = "Mình chỉ hỗ trợ du lịch và cách sử dụng PlanTravel."
            result["sources"] = []
            result["placeIds"] = []
        return result
    except HTTPException: raise
    except Exception as exc: _unavailable(exc)

@app.post("/places/rank")
def rank_places(req: RankRequest):
    try:
        rows = [item.model_dump() for item in req.candidates]
        if req.region:
            region = norm_text(req.region)
            rows = [row for row in rows if any(region in norm_text(row.get(k) or "") for k in ("region", "city", "province", "district", "address"))]
        if req.category:
            category = req.category.casefold()
            rows = [row for row in rows if category in " ".join(str(row.get(k) or "") for k in ("category", "subcategory", "tags")).casefold()]
        return {"results": rank_candidates(req.query, rows, req.limit, req.anchor, req.needs, req.maxBudget)}
    except Exception as exc: _unavailable(exc)

@app.post("/places/search-image")
def search_by_image(req: ImageSearchRequest):
    try:
        return search_image(req.imageDataUrl, req.limit, req.region, req.category, req.query)
    except ValueError:
        raise HTTPException(400, detail={"code": "INVALID_IMAGE", "message": "Không đọc được ảnh truy vấn."})
    except RuntimeError as exc:
        code = str(exc)
        if code in {"IMAGE_SEARCH_UNAVAILABLE", "IMAGE_INDEX_INVALID"}:
            raise HTTPException(503, detail={"code": code, "message": "Tìm kiếm ảnh chưa khả dụng với chỉ mục hiện có."})
        raise HTTPException(503, detail={"code": "IMAGE_ENCODER_UNAVAILABLE", "message": "Encoder ảnh local chưa sẵn sàng."})
