import pandas as pd
import numpy as np
from sklearn.linear_model import BayesianRidge
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer
from supabase import create_client, Client
from sentence_transformers import SentenceTransformer
import openl3
import soundfile as sf
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
import hashlib
import os
from dotenv import load_dotenv
import subprocess

# --- Load Environment Variables ---
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")

VECTOR_DIM_LYRICS = 768
VECTOR_DIM_AUDIO = 512
LYRICS_COLLECTION = "lyrics_vectors"
AUDIO_COLLECTION = "audio_vectors"

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY, prefer_grpc=False)

# --- 1. Pull real listening history ---
data = supabase.table("spotify_listening_history").select("*").execute()
df = pd.DataFrame(data.data)
print(f"📊 Pulled {len(df)} listening records from Supabase.")

# --- 2. Train Bayesian Regression ---
features = ['location_category', 'weather_category', 'time_of_day_category', 'day_of_week_category']
df = df.dropna(subset=features + ['played'])
X = df[features]
y = df['played'].astype(int)
encoder = OneHotEncoder(handle_unknown='ignore', sparse=False)
preprocessor = ColumnTransformer([('cat', encoder, features)])
X_encoded = preprocessor.fit_transform(X)
model = BayesianRidge()
model.fit(X_encoded, y)
feature_names = encoder.get_feature_names_out(features)
coefs = dict(zip(feature_names, model.coef_))

print("📈 Trained Bayesian Regression.")
print("Top feature coefficients:")
for name, weight in sorted(coefs.items(), key=lambda x: abs(x[1]), reverse=True)[:5]:
    print(f"  {name}: {weight:.4f}")

# --- 3. Update song weights in the songs table ---
songs = supabase.table("songs").select("*").execute()
songs_df = pd.DataFrame(songs.data)

weights_to_update = []
for _, song_row in songs_df.iterrows():
    song_plays = df[df['song_id'] == song_row['song_id']]
    context_score = {key: 0.0 for key in coefs.keys()}
    for _, row in song_plays.iterrows():
        weight_boost = 2.0 if row['replayed'] else 1.0
        for ctx in features:
            col_key = f"{ctx}_{row[ctx]}"
            if col_key in coefs:
                context_score[col_key] += weight_boost * coefs[col_key]
    total = sum(abs(v) for v in context_score.values()) or 1.0
    normalized = {k: v / total for k, v in context_score.items()}
    weights_to_update.append({"song_id": song_row['song_id'], **normalized})

print(f"🎯 Generated context weights for {len(weights_to_update)} individual songs.")

# --- 4. Lyrics Embeddings ---
model_lyrics = SentenceTransformer("all-mpnet-base-v2")
lyrics_vectors = []
for _, row in songs_df.iterrows():
    lyrics = row.get("lyrics") or ""
    if not lyrics:
        continue
    vec = model_lyrics.encode(lyrics).tolist()
    id_hash = int(hashlib.sha1(row['song_id'].encode()).hexdigest(), 16) % (10 ** 8)
    lyrics_vectors.append(PointStruct(id=id_hash, vector=vec, payload=row.to_dict()))

print(f"📝 Embedded lyrics for {len(lyrics_vectors)} songs.")
qdrant.recreate_collection(LYRICS_COLLECTION, vectors_config=VectorParams(size=VECTOR_DIM_LYRICS, distance=Distance.COSINE))
qdrant.upsert(collection_name=LYRICS_COLLECTION, points=lyrics_vectors)
print("🧠 Uploaded lyrics vectors to Qdrant.")

# --- 5. Audio Embeddings using SpotDL ---
audio_vectors = []
for _, row in songs_df.iterrows():
    query = f"{row['song_name']} {row['artist']}"
    filename = f"temp_audio_{hashlib.sha1(query.encode()).hexdigest()[:10]}.mp3"

    try:
        print(f"🎧 Downloading and embedding audio for: {row['song_name']} - {row['artist']}")
        subprocess.run(["spotdl", query, "--output", filename], check=True)
        if os.path.exists(filename):
            audio, sr = sf.read(filename)
            vec, _ = openl3.get_audio_embedding(audio, sr, content_type="music", input_repr="mel256", embedding_size=VECTOR_DIM_AUDIO)
            if len(vec):
                vec = vec.mean(axis=0).tolist()
                id_hash = int(hashlib.sha1(row['song_id'].encode()).hexdigest(), 16) % (10 ** 8)
                audio_vectors.append(PointStruct(id=id_hash, vector=vec, payload=row.to_dict()))
    except Exception as e:
        print(f"❌ Error with {query}: {e}")
    finally:
        if os.path.exists(filename):
            os.remove(filename)

print(f"🔊 Embedded audio for {len(audio_vectors)} songs.")
qdrant.recreate_collection(AUDIO_COLLECTION, vectors_config=VectorParams(size=VECTOR_DIM_AUDIO, distance=Distance.COSINE))
qdrant.upsert(collection_name=AUDIO_COLLECTION, points=audio_vectors)
print("🚀 Uploaded audio vectors to Qdrant.")

print("✅ All done: model trained, weights calculated, embeddings stored in Qdrant.")
