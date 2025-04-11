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
    scroll_points, _ = qdrant.scroll(collection_name=AUDIO_COLLECTION, limit=1000, with_payload=False)
    for point in scroll_points:
        existing_ids.add(point.id)
    print(f"Found {len(existing_ids)} existing audio embeddings in Qdrant.")
except Exception as e:
    print("Error fetching existing points from Qdrant:", e)

audio_vectors = []

# --- Refresh existing IDs as strings to catch any type mismatch ---
scroll_result, _ = qdrant.scroll(
    collection_name=AUDIO_COLLECTION,
    limit=1000,
    with_payload=False
)
existing_ids = set(str(point.id) for point in scroll_result)
print(f"🧠 Found {len(existing_ids)} existing audio vectors in Qdrant.")

# --- Process each song; skip if already processed ---
for idx, row in songs_df.iterrows():
    try:
        song_id = row["song_id"]
        query = f"{row['song_name']} {row['artist']}"
        id_hash = str(int(hashlib.sha1(song_id.encode()).hexdigest(), 16) % (10 ** 8))

        if id_hash in existing_ids:
            print(f"[{idx+1}/{len(songs_df)}] ⏩ Skipping (already in Qdrant): {query}")
            continue

        print(f"[{idx+1}/{len(songs_df)}] 🎧 Embedding audio: {query}")
        filename = f"temp_{hashlib.sha1(query.encode()).hexdigest()[:10]}.mp3"

        subprocess.run(["spotdl", query, "--output", filename], check=True)

        if os.path.exists(filename):
            if os.path.isdir(filename):
                mp3_files = [os.path.join(filename, f) for f in os.listdir(filename) if f.lower().endswith(".mp3")]
                if mp3_files:
                    filename = mp3_files[0]
                else:
                    raise Exception("No mp3 file found in SpotDL directory output.")

            audio, sr = sf.read(filename)
            vec, _ = openl3.get_audio_embedding(audio, sr, content_type="music", input_repr="mel256", embedding_size=VECTOR_DIM_AUDIO)

            if vec is not None and len(vec):
                vec = vec.mean(axis=0).tolist()
                payload = row.to_dict()
                audio_vectors.append(PointStruct(id=int(id_hash), vector=vec, payload=payload))
                print(f"✅ Embedded and stored: {query}")
            else:
                print(f"❌ No embeddings for: {query}")
        else:
            print(f"❌ Audio file not found after download: {filename}")

    except Exception as e:
        print(f"🚨 Error with {query}: {e}")
    finally:
        if 'filename' in locals() and filename:
            try:
                if os.path.isfile(filename):
                    os.remove(filename)
                elif os.path.isdir(filename):
                    shutil.rmtree(filename)
            except Exception as ex:
                print(f"⚠️ Cleanup error: {filename} -> {ex}")