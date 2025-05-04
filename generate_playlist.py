import os
from dotenv import load_dotenv

# 1) Load .env before anything else
load_dotenv()

import hashlib
import openai
import datetime
import numpy as np
from supabase import create_client
from qdrant_client import QdrantClient
from qdrant_client.http import models as qdrant_models

# === CONFIG ===
SUPABASE_URL     = os.getenv("SUPABASE_URL")
SUPABASE_KEY     = os.getenv("SUPABASE_KEY")
QDRANT_URL       = os.getenv("QDRANT_URL")
QDRANT_API_KEY   = os.getenv("QDRANT_API_KEY")
OPENAI_API_KEY   = os.getenv("OPENAI_API_KEY")
USER_ID          = "test_user"

# === INIT ===
supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant   = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY)
openai.api_key = OPENAI_API_KEY

# === HELPER: FETCH VECTOR BY SONG_ID ===
def get_vector_from_qdrant(song_id: str, collection_name: str):
    """
    Retrieve the stored embedding vector for the given song_id from Qdrant.
    Uses the same id_hash logic as insertion.
    """
    id_hash = int(hashlib.sha1(song_id.encode('utf-8')).hexdigest(), 16) % (10 ** 8)
    # Retrieve point with vector
    points = qdrant.retrieve(
        collection_name=collection_name,
        ids=[id_hash],
        with_payload=False,
        with_vectors=True
    )
    if not points:
        raise ValueError(f"Vector not found for song_id {song_id} in collection {collection_name}")
    return points[0].vector

# === GET CONTEXT ===
def get_latest_context(user_id):
    response = (
        supabase
        .table("user_locations")
        .select("*")
        .eq("user_id", user_id)
        .order("timestamp", desc=True)
        .limit(1)
        .execute()
    )
    return response.data[0] if response.data else None

# === THOMPSON SAMPLING SEEDS ===
def thompson_sampling_seeds(user_id, context):
    import numpy as np

    # Map numeric day to column prefix
    day_map = {0: "u", 1: "m", 2: "t", 3: "w", 4: "r", 5: "f", 6: "s"}
    day_column = f"{day_map.get(context['day_of_week_category'], 'm')}_weight"

    # Lowercase context values for column names
    context_columns = [
        f"{context['location_category'].lower()}_weight",
        f"{context['weather_category'].lower()}_weight",
        f"{context['time_of_day_category'].lower()}_weight",
        day_column
    ]

    response = (
        supabase
        .table("songs")
        .select("song_id, " + ", ".join(context_columns))
        .eq("user_id", user_id)
        .execute()
    )
    songs = response.data or []

    song_rewards = {}
    for song in songs:
        sid = song["song_id"]
        context_score = np.mean([song.get(col, 0.0) for col in context_columns])

        history = (
            supabase
            .table("spotify_listening_history")
            .select("replayed, skipped")
            .eq("user_id", user_id)
            .eq("song_id", sid)
            .execute()
        ).data or []

        replays = sum(1 for h in history if h.get("replayed"))
        skips = sum(1 for h in history if h.get("skipped"))

        reward = np.random.beta(replays + 1, skips + 1)
        song_rewards[sid] = context_score * reward

    sorted_sids = sorted(song_rewards.items(), key=lambda x: x[1], reverse=True)
    return [sid for sid, _ in sorted_sids[:5]]

# === QDRANT QUERIES ===
def query_qdrant_collection(vector, collection_name):
    """
    Perform a vector search on the specified collection.
    If the collection has a non-default vector field name (e.g. "lyrics"), specify it here.
    """
    # Map collections to their vector field names if non-default
    vector_name_map = {
        "lyrics_vectors": "lyrics",
        # add more if needed, e.g. "liked_vectors": "liked"
    }
    vector_name = vector_name_map.get(collection_name)

    return qdrant.search(
        collection_name=collection_name,
        query_vector=vector,
        vector_name=vector_name,
        limit=15,
        search_params=qdrant_models.SearchParams(hnsw_ef=128, exact=False),
        with_payload=True
    )

