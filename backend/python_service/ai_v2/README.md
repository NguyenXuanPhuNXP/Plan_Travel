# PlanTravel local AI v2

This service is independent from Gemini, the old Python AI service, and the old AI routes. Express exposes `/api/ai-v2/*` and forwards model requests to this FastAPI service on `127.0.0.1:8002`.

## Model parts

- Planner: Qwen2.5-0.5B-Instruct with a planner LoRA adapter.
- Assistant: a separate Qwen2.5-0.5B-Instruct assistant LoRA adapter. Inference shares the base weights and switches adapters.
- Place reference: a separately trained local classifier resolves whether the latest message names a full place, contains an ambiguous fragment, is a follow-up reference, or omits a place. Ambiguous results clear stale context and trigger clarification before retrieval; this is a trained model, not a hand-written fallback matcher.
- Text retrieval/ranking: multilingual E5 small, fine-tuned locally on positive query/location pairs generated from project location records. Runtime scores combine semantic and keyword fit with user needs, project rank, rating, and budget fit only when an estimated cost exists; missing costs do not lower a place's score.
- Image retrieval: OpenAI CLIP ViT-B/32 image encoder. It is pretrained, not fine-tuned: the current project has no labeled image-pair set. Search stays unavailable until a real local index with at least 25 location IDs is built.

## Data provenance

The generator uses `backend/src/scripts/seedDemo.js` and `backend/src/scripts/seedExploreSamples.js` by default. To use actual DB IDs and the wider dataset, run `node datasets/export_locations.mjs` from a configured project environment, then regenerate. Exports include only location records; they do not export itineraries, accounts, or conversation history. Prompts use stable `external_id` values; Express maps responses back to the numeric database IDs.

The current set contains 11,800 planner examples (8,300/1,750/1,750), 17,250 assistant examples and 11,000 ranker examples. The additional 800 planner `daily_rhythm_v1` examples use real exported location IDs and are split without ID overlap. They teach the planner to include attractions, two meal locations and a daytime rest stop when candidates exist. Synthetic labels do not turn missing place facts into verified facts.

The current no-DB source has only 16 records (8 Hanoi points and 8 destination-level examples), so it is a proof of concept. Templates create varied request/response forms, but labels are synthetic demonstrations, not verified itineraries or factual travel advice. Train/validation/test are split by stable location ID. Missing hours, route durations, weather, and unsupported costs remain unknown in output.

For a focused planner rhythm update from the exported 5,000 real locations, regenerate the separate splits and train the existing adapter with:

```powershell
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\datasets\augment_planner_rhythm.py
node .\backend\python_service\ai_v2\validate_datasets.mjs
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\train_lora.py planner --resume-adapter --focus-daily-rhythm --max-steps 120 --eval-samples 100 --learning-rate 2e-5 --run-tag planner-daily-rhythm-v1
```

## Train on Windows / RTX 3050 4 GB

Use a short virtual-environment path because PyTorch has long headers on Windows. The model files and adapters stay inside this project; Python packages stay in Temp.

```powershell
$py = "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
$venv = Join-Path $env:TEMP 'plantravel-ai-v2'
& $py -m venv $venv
& "$venv\Scripts\python.exe" -m pip install torch==2.5.1 --index-url https://download.pytorch.org/whl/cu124
& "$venv\Scripts\python.exe" -m pip install -r .\backend\python_service\ai_v2\requirements.txt
node .\backend\python_service\ai_v2\datasets\generate_datasets.mjs
node .\backend\python_service\ai_v2\validate_datasets.mjs
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\train_lora.py planner --max-steps 7700
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\train_lora.py assistant --max-steps 7700
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\train_place_reference.py
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\train_ranker.py
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\evaluate.py
```

The first run downloads open model weights from Hugging Face. Review model cards/licenses before distributing weights. LoRA uses batch size 1 and gradient checkpointing. The E5 encoder is full fine-tuned with a small batch; monitor GPU memory.

## Start services

From the project root, start the local model service in its own PowerShell window:

```powershell
cd .\backend
npm run ai:v2
```

The launcher uses the `plantravel-ai-v2` environment if present, or the existing local `tttrainvenv`. Set `AI_V2_PYTHON` to another Python executable when needed. In separate windows run `npm run dev` from `backend` and `npm run dev` from `frontend`.

Check `http://127.0.0.1:8002/health` for model readiness and `http://localhost:5000/api/ai-v2/health` for the Express bridge. `AI_V2_URL` defaults to `http://127.0.0.1:8002`; weather lookup uses `OPEN_WEATHER_KEY` when configured. The local assistant classifies each question before retrieval or weather requests.

## Image index

The indexer reads `image_url` and gallery URLs from location rows, fetches HTTPS images with size limits, embeds them locally, and stores vectors/IDs under `ai_v2/models/image_index.json`. It requires the project DB and outbound access to image hosts in those records. If fewer than 25 distinct locations have usable images, it exits without writing an active index and the API keeps returning `IMAGE_SEARCH_UNAVAILABLE`.

```powershell
& "$venv\Scripts\python.exe" .\backend\python_service\ai_v2\build_image_index.py
```
