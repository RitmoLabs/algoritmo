import os
import hashlib
import subprocess
import json
import math
import numpy as np
import pandas as pd
import openl3
import librosa
import shutil
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
from supabase import create_client, Client
from dotenv import load_dotenv

def sanitize_payload(payload):
    """
    Sanitize the payload to ensure it is valid JSON.
    For string values, replace newline and carriage-return characters, trim whitespace,
    and truncate if longer than a set limit.
    Then perform a JSON round-trip to ensure validity.
    """
    sanitized = {}
    for k, v in payload.items():
        if isinstance(v, str):
            v = v.replace('\n', ' ').replace('\r', ' ').strip()
            if len(v) > 5000:
                v = v[:5000]
            sanitized[k] = v
        elif isinstance(v, (int, float, bool)):
            sanitized[k] = v
        else:
            try:
                sanitized[k] = json.loads(json.dumps(v))
            except Exception:
                sanitized[k] = str(v)
    try:
        sanitized = json.loads(json.dumps(sanitized, ensure_ascii=True))
    except Exception:
        pass
    return sanitized

# --- Load environment variables ---
load_dotenv()
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
AUDIO_COLLECTION = "audio_vectors"
VECTOR_DIM_AUDIO = 512

# --- Initialize clients ---
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY, prefer_grpc=False)
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

# --- Ensure the Qdrant collection exists ---
if not qdrant.collection_exists(collection_name=AUDIO_COLLECTION):
    print(f"Collection {AUDIO_COLLECTION} does not exist. Creating it.")
    qdrant.create_collection(
        collection_name=AUDIO_COLLECTION,
        vectors_config=VectorParams(size=VECTOR_DIM_AUDIO, distance=Distance.COSINE)
    )

# --- Retrieve existing song IDs from Qdrant ---
existing_ids = set()
try:
    scroll_resp = qdrant.scroll(collection_name=AUDIO_COLLECTION, limit=1000, with_payload=False)
    points = scroll_resp[0] if isinstance(scroll_resp, tuple) else scroll_resp.points
    for point in points:
        try:
            existing_ids.add(int(point.id))
        except Exception:
            existing_ids.add(point.id)
    print(f"Found {len(existing_ids)} existing audio embeddings in Qdrant.")
except Exception as e:
    print("Error fetching existing points from Qdrant:", e)

# --- Retrieve song metadata from Supabase ---
songs_data = supabase.table("songs").select("*").execute()
songs_df = pd.DataFrame(songs_data.data)
print("Starting audio embeddings process...")

audio_vectors = []

