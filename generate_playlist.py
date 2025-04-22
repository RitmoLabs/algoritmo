import os
import openai
import datetime
import numpy as np
from supabase import create_client
from qdrant_client import QdrantClient
from qdrant_client.http import models as qdrant_models
#from firebase_admin import messaging, credentials, initialize_app

from weights_embeddings import fetch_context_weights, get_vector_from_qdrant

# === CONFIG ===
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
QDRANT_URL = os.getenv("QDRANT_URL")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
#FIREBASE_CREDENTIAL_PATH = os.getenv("FIREBASE_CREDENTIAL_PATH")
USER_ID = "test_user"

# === INIT ===
supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant = QdrantClient(host=QDRANT_URL)
openai.api_key = OPENAI_API_KEY
#initialize_app(credentials.Certificate(FIREBASE_CREDENTIAL_PATH))

# === GET CONTEXT ===
def get_latest_context(user_id):
    response = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).execute()
    return response.data[0] if response.data else None

# === THOMPSON SAMPLING SEEDS ===
def thompson_sampling_seeds(user_id, context):
    context_key = context["location"] + "_" + context["time_segment"]
    weights = fetch_context_weights(user_id, context_key)
    sorted_weights = sorted(weights.items(), key=lambda x: x[1], reverse=True)
    return [song_id for song_id, _ in sorted_weights[:5]]

# === QDRANT QUERIES ===
def query_qdrant_collection(vector, collection_name):
    return qdrant.search(
        collection_name=collection_name,
        query_vector=vector,
        limit=15,
        search_params=qdrant_models.SearchParams(hnsw_ef=128, exact=False)
    )

def query_all_qdrant(seeds):
    collections = {
        "audio_embeddings": [],
        "lyrics_embeddings": [],
        "liked_embeddings": []
    }
    for collection in ["audio_embeddings", "lyrics_embeddings"]:
        for seed_id in seeds:
            vector = get_vector_from_qdrant(seed_id, collection)
            results = query_qdrant_collection(vector, collection)
            for hit in results:
                collections[collection].append({
                    "song_id": hit.payload["song_id"],
                    "title": hit.payload["title"],
                    "artist": hit.payload["artist"],
                    "score": hit.score,
                    "source": collection
                })

    # Liked embeddings - 10% theme-based + 10% random
    liked_seeds = seeds[:2]  # use 2 for mood-based similarity
    for seed_id in liked_seeds:
        vector = get_vector_from_qdrant(seed_id, "liked_embeddings")
        results = query_qdrant_collection(vector, "liked_embeddings")
        for hit in results:
            collections["liked_embeddings"].append({
                "song_id": hit.payload["song_id"],
                "title": hit.payload["title"],
                "artist": hit.payload["artist"],
                "score": hit.score,
                "source": "liked_embeddings"
            })

    # Pull completely random liked songs (10%)
    random_liked_results = qdrant.scroll(
    collection_name="liked_embeddings",
    scroll_filter=None,
    limit=10,
    with_payload=True
).result

for point in random.sample(random_liked_results, min(10, len(random_liked_results))):
    payload = point.payload
    collections["liked_embeddings"].append({
        "song_id": payload["song_id"],
        "title": payload["title"],
        "artist": payload["artist"],
        "score": 0.2,
        "source": "liked_embeddings"
    })
        collections["liked_embeddings"].append({
            "song_id": song["song_id"],
            "title": song["title"],
            "artist": song["artist"],
            "score": 0.2,  # assign low default score for randoms
            "source": "liked_embeddings"
        })

    return collections

# === SCORE AND DEDUPLICATE ===
def score_and_deduplicate(results_by_source):
    song_scores = {}
    weights = {"audio_embeddings": 0.4, "lyrics_embeddings": 0.4, "liked_embeddings": 0.1}
    for source, songs in results_by_source.items():
        for song in songs:
            song_id = song["song_id"]
            weighted_score = song["score"] * weights[source]
            if song_id not in song_scores or weighted_score > song_scores[song_id]["score"]:
                song_scores[song_id] = {
                    **song,
                    "score": weighted_score
                }
    return sorted(song_scores.values(), key=lambda x: x["score"], reverse=True)[:25]

# === NAME PLAYLIST ===
def name_playlist_with_gpt(seed_titles, context):
    prompt = f"You're a music curator. A user is at the {context['location']} during the {context['time_segment']}. Based on these songs: {', '.join(seed_titles)}, name the playlist."
    response = openai.ChatCompletion.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}]
    )
    return response.choices[0].message["content"].strip()

# === PUSH TO FIREBASE ===
#def push_to_firebase(playlist_name, songs):
    #message = messaging.Message(
        #data={
            #'playlist_name': playlist_name,
            #'songs': ','.join([s['song_id'] for s in songs])
        #},
        #topic='playlist_update'
    #)
    #messaging.send(message)

# === LOG TO SUPABASE ===
import uuid

def log_to_db(user_id, playlist_name, songs, context):
    playlist_id = str(uuid.uuid4())
    timestamp = datetime.datetime.utcnow().isoformat()
    for rank, song in enumerate(songs):
        supabase.table("personalized_playlists").insert({
            "playlist_id": playlist_id,
            "user_id": user_id,
            "playlist_name": playlist_name,
            "song_id": song["song_id"],
            "source": song["source"],
            "score": song["score"],
            "rank": rank + 1,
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

    # Print instead of pushing to Firebase
    print(f"
📀 Playlist: {playlist_name}")
    for i, song in enumerate(playlist_songs, 1):
        print(f"{i}. {song['title']} — {song['artist']} ({song['source']}, score: {round(song['score'], 2)})")    # push_to_firebase(playlist_name, playlist_songs)  # commented out for testing
    log_to_db(user_id, playlist_name, playlist_songs, context)

if __name__ == "__main__":
    generate_playlist(USER_ID)
