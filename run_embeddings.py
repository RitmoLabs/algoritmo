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

# Load environment variables
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")

AUDIO_COLLECTION = "audio_vectors"
VECTOR_DIM_AUDIO = 512
TEMP_AUDIO_NAME = "temp_audio.mp3"

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY, prefer_grpc=False)

# Get songs from Supabase
songs_data = supabase.table("songs").select("*").execute()
songs_df = pd.DataFrame(songs_data.data)

# Prepare audio vectors
audio_vectors = []
for _, row in songs_df.head(1).iterrows():
    query = f"{row['song_name']} {row['artist']}"
    filename = TEMP_AUDIO_NAME

    print(f"🎧 Downloading: {query}")

    try:
        subprocess.run(["spotdl", query, "--output", filename], check=True)

        if os.path.exists(filename) and os.path.isfile(filename):
            audio, sr = sf.read(filename)
            vec, _ = openl3.get_audio_embedding(audio, sr, content_type="music", input_repr="mel256", embedding_size=VECTOR_DIM_AUDIO)
            if len(vec):
                vec = vec.mean(axis=0).tolist()
                id_hash = int(hashlib.sha1(row['song_id'].encode()).hexdigest(), 16) % (10 ** 8)
                audio_vectors.append(PointStruct(id=id_hash, vector=vec, payload=row.to_dict()))
            else:
                print("❌ Error embedding: OpenL3 returned empty vector.")
        else:
            print("❌ Error embedding: No audio file downloaded.")

    except subprocess.CalledProcessError as e:
        print(f"❌ SpotDL error: {e}")
    except Exception as e:
        print(f"❌ Error embedding: {e}")
    finally:
        if os.path.exists(filename) and os.path.isfile(filename):
            os.remove(filename)

# Upload to Qdrant
if audio_vectors:
    if not qdrant.collection_exists(collection_name=AUDIO_COLLECTION):
        qdrant.create_collection(
            collection_name=AUDIO_COLLECTION,
            vectors_config=VectorParams(size=VECTOR_DIM_AUDIO, distance=Distance.COSINE)
        )
    qdrant.upsert(collection_name=AUDIO_COLLECTION, points=audio_vectors)
    print("✅ Audio vectors embedded and pushed to Qdrant.")
    print("✅ Done! All audio vectors embedded and stored.")
else:
    print("⚠️ No audio vectors to upload.")
    print("⚠️ Audio embedding was skipped due to download errors.")


