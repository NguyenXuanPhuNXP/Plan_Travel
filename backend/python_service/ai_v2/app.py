import json
import logging
import re
from pathlib import Path
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parents[2] / ".env")
from fastapi import FastAPI, HTTPException
from .model_runtime import (IMAGE_INDEX, SYSTEM_ASSISTANT_ANSWER, SYSTEM_ASSISTANT_HELP_TOPIC, SYSTEM_ASSISTANT_PLAN_ADJUSTMENT, SYSTEM_ASSISTANT_TRIAGE,
    SYSTEM_PLANNER, generate_json, model_status, rank_candidates, norm_text)
from .image_search import search_image
from .schemas import AssistantRequest, BusinessReviewRequest, ImageSearchRequest, PlanAdjustmentRequest, PlannerRequest, RankRequest
from .place_reference_model import classify_place_reference
from .business_review_prompt import BUSINESS_REVIEW_SYSTEM

app = FastAPI(title="PlanTravel independent local AI v2", version="2.0.0")

def _business_schema(result: dict, task: str):
    allowed_recommendations = {"approve", "needs_info", "reject", "manual_review"}
    allowed_risks = {"low", "medium", "high"}
    if not isinstance(result, dict) or result.get("task") != task or not isinstance(result.get("extracted"), dict):
        raise ValueError("INVALID_BUSINESS_REVIEW_SCHEMA")
    if result.get("approvalRecommendation") not in allowed_recommendations or result.get("riskLevel") not in allowed_risks:
        raise ValueError("INVALID_BUSINESS_REVIEW_LABEL")
    if not isinstance(result.get("summary"), str) or not result["summary"].strip():
        raise ValueError("INVALID_BUSINESS_REVIEW_SUMMARY")
    if any(result["extracted"].get(key) is not None and not isinstance(result["extracted"].get(key), str)
           for key in ("legalName", "taxCode", "address")):
        raise ValueError("INVALID_BUSINESS_REVIEW_EXTRACTION")
    if result["riskLevel"] == "high":
        result["approvalRecommendation"] = "manual_review"
    for key in ("mismatches", "risks", "adminChecks"):
        if not isinstance(result.get(key), list) or any(not isinstance(value, str) for value in result[key]):
            raise ValueError("INVALID_BUSINESS_REVIEW_LIST")
    result["extracted"] = {key: result["extracted"].get(key) for key in ("legalName", "taxCode", "address")}
    result["advisoryOnly"] = True
    result["decisionOwner"] = "admin"
    return result

def _business_model_payload(payload: dict):
    # Image bytes are OCR inputs only and must not inflate text-model context.
    return {key: value for key, value in payload.items() if key != "images"}

@app.post("/business/review")
def review_business(req: BusinessReviewRequest):
    payload = req.model_dump(exclude_none=True)
    if req.task == "evidence_ocr_review" and not req.ocrText.strip() and req.images:
        try:
            import base64
            import io
            import numpy as np
            from PIL import Image
            from rapidocr_onnxruntime import RapidOCR
            engine = getattr(review_business, "ocr_engine", None)
            if engine is None:
                engine = RapidOCR(); review_business.ocr_engine = engine
            text_parts = []
            for image in req.images:
                raw = base64.b64decode(str(image.get("data") or ""), validate=True)
                if len(raw) > 5 * 1024 * 1024: raise ValueError("EVIDENCE_IMAGE_TOO_LARGE")
                opened = Image.open(io.BytesIO(raw)).convert("RGB")
                found, _ = engine(np.asarray(opened))
                text_parts.extend(str(item[1]) for item in (found or []) if len(item) > 1 and item[1])
            payload["ocrText"] = "\n".join(text_parts)
            if not payload["ocrText"]: raise ValueError("LOCAL_OCR_NO_TEXT")
        except Exception as exc:
            raise HTTPException(status_code=503, detail={"code": "LOCAL_OCR_UNAVAILABLE", "message": "OCR cục bộ chưa đọc được ảnh; Admin cần kiểm tra thủ công."}) from exc
    if req.task == "evidence_ocr_review" and not payload.get("ocrText", "").strip():
        raise HTTPException(status_code=422, detail={"code": "EVIDENCE_TEXT_REQUIRED", "message": "Thiếu văn bản OCR để phân tích."})
    try:
        payload = _business_model_payload(payload)
        return _business_schema(generate_json("business", BUSINESS_REVIEW_SYSTEM, payload, 420), req.task)
    except Exception as exc:
        logging.exception("Local business AI failed")
        raise HTTPException(status_code=503, detail={"code": "BUSINESS_MODEL_UNAVAILABLE", "message": "Model Business local chưa sẵn sàng; Admin vẫn có thể xét duyệt thủ công."}) from exc

