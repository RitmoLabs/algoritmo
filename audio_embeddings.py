import os
import hashlib
import subprocess
import pandas as pd
import openl3
import soundfile as sf
import shutil
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
from supabase import create_client, Client
from dotenv import load_dotenv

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
    # Handle whether scroll_resp is a tuple or has attribute .points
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

# Process a test batch (adjust slice as needed).
for idx, row in songs_df[40:42].iterrows():
    filename = None
    try:
        # Compute unique key solely from song_id (as a string, stripped)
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

        # If spotdl created a directory, attempt to find an mp3 file inside.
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
        # Construct the payload and filter to remove None values.
        payload = {k: v for k, v in row.to_dict().items() if v is not None}
        # Sanitize the lyrics field if present.
        if 'lyrics' in payload:
            payload['lyrics'] = payload['lyrics'].replace('\n', ' ').strip()
            # Optionally truncate to, say, 10000 characters:
            if len(payload['lyrics']) > 10000:
                payload['lyrics'] = payload['lyrics'][:10000]
        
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