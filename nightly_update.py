import os
import requests
import json
import random
import time
from datetime import datetime, timedelta
from dotenv import load_dotenv
from supabase import create_client, Client
from typing import List, Dict
import re

# --- SETUP ---
load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

# --- Spotify token via Client Credentials ---
def get_spotify_token() -> str:
    auth_url = "https://accounts.spotify.com/api/token"
    response = requests.post(
        auth_url,
        data={"grant_type": "client_credentials"},
        auth=(SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET)
    )
    response.raise_for_status()
    return response.json().get("access_token")

# --- POOL 1: Get playlists to update (last 24h) ---
def get_playlists_to_update() -> List[Dict]:
    cutoff = (datetime.utcnow() - timedelta(hours=24)).isoformat()
    res = (
        supabase
        .table("personalized_playlists")
        .select(
            "playlist_id, user_id, location_category, weather_category, "
            "time_of_day_category, day_of_week_category"
        )
        .gte("created_at", cutoff)
        .or_(f"last_updated.gte.{cutoff}")
        .execute()
    )
    playlists = res.data or []
    print(f"🔍 Found {len(playlists)} playlists to update since {cutoff} UTC")
    return playlists

# --- POOL 1: Context-weighted top songs ---
def get_top_songs_bucketed(supabase_client, user_id, context, top_n=20):
    # 1) Pull all relevant weight columns for this user
    cols = [
        "song_id", "song_name", "artist",
        # day‐of‐week weights (m,t,w,r,f,s,u)
        "m_weight", "t_weight", "w_weight", "r_weight",
        "f_weight", "s_weight", "u_weight",
        # weather
        "nice_weight", "gloomy_weight", "cold_weight",
        # time‐of‐day
        "morning_weight", "afternoon_weight", "night_weight",
        # location
        "home_weight", "gym_weight", "commute_weight"
    ]
    res = (
        supabase_client
        .table("songs")
        .select(", ".join(cols))
        .eq("user_id", user_id)
        .execute()
    )
    songs = res.data or []

    # 1) Define maps for each dimension:
    location_map = {
    "home":    "home_weight",
    "gym":     "gym_weight",
    "commute": "commute_weight",
    # … add any others you support
    }

    weather_map = {
    "nice":   "nice_weight",
    "gloomy": "gloomy_weight",
    "cold":   "cold_weight",
    # if you have an “unknown” bucket, map that too
    }

    time_map = {
    "morning":   "morning_weight",
    "afternoon": "afternoon_weight",
    "night":     "night_weight",
    }

    day_map = {
     1: "m_weight", 2: "t_weight", 3: "w_weight", 4: "r_weight",
     5: "f_weight", 6: "s_weight", 0: "u_weight",
    }

    # 2) Pull out your raw context:
    loc  = context["location_category"].lower()
    wthr = context["weather_category"].lower().replace(" ", "_")
    tod  = context["time_of_day_category"].lower()
    dow_idx = int(context["day_of_week_category"])

    # 3) Build keys from those maps:
    keys = [
        location_map.get(loc,    None),
        weather_map.get(wthr,    None),
        time_map.get(tod,        None),
        day_map.get(dow_idx,     None)
    ]
    # filter out any None just in case
    keys = [k for k in keys if k]

    # 4) Then compute match_count & sum_weight using these guaranteed-valid keys:
    for s in songs:
        vals = [(s.get(k) or 0) for k in keys]
        s["match_count"] = sum(1 for v in vals if v > 0)
        s["sum_weight"]  = sum(vals)

    # 4) Build buckets
    buckets = {
        4: [s for s in songs if s["match_count"] == 4],
        3: [s for s in songs if s["match_count"] == 3],
        2: [s for s in songs if s["match_count"] == 2],
        1: [s for s in songs if s["match_count"] == 1],
    }
    # sort each bucket by sum_weight desc
    for n in buckets:
        buckets[n].sort(key=lambda s: s["sum_weight"], reverse=True)

    # 5) Pull top_n, filling from bucket 4 → 3 → 2 → 1
    result = []
    for match_rank in (4, 3, 2, 1):
        needed = top_n - len(result)
        if needed <= 0:
            break
        result.extend(buckets[match_rank][:needed])

    return result