def _normalize_mixed_word_case(text: str) -> str:
    """Normalize accidental inner capitals (e.g. `THời`) for model input only."""
    def normalize(match):
        word = match.group(0)
        tail = word[1:]
        if any(char.isupper() for char in tail) and any(char.islower() for char in word):
            return word[0].upper() + tail.lower()
        return word
    return re.sub(r"[^\W\d_]+", normalize, str(text), flags=re.UNICODE)

def _place_preparation_advice(question: str) -> str:
    lowered = question.casefold()
    if any(term in lowered for term in ("check-in", "check in", "chụp ảnh", "chụp hình", "cảnh đẹp", "ngắm cảnh", "sống ảo")):
        return " Nếu ghé những nơi này, bạn nhớ sạc điện thoại hoặc máy ảnh để chụp hình nhé; giày thoải mái cũng sẽ tiện khi đi tham quan."
    return " Nếu định ghé, bạn nên mang giày thoải mái và nước uống; nhớ kiểm tra giờ hoạt động trước khi đi nếu lịch của bạn phụ thuộc vào giờ mở cửa."

def _weather_preparation_advice(summary: dict) -> str:
    advice = []
    conditions = " ".join(str(value) for value in (summary.get("conditions") or [])).casefold()
    rain = summary.get("maxRainMm3h")
    if summary.get("anyRain") is True or (isinstance(rain, (int, float)) and rain > 0):
        advice.append("mang ô hoặc áo mưa gọn nhẹ vì dự báo có mưa")
    high = summary.get("maxTemperatureC")
    if isinstance(high, (int, float)) and high >= 32 or any(term in conditions for term in ("nắng gắt", "nắng nóng", "hot", "sunny")):
        advice.append("chuẩn bị kính mát, kem chống nắng và nước uống vì trời có thể nắng nóng")
    low = summary.get("minTemperatureC")
    if isinstance(low, (int, float)) and low <= 18:
        advice.append("mang thêm áo khoác mỏng nếu đi vào sáng sớm hoặc buổi tối")
    return " Nếu bạn đi hôm đó, " + "; đồng thời ".join(advice) + "." if advice else " Nếu bạn ra ngoài, mang theo nước uống và xem lại dự báo gần giờ đi để chuẩn bị phù hợp nhé."

def _verified_weather_reply(evidence: list[dict]) -> dict:
    forecasts = [item for item in evidence if item.get("verified") and isinstance(item.get("summary"), dict)]
    if not forecasts:
        message = next((item.get("message") for item in evidence if item.get("message")), "Chưa có nguồn dự báo thời tiết đã xác minh cho yêu cầu này.")
        return {"inScope": True, "intent": "weather", "needsClarification": False, "answer": message,
                "sources": [], "placeIds": [], "missing": ["verified_weather_source"]}
    item = forecasts[0]
    summary = item["summary"]
    low, high = summary.get("minTemperatureC"), summary.get("maxTemperatureC")
    temperature = f"Nhiệt độ khoảng {low}–{high}°C" if low is not None and high is not None else ""
    conditions = ", ".join(str(value) for value in (summary.get("conditions") or [])[:2])
    rain = f"Lượng mưa cao nhất khoảng {summary.get('maxRainMm3h')} mm/3 giờ" if summary.get("maxRainMm3h") is not None else ""
    details = "; ".join(value for value in (temperature, conditions, rain) if value)
    answer = (f"Dự báo tại {item.get('place', 'địa điểm đã hỏi')} ngày {item.get('date')}: "
              f"{details or 'nguồn chưa có đủ chi tiết'} (OpenWeatherMap, cập nhật {item.get('observedAt')})."
              f"{_weather_preparation_advice(summary)}")
    return {"inScope": True, "intent": "weather", "needsClarification": False, "answer": answer,
            "sources": [{"stableId": item["stableId"], "fields": ["summary", "observedAt"]}],
            "placeIds": [], "missing": []}

