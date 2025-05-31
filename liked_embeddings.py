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

# Initialize Qdrant client using QDRANT_URL 
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY)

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
            vectors_config=VectorParams(size=384, distance=Distance.COSINE)
        )
        print(f"✅ Qdrant collection '{COLLECTION_NAME}' created.")

# --- FETCH EXPLORATION SONGS FROM SPOTIFY ---
def get_songs_to_explore(limit=50):
    songs = []

    # --- 1. Liked Songs ---
    liked = sp.current_user_saved_tracks(limit=limit)["items"]
    for item in liked:
        track = item["track"]
        songs.append({
            "id": track["id"],
            "name": track["name"],
            "artist": track["artists"][0]["name"]
        })

    # --- 2. New Releases ---
    new_releases = sp.new_releases(limit=limit)["albums"]["items"]
    for album in new_releases:
        for track in sp.album_tracks(album["id"])["items"]:
            songs.append({
                "id": track["id"],
                "name": track["name"],
                "artist": track["artists"][0]["name"]
            })

    # --- 3. Featured Playlists ---
    playlists = sp.featured_playlists()["playlists"]["items"]
    for playlist in playlists[:3]:  # Limit to 3 playlists
        tracks = sp.playlist_tracks(playlist["id"])["items"]
        for item in tracks:
            track = item["track"]
            songs.append({
                "id": track["id"],
                "name": track["name"],
                "artist": track["artists"][0]["name"]
            })

    print(f"🎧 Total songs to explore: {len(songs)}")
    return songs

# --- FETCH LYRICS VIA GENIUS ---
def get_lyrics(title, artist):
    headers = {"Authorization": f"Bearer {GENIUS_API_KEY}"}
    search_url = "https://api.genius.com/search"
    params = {"q": f"{title} {artist}"}
    response = requests.get(search_url, params=params, headers=headers)
    if response.status_code != 200:
        print(f"Error: Received status code {response.status_code} from Genius API.")
        return ""
    hits = response.json().get("response", {}).get("hits", [])
    if not hits:
        print(f"No results found for {title} by {artist} on Genius.")
        return ""
    song_path = hits[0]["result"]["path"]
    song_url = f"https://genius.com{song_path}"
    html_response = requests.get(song_url)
    if html_response.status_code != 200:
        print(f"Error fetching Genius page: {html_response.status_code}")
        return ""
    soup = bs4.BeautifulSoup(html_response.text, "html.parser")
    lyrics_div = soup.find("div", class_="lyrics")
    if lyrics_div:
        lyrics = lyrics_div.get_text(separator="\n").strip()
        return lyrics
    lyrics_containers = soup.find_all("div", class_=lambda value: value and "Lyrics__Container" in value)
    if lyrics_containers:
        lyrics = "\n".join([container.get_text(separator="\n").strip() for container in lyrics_containers])
        return lyrics
    print("Lyrics not found on Genius page for:", title, "by", artist)
    return ""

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
                vector=lyric_vec.tolist(),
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