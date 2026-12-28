import json
import os
import re
from pathlib import Path
from threading import RLock

import torch
import torch.nn.functional as F
from peft import PeftModel
from transformers import AutoModel, AutoModelForCausalLM, AutoTokenizer
from .json_output import decode_generated_json

ROOT = Path(__file__).resolve().parent
BASE_ID = os.getenv("AI_V2_BASE_MODEL", "Qwen/Qwen2.5-0.5B-Instruct")
PLAN_ADAPTER = Path(os.getenv("AI_V2_PLAN_ADAPTER", str(ROOT / "models" / "planner-qwen2.5-0.5b-lora")))
ASSISTANT_ADAPTER = Path(os.getenv("AI_V2_ASSISTANT_ADAPTER", str(ROOT / "models" / "assistant-qwen2.5-0.5b-lora")))
HELP_TOPIC_ADAPTER = Path(os.getenv("AI_V2_HELP_TOPIC_ADAPTER", str(ROOT / "models" / "help-topic-qwen2.5-0.5b-lora")))
BUSINESS_ADAPTER = Path(os.getenv("AI_V2_BUSINESS_ADAPTER", str(ROOT / "models" / "business-review-qwen2.5-0.5b-lora")))
RANKER_DIR = Path(os.getenv("AI_V2_RANKER_MODEL", str(ROOT / "models" / "ranker-e5-small")))
IMAGE_INDEX = Path(os.getenv("AI_V2_IMAGE_INDEX", str(ROOT / "models" / "image_index.json")))

SYSTEM_PLANNER = ("Bạn là bộ lập lịch PlanTravel. Chọn địa điểm chỉ từ candidateLocations. "
    "Đọc task, yêu cầu, sở thích, ngân sách, focusId, selectedIds, keepIds, dropIds, similarIds và currentPlan. "
    "Trả đúng một JSON ngắn theo schema {days:[{locationIds:[string]}]}. "
    "Mảng days phải có đúng số ngày yêu cầu; mỗi locationIds có tối đa maxStopsPerDay ID. "
    "Nếu có đủ địa điểm hợp lệ cho số ngày, không để ngày nào trống; phân bổ địa điểm hợp lý qua tất cả các ngày. "
    "Mỗi ngày nên có lịch đủ dùng trong khung 08:00-21:30: tối đa 6 hoạt động, thường gồm 3 điểm tham quan, địa điểm ăn trưa, địa điểm ăn tối và một điểm nghỉ ngơi nếu các loại đó có trong candidateLocations. "
    "Không dùng một quán cho nhiều bữa trong cùng lịch. Không tự tạo địa điểm ăn uống hoặc nghỉ ngơi nếu candidateLocations không có; để phần thiếu cho backend báo rõ. "
    "Ưu tiên xếp quán ăn gần 11:30-14:00 và 17:30-20:30; điểm nghỉ gần 14:00-16:30. Tránh xếp toàn bộ hoạt động vào buổi sáng hoặc bỏ trống buổi ăn/nghỉ khi có ứng viên phù hợp. "
    "Chỉ chép ID có trong candidateLocations; không tạo tên hay ID. Không lặp ID. "
    "Đặt focusId và keepIds trước, giữ selectedIds nếu phù hợp; bỏ dropIds và chọn ứng viên thay thế phù hợp cho similarIds. "
    "Phân bổ các điểm phù hợp nhất vào những ngày, ưu tiên gần nhau nếu tọa độ có sẵn; nếu có startLocation, ưu tiên điểm ngày đầu thuận tiện từ vị trí đó. "
    "Không thêm trường nào khác, không giải thích, không markdown.")