def _unavailable(error: Exception, task: str = "planner"):
    logging.error("AI request failed: %s", type(error).__name__, exc_info=True)
    reason = str(error)
    if "_MODEL_UNAVAILABLE" in reason or "RANKER_MODEL_UNAVAILABLE" in reason:
        message = "Trợ lý đang gặp trục trặc kết nối. Bạn thử lại sau ít phút nhé." if task == "assistant" else "AI lập kế hoạch đang gặp trục trặc kết nối. Bạn thử lại sau ít phút nhé."
        raise HTTPException(status_code=503, detail={"code": reason, "message": message})
    if isinstance(error, ValueError) or reason == "MODEL_INVALID_JSON":
        message = "Mình chưa thể xử lý câu hỏi này lúc này. Bạn thử lại giúp mình nhé." if task == "assistant" else "Mình chưa tạo được bản nháp lần này vì kết quả AI chưa đúng định dạng. Lịch hiện tại vẫn được giữ; bạn thử lại giúp mình nhé."
        raise HTTPException(status_code=502, detail={"code": reason, "message": message})
    message = "Mình chưa thể trả lời lúc này. Bạn thử lại sau ít phút nhé." if task == "assistant" else "AI lập kế hoạch tạm thời chưa phản hồi. Bạn thử lại sau ít phút nhé."
    raise HTTPException(status_code=503, detail={"code": "AI_V2_UNAVAILABLE", "message": message})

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
    ready = status["plannerReady"] or status["assistantReady"] or status["rankerReady"] or status["businessReady"]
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
    payload = {"task": "assistant_triage", "question": _normalize_mixed_word_case(req.question), "context": {key: value for key, value in req.context.items() if value not in (None, "", [], {})},
        # Vietnam has a fixed UTC+7 offset. Using a fixed offset avoids requiring
        # the external tzdata package on Windows Python installations.
        "today": datetime.now(timezone(timedelta(hours=7))).date().isoformat(),
        "latestMessageOverridesHistory": True, "evidence": []}
    try:
        result = generate_json("assistant", SYSTEM_ASSISTANT_TRIAGE, payload, 400)
        # A concrete trip request with a duration is an action request, even
        # when the small assistant model confuses "Lập kế hoạch ..." with a
        # system-help question. Do not override genuine how-to questions.
        concrete_plan = re.match(
            r"^\s*(?:(?:hay|giup\s+(?:toi|minh|anh|chi))\s+)?(?:(?:toi|minh|em|anh|chi)\s+muon\s+)?(?:lap|tao|len)\s+(?:ke\s+hoach|lich\s+trinh)\b",
            norm_text(req.question))
        duration_match = re.search(r"\b(\d{1,2})\s*(?:ngay|dem|days?)\b", norm_text(req.question))
        if concrete_plan and duration_match:
            result["intent"] = "plan"
            result["purpose"] = None
            if not str(result.get("place") or "").strip():
                place_match = re.search(
                    r"\b(?:du\s+lịch|đến|tới|ở|tại)\s+(.+?)\s+(?:trong\s+)?\d{1,2}\s*(?:ngày|đêm|days?)\b",
                    req.question, flags=re.I)
                if place_match:
                    result["place"] = place_match.group(1).strip()
        if re.search(r"(?<!\w)ngay\s+mai(?!\w)", norm_text(req.question)):
            result["date"] = (datetime.fromisoformat(payload["today"]).date() + timedelta(days=1)).isoformat()
        allowed_intents = {"weather", "place", "plan", "system_help", "account", "out_of_scope", "clarification"}
        system_help_topics = {"introduction", "create_ai_plan", "revise_plan", "manual_plan", "verified_data", "account_privacy"}
        if result.get("intent") in system_help_topics:
            result["purpose"] = result["intent"]
            result["intent"] = "system_help"
        if result.get("intent") == "plan" and result.get("purpose") == "manual_plan":
            result["intent"] = "system_help"
        if not isinstance(result.get("inScope"), bool) or result.get("intent") not in allowed_intents:
            raise HTTPException(502, detail={"code": "INVALID_ASSISTANT_TRIAGE_SCHEMA", "message": "Model chưa trả đúng intent; chưa gửi truy vấn dữ liệu."})
        if result["intent"] == "system_help" and result.get("purpose") not in system_help_topics:
            topic = generate_json("help_topic", SYSTEM_ASSISTANT_HELP_TOPIC,
                {"task": "assistant_help_topic", "question": req.question,
                 "context": {key: value for key, value in req.context.items() if value not in (None, "", [], {})}}, 120)
            if topic.get("topic") in system_help_topics:
                result["purpose"] = topic["topic"]
        reference = classify_place_reference(req.question, req.context.get("place"))
        result["placeReferenceMode"] = reference["mode"]
        place = str(result.get("place") or "").strip().casefold()
        grounded = bool(place) and bool(re.search(r"(?<!\w)" + re.escape(place) + r"(?!\w)", req.question.casefold()))
        if grounded:
            result["placeReferenceMode"] = "explicit"
            result["missing"] = [field for field in result.get("missing", []) if field != "place"]
        elif reference["mode"] == "explicit":
            # Never query or answer for a different place when the current
            # message explicitly names one but the model emits another.
            result["placeMismatch"] = bool(place)
            result["place"] = None
            result["placeReferenceMode"] = "explicit"
            result["missing"] = list(dict.fromkeys([*(result.get("missing") or []), "place"]))
        elif reference["mode"] == "ambiguous" and reference["confidence"] >= 0.65:
            result["place"] = None
            result["missing"] = list(dict.fromkeys([*(result.get("missing") or []), "place"]))
        return result
    except HTTPException:
        raise
    except Exception as exc: _unavailable(exc, "assistant")