# --- POOL 2: Build prompt and query Groq ---
def build_prompt(context: Dict, top_songs: List[Dict]) -> str:
    song_list = "\n".join([f"- '{s['song_name']}' by {s['artist']}" for s in top_songs])
    return f"""
You are a music expert. Based on these songs the user previously enjoyed:
{song_list}

Suggest exactly 30 new songs that are similar by lyrics/theme or audio/mood/genre.
Focus on suggesting the same or similar artists.  Note the tempo/tone of the songs they previously enjoyed.
For example, Why would I listen to a hip hop song or upbeat pop song when slow, moody songs fill the list of songs the user previously enjoyed?
Return only a JSON object with keys: recommended_songs, dominant_commonality, reason.
"""

def query_groq(prompt: str) -> Dict:
    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type":  "application/json"
    }
    payload = {
        "model":    "llama3-70b-8192",
        "messages": [{"role":"user","content":prompt}]
    }

    res = requests.post(url, json=payload, headers=headers)
    res.raise_for_status()
    raw = res.json()
    content = raw["choices"][0]["message"]["content"]

    # strip markdown fences
    if "```" in content:
        parts = content.split("```")
        content = parts[1] if len(parts) > 1 else content

    # find and extract the first balanced JSON object
    start = content.find("{")
    if start < 0:
        print("❌ No JSON object found in Groq response.")
        print(content)
        return {}

    brace_level = 0
    end = start
    for i, ch in enumerate(content[start:], start):
        if ch == "{":
            brace_level += 1
        elif ch == "}":
            brace_level -= 1
            if brace_level == 0:
                end = i
                break

    json_str = content[start:end+1]

    # remove any trailing commas before } or ]
    json_str = re.sub(r",\s*(\}|\])", r"\1", json_str)

    # attempt parse
    try:
        return json.loads(json_str)
    except json.JSONDecodeError as e:
        print(f"❌ Still couldn’t parse JSON: {e}")
        print("Sanitized JSON was:\n", json_str)
        return {}

# --- POOL 2: Spotify ID lookup ---
def enrich_with_spotify_ids(recs: List[Dict], token: str, delay: float = 0.25) -> List[Dict]:
    enriched = []
    for rec in recs[:30]:
        title = rec.get("song") or rec.get("song_name") or rec.get("title")
        track_id = search_spotify_track(title, rec.get("artist", ""), token)
        if track_id:
            enriched.append({"song_name": title, "artist": rec.get("artist", ""), "track_id": track_id})
        time.sleep(delay)
    print(f"🔍 Pool 2 (Groq recs, {len(enriched)}):")
    for s in enriched:
        print(f"  - {s['song_name']} by {s['artist']}")
    return enriched

def search_spotify_track(song_name: str, artist: str, token: str) -> str:
    headers = {"Authorization": f"Bearer {token}"}
    for q in [f"{song_name} {artist}", song_name]:
        r = requests.get("https://api.spotify.com/v1/search", params={"q": q, "type": "track", "limit": 5}, headers=headers)
        for t in r.json().get("tracks", {}).get("items", []):
            if artist.lower() in [a["name"].lower() for a in t["artists"]]:
                return t["id"]
    return None

