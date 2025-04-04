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

audio_vectors = []

for idx, row in songs_df.iterrows():
    filename = None
    try:
        query = f"{row['song_name']} {row['artist']}"
        print(f"[{idx+1}/{len(songs_df)}] Processing: {row['song_name']} by {row['artist']}")
        filename = f"temp_{hashlib.sha1(query.encode()).hexdigest()[:10]}.mp3"
        print(f"Downloading audio: {query}")
        subprocess.run(["spotdl", query, "--output", filename], check=True)
        if os.path.exists(filename):
            print(f"File downloaded: {filename}")
            audio, sr = sf.read(filename)
            print(f"File read. Sample rate: {sr}. Running OpenL3...")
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
                id_hash = int(hashlib.sha1(row['song_id'].encode()).hexdigest(), 16) % (10 ** 8)
                payload = row.to_dict()
                audio_vectors.append(PointStruct(id=id_hash, vector=vec, payload=payload))
            else:
                print("No embeddings returned.")
        else:
            print("Audio file not found after download.")
    except Exception as e:
        print(f"Error with {query}: {e}")
    finally:
        if filename and os.path.exists(filename):
            try:
                os.remove(filename)
                print(f"Deleted file: {filename}")
            except IsADirectoryError:
                shutil.rmtree(filename)
                print(f"Deleted directory: {filename}")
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