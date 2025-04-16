import os
import requests
import spotipy
from spotipy.oauth2 import SpotifyOAuth
from sentence_transformers import SentenceTransformer
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
from dotenv import load_dotenv
import uuid

load_dotenv()

# --- CONFIG ---
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
SPOTIFY_REDIRECT_URI = os.getenv("SPOTIFY_REDIRECT_URI")
GENIUS_API_KEY = os.getenv("GENIUS_API_KEY")
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")  # Include this if your Qdrant instance requires an API key

# Initialize Qdrant client using QDRANT_URL, with optional api_key and skipping version check.
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY, check_version=False)

COLLECTION_NAME = "liked_vectors"

# --- SETUP ---
sp = spotipy.Spotify(auth_manager=SpotifyOAuth(
    scope="user-library-read",
    client_id=SPOTIFY_CLIENT_ID,
    client_secret=SPOTIFY_CLIENT_SECRET,
    redirect_uri=SPOTIFY_REDIRECT_URI
))

lyrics_model = SentenceTransformer('all-MiniLM-L6-v2')

# --- QDRANT SETUP ---
def create_collection():
    existing_collections = [c.name for c in qdrant.get_collections().collections]
    if COLLECTION_NAME not in existing_collections:
        qdrant.recreate_collection(
            collection_name=COLLECTION_NAME,
            vectors_config={
                "lyrics": VectorParams(size=384, distance=Distance.COSINE),
            }
        )
        print(f"✅ Qdrant collection '{COLLECTION_NAME}' created.")

# --- FETCH LIKED SONGS FROM SPOTIFY ---
def get_liked_songs(limit=50):
    results = []
    offset = 0
    while True:
        page = sp.current_user_saved_tracks(limit=limit, offset=offset)
        items = page.get("items", [])
        if not items:
            break
        results.extend(items)
        offset += limit
    return [{
        "id": item["track"]["id"],
        "name": item["track"]["name"],
        "artist": item["track"]["artists"][0]["name"]
    } for item in results]

# --- FETCH LYRICS VIA GENIUS ---
def get_lyrics(title, artist):
    search_url = f"https://api.genius.com/search?q={title} {artist}"
    headers = {"Authorization": f"Bearer {GENIUS_API_KEY}"}
    try:
        response = requests.get(search_url, headers=headers).json()
        for hit in response["response"]["hits"]:
            if artist.lower() in hit["result"]["primary_artist"]["name"].lower():
                lyrics_url = hit["result"]["url"]
                html = requests.get(lyrics_url).text
                return html.split("Lyrics")[1].split("</div>")[0]
    except Exception:
        return None

# --- EMBED LYRICS ---
def embed_lyrics(lyrics):
    return lyrics_model.encode(lyrics)

# --- UPSERT TO QDRANT WITH DE-DUPLICATION ---
def insert_into_qdrant(song, lyric_vec):
    existing = qdrant.scroll(
        collection_name=COLLECTION_NAME,
        scroll_filter={"must": [{"key": "spotify_id", "match": {"value": song["id"]}}]},
        limit=1
    )
    if existing and existing[0]:
        print(f"⚠️ Skipping duplicate: {song['name']} by {song['artist']}")
        return

    point_id = str(uuid.uuid4())
    qdrant.upsert(
        collection_name=COLLECTION_NAME,
        points=[
            PointStruct(
                id=point_id,
                vector={"lyrics": lyric_vec.tolist()},
                payload={
                    "track_name": song["name"],
                    "artist": song["artist"],
                    "spotify_id": song["id"]
                }
            )
        ]
    )
    print(f"✅ Inserted: {song['name']} by {song['artist']}")

# --- MAIN SCRIPT ---
def main():
    create_collection()
    songs = get_liked_songs()

    for song in songs:
        print(f"🎵 Processing: {song['name']} by {song['artist']}")
        lyrics = get_lyrics(song["name"], song["artist"])
        if not lyrics:
            print("→ Skipping (lyrics not found)")
            continue

        try:
            lyric_vec = embed_lyrics(lyrics)
            insert_into_qdrant(song, lyric_vec)
        except Exception as e:
            print(f"→ Failed to embed or insert: {e}")
            continue

    print("✅ Finished embedding liked songs by lyrics.")

if __name__ == "__main__":
    main()