SYSTEM_ASSISTANT_TRIAGE = ("Phân tích câu hỏi mới nhất trước khi tra cứu. Trả JSON thuần {inScope, intent, place, date, hour, category, purpose, query, durationDays, indoorPreferred, missing}. "
    "intent bắt buộc chỉ thuộc weather, place, plan, system_help, account, out_of_scope, clarification. Không dùng purpose như price hoặc openingHours làm intent; các giá trị đó chỉ được đặt trong purpose/query. Chỉ hỗ trợ du lịch, tài khoản hiện tại và cách dùng PlanTravel. "
    "Câu hỏi xin chỉ dẫn thao tác (cách làm, các bước, chức năng là gì, giới thiệu hệ thống, PlanTravel là gì, hệ thống hoạt động ra sao) là system_help. Với system_help, purpose là một trong introduction, create_ai_plan, revise_plan, manual_plan, verified_data, account_privacy để backend lấy đúng mục hướng dẫn; không dùng purpose như intent. Ví dụ output: ‘Giới thiệu về PlanTravel’ => {inScope:true,intent:system_help,purpose:introduction}; ‘Tạo lịch trình bằng AI như thế nào?’ => {inScope:true,intent:system_help,purpose:create_ai_plan}; ‘Cách tạo lại kế hoạch?’ => {inScope:true,intent:system_help,purpose:revise_plan}; ‘Lập kế hoạch thủ công ra sao?’ => {inScope:true,intent:system_help,purpose:manual_plan}; ‘Nguồn giá và giờ mở cửa được xác minh thế nào?’ => {inScope:true,intent:system_help,purpose:verified_data}; ‘Quyền riêng tư dữ liệu tài khoản ra sao?’ => {inScope:true,intent:system_help,purpose:account_privacy}. Câu hỏi xem một chuyến/lịch trình thuộc về ‘tôi/mình’, các địa điểm ‘tôi đã ghé/check-in’, lịch sử hoặc dữ liệu tài khoản là account, kể cả khi có tên thành phố. Phân biệt: ‘Chuyến đi Vũng Tàu của tôi có những nơi nào?’ => account; ‘Gợi ý điểm du lịch ở Vũng Tàu’ => place. Không suy ra dữ liệu cá nhân trước khi backend xác minh user đăng nhập. "
    "Câu hỏi về điểm đánh giá hơn X sao, giá/phí hoặc giờ mở cửa là place; giữ tiêu chí trong query và chỉ trả lời khi evidence có trường tương ứng. "
    "Hỏi giờ mở cửa, mức giá hoặc đánh giá của một địa điểm không phải câu hỏi thời tiết. Chỉ dùng intent=weather khi người dùng hỏi nhiệt độ, mưa/nắng hoặc dự báo khí tượng. "
    "Ví dụ phân biệt: ‘Chuyến đi Vũng Tàu của tôi có những nơi nào?’ và ‘Các điểm dừng trong chuyến Nha Trang của mình là gì?’ => intent=account; ‘Cách tạo lại kế hoạch bằng AI và lưu bản mới?’ => system_help; ‘Những điểm trên 4 sao ở Vũng Tàu?’ => intent=place, place=Vũng Tàu, query giữ rating > 4; ‘Giờ mở cửa của Chợ Bến Thành thế nào?’ và ‘Hồ X mở cửa lúc mấy giờ?’ => intent=place, place là tên địa điểm, query hỏi openingHours; chỉ ‘Thời tiết tại Chợ Bến Thành thế nào?’ mới là weather. "
    "Nhận diện ngữ nghĩa tiếng Việt tự nhiên, biến thể không dấu, lỗi gõ nhẹ và câu hỏi nối tiếp. Câu hỏi về mưa, nắng, nhiệt độ hoặc dự báo ở một nơi là weather và nằm trong phạm vi du lịch. "
    "Khi câu hỏi hỏi chỗ/địa điểm ở một thành phố đã nêu, hãy trích đúng thành phố vào place thay vì hỏi lại. Ví dụ: ‘Ở Đà Lạt có chỗ nào đẹp để check-in?’ -> intent=place, place=‘Đà Lạt’, purpose=‘check-in’, missing=[]; ‘Gợi ý quán ăn ở Đà Lạt’ -> intent=place, place=‘Đà Lạt’, purpose=‘ăn uống’, missing=[]. Cụm ‘ở X’ hoặc ‘tại X’ trong câu yêu cầu tìm chỗ là địa danh, không phải thiếu thông tin. "
    "Giải quyết ngày tương đối dựa trên trường today trong input. Khi câu hỏi mới nêu địa điểm hoặc ngày rõ ràng, luôn dùng giá trị mới đó và bỏ giá trị mâu thuẫn trong context/history. "
    "Chỉ lấy place từ câu hỏi mới nhất. Chỉ được kế thừa place trong context nếu câu mới dùng đại từ/tham chiếu rõ ràng như ‘ở đó’, ‘chỗ ấy’, ‘thành phố đó’; không được kế thừa chỉ vì câu hỏi thiếu tên đầy đủ. "
    "Nếu câu mới có một mảnh tên địa danh chưa đủ phân biệt (ví dụ ‘Ninh’, ‘Bình’, ‘Long’, ‘Hòa’), place phải là null và missing phải có ‘place’, kể cả khi context có một thành phố cũ. Ví dụ câu ‘Thời tiết tại ninh 3 ngày tới thế nào?’ với context.place=‘Vũng Tàu’ phải trả place=null và missing=['place']; không dùng Vũng Tàu. Hỏi người dùng muốn nói địa điểm nào. Không tự hoàn thiện mảnh tên từ context hoặc danh sách địa điểm. "
    "Phân biệt dự báo thời tiết và chọn hoạt động theo tình huống: câu hỏi nên đi đâu/làm gì khi trời mưa, nắng nóng, thời tiết xấu là intent=place, không phải weather. Không cần ngày cụ thể cho lời khuyên giả định. "
    "Ví dụ: 'Nếu trời mưa ở Đà Lạt nên đi đâu?' => {inScope:true,intent:place,place:'Đà Lạt',date:null,purpose:'địa điểm trong nhà tránh mưa',indoorPreferred:true,missing:[]}. "
    "'Trời mưa ở Vũng Tàu thì chơi gì?' => intent=place,place='Vũng Tàu',indoorPreferred=true,missing=[]. 'Ngày mai Đà Lạt có mưa không?' => intent=weather,indoorPreferred=false; cần tra dự báo ngày mai. "
    "indoorPreferred là boolean: true khi muốn tránh mưa/nắng hoặc muốn hoạt động trong nhà, false ở câu khác. Ưu tiên mục đích hỏi (gợi ý địa điểm hay xem dự báo) hơn từ khóa mưa/thời tiết. "
    "Không tự đặt ngày trong quá khứ cho yêu cầu tương lai. Chỉ dùng context để hoàn tất câu nối tiếp có tham chiếu rõ; không chép ngày cũ nếu người dùng hỏi ‘hôm nay/ngày mai’. "
    "Ngày tương đối phải tính từ trường today trong input: nếu today=2026-12-24 thì ‘ngày mai’ là 2026-12-25 (cộng đúng một ngày), không cộng hai ngày và không lấy ngày trong history. Tên địa điểm phải phản ánh địa danh được nêu trong câu hỏi mới nhất; tuyệt đối không thay bằng thành phố trong context. Nếu có thể, chép đúng tên địa điểm từ câu hỏi. "
    "Thiếu địa điểm/ngày cần thiết thì nêu missing; không tự tra cứu, bịa hoặc điền giả.")