# --- POOL 3: New releases ---
def get_new_releases_from_seed_artists(seed_songs: List[Dict],
                                       token: str,
                                       months: int = 6,
                                       total_limit: int = 10) -> List[Dict]:
    headers = {"Authorization": f"Bearer {token}"}
    cutoff_date = (datetime.utcnow() - timedelta(days=30*months)).date()

    # 1) Get the unique seed artists
    artists = list({s.get("artist") for s in seed_songs if s.get("artist")})
    # 2) Randomize order and truncate to as many artists as it'll take
    random.shuffle(artists)
    artists = artists[:total_limit]

    new_releases = []
    seen = set()

    for artist in artists:
        # 3) Lookup Spotify artist ID
        r = requests.get(
            "https://api.spotify.com/v1/search",
            params={"q": artist, "type": "artist", "limit": 1},
            headers=headers
        )
        items = r.json().get("artists", {}).get("items", [])
        if not items:
            continue
        artist_id = items[0]["id"]

        # 4) Fetch this artist’s recent albums/singles
        r = requests.get(
            f"https://api.spotify.com/v1/artists/{artist_id}/albums",
            params={
                "include_groups": "album,single",
                "limit": 50,       # grab more so we can filter
                "market": "US"
            },
            headers=headers
        )
        for alb in r.json().get("items", []):
            # only keep if released in the last `months`
            rd = alb.get("release_date", "")
            try:
                rd_date = datetime.fromisoformat(rd).date()
            except:
                continue
            if rd_date < cutoff_date:
                continue

            # 5) Take the first track from that album
            tr = requests.get(
                f"https://api.spotify.com/v1/albums/{alb['id']}/tracks",
                headers=headers
            ).json().get("items", [])
            if not tr:
                continue

            track = tr[0]
            key = (track["name"], artist)
            if key in seen:
                continue
            seen.add(key)
            new_releases.append({
                "song_name":   track["name"],
                "artist":      artist,
                "spotify_id":  track["id"],
                "release_date": rd
            })
            # done with this artist—move on to the next
            break

        # stop once we have enough
        if len(new_releases) >= total_limit:
            break

    # debug
    print(f"🆕 Pool 3 (new releases, {len(new_releases)}):")
    for s in new_releases:
        print(f"  - {s['song_name']} by {s['artist']} ({s['release_date']})")

    return new_releases

