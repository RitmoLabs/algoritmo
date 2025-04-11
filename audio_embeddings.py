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

# --- Retrieve song metadata from Supabase ---
songs_data = supabase.table("songs").select("*").execute()
songs_df = pd.DataFrame(songs_data.data)
print("Starting audio embeddings process...")

# --- Retrieve existing song IDs from Qdrant ---
existing_ids = set()
try:
    # Increase the limit if you expect more than 1000 songs
    scroll_resp = qdrant.scroll(collection_name=AUDIO_COLLECTION, limit=1000, with_payload=False)
    for point in scroll_resp.points:
        existing_ids.add(point.id)
    print(f"Found {len(existing_ids)} existing audio embeddings in Qdrant.")
except Exception as e:
    print("Error fetching existing points from Qdrant:", e)

audio_vectors = []

# --- Process each song; skip if already processed ---
for idx, row in songs_df.head(20).iterrows():
    try:
        query = f"{row['song_name']} {row['artist']}"
        id_hash = int(hashlib.sha1(row['song_id'].encode()).hexdigest(), 16) % (10 ** 8)
        if id_hash in existing_ids:
            print(f"[{idx+1}/{len(songs_df)}] Skipping (already processed): {row['song_name']} by {row['artist']}")
            continue

        print(f"[{idx+1}/{len(songs_df)}] Processing: {row['song_name']} by {row['artist']}")
        filename = f"temp_{hashlib.sha1(query.encode()).hexdigest()[:10]}.mp3"
        print(f"Downloading audio: {query}")
        subprocess.run(["spotdl", query, "--output", filename], check=True)
        if os.path.exists(filename):
            # Check if the output is a directory and handle it.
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
                    print("No mp3 files found in directory.")
                    raise Exception("No mp3 file in directory output.")
            else:
                print(f"File downloaded: {filename}")
            
            try:
                audio, sr = sf.read(filename)
                print(f"File read. Sample rate: {sr}. Running OpenL3...")
            except Exception as read_err:
                print(f"Error reading {filename}: {read_err}")
                raise read_err
            
            vec, _ = openl3.get_audio_embedding(
                audio,
                sr,
                content_type="music",
                input_repr="mel256",
                embedding_size=VECTOR_DIM_AUDIO
            )
            print(f"OpenL3 vector shape: {vec.shape if vec is not None else 'None'}")
            if vec is not None and len(vec):
                vec = vec.mean(axis=0).tolist()
                payload = row.to_dict()
                audio_vectors.append(PointStruct(id=id_hash, vector=vec, payload=payload))
            else:
                print("No embeddings returned.")
        else:
            print("Audio file not found after download.")
    except Exception as e:
        print(f"Error with {query}: {e}")
    finally:
        if 'filename' in locals() and filename and os.path.exists(filename):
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

print(f"Generated audio embeddings for {len(audio_vectors)} songs.")

if not qdrant.collection_exists(collection_name=AUDIO_COLLECTION):
    qdrant.create_collection(
        collection_name=AUDIO_COLLECTION,
        vectors_config=VectorParams(size=VECTOR_DIM_AUDIO, distance=Distance.COSINE)
    )
if audio_vectors:
    qdrant.upsert(collection_name=AUDIO_COLLECTION, points=audio_vectors)
    print("Uploaded audio embeddings to Qdrant.")
else:
    print("No audio embeddings to upload.")