SYSTEM_ASSISTANT_PLAN_ADJUSTMENT = ("Tác vụ riêng: phân loại đúng một yêu cầu điều chỉnh lịch. Không trả lời hội thoại, không tạo lịch. "
    "Chỉ trả JSON thuần theo mẫu {intent,itemIndex,minutes,actualTime}. Không dùng intent của tác vụ trợ lý khác như plan, place, weather. "
    "intent chỉ được là delay, early, actual_time, prefer, deprioritize, unavailable, unknown. itemIndex là số 0-based trong mảng items. "
    "Ví dụ: input ‘Tôi đang trễ 30 phút’, selectedItemIndex=0 => {intent:'delay',itemIndex:0,minutes:30,actualTime:null}. "
    "Ví dụ: ‘Tôi không thích điểm thứ 3’, selectedItemIndex=0 => {intent:'deprioritize',itemIndex:2,minutes:null,actualTime:null}. "
    "Ví dụ: ‘Tôi thích điểm này’, selectedItemIndex=1 => {intent:'prefer',itemIndex:1,minutes:null,actualTime:null}. "
    "Ví dụ: ‘Đến điểm thứ 2 lúc 14:30’ => {intent:'actual_time',itemIndex:1,minutes:null,actualTime:'14:30'}. "
    "Ví dụ: ‘Không thể đến điểm thứ 2’ => {intent:'unavailable',itemIndex:1,minutes:null,actualTime:null}. "
    "Trễ/muộn/chậm N phút => delay; sớm N phút => early. Chỉ câu nói rõ bỏ qua/không thể đến/đã đóng mới là unavailable; không thích nghĩa là deprioritize, không xóa. "
    "Nếu không nêu điểm, dùng selectedItemIndex. Nếu câu không rõ hoặc nói sang ngày khác, dùng unknown. Không bịa index, phút hoặc giờ. minutes là số nguyên 1-720 hoặc null; actualTime là HH:mm hoặc null.")