# --- MAIN BATCH JOB ---
if __name__ == "__main__":
    spotify_token = get_spotify_token()
    playlists = get_playlists_to_update()
    for ctx in playlists:
        print(f"\nUpdating playlist {ctx['playlist_id']} for user {ctx['user_id']}")

        # ← Replace here:
        # old: top_songs = get_top_songs(ctx, top_n=20)
        top_songs = get_top_songs_bucketed(supabase, ctx["user_id"], ctx, top_n=20)

        # Debug output to see bucket matches and scores
        print(f"🌱 Pool 1 (bucketed, {len(top_songs)} tracks):")
        for s in top_songs:
            print(
                f"  - {s['song_name']} by {s['artist']}  "
                f"(matched {s['match_count']}/4, score {s['sum_weight']:.1f})"
            )

        # The rest of your pools stay the same:
        prompt = build_prompt(ctx, top_songs)
        groq_res = query_groq(prompt)
        recs = groq_res.get("recommended_songs", [])
        pool2 = enrich_with_spotify_ids(recs, spotify_token)
        pool3 = get_new_releases_from_seed_artists(pool2 or top_songs, spotify_token)

        # DEBUG: tbd
        print("🔍 Pool 2 enrichment results:")
        for rec in pool2:
            print(f"  • title={rec['song_name']!r}, artist={rec['artist']!r}, track_id={rec['track_id']}")

        combined = top_songs[:20] + pool2[:30] + pool3[:10]
        print(f"✅ Prepared {len(combined)} tracks to append.")
        # TODO: upsert combined into playlist_songs for ctx['playlist_id']
        entries = []
        context_str = (
            f"{ctx['weather_category']} "
            f"{ctx['day_of_week_category']} "
            f"{ctx['time_of_day_category']} "
            f"{ctx['location_category']}"
        )

            # --- test logic to upsert ---
        candidate_ids = {e["song_id"] for e in entries}
        existing = (
            supabase
            .table("songs")
            .select("song_id")
            .in_("song_id", list(candidate_ids))
            .execute()
        )
        present = {r["song_id"] for r in (existing.data or [])}
        missing = candidate_ids - present

        to_upsert = []
        if missing:
            for e in entries:
                sid = e["song_id"]
                if sid in missing:
                    to_upsert.append({
                        "song_id":   sid,
                        "song_name": e.get("song_name", "") or e.get("title",""),
                        "artist":    e.get("artist", ""),
                        "user_id":   ctx["user_id"]
                    })
                    missing.remove(sid)
                if not missing:
                    break

            resp = supabase.table("songs") \
            .upsert(to_upsert, on_conflict=["song_id"]) \
            .execute()
            if resp.error:
                print("❌ Failed to upsert into songs:", resp.error)
            else:
                print(f"🔄 Upserted {len(resp.data)} new songs into songs table")

        # --- now append all entries into playlist_songs ---
    if to_upsert:
        resp = (
            supabase
            .table("songs")
            .upsert(to_upsert, on_conflict=["song_id"])
            .select("song_id")        
            .execute()
        )
        if resp.error:
            print("❌ Failed to upsert into songs:", resp.error)
        else:
            print(f"🔄 Upserted {len(resp.data)} new songs into songs table")

        # 2) Insert into playlist_songs
        resp = (
            supabase
            .table("playlist_songs")
            .insert(entries)
            .select("playlist_id,song_id,user_id,source")  # ← and add this
            .execute()
        )
        if resp.error:
            print("❌ Failed to append tracks:", resp.error)
        else:
            print(f"✅ Appended {len(resp.data)} tracks to playlist {ctx['playlist_id']}")

        # “seed” for Pool 1 (your bucketed top_songs)
        for idx, track in enumerate(top_songs):
            entries.append({
                "playlist_id":      ctx["playlist_id"],
                "user_id":          ctx["user_id"],
                "song_id":          track["song_id"],
                "rank":             idx + 1,
                "context_snapshot": context_str,
                "source":           "seed"
            })

        # “groq” for Pool 2
        for idx, track in enumerate(pool2, start=len(top_songs)):
            entries.append({
                "playlist_id":      ctx["playlist_id"],
                "user_id":          ctx["user_id"],
                "song_id":          track["track_id"],
                "rank":             idx + 1,
                "context_snapshot": context_str,
                "source":           "groq"
            })

        # “new_release” for Pool 3
        for idx, track in enumerate(pool3, start=len(top_songs) + len(pool2)):
            entries.append({
                "playlist_id":      ctx["playlist_id"],
                "user_id":          ctx["user_id"],
                "song_id":          track["spotify_id"],
                "rank":             idx + 1,
                "context_snapshot": context_str,
                "source":           "new_release"
            })

        # --- CLIENT-SIDE DEDUPE & INSERT with updated source labels ---
        # 1) Fetch existing song_ids for this playlist
        existing = (
            supabase
            .table("playlist_songs")
            .select("song_id")
            .eq("playlist_id", ctx["playlist_id"])
            .execute()
        )
        existing_ids = {r["song_id"] for r in (existing.data or [])}

        # 2) Filter out already-present songs
        to_insert = [e for e in entries if e["song_id"] not in existing_ids]

        # 2b) ALSO dedupe the to_insert list by song_id
        unique = []
        seen = set()
        for e in to_insert:
            sid = e["song_id"]
            if sid not in seen:
                seen.add(sid)
                unique.append(e)
        # now `unique` has at most one entry per song_id

        # 3) Insert only the truly unique, new songs
        if unique:
            print(f"🛰️ Appending {len(unique)} new tracks:")
            for e in unique:
                print(f"   • {e['song_id']} from {e['source']}")
            # --- actually write to the database ---
        resp = (
            supabase
            .table("playlist_songs")
            .insert(entries)
            .select("playlist_id,song_id,user_id,source")
            .execute()
        )
        if resp.error:
            print("❌ Failed to append tracks:", resp.error)
        else:
            print(f"✅ Appended {len(resp.data)} tracks to playlist {ctx['playlist_id']}")