import os
import hashlib
import subprocess
import json
import math
import pandas as pd
import openl3
import soundfile as sf
import shutil
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
from supabase import create_client, Client
from dotenv import load_dotenv

def sanitize_payload(payload):
    """
    Sanitize the payload to ensure it is valid JSON.
    For string values, replace newline and carriage-return characters with a space,
    trim whitespace, and truncate if longer than a set limit.
    Then perform a JSON round-trip (dumps then loads) to ensure validity.
    """
    sanitized = {}
    for k, v in payload.items():
        if isinstance(v, str):
            # Replace newlines/carriage returns, trim extra spaces.
            v = v.replace('\n', ' ').replace('\r', ' ').strip()
            if len(v) > 5000:  # Limit string length if needed.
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
        # Ensure we get valid JSON by doing a round-trip.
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

# --- Retrieve existing song IDs from Qdrant, prevent dupes ---
existing_ids = set()
try:
    offset = None  # this helps us get the next page
    while True:
        scroll_resp = qdrant.scroll(
            collection_name=AUDIO_COLLECTION,
            limit=1000,
            with_payload=False,
            offset=offset
        )

        # Handle old vs new Qdrant client behavior
        points = scroll_resp[0] if isinstance(scroll_resp, tuple) else scroll_resp.points
        next_offset = scroll_resp[1] if isinstance(scroll_resp, tuple) else scroll_resp.next_page_offset

        if not points:
            break  # nothing left to scroll

        for point in points:
            try:
                existing_ids.add(int(point.id))
            except:
                existing_ids.add(point.id)

        if not next_offset:
            break  # we're done
        offset = next_offset  # move to next page

    print(f"✅ Loaded {len(existing_ids)} existing audio embeddings from Qdrant.")

except Exception as e:
    print("⚠️ Error fetching existing points from Qdrant:", e)

# --- Retrieve song metadata from Supabase ---
songs_data = supabase.table("songs").select("*").execute()
songs_df = pd.DataFrame(songs_data.data)
print("Starting audio embeddings process...")

audio_vectors = []

# Process everything
for idx, row in songs_df.iterrows():
    filename = None
    try:
        # Compute the unique key solely from song_id (converted to string and stripped)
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
        subprocess.run(["spotdl", query, "--output", filename], check=True, timeout=300)
        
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
            audio, sr = sf.read(filename)
            print(f"File read. Sample rate: {sr}. Running OpenL3...")
        except Exception as read_err:
            raise Exception(f"Error reading {filename}: {read_err}")

        vec, _ = openl3.get_audio_embedding(
            audio,
            sr,
            content_type="music",
            input_repr="mel256",
            embedding_size=VECTOR_DIM_AUDIO
        )
        print(f"OpenL3 vector shape: {vec.shape if vec is not None else 'None'}")
        if vec is None or not len(vec):
            raise Exception("No embeddings returned.")

        vec = vec.mean(axis=0).tolist()
        raw_payload = row.to_dict()
        # Remove the 'lyrics' field if present.
        raw_payload.pop('lyrics', None)
        # Filter out None values and NaNs.
        raw_payload = {k: v for k, v in raw_payload.items() if v is not None and not (isinstance(v, float) and math.isnan(v))}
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