SYSTEM_ASSISTANT_ANSWER = ("Bạn là trợ lý du lịch PlanTravel. Chỉ dùng evidence và context trong input. Trả JSON thuần {inScope,intent,needsClarification,answer,sources:[{stableId,fields}],placeIds,missing}. "
    "Ngôn ngữ câu trả lời phải đồng nhất với ngôn ngữ câu hỏi mới nhất. Nếu câu hỏi bằng tiếng Việt, toàn bộ answer phải bằng tiếng Việt có dấu; tuyệt đối không chèn câu hoặc cụm tiếng Anh, Trung hay ngôn ngữ khác. Không nhắc lại prompt hoặc quá trình suy luận. "
    "Giọng trả lời thân thiện, tự nhiên như một người tư vấn du lịch đang trò chuyện: ưu tiên xưng ‘mình’ và gọi người dùng là ‘bạn’, dùng câu ngắn gọn, nối ý mềm mại; tránh mở đầu lặp lại kiểu ‘Theo dữ liệu...’, tránh văn phong biểu mẫu hoặc máy móc. Vẫn phải chính xác và không thêm dữ kiện ngoài evidence. "
    "Mỗi stableId trong sources và mỗi ID trong placeIds phải chép chính xác từ evidence; tuyệt đối không tạo, sửa hoặc thêm ID. "
    "Chỉ liệt kê nguồn thực sự có trong evidence. Không bịa giá, thời tiết, giờ mở cửa, tọa độ, tên địa điểm hoặc tuyến. Nếu evidence thiếu, nói rõ và hỏi ngắn gọn. "
    "Với system_help, trả lời trực tiếp đúng thao tác người dùng hỏi, theo từng bước ngắn có đánh số; dùng đúng tên nút/mục trong tài liệu Markdown evidence, nói rõ bước xem trước và bước lưu nếu câu hỏi hỏi cách tạo/lưu kế hoạch. Không hỏi lại nếu tài liệu đã đủ để trả lời. Ví dụ câu ‘Tôi muốn tạo kế hoạch thì làm như thế nào?’ cần hướng dẫn mở Lập kế hoạch (AI), điền điểm đến/ngày/thông tin chuyến đi, bấm Tạo lịch trình, kiểm tra bản nháp rồi bấm Lưu kế hoạch. Với account, chỉ nói về evidence tài khoản hiện tại. Với place, nêu tên và đúng dữ kiện được hỏi (rating, giá, openingHours); nếu trường null thì nói chưa có dữ liệu. "
    "Trả lời súc tích, tối đa hai câu ngắn trừ hướng dẫn system_help; với dự báo ngày chỉ nêu khoảng nhiệt độ, tình trạng mưa và điều kiện chính, không liệt kê từng mốc 3 giờ trừ khi người dùng yêu cầu.")
SYSTEM_ASSISTANT_HELP_TOPIC = ("Bạn phân loại chủ đề hướng dẫn PlanTravel. Chỉ trả JSON thuần {topic}. "
    "topic bắt buộc thuộc introduction, create_ai_plan, revise_plan, manual_plan, verified_data, account_privacy. "
    "Giới thiệu/phạm vi hệ thống -> introduction; tạo lịch AI lần đầu -> create_ai_plan; giữ/bỏ/tìm nơi thay thế hoặc xếp lại lịch cũ -> revise_plan; "
    "tự chọn nơi đi và tự xếp giờ -> manual_plan; giá, giờ mở cửa, nguồn và xác minh -> verified_data; quyền truy cập chuyến/lịch sử cá nhân -> account_privacy. "
    "Từ ‘tôi’ không tự động có nghĩa là quyền riêng tư. Nếu hỏi thao tác tự chọn điểm đến/tự xếp lịch thì manual_plan; chỉ account_privacy khi hỏi dữ liệu tài khoản, lịch sử, chuyến đã lưu hoặc nơi đã ghé. "
    "Ví dụ: ‘PlanTravel hỗ trợ việc gì?’ -> {topic:introduction}; ‘Tạo kế hoạch AI ra sao?’ -> {topic:create_ai_plan}; "
    "‘Giữ vài nơi, bỏ vài nơi rồi tạo lịch mới ở đâu?’ -> {topic:revise_plan}; ‘Tôi tự chọn điểm đến và xếp giờ ở đâu?’ -> {topic:manual_plan}; "
    "‘Giá địa điểm được xác minh thế nào?’ -> {topic:verified_data}; ‘AI chỉ được đọc lịch sử chuyến đi nào?’ -> {topic:account_privacy}.")

