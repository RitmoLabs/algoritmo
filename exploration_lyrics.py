import os
import requests
import spotipy
from spotipy.oauth2 import SpotifyOAuth
from sentence_transformers import SentenceTransformer
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
from dotenv import load_dotenv
import uuid
import bs4

load_dotenv()

# --- CONFIG ---
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
SPOTIFY_REDIRECT_URI = os.getenv("SPOTIFY_REDIRECT_URI")
GENIUS_API_KEY = os.getenv("GENIUS_ACCESS_TOKEN")
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")

COLLECTION_NAME = "exploration_lyrics"

# --- SETUP ---
sp = spotipy.Spotify(auth_manager=SpotifyOAuth(
    scope = "user-library-read user-read-private",
    client_id=SPOTIFY_CLIENT_ID,
    client_secret=SPOTIFY_CLIENT_SECRET,
    redirect_uri=SPOTIFY_REDIRECT_URI
))

lyrics_model = SentenceTransformer('all-MiniLM-L6-v2')
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY)

# --- QDRANT COLLECTION ---
def create_collection():
    existing = [c.name for c in qdrant.get_collections().collections]
    if COLLECTION_NAME not in existing:
        qdrant.recreate_collection(
            collection_name=COLLECTION_NAME,
            vectors_config=VectorParams(size=384, distance=Distance.COSINE)
        )
        print(f"✅ Created collection: {COLLECTION_NAME}")

# --- DATA SOURCES ---
def get_liked_tracks():
    print("🔍 Fetching liked tracks...")
    results, offset = [], 0
    while len(results) < 100:
        page = sp.current_user_saved_tracks(limit=50, offset=offset)
        items = page.get("items", [])
        if not items:
            break
        for item in items:
            track = item["track"]
            results.append({
                "id": track["id"],
                "name": track["name"],
                "artist": track["artists"][0]["name"]
            })
        offset += 50
    return results[:100]

def get_featured_tracks():
    print("🔍 Fetching featured playlists...")
    featured = sp.featured_playlists(country='US', limit=5)
    results = []
    playlists = sp.featured_playlists(limit=5)["playlists"]["items"]
    for pl in playlists:
        tracks = sp.playlist_tracks(pl["id"], limit=30)["items"]
        for item in tracks:
            t = item["track"]
            results.append({
                "id": t["id"],
                "name": t["name"],
                "artist": t["artists"][0]["name"]
            })
    return results[:100]

def get_new_releases():
    print("🔍 Fetching new releases...")
    results = []
    albums = sp.new_releases(limit=10)["albums"]["items"]
    for album in albums:
        tracks = sp.album_tracks(album["id"], limit=10)["items"]
        for t in tracks:
            results.append({
                "id": t["id"],
                "name": t["name"],
                "artist": t["artists"][0]["name"]
            })
    return results[:100]

# --- GENIUS ---
def get_lyrics(title, artist):
    headers = {"Authorization": f"Bearer {GENIUS_API_KEY}"}
    search = requests.get("https://api.genius.com/search", params={"q": f"{title} {artist}"}, headers=headers)
    if search.status_code != 200:
        return ""
    hits = search.json().get("response", {}).get("hits", [])
    if not hits:
        return ""
    song_path = hits[0]["result"]["path"]
    page = requests.get(f"https://genius.com{song_path}")
    if page.status_code != 200:
        return ""
    soup = bs4.BeautifulSoup(page.text, "html.parser")
    containers = soup.find_all("div", class_=lambda v: v and "Lyrics__Container" in v)
    if containers:
        return "\n".join([c.get_text(separator="\n").strip() for c in containers])
    return ""

# --- VECTOR INSERTION ---
def embed_lyrics(lyrics):
    return lyrics_model.encode(lyrics)

def insert_into_qdrant(song, vector):
    existing = qdrant.scroll(
        collection_name=COLLECTION_NAME,
        scroll_filter={"must": [{"key": "spotify_id", "match": {"value": song["id"]}}]},
        limit=1
    )
    if existing and existing[0]:
        print(f"⚠️ Skipping duplicate: {song['name']} by {song['artist']}")
        return
    qdrant.upsert(
        collection_name=COLLECTION_NAME,
        points=[
            PointStruct(
                id=str(uuid.uuid4()),
                vector=vector.tolist(),
                payload={
                    "track_name": song["name"],
                    "artist": song["artist"],
                    "spotify_id": song["id"]
                }
            )
        ]
    )
    print(f"✅ Inserted: {song['name']} by {song['artist']}")

# --- MAIN ---
def main():
    create_collection()
    all_songs = get_liked_tracks() + get_featured_tracks() + get_new_releases()

    seen_ids = set()
    unique_songs = []
    for song in all_songs:
        if song["id"] and song["id"] not in seen_ids:
            seen_ids.add(song["id"])
            unique_songs.append(song)
        if len(unique_songs) >= 300:
            break

    print(f"🎯 Total unique songs: {len(unique_songs)}")

    for song in unique_songs:
        print(f"🎵 Processing: {song['name']} by {song['artist']}")
        lyrics = get_lyrics(song["name"], song["artist"])
        if not lyrics:
            print("→ Skipping (lyrics not found)")
            continue
        try:
            vec = embed_lyrics(lyrics)
            insert_into_qdrant(song, vec)
        except Exception as e:
            print(f"→ Error embedding/inserting: {e}")

    print("🎉 Done. Exploration lyrics collection ready.")

if __name__ == "__main__":
    main()