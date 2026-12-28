"""Create a local CLIP index from image URLs stored in PlanTravel's locations table."""
import json
import ipaddress
import os
import socket
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse

import pymysql
import requests
import torch
import torch.nn.functional as F
from dotenv import load_dotenv
from PIL import Image, UnidentifiedImageError
from transformers import CLIPModel, CLIPProcessor

HERE = Path(__file__).resolve().parent
load_dotenv(HERE.parent.parent / '.env')
MODEL_ID = 'openai/clip-vit-base-patch32'
MAX_IMAGE_BYTES = 8 * 1024 * 1024

def database_url():
    value = os.getenv('DATABASE_URL', '')
    if not value: raise RuntimeError('DATABASE_URL is missing')
    parsed = urlparse(value)
    return {'host': parsed.hostname or '127.0.0.1', 'port': parsed.port or 3306,
            'user': parsed.username or '', 'password': parsed.password or '', 'database': parsed.path.lstrip('/')}

def allowed_url(value):
    try:
        parsed = urlparse(value)
        if parsed.scheme != 'https' or not parsed.hostname: return False
        host = parsed.hostname.casefold()
        if host in {'localhost', 'localhost.localdomain'} or host.endswith('.local'): return False
        addresses = {ipaddress.ip_address(item[4][0]) for item in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
        return bool(addresses) and all(address.is_global for address in addresses)
    except Exception: return False

def urls_for(row):
    result = [row.get('image_url')]
    raw = row.get('raw_json')
    if isinstance(raw, str):
        try: raw = json.loads(raw)
        except Exception: raw = {}
    raw = raw if isinstance(raw, dict) else {}
    for slide in raw.get('adminDisplay', {}).get('gallerySlides', []):
        if isinstance(slide, dict): result.append(slide.get('image'))
    return list(dict.fromkeys(value for value in result if value))[:3]

def fetch_image(url):
    if not allowed_url(url): return None
    try:
        with requests.get(url, stream=True, timeout=(3, 8), allow_redirects=False, headers={'User-Agent': 'PlanTravel-ImageIndexer/1.0'}) as response:
            response.raise_for_status()
            if response.headers.get('Content-Length') and int(response.headers['Content-Length']) > MAX_IMAGE_BYTES: return None
            buffer, total = BytesIO(), 0
            for chunk in response.iter_content(64 * 1024):
                total += len(chunk)
                if total > MAX_IMAGE_BYTES: return None
                buffer.write(chunk)
            return Image.open(buffer).convert('RGB')
    except (requests.RequestException, UnidentifiedImageError, OSError, ValueError): return None

def main():
    connection = pymysql.connect(**database_url(), cursorclass=pymysql.cursors.DictCursor, connect_timeout=4, read_timeout=20)
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT id, external_id, name, region, city, province, category, image_url, raw_json FROM locations WHERE image_url IS NOT NULL AND image_url <> '' AND (country = 'Vietnam' OR country IS NULL) ORDER BY updated_at DESC LIMIT 5000")
            rows = cursor.fetchall()
    finally: connection.close()
    processor = CLIPProcessor.from_pretrained(MODEL_ID)
    model = CLIPModel.from_pretrained(MODEL_ID, torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32)
    if torch.cuda.is_available(): model = model.to('cuda')
    model.eval(); metadata, vectors, unique_ids = [], [], set()
    for row in rows:
        stable = str(row.get('external_id') or f"db_{row['id']}")
        for number, url in enumerate(urls_for(row), 1):
            image = fetch_image(url)
            if image is None: continue
            batch = processor(images=image, return_tensors='pt')
            if torch.cuda.is_available(): batch = {key: value.to('cuda') for key, value in batch.items()}
            with torch.inference_mode(): vector = F.normalize(model.get_image_features(**batch).float(), p=2, dim=-1)[0].cpu().tolist()
            metadata.append({'stableId': stable, 'databaseId': str(row['id']), 'name': row['name'], 'region': row['region'], 'city': row['city'], 'province': row['province'], 'category': row['category'], 'imageNumber': number})
            vectors.append(vector); unique_ids.add(stable)
    minimum = int(os.getenv('AI_V2_IMAGE_MIN_LOCATIONS', '25'))
    if len(unique_ids) < minimum: raise RuntimeError(f'Image corpus too small: {len(unique_ids)} locations, need {minimum}; no index was written.')
    output = Path(os.getenv('AI_V2_IMAGE_INDEX', str(HERE / 'models' / 'image_index.json')))
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps({'model': MODEL_ID, 'locations': metadata, 'vectors': vectors}, ensure_ascii=False), encoding='utf-8')
    print(json.dumps({'indexedImages': len(metadata), 'indexedLocations': len(unique_ids), 'output': str(output)}))

if __name__ == '__main__': main()
