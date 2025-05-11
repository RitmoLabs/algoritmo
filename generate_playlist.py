import os
from dotenv import load_dotenv
import hashlib
import openai
import datetime
import numpy as np
import random
from supabase import create_client
from postgrest.exceptions import APIError
from qdrant_client import QdrantClient
from qdrant_client.http import models as qdrant_models

# 1) Load environment first
load_dotenv()

# 2) Monkey‐patch Supabase APIError to accept string bodies
_orig_api_error_init = APIError.__init__
def _patched_api_error_init(self, error):
    if isinstance(error, str):
        self.message = error
        self.code = None
    else:
        self.code = error.get("code")
        self.message = error.get("message", str(error))
    super(APIError, self).__init__(self.message)

APIError.__init__ = _patched_api_error_init

# === CONFIG ===
SUPABASE_URL    = os.getenv("SUPABASE_URL")
SUPABASE_KEY    = os.getenv("SUPABASE_KEY")
QDRANT_URL      = os.getenv("QDRANT_URL")
QDRANT_API_KEY  = os.getenv("QDRANT_API_KEY")
OPENAI_API_KEY  = os.getenv("OPENAI_API_KEY")
USER_ID         = "test_user"

# === INIT CLIENTS ===
supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant   = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY)
openai.api_key = OPENAI_API_KEY

# --- HELPERS --------------------------------------------------------

def get_vector_from_qdrant(song_id: str, collection_name: str):
    """Retrieve the single default-field vector by id-hash."""
    id_hash = int(hashlib.sha1(song_id.encode()).hexdigest(), 16) % (10**8)
    points = qdrant.retrieve(
        collection_name=collection_name,
        ids=[id_hash],
        with_payload=False,
        with_vectors=True
    )
    if not points:
        raise ValueError(f"No vector for '{song_id}' in '{collection_name}'")
    return points[0].vector

def get_latest_context(user_id):
    resp = (
        supabase
        .table("user_locations")
        .select("*")
        .eq("user_id", user_id)
        .order("timestamp", desc=True)
        .limit(1)
        .execute()
    )
    return resp.data[0] if resp.data else None

def thompson_sampling_seeds(user_id, context):
    import numpy as np
    # build context‐specific column names
    day_map = {0:"u",1:"m",2:"t",3:"w",4:"r",5:"f",6:"s"}
    day_col = f"{day_map.get(context['day_of_week_category'],'m')}_weight"
    cols = [
        f"{context['location_category'].lower()}_weight",
        f"{context['weather_category'].lower()}_weight",
        f"{context['time_of_day_category'].lower()}_weight",
        day_col
    ]
    # fetch only those columns plus song_id
    sel = "song_id, " + ", ".join(cols)
    resp = supabase.table("songs").select(sel).eq("user_id", user_id).execute()
    songs = resp.data or []

    rewards = {}
    for song in songs:
        sid = song["song_id"]
        # context fit
        ctx_score = np.mean([song.get(c,0.0) for c in cols])
        # replay vs skip from history
        hist = (
            supabase
            .table("spotify_listening_history")
            .select("replayed, skipped")
            .eq("user_id", user_id)
            .eq("song_id", sid)
            .execute()
        ).data or []
        replays = sum(1 for h in hist if h.get("replayed"))
        skips   = sum(1 for h in hist if h.get("skipped"))
        reward  = np.random.beta(replays+1, skips+1)
        rewards[sid] = ctx_score * reward

    # top 5 seeds
    sorted_sids = sorted(rewards.items(), key=lambda x: x[1], reverse=True)
    return [sid for sid,_ in sorted_sids[:5]]

def query_qdrant_collection(vector, collection_name):
    """Simple single-vector search."""
    return qdrant.search(
        collection_name=collection_name,
        query_vector=vector,
        limit=20,   # fetch extra to allow dedupe/fallback
        with_payload=True,
        search_params=qdrant_models.SearchParams(hnsw_ef=128, exact=False)
    )

# --- PLAYLIST BUILDING ------------------------------------------------

def generate_playlist(user_id):
    ctx = get_latest_context(user_id)
    if not ctx:
        print("No context found.")
        return

    # 1) seeds by context
    seeds = thompson_sampling_seeds(user_id, ctx)

    # 2) collect similarity hits
    buckets = {"audio_vectors": [], "lyrics_vectors": [], "liked_vectors": []}
    for col in ["audio_vectors", "lyrics_vectors", "liked_vectors"]:
        for sid in seeds:
            try:
                vec = get_vector_from_qdrant(sid, col)
            except ValueError:
                continue
            hits = query_qdrant_collection(vec, col)
            for h in hits:
                p = h.payload
                buckets[col].append({
                    "song_id": p["song_id"],
                    "title":   p.get("song_name"),
                    "artist":  p.get("artist"),
                    "score":   h.score,
                    "source":  col
                })

    # 3) dedupe + take quotas
    def take_unique(hits, n):
        seen = set(); out = []
        for x in hits:
            sid = x["song_id"]
            if sid not in seen:
                seen.add(sid); out.append(x)
            if len(out) == n:
                break
        return out

    audio_slice = take_unique(sorted(buckets["audio_vectors"],  key=lambda x: -x["score"]), 8)
    lyric_slice = take_unique(sorted(buckets["lyrics_vectors"],  key=lambda x: -x["score"]), 8)
    exploit_slice = take_unique(sorted(buckets["liked_vectors"], key=lambda x: -x["score"]), 2)

    # 4) random from liked_vectors
    all_liked, _ = qdrant.scroll(
        collection_name="liked_vectors",
        scroll_filter=None,
        limit=1000,
        with_payload=True
    )
    rand_pts = random.sample(all_liked, 2)
    random_slice = [{
        "song_id": pt.payload.get("song_id") or pt.payload.get("spotify_id"),
        "title":   pt.payload.get("song_name") or pt.payload.get("track_name"),
        "artist":  pt.payload.get("artist"),
        "score":   0.0,
        "source":  "liked_vectors"
    } for pt in rand_pts]

    # 5) combine & final dedupe/truncate to 20
    combined = audio_slice + lyric_slice + exploit_slice + random_slice
    final = []
    seen = set()
    for x in combined:
        sid = x["song_id"]
        if sid not in seen:
            seen.add(sid)
            final.append(x)
        if len(final) == 20:
            break

    # 6) name & log
    seed_titles = [x["title"] for x in final[:5]]
    prompt = (
        f"You're a music curator. A user is at the {ctx['location_category']} "
        f"during the {ctx['time_of_day_category']}. Based on these seed songs: "
        f"{', '.join(seed_titles)}, name a playlist."
    )
    resp = openai.chat.completions.create(
        model="gpt-4.1",
        messages=[{"role":"user","content":prompt}]
    )
    playlist_name = resp.choices[0].message.content.strip()

    print(f"\n📀 Playlist: {playlist_name}")
    for i, entry in enumerate(final, 1):
        print(f"{i}. {entry['title']} — {entry['artist']} ({entry['source']})")

    # write to Supabase
    import uuid
    pid = str(uuid.uuid4())
    ts  = datetime.datetime.utcnow().isoformat()
    for rank, song in enumerate(final, start=1):
        supabase.table("personalized_playlists").insert({
            "playlist_id": pid,
            "user_id":     user_id,
            "playlist_name": playlist_name,
            "song_id":     song["song_id"],
            "source":      song["source"],
            "score":       song["score"],
            "rank":        rank,
            "context_snapshot": str(ctx),
            "created_at": ts
        }).execute()

if __name__ == "__main__":
    generate_playlist(USER_ID)