def query_all_qdrant(seeds):
    collections = {
        "audio_vectors": [],
        "lyrics_vectors": [],
        "liked_vectors": []
    }

    # Audio & Lyrics similarity
    for col in ["audio_vectors", "lyrics_vectors"]:
        for sid in seeds:
            vec = get_vector_from_qdrant(sid, col)
            results = query_qdrant_collection(vec, col)
            for hit in results:
                payload = hit.payload
                collections[col].append({
                    "song_id": payload["song_id"],
                    "title": payload.get("song_name"),
                    "artist": payload.get("artist"),
                    "score": hit.score,
                    "source": col
                })

    # Liked embeddings (mood-based)
    for sid in seeds[:2]:
        vec = get_vector_from_qdrant(sid, "liked_vectors")
        results = query_qdrant_collection(vec, "liked_vectors")
        for hit in results:
            payload = hit.payload
            collections["liked_vectors"].append({
                "song_id": payload["song_id"],
                "title": payload.get("song_name"),
                "artist": payload.get("artist"),
                "score": hit.score,
                "source": "liked_vectors"
            })

    # Random liked songs (10%)
    random_liked_results = qdrant.scroll(
        collection_name="liked_vectors",
        scroll_filter=None,
        limit=10,
        with_payload=True
    ).result
    for point in random_liked_results[:10]:
        payload = point.payload
        collections["liked_vectors"].append({
            "song_id": payload["song_id"],
            "title": payload.get("song_name"),
            "artist": payload.get("artist"),
            "score": 0.2,
            "source": "liked_vectors"
        })

    return collections

# === SCORE AND DEDUPLICATE ===
def score_and_deduplicate(results_by_source):
    weights = {"audio_vectors": 0.4, "lyrics_vectors": 0.4, "liked_vectors": 0.1}
    song_scores = {}
    for source, songs in results_by_source.items():
        for s in songs:
            sid = s["song_id"]
            ws = s["score"] * weights[source]
            if sid not in song_scores or ws > song_scores[sid]["score"]:
                song_scores[sid] = {**s, "score": ws}
    return sorted(song_scores.values(), key=lambda x: x["score"], reverse=True)[:25]

# === NAME PLAYLIST ===
def name_playlist_with_gpt(seed_titles, context):
    prompt = (
        f"You're a music curator. A user is at the {context['location']} "
        f"during the {context['time_segment']}. Based on these songs: {', '.join(seed_titles)}, name the playlist."
    )
    response = openai.ChatCompletion.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}]
    )
    return response.choices[0].message["content"].strip()

# === LOG TO SUPABASE ===
import uuid

def log_to_db(user_id, playlist_name, songs, context):
    playlist_id = str(uuid.uuid4())
    timestamp = datetime.datetime.utcnow().isoformat()
    for rank, song in enumerate(songs, start=1):
        supabase.table("personalized_playlists").insert({
            "playlist_id": playlist_id,
            "user_id": user_id,
            "playlist_name": playlist_name,
            "song_id": song["song_id"],
            "source": song["source"],
            "score": song["score"],
            "rank": rank,
            "context_snapshot": str(context),
            "created_at": timestamp
        }).execute()

# === MAIN ===
def generate_playlist(user_id):
    context = get_latest_context(user_id)
    if not context:
        print("No context found.")
        return

    seed_ids = thompson_sampling_seeds(user_id, context)
    results = query_all_qdrant(seed_ids)
    playlist_songs = score_and_deduplicate(results)
    seed_titles = [song["title"] for song in playlist_songs[:5]]
    playlist_name = name_playlist_with_gpt(seed_titles, context)

    print(f"📀 Playlist: {playlist_name}")
    for i, song in enumerate(playlist_songs, start=1):
        print(f"{i}. {song['title']} — {song['artist']} ({song['source']}, score: {song['score']:.2f})")

    log_to_db(user_id, playlist_name, playlist_songs, context)

if __name__ == "__main__":
    generate_playlist(USER_ID)