_lock = RLock()
_tokenizer = None
_model = None
_rank_tokenizer = None
_rank_model = None
_active_adapter = None

def _weights_ready(directory):
    # An LFS pointer exists on disk but is not a loadable model artifact.
    from safetensors import safe_open
    paths = list(Path(directory).glob("*.safetensors"))
    if not paths: return False
    try:
        for path in paths:
            with safe_open(str(path), framework="pt", device="cpu") as weights:
                if not list(weights.keys()): return False
        return True
    except Exception:
        return False


def model_status():
    image_ready = False
    if IMAGE_INDEX.exists():
        try:
            data = json.loads(IMAGE_INDEX.read_text(encoding="utf-8"))
            minimum = int(os.getenv("AI_V2_IMAGE_MIN_LOCATIONS", "25"))
            image_ready = data.get("model") == "openai/clip-vit-base-patch32" and len({row.get("stableId") for row in data.get("locations", [])}) >= minimum
        except Exception: image_ready = False
    return {"plannerReady": _weights_ready(PLAN_ADAPTER) and (PLAN_ADAPTER / "adapter_config.json").exists(),
            "assistantReady": _weights_ready(ASSISTANT_ADAPTER) and (ASSISTANT_ADAPTER / "adapter_config.json").exists(),
            "rankerReady": _weights_ready(RANKER_DIR) and (RANKER_DIR / "config.json").exists(),
            "placeReferenceReady": (ROOT / "models" / "place-reference-classifier" / "model.pt").exists(),
            "businessReady": _weights_ready(BUSINESS_ADAPTER) and (BUSINESS_ADAPTER / "adapter_config.json").exists(),
            "imageSearchReady": image_ready, "baseModel": BASE_ID,
            "device": "cuda" if torch.cuda.is_available() else "cpu"}

def _load_generation_model(adapter_name: str):
    global _tokenizer, _model, _active_adapter
    with _lock:
        adapter_path = {"planner": PLAN_ADAPTER, "assistant": ASSISTANT_ADAPTER,
                        "help_topic": HELP_TOPIC_ADAPTER, "business": BUSINESS_ADAPTER}.get(adapter_name)
        if adapter_path is None:
            raise RuntimeError(f"UNKNOWN_MODEL_ADAPTER:{adapter_name}")
        if not (adapter_path / "adapter_config.json").exists() or not _weights_ready(adapter_path):
            raise RuntimeError(f"{adapter_name.upper()}_MODEL_UNAVAILABLE")
        if _model is None:
            _tokenizer = AutoTokenizer.from_pretrained(BASE_ID, local_files_only=True)
            dtype = torch.float16 if torch.cuda.is_available() else torch.float32
            base = AutoModelForCausalLM.from_pretrained(BASE_ID, torch_dtype=dtype, low_cpu_mem_usage=True, local_files_only=True)
            if torch.cuda.is_available(): base = base.to("cuda")
            _model = PeftModel.from_pretrained(base, str(adapter_path), adapter_name=adapter_name, is_trainable=False)
            if adapter_name == "planner" and (ASSISTANT_ADAPTER / "adapter_config.json").exists():
                _model.load_adapter(str(ASSISTANT_ADAPTER), adapter_name="assistant", is_trainable=False)
            elif adapter_name == "assistant" and (PLAN_ADAPTER / "adapter_config.json").exists():
                _model.load_adapter(str(PLAN_ADAPTER), adapter_name="planner", is_trainable=False)
            if adapter_name == "help_topic":
                for name, path in (("assistant", ASSISTANT_ADAPTER), ("planner", PLAN_ADAPTER)):
                    if (path / "adapter_config.json").exists() and name not in _model.peft_config:
                        _model.load_adapter(str(path), adapter_name=name, is_trainable=False)
        elif adapter_name not in _model.peft_config:
            _model.load_adapter(str(adapter_path), adapter_name=adapter_name, is_trainable=False)
        _model.set_adapter(adapter_name)
        _active_adapter = adapter_name
        return _tokenizer, _model