# Process a test batch (e.g. records 50 to 100)
for idx, row in songs_df[50:100].iterrows():
    filename = None
    try:
        # Compute the unique key solely from song_id (as a stripped string)
        unique_key = str(row['song_id']).strip()
        id_hash = int(hashlib.sha1(unique_key.encode('utf-8')).hexdigest(), 16) % (10 ** 8)
        print(f"[{idx+1}/{len(songs_df)}] Unique key: '{unique_key}', computed id_hash: {id_hash}")
        if id_hash in existing_ids:
            print(f"Skipping (already processed): {row['song_name']} by {row['artist']} (id_hash: {id_hash})")
            continue

        query = f"{row['song_name']} {row['artist']}"
        print(f"Processing: {row['song_name']} by {row['artist']}")
        filename = f"temp_{hashlib.sha1(query.encode()).hexdigest()[:10]}.mp3"
        print(f"Downloading audio: {query}")
        subprocess.run(["spotdl", query, "--output", filename], check=True, timeout=800)
        
        if not os.path.exists(filename):
            raise Exception("Audio file not found after download.")

        if os.path.isdir(filename):
            print(f"Output is a directory: {filename}")
            contents = os.listdir(filename)
            print("Directory contents:", contents)
            mp3_files = [os.path.join(filename, f) for f in contents if f.lower().endswith('.mp3')]
            if mp3_files:
                chosen_file = mp3_files[0]
                print(f"Using mp3 file inside directory: {chosen_file}")
                filename = chosen_file
            else:
                raise Exception("No mp3 file in directory output.")
        else:
            print(f"File downloaded: {filename}")

        try:
            audio, sr = librosa.load(filename, sr=48000, mono=True)
            duration = len(audio) / sr
            print(f"🕒 Duration: {duration:.2f}s — {row['song_name']} by {row['artist']}")
        except Exception as read_err:
            raise Exception(f"Error reading {filename}: {read_err}")

        # If the song is longer than 5 minutes (300s), split it into 5-minute segments and average embeddings.
        if duration > 300:
            print(f"⚠️ Song longer than 5 minutes; splitting into segments of 5 minutes.")
            seg_length = sr * 300  # 5 minutes in samples.
            seg_embeddings = []
            segment_count = 0
            for start in range(0, len(audio), seg_length):
                segment = audio[start:start + seg_length]
                if len(segment) == 0:
                    continue
                print(f"Processing segment {segment_count+1} from {start/sr:.2f}s to {(start+len(segment))/sr:.2f}s")
                try:
                    seg_vec, _ = openl3.get_audio_embedding(
                        segment, sr,
                        content_type="music",
                        input_repr="mel256",
                        embedding_size=VECTOR_DIM_AUDIO
                    )
                    if seg_vec is not None and len(seg_vec):
                        seg_mean = np.mean(seg_vec, axis=0)
                        seg_embeddings.append(seg_mean)
                        print(f"Segment {segment_count+1} embedding computed; shape: {seg_mean.shape if hasattr(seg_mean, 'shape') else 'N/A'}")
                    else:
                        print(f"No embedding returned for segment {segment_count+1} starting at {start/sr:.2f}s")
                except Exception as seg_err:
                    print(f"Error processing segment {segment_count+1} starting at {start/sr:.2f}s: {seg_err}")
                segment_count += 1
            if seg_embeddings:
                vec = np.mean(seg_embeddings, axis=0).tolist()
                print("Successfully averaged segment embeddings.")
            else:
                raise Exception("No embeddings computed from segments.")
        else:
            vec, _ = openl3.get_audio_embedding(
                audio, sr,
                content_type="music",
                input_repr="mel256",
                embedding_size=VECTOR_DIM_AUDIO
            )
            if vec is not None and len(vec):
                vec = vec.mean(axis=0).tolist()
            else:
                raise Exception("No embeddings returned for audio.")

        raw_payload = row.to_dict()
        # Remove the 'lyrics' field if present.
        raw_payload.pop('lyrics', None)
        # Filter out None values and NaNs.
        raw_payload = {
            k: v for k, v in raw_payload.items()
            if v is not None and not (isinstance(v, float) and math.isnan(v))
        }
        payload = sanitize_payload(raw_payload)
        
        point = PointStruct(id=id_hash, vector=vec, payload=payload)
        audio_vectors.append(point)
        print(f"✅ Embedded: {row['song_name']} by {row['artist']} (id_hash: {id_hash})")
    except Exception as e:
        print(f"Error with '{query}': {e}")
        continue
    finally:
        if filename and os.path.exists(filename):
            try:
                if os.path.isfile(filename):
                    os.remove(filename)
                    print(f"Deleted file: {filename}")
                elif os.path.isdir(filename):
                    shutil.rmtree(filename)
                    print(f"Deleted directory: {filename}")
                else:
                    os.unlink(filename)
                    print(f"Unlinked special file: {filename}")
            except Exception as ex:
                print(f"Error cleaning up {filename}: {ex}")

print(f"Generated audio embeddings for {len(audio_vectors)} new songs.")

try:
    if audio_vectors:
        qdrant.upsert(collection_name=AUDIO_COLLECTION, points=audio_vectors)
        print("Uploaded audio embeddings to Qdrant.")
    else:
        print("No audio embeddings to upload.")
except Exception as e:
    print("Error during Qdrant upsert:", e)