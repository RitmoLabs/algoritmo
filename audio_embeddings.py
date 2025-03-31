import os
import soundfile as sf
import openl3
import hashlib
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
from dotenv import load_dotenv
from supabase import create_client, Client
import subprocess
import pandas as pd

# --- Load environment variables ---
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")

AUDIO_COLLECTION = "audio_vectors"
VECTOR_DIM_AUDIO = 512
TEMP_AUDIO_NAME = "temp_audio.mp3"

# --- Supabase & Qdrant setup ---
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY, prefer_grpc=False)

# --- Fetch songs from Supabase ---
songs_data = supabase.table("songs").select("*").limit(1).execute()  # Only 1 song for debug
songs_df = pd.DataFrame(songs_data.data)

# --- Prepare audio vectors ---
audio_vectors = []
for _, row in songs_df.iterrows():
    query = f"{row['song_name']} {row['artist']}"
    filename = TEMP_AUDIO_NAME
    print(f"🎧 Downloading from YouTube: {query}")

    try:
        subprocess.run(["spotdl", query, "--output", filename, "--search-provider", "youtube"], check=True)

        if os.path.exists(filename) and os.path.isfile(filename):
            audio, sr = sf.read(filename)
            vec, _ = openl3.get_audio_embedding(audio, sr, content_type="music", input_repr="mel256", embedding_size=VECTOR_DIM_AUDIO)

            if len(vec):
                vec = vec.mean(axis=0).tolist()
                id_val = int(row['song_id'])  # Use real Supabase song_id
                audio_vectors.append(PointStruct(id=id_val, vector=vec, payload=row.to_dict()))
            else:
                print("❌ Error: OpenL3 returned empty vector.")
        else:
            print("❌ Error: No audio file downloaded.")

    except subprocess.CalledProcessError as e:
        print(f"❌ SpotDL error: {e}")
    except Exception as e:
        print(f"❌ Unexpected error: {e}")
    finally:
        if os.path.exists(filename):
            os.remove(filename)

# --- Upload to Qdrant ---
if audio_vectors:
    if not qdrant.collection_exists(collection_name=AUDIO_COLLECTION):
        qdrant.create_collection(
            collection_name=AUDIO_COLLECTION,
            vectors_config=VectorParams(size=VECTOR_DIM_AUDIO, distance=Distance.COSINE)
        )
    qdrant.upsert(collection_name=AUDIO_COLLECTION, points=audio_vectors)
    print("✅ Audio vector uploaded to Qdrant.")
else:
    print("⚠️ No audio vectors to upload. Embedding skipped.")