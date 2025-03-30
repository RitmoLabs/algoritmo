import pandas as pd
import numpy as np
from sklearn.linear_model import BayesianRidge
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer
from supabase import create_client, Client
from sentence_transformers import SentenceTransformer
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
import hashlib
import os
from dotenv import load_dotenv
import requests
import subprocess

# --- Load Environment Variables ---
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")
GENIUS_API_KEY = os.getenv("GENIUS_ACCESS_TOKEN")

VECTOR_DIM_LYRICS = 768
LYRICS_COLLECTION = "lyrics_vectors"

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY, prefer_grpc=False)

def fetch_lyrics_from_genius(title, artist):
    headers = {"Authorization": f"Bearer {GENIUS_API_KEY}"}
    search_url = "https://api.genius.com/search"
    params = {"q": f"{title} {artist}"}
    
    response = requests.get(search_url, params=params, headers=headers)
    if response.status_code != 200:
        print(f"Error: Received status code {response.status_code} from Genius API.")
        return ""
    
    hits = response.json().get("response", {}).get("hits", [])
    if not hits:
        print("No results found for this song on Genius.")
        return ""
    
    song_path = hits[0]["result"]["path"]
    song_url = f"https://genius.com{song_path}"
    html_response = requests.get(song_url)
    if html_response.status_code != 200:
        print(f"Error fetching song page: {html_response.status_code}")
        return ""
    
    import bs4  # Ensure bs4 is imported
    soup = bs4.BeautifulSoup(html_response.text, "html.parser")
    
    # Try the older markup
    lyrics_div = soup.find("div", class_="lyrics")
    if lyrics_div:
        lyrics = lyrics_div.get_text(separator="\n").strip()
        if lyrics:
            return lyrics

    # Try a more flexible approach for newer markup versions
    lyrics_containers = soup.find_all("div", class_=lambda value: value and "Lyrics__Container" in value)
    if lyrics_containers:
        lyrics = "\n".join([container.get_text(separator="\n").strip() for container in lyrics_containers])
        if lyrics:
            return lyrics

    print("Lyrics not found on the Genius page.")
    return ""

# --- 1. Pull real listening history ---
data = supabase.table("spotify_listening_history").select("*").execute()
df = pd.DataFrame(data.data)
print(f"📊 Pulled {len(df)} listening records from Supabase.")

# --- 2. Train Bayesian Regression ---
features = ['location_category', 'weather_category', 'time_of_day_category', 'day_of_week_category']
df = df.dropna(subset=features + ['played'])
X = df[features]
y = df['played'].astype(int)
encoder = OneHotEncoder(handle_unknown='ignore', sparse_output=False)
preprocessor = ColumnTransformer([('cat', encoder, features)])
X_encoded = preprocessor.fit_transform(X)
model = BayesianRidge()
model.fit(X_encoded, y)
feature_names = preprocessor.named_transformers_['cat'].get_feature_names_out(features)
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
    print(f"🔍 Searching lyrics for: {row['song_name']} by {row['artist']}")
    title = row['song_name'].split("(")[0].strip()
    artist = row['artist'].split(",")[0].strip()
    lyrics = fetch_lyrics_from_genius(title, artist)
    if not lyrics:
        continue
    vec = model_lyrics.encode(lyrics).tolist()
    id_hash = int(hashlib.sha1(row['song_id'].encode()).hexdigest(), 16) % (10 ** 8)
    lyrics_vectors.append(PointStruct(id=id_hash, vector=vec, payload=row.to_dict()))

print(f"📝 Embedded lyrics for {len(lyrics_vectors)} songs.")

if not qdrant.collection_exists(collection_name=LYRICS_COLLECTION):
    qdrant.create_collection(collection_name=LYRICS_COLLECTION, vectors_config=VectorParams(size=VECTOR_DIM_LYRICS, distance=Distance.COSINE))
if lyrics_vectors:
    qdrant.upsert(collection_name=LYRICS_COLLECTION, points=lyrics_vectors)
    print("🧠 Uploaded lyrics vectors to Qdrant.")
else:
    print("⚠️ No lyrics vectors to upload.")

# --- 5. Trigger Docker Audio Embedding ---
print("🐳 Launching Docker container for audio embedding...")
try:
    subprocess.run(["docker", "run", "--env-file", ".env", "audio-embedder"], check=True)
    print("✅ Audio vectors embedded and pushed to Qdrant.")
except subprocess.CalledProcessError as e:
    print(f"❌ Docker audio embedding failed: {e}")

print("✅ All done: model trained, weights calculated, and all embeddings stored in Qdrant.")