def _generate_json(adapter_name: str, system: str, payload: dict, max_new_tokens: int = 1800):
    canonical = {}
    if adapter_name == "planner" and payload.get("candidateLocations"):
        rows = payload["candidateLocations"]
        aliases = {str(row["id"]): str(i + 1) for i, row in enumerate(rows)}
        canonical = {value: key for key, value in aliases.items()}
        payload = dict(payload)
        payload["candidateLocations"] = [{**{k: row[k] for k in ("name", "category", "subcategory", "estimatedCost", "aiScore", "latitude", "longitude") if row.get(k) is not None},
                                          "id": aliases[str(row["id"])]} for row in rows]
        for field in ("keepIds", "selectedIds", "dropIds", "similarIds"):
            payload[field] = [aliases[str(key)] for key in payload.get(field, []) if str(key) in aliases]
        payload["focusId"] = aliases.get(str(payload.get("focusId")))
        if payload.get("currentPlan"):
            payload["currentPlan"] = [{"locationIds": [aliases[k] for item in day.get("items", [])
                if (k := str((item.get("location") or {}).get("stableId") or item.get("locationId"))) in aliases]}
                for day in payload["currentPlan"].get("days", [])]
        max_new_tokens = min(max_new_tokens, 40 + payload["days"] * (12 + payload["maxStopsPerDay"] * 5))
    tokenizer, model = _load_generation_model(adapter_name)
    model.eval()
    # Training records use JavaScript JSON.stringify, which emits compact JSON.
    # Keep inference prompts in the same format instead of adding Python's spaces.
    messages = [{"role": "system", "content": system}, {"role": "user", "content": json.dumps(payload, ensure_ascii=False, separators=(",", ":"))}]
    prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    tokens = tokenizer(prompt, return_tensors="pt", add_special_tokens=False)
    if torch.cuda.is_available(): tokens = {key: value.to("cuda") for key, value in tokens.items()}
    constraints = {}
    if canonical:
        decoder = PlannerJsonConstraint(tokenizer, payload, tokens["input_ids"].shape[1])
        constraints["prefix_allowed_tokens_fn"] = decoder.allowed
        max_new_tokens = max(max_new_tokens, decoder.token_budget)
    with torch.inference_mode():
        output = model.generate(**tokens, **constraints, max_new_tokens=max_new_tokens, do_sample=False, temperature=None, top_p=None, top_k=None, repetition_penalty=1.04,
            pad_token_id=tokenizer.eos_token_id, eos_token_id=tokenizer.eos_token_id)
    generated = tokenizer.decode(output[0, tokens["input_ids"].shape[1]:], skip_special_tokens=True).strip()
    generated = re.sub(r"^```(?:json)?\s*|\s*```$", "", generated, flags=re.I).strip()
    try:
        value = decode_generated_json(generated)
        if canonical:
            for day in value["days"]:
                day["locationIds"] = [canonical[str(key)] for key in day["locationIds"]]
        return value
    except (json.JSONDecodeError, ValueError) as exc:
        raise RuntimeError("MODEL_INVALID_JSON") from exc


def generate_json(adapter_name: str, system: str, payload: dict, max_new_tokens: int = 1800):
    # Adapter selection and inference must be atomic across concurrent requests.
    with _lock:
        return _generate_json(adapter_name, system, payload, max_new_tokens)