@app.post("/assistant/plan-adjustment")
def analyze_plan_adjustment(req: PlanAdjustmentRequest):
    payload = {"instruction": req.instruction.strip(), "selectedItemIndex": req.selectedItemIndex,
        "items": [item.model_dump(exclude_none=True) for item in req.items]}
    try:
        result = generate_json("assistant", SYSTEM_ASSISTANT_PLAN_ADJUSTMENT, payload, 180)
        if not isinstance(result, dict): raise ValueError("INVALID_PLAN_ADJUSTMENT_SCHEMA")
        intent = result.get("intent")
        # The assistant adapter is a small generative model and may copy fields
        # from another schema. Keep its language understanding, but only accept
        # targets and values explicitly grounded in the user's sentence.
        text = req.instruction.strip().casefold()
        explicit_index = None
        ordinal_match = re.search(r"(?:điểm|địa điểm|chỗ|stop|place)\s*(?:thứ\s*)?(\d{1,2})\b", text)
        if ordinal_match:
            explicit_index = int(ordinal_match.group(1)) - 1
        if explicit_index is None:
            explicit_index = req.selectedItemIndex
        if explicit_index not in {item.index for item in req.items}:
            raise ValueError("INVALID_PLAN_ADJUSTMENT_TARGET")
        result["itemIndex"] = explicit_index

        # Explicit Vietnamese wording is a safety correction for common model
        # polarity errors; a dislike never becomes a request to delete a stop.
        if re.search(r"\b(?:không thể đến|bỏ qua|không đến được|đã đóng cửa|cannot visit|skip)\b", text):
            intent = "unavailable"
        elif re.search(r"không\s+(?:thích|muốn|ưa)|(?:ghét|chán)\b|\bdo not like\b|\bdon't like\b", text):
            intent = "deprioritize"
        elif re.search(r"\b(?:thích|ưu tiên|muốn giữ|like|prefer)\b", text):
            intent = "prefer"
        elif re.search(r"\b(?:trễ|muộn|chậm|late)\b", text) and re.search(r"\b\d{1,3}\s*(?:phút|p|minutes?|mins?)\b", text):
            intent = "delay"
        elif re.search(r"\b(?:sớm|early)\b", text) and re.search(r"\b\d{1,3}\s*(?:phút|p|minutes?|mins?)\b", text):
            intent = "early"
        elif re.search(r"\b(?:lúc|vào|tới|đến|at)\s*(?:[01]?\d|2[0-3]):[0-5]\d\b", text):
            intent = "actual_time"
        result["intent"] = intent

        minute_match = re.search(r"(?:trễ|muộn|chậm|sớm|nhanh hơn|trễ hơn|muộn hơn|late|early)\s*(\d{1,3})\s*(?:phút|p|minutes?|mins?)\b|\b(\d{1,3})\s*(?:phút|p|minutes?|mins?)\b", text)
        if intent in {"delay", "early"} and minute_match:
            result["minutes"] = int(next(value for value in minute_match.groups() if value is not None))
        else:
            result["minutes"] = None
        if intent == "actual_time":
            result["actualTime"] = re.search(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", text).group(0) if re.search(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", text) else None
        else:
            result["actualTime"] = None
        allowed = {"delay", "early", "actual_time", "prefer", "deprioritize", "unavailable", "unknown"}
        if intent not in allowed: raise ValueError("INVALID_PLAN_ADJUSTMENT_INTENT")
        index = result.get("itemIndex")
        allowed_indices = {item.index for item in req.items}
        if isinstance(index, bool) or not isinstance(index, int) or index not in allowed_indices:
            raise ValueError("INVALID_PLAN_ADJUSTMENT_TARGET")
        minutes = result.get("minutes")
        actual_time = result.get("actualTime")
        if intent in {"delay", "early"} and (isinstance(minutes, bool) or not isinstance(minutes, int) or not 1 <= minutes <= 720):
            raise ValueError("INVALID_PLAN_ADJUSTMENT_MINUTES")
        if intent == "actual_time" and not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", str(actual_time or "")):
            raise ValueError("INVALID_PLAN_ADJUSTMENT_CLOCK")
        return {"intent": intent, "itemIndex": index,
            "minutes": minutes if intent in {"delay", "early"} else None,
            "actualTime": actual_time if intent == "actual_time" else None}
    except HTTPException:
        raise
    except Exception as exc:
        logging.exception("Assistant plan adjustment analysis failed")
        _unavailable(exc, "assistant")

