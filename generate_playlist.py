import os
import hashlib
import openai
import datetime
import numpy as np
from supabase import create_client
from qdrant_client import QdrantClient
from qdrant_client.http import models as qdrant_models
from dotenv import load_dotenv

# Load environment
load_dotenv()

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

# === HELPER: FETCH VECTOR BY SONG_ID ===
def get_vector_from_qdrant(song_id: str, collection_name: str):
    """
    Retrieve the stored embedding vector for a given song_id from Qdrant.
    Uses the same id_hash logic as insertion.
    """
    id_hash = int(hashlib.sha1(song_id.encode('utf-8')).hexdigest(), 16) % (10 ** 8)
    points = qdrant.retrieve(
        collection_name=collection_name,
        ids=[id_hash],
        with_payload=False,
        with_vectors=True
    )
    if not points:
        raise ValueError(f"Vector not found for song_id {song_id} in {collection_name}")
    return points[0].vector

# === GET CONTEXT ===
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

# === THOMPSON SAMPLING SEEDS ===
def thompson_sampling_seeds(user_id, context):
    import numpy as np
    # Map numeric day to column prefix
    day_map = {0:"u",1:"m",2:"t",3:"w",4:"r",5:"f",6:"s"}
    day_col = f"{day_map.get(context['day_of_week_category'],'m')}_weight"
    cols = [
        f"{context['location_category'].lower()}_weight",
        f"{context['weather_category'].lower()}_weight",
        f"{context['time_of_day_category'].lower()}_weight",
        day_col
    ]
    resp = (
        supabase
        .table("songs")
        .select("song_id, " + ", ".join(cols))
        .eq("user_id", user_id)
        .execute()
    )
    songs = resp.data or []
    rewards = {}
    for song in songs:
        sid = song['song_id']
        ctx_score = np.mean([song.get(c,0.0) for c in cols])
        history = (
            supabase
            .table("spotify_listening_history")
            .select("replayed, skipped")
            .eq("user_id", user_id)
            .eq("song_id", sid)
            .execute()
        ).data or []
        replays = sum(1 for h in history if h.get('replayed'))
        skips   = sum(1 for h in history if h.get('skipped'))
        reward  = np.random.beta(replays+1, skips+1)
        rewards[sid] = ctx_score * reward
    sorted_sids = sorted(rewards.items(), key=lambda x:x[1], reverse=True)
    return [sid for sid,_ in sorted_sids[:5]]

# === QDRANT QUERIES ===

def query_qdrant_collection(vector, collection_name):
    """
    Use query_points() to search the specified collection,
    specifying custom vector fields via vector_name when needed.
    """
    # Map each collection to its custom vector field name
    vector_name_map = {
        "lyrics_vectors": "lyrics",
        "audio_vectors": "audio",
        "liked_vectors": "liked"
    }
    vector_name = vector_name_map.get(collection_name)

    return qdrant.query_points(
        collection_name=collection_name,
        query=vector,
        vector_name=vector_name,
        limit=15,
        params=qdrant_models.SearchParams(hnsw_ef=128, exact=False),
        with_payload=True
    ),
        with_payload=True
    )

def query_all_qdrant(seeds):(seeds):(seeds):
    cols = ["audio_vectors","lyrics_vectors","liked_vectors"]
    results = {c:[] for c in cols}
    for col in ["audio_vectors","lyrics_vectors"]:
        for sid in seeds:
            vec = get_vector_from_qdrant(sid,col)
            hits = query_qdrant_collection(vec,col)
            for h in hits:
                p = h.payload
                results[col].append({
                    'song_id':p['song_id'],'title':p.get('song_name'),
                    'artist':p.get('artist'),'score':h.score,'source':col
                })
    # liked based on audio seeds
    for sid in seeds[:2]:
        try:
            vec = get_vector_from_qdrant(sid,'audio_vectors')
            hits = query_qdrant_collection(vec,'liked_vectors')
            for h in hits:
                p = h.payload
                results['liked_vectors'].append({
                    'song_id':p['song_id'],'title':p.get('song_name'),
                    'artist':p.get('artist'),'score':h.score,'source':'liked_vectors'
                })
        except ValueError:
            continue
    # random liked
    rnd = qdrant.scroll(collection_name='liked_vectors',limit=10,with_payload=True).result
    for pt in rnd[:10]:
        p=pt.payload
        results['liked_vectors'].append({
            'song_id':p['song_id'],'title':p.get('song_name'),
            'artist':p.get('artist'),'score':0.2,'source':'liked_vectors'
        })
    return results

# === SCORE & DEDUPLICATE ===
def score_and_deduplicate(by_src):
    w={'audio_vectors':0.4,'lyrics_vectors':0.4,'liked_vectors':0.1}
    scores={}
    for src,songs in by_src.items():
        for s in songs:
            sid=s['song_id'];val=s['score']*w[src]
            if sid not in scores or val>scores[sid]['score']:
                scores[sid]={**s,'score':val}
    return sorted(scores.values(),key=lambda x:x['score'],reverse=True)[:25]

# === NAME PLAYLIST ===
def name_playlist_with_gpt(seeds,ctx):
    prompt=(f"You're a music curator. A user is at the {ctx['location']} "
            f"during the {ctx['time_segment']}. Based on these songs: {', '.join(seeds)}, name the playlist.")
    r=openai.ChatCompletion.create(model='gpt-4',messages=[{'role':'user','content':prompt}])
    return r.choices[0].message['content'].strip()

# === LOG TO SUPABASE ===
import uuid

def log_to_db(uid,pl_name, songs, ctx):
    pid=str(uuid.uuid4());ts=datetime.datetime.utcnow().isoformat()
    for i,s in enumerate(songs,1):
        supabase.table('personalized_playlists').insert({
            'playlist_id':pid,'user_id':uid,'playlist_name':pl_name,
            'song_id':s['song_id'],'source':s['source'],'score':s['score'],
            'rank':i,'context_snapshot':str(ctx),'created_at':ts
        }).execute()

# === MAIN ===
def generate_playlist(uid):
    ctx=get_latest_context(uid)
    if not ctx: print('No context found.');return
    seeds=thompson_sampling_seeds(uid,ctx)
    res=query_all_qdrant(seeds)
    playlist=score_and_deduplicate(res)
    seed_titles=[x['title'] for x in playlist[:5]]
    name=name_playlist_with_gpt(seed_titles,ctx)
    print(f"📀 Playlist: {name}")
    for i,s in enumerate(playlist,1): print(f"{i}. {s['title']} — {s['artist']} ({s['source']}, score:{s['score']:.2f})")
    log_to_db(uid,name,playlist,ctx)

if __name__=='__main__':
    generate_playlist(USER_ID)