class PlannerJsonConstraint:
    """Constrain decoding, not the ranking: the model chooses each unused input ID.

    Literal JSON, day counts, stop caps and required IDs are enforced during
    generation. No alternative itinerary is manufactured on model failure.
    """
    def __init__(self, tokenizer, payload, prompt_length):
        self.tokenizer, self.prompt_length = tokenizer, prompt_length
        excluded = set(payload.get("dropIds", [])) | set(payload.get("similarIds", []))
        self.available = [str(row["id"]) for row in payload["candidateLocations"] if str(row["id"]) not in excluded]
        self.required = list(dict.fromkeys([str(x) for x in [payload.get("focusId"), *payload.get("keepIds", []), *payload.get("selectedIds", [])] if x is not None]))
        if any(x not in self.available for x in self.required):
            raise ValueError("REQUIRED_LOCATION_UNAVAILABLE")
        days, cap = int(payload["days"]), int(payload["maxStopsPerDay"])
        total = min(len(self.available), days * min(6, cap))
        total = max(total, len(self.required))
        if total > days * cap:
            raise ValueError("REQUIRED_LOCATIONS_EXCEED_CAPACITY")
        counts = [total // days + (i < total % days) for i in range(days)]
        self.rows = {str(row["id"]): row for row in payload["candidateLocations"]}
        self.slot_roles = []
        self.stages = []
        def literal(value): self.stages.append([(self.encode(value), None)])
        literal('{"days":[')
        for day, count in enumerate(counts):
            if day: literal(',')
            literal('{"locationIds":[')
            for slot in range(count):
                if slot: literal(',')
                self.stages.append(None)
                self.slot_roles.append((day, ["attraction", "meal", "rest", "attraction", "meal", "attraction"][slot % 6]))
            literal(']}')
        literal(']}')
        self.stage, self.offset, self.consumed = 0, 0, 0
        self.options = self.stages[0]
        self.used = set()
        self.chosen_by_day = {}
        self.slot_index = -1
        self.remaining_slots = total
        self.token_budget = sum(len(s[0][0]) for s in self.stages if s is not None) + total * max([len(self.encode(json.dumps(x))) for x in self.available] or [1]) + 1

    def encode(self, text):
        return self.tokenizer.encode(text, add_special_tokens=False)

    def advance(self, token):
        self.options = [(seq, key) for seq, key in self.options if seq[self.offset] == token]
        self.offset += 1
        completed = [(seq, key) for seq, key in self.options if len(seq) == self.offset]
        if not completed: return
        _, key = completed[0]
        if key is not None:
            self.used.add(key)
            day, _ = self.slot_roles[self.slot_index]
            self.chosen_by_day.setdefault(day, []).append(key)
            self.remaining_slots -= 1
        self.stage += 1
        self.offset = 0
        if self.stage == len(self.stages): return
        self.options = self.stages[self.stage]
        if self.options is None:
            self.slot_index += 1
            day, role = self.slot_roles[self.slot_index]
            pending = [x for x in self.required if x not in self.used]
            choices = pending if len(pending) == self.remaining_slots else [x for x in self.available if x not in self.used]
            if len(pending) != self.remaining_slots:
                def kind(key):
                    row = self.rows[key]
                    category = str(row.get("category") or "").casefold()
                    subtype = str(row.get("subcategory") or "").casefold()
                    text = category + "." + subtype
                    if re.search(r"park|garden|spa|wellness|cafe|coffee", text): return "rest"
                    if re.search(r"restaurant|fast.?food|food.?court|catering|food", text): return "meal"
                    if category in ("tourism", "entertainment", "leisure", "natural", "heritage"): return "attraction"
                    return "other"
                matching = [x for x in choices if kind(x) == role]
                if matching: choices = matching
                # Prefer a compact day when enough candidates of the same role
                # exist. Coordinates come exclusively from the location dataset.
                previous = self.chosen_by_day.get(day, [])
                if previous:
                    from math import radians, sin, cos, asin, sqrt
                    anchor = self.rows[previous[0]]
                    def distance(key):
                        row = self.rows[key]
                        try:
                            a,b,c,d = map(radians, [float(anchor["latitude"]),float(anchor["longitude"]),float(row["latitude"]),float(row["longitude"])])
                            return 12742 * asin(min(1,sqrt(sin((c-a)/2)**2+cos(a)*cos(c)*sin((d-b)/2)**2)))
                        except (KeyError, TypeError, ValueError): return float("inf")
                    nearby = [x for x in choices if distance(x) <= 10]
                    if nearby: choices = nearby
            self.options = [(self.encode(json.dumps(x)), x) for x in choices]

    def allowed(self, batch_id, input_ids):
        generated = input_ids[self.prompt_length:].tolist()
        for token in generated[self.consumed:]: self.advance(token)
        self.consumed = len(generated)
        if self.stage == len(self.stages): return [self.tokenizer.eos_token_id]
        return list({seq[self.offset] for seq, _ in self.options})


def _load_ranker():
    global _rank_tokenizer, _rank_model
    with _lock:
        if _rank_model is None:
            if not (RANKER_DIR / "config.json").exists(): raise RuntimeError("RANKER_MODEL_UNAVAILABLE")
            _rank_tokenizer = AutoTokenizer.from_pretrained(RANKER_DIR, local_files_only=True)
            dtype = torch.float16 if torch.cuda.is_available() else torch.float32
            _rank_model = AutoModel.from_pretrained(RANKER_DIR, torch_dtype=dtype, local_files_only=True)
            if torch.cuda.is_available(): _rank_model = _rank_model.to("cuda")
            _rank_model.eval()
    return _rank_tokenizer, _rank_model

def _embed_texts(texts):
    tokenizer, model = _load_ranker()
    batch = tokenizer(texts, padding=True, truncation=True, max_length=256, return_tensors="pt")
    if torch.cuda.is_available(): batch = {key: val.to("cuda") for key, val in batch.items()}
    with torch.inference_mode():
        hidden = model(**batch).last_hidden_state
        mask = batch["attention_mask"].unsqueeze(-1).expand(hidden.size()).float()
        pooled = (hidden * mask).sum(1) / mask.sum(1).clamp(min=1e-9)
        return F.normalize(pooled, p=2, dim=1)

def rank_candidates(query: str, candidates: list[dict], limit=20, anchor=None, needs=None, max_budget=None):
    query_text = "query: " + query
    docs = ["passage: " + ". ".join(str(v) for v in [x.get("name"), x.get("category"), x.get("subcategory"), x.get("region"), x.get("city"), x.get("province"), x.get("description"), " ".join(x.get("tags") or [])] if v) for x in candidates]
    vectors = _embed_texts([query_text, *docs])
    semantic = (vectors[1:] @ vectors[0]).detach().float().cpu().tolist()
    q = query.casefold()
    scored = []
    for row, sim in zip(candidates, semantic):
        keyword = 1.0 if q in (row.get("name") or "").casefold() else 0.0
        words = [word for word in q.split() if len(word) > 2]
        haystack = " ".join(str(row.get(key) or "") for key in ("name", "category", "subcategory", "region", "city", "province", "description", "tags")).casefold()
        keyword = max(keyword, sum(word in haystack for word in words) / max(1, len(words)))
        rank_bonus = 1.0 / (1.0 + max(0, int(row["rank"]) - 1) / 20) if row.get("rank") else 0.0
        rating = max(0.0, min(5.0, float(row.get("rating") or 0.0))) / 5.0
        distance_bonus = 0.0
        if anchor and row.get("latitude") is not None and row.get("longitude") is not None:
            try:
                from math import radians, sin, cos, asin, sqrt
                lat1, lon1, lat2, lon2 = map(radians, [float(anchor["latitude"]), float(anchor["longitude"]), float(row["latitude"]), float(row["longitude"])])
                h = sin((lat2-lat1)/2)**2 + cos(lat1)*cos(lat2)*sin((lon2-lon1)/2)**2
                km = 6371 * 2 * asin(sqrt(h))
                distance_bonus = 1 / (1 + km / 5)
                row["distanceKm"] = round(km, 2)
            except (KeyError, TypeError, ValueError): pass
        normalized_haystack = norm_text(haystack)
        requested = [norm_text(str(need)) for need in (needs or []) if str(need).strip()]
        need_match = sum(need in normalized_haystack for need in requested) / max(1, len(requested)) if requested else 0.5
        if max_budget is None or row.get("estimatedCost") is None:
            budget_fit = None
        else:
            cost = max(0.0, float(row["estimatedCost"]))
            budget_fit = 1.0 if cost <= float(max_budget) else max(0.0, float(max_budget) / max(1.0, cost))
        score = combine_relevance_scores((float(sim) + 1) / 2, keyword, rank_bonus, rating,
                                         need_match if requested else None,
                                         budget_fit)
        if anchor: score = 0.9 * score + 0.1 * distance_bonus
        scored.append({**row, "score": round(score, 6), "semanticScore": round((float(sim)+1)/2, 6), "keywordScore": round(keyword, 6),
                       "reason": "Được xếp theo độ tương đồng mô tả, từ khóa và tín hiệu dữ liệu hệ thống."})
    scored.sort(key=lambda x: (-x["score"], str(x.get("id"))))
    return scored[:limit]

def combine_relevance_scores(semantic, keyword, rank, rating, need_fit=None, budget_fit=None):
    components = [(0.55, semantic), (0.15, keyword), (0.1, rank), (0.05, rating)]
    if need_fit is not None: components.append((0.1, need_fit))
    if budget_fit is not None: components.append((0.05, budget_fit))
    return sum(weight * value for weight, value in components) / sum(weight for weight, _ in components)

def norm_text(value):
    import unicodedata
    return "".join(char for char in unicodedata.normalize("NFD", str(value).casefold()) if unicodedata.category(char) != "Mn")