@app.post("/assistant/respond")
def respond_assistant(req: AssistantRequest):
    payload = {"question": req.question, "context": req.context, "evidence": req.evidence[-30:]}
    try:
        intent = req.context.get("intent")
        if intent == "system_help":
            help_doc = next((item for item in req.evidence if item.get("content")), None)
            if help_doc is None:
                return {"inScope": True, "intent": "system_help", "needsClarification": False,
                        "answer": "Tài liệu hướng dẫn PlanTravel hiện chưa khả dụng.", "sources": [], "missing": ["system_help_document"]}
            purpose = str(req.context.get("purpose") or "")
            content = str(help_doc["content"])
            # The guide is stored as Markdown, while the chat currently renders
            # plain text. Turn its formatting into a warmer, readable reply.
            content = re.sub(r"^##\s+[^\n]+\n+", "", content, count=1)
            content = content.replace("**", "")
            if purpose == "introduction":
                content = ("Mình có thể giúp bạn tìm địa điểm, tạo hoặc chỉnh lịch trình, theo dõi chuyến đi "
                           "và hướng dẫn cách dùng PlanTravel. Bạn muốn tìm hiểu phần nào trước?")
            elif re.match(r"\s*1\.\s", content):
                content = "Bạn có thể làm theo các bước này:\n" + content.strip()
            return {"inScope": True, "intent": "system_help", "needsClarification": False,
                    "answer": content, "sources": [{"stableId": help_doc["stableId"], "fields": ["content"]}],
                    "placeIds": [], "missing": []}
        if intent == "place":
            rows = [row for row in req.evidence if row.get("name") and row.get("stableId")][:5]
            if not rows:
                return {"inScope": True, "intent": intent, "needsClarification": True, "answer": "Chưa tìm thấy địa điểm phù hợp có dữ liệu xác minh.", "sources": [], "placeIds": [], "missing": ["places"]}
            question = req.question.casefold()
            wants_rating = any(term in question for term in ("sao", "đánh giá", "rating"))
            wants_cost = any(term in question for term in ("giá", "chi phí", "bao nhiêu tiền", "phí"))
            wants_hours = any(term in question for term in ("mở cửa", "đóng cửa", "giờ hoạt động", "giờ mở"))
            rendered = []
            for row in rows:
                details = [row["name"]]
                if wants_rating: details.append(f"đánh giá {row['rating']} sao" if row.get("rating") is not None else "chưa có dữ liệu đánh giá")
                if wants_cost: details.append(f"chi phí tham khảo {int(row['estimatedCost']):,}".replace(",", ".") + " VND" if row.get("estimatedCost") is not None else "chưa có dữ liệu giá")
                if wants_hours: details.append(f"giờ mở cửa: {row['openingHours']}" if row.get("openingHours") else "chưa có dữ liệu giờ mở cửa")
                if not (wants_rating or wants_cost or wants_hours): details.append(row.get("address") or "")
                rendered.append(" — ".join(value for value in details if value))
            fields = ["name"] + (["rating"] if wants_rating else []) + (["estimatedCost"] if wants_cost else []) + (["openingHours"] if wants_hours else [])
            popularity_note = " Mức độ đông khách chưa được xác minh từ dữ liệu hiện có." if any(term in question for term in ("đông khách", "nhiều người", "phổ biến", "nổi tiếng")) else ""
            preparation = _place_preparation_advice(req.question)
            return {"inScope": True, "intent": intent, "needsClarification": False,
                    "answer": ("Nếu muốn tránh mưa, có thể cân nhắc " if req.context.get("indoorPreferred") else "Mình tìm thấy trong dữ liệu PlanTravel: ") + "; ".join(rendered) + "." + popularity_note + preparation,
                    "sources": [{"stableId": row["stableId"], "fields": fields} for row in rows],
                    "placeIds": [row["stableId"] for row in rows], "missing": []}
        if intent == "plan":
            rows = [row for row in req.evidence if row.get("name") and row.get("stableId")][:5]
            if not rows:
                return {"inScope": True, "intent": intent, "needsClarification": True,
                        "answer": "Mình chưa tìm thấy địa điểm phù hợp ở khu vực này. Bạn cho biết thêm tỉnh/thành hoặc khu vực muốn ghé nhé.",
                        "sources": [], "placeIds": [], "missing": ["places"]}
            return {"inScope": True, "intent": intent, "needsClarification": False,
                    "answer": "Mình đã tìm được một số địa điểm phù hợp trong PlanTravel: " + "; ".join(row["name"] for row in rows) + ". Bạn có thể mở Lập kế hoạch AI để xếp các điểm này thành lịch trình theo ngày.",
                    "sources": [{"stableId": row["stableId"], "fields": ["name"]} for row in rows],
                    "placeIds": [row["stableId"] for row in rows], "missing": []}
        if intent == "weather":
            return _verified_weather_reply(req.evidence)
        result = generate_json("assistant", SYSTEM_ASSISTANT_ANSWER, payload, 420)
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
        elif intent == "account":
            account = next((item for item in req.evidence if str(item.get("stableId", "")).startswith("account:")), None)
            if account is None:
                result["answer"] = "Đăng nhập để xem dữ liệu chuyến đi gắn với tài khoản của bạn."
                result["sources"] = []
                result["needsClarification"] = True
                result["missing"] = ["authenticated_account"]
        elif intent == "out_of_scope":
            result["answer"] = "Mình chỉ hỗ trợ du lịch và cách sử dụng PlanTravel."
            result["sources"] = []
            result["placeIds"] = []
        return result
    except HTTPException: raise
    except Exception as exc: _unavailable(exc, "assistant")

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
