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

# Process all songs.
for idx, row in songs_df.iterrows():
    filename = None
    try:
        query = f"{row['song_name']} {row['artist']}"
        print(f"[{idx+1}/{len(songs_df)}] Processing: {row['song_name']} by {row['artist']}")
        # Create a temporary filename based on the query.
        filename = f"temp_{hashlib.sha1(query.encode()).hexdigest()[:10]}.mp3"
        print(f"Downloading audio: {query}")
        subprocess.run(["spotdl", query, "--output", filename], check=True)
        if os.path.exists(filename):
            # Check if the output is a file or a directory.
            if os.path.isdir(filename):
                print(f"Output is a directory: {filename}")
                contents = os.listdir(filename)
                print("Directory contents:", contents)
                # Look for an mp3 file inside the directory.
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
            
            # Try to read the audio file.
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
                id_hash = int(hashlib.sha1(row['song_id'].encode()).hexdigest(), 16) % (10 ** 8)
                payload = row.to_dict()
                audio_vectors.append(PointStruct(id=id_hash, vector=vec, payload=payload))
                print(f"✅ Embedded: {row['song_name']} by {row['artist']}")
            else:
                print("No embeddings returned.")
        else:
            print("Audio file not found after download.")
    except Exception as e:
        print(f"Error with {query}: {e}")
        continue  # Skip this song and continue with the next one.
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