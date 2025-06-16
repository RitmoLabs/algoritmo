import os
import requests
from dotenv import load_dotenv
from supabase import create_client, Client
from typing import List, Dict
import json
import requests
import time

# --- SETUP ---
load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
SPOTIFY_TOKEN = os.getenv("SPOTIFY_TOKEN")

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

# --- Spotify lookup ---
def enrich_with_spotify_ids(recs: list, delay: float = 0.25) -> list:
    enriched = []
    for rec in recs:
        track_id = search_spotify_track(rec["song_name"], rec["artist"])
        enriched.append({**rec, "track_id": track_id})
        time.sleep(delay)
    return enriched

# --- POOL 1: Context-based seeds ---
def get_current_context():
    res = (
        supabase
        .table("user_locations")
        .select("*")
        .order("timestamp", desc=True)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None

def get_top_songs(context, top_n=20):
    # fetch all songs for this user, errors will raise
    try:
        result = (
            supabase
            .table("songs")
            .select(
                "song_name, artist, "
                "m_weight, t_weight, w_weight, r_weight, f_weight, s_weight, u_weight, "
                "nice_weight, gloomy_weight, cold_weight, "
                "home_weight, gym_weight, commute_weight"
            )
            .eq("user_id", context["user_id"])
            .execute()
        )
    except Exception as e:
        raise RuntimeError(f"Supabase query failed: {e}")

    songs = result.data or []
    if not songs:
        return []

    # define scoring function
    def context_score(song):
        def w(col):
            v = song.get(col)
            return v if isinstance(v, (int, float)) else 0

        day_map = {
            "Monday":    "m_weight",
            "Tuesday":   "t_weight",
            "Wednesday": "w_weight",
            "Thursday":  "r_weight",
            "Friday":    "f_weight",
            "Saturday":  "s_weight",
            "Sunday":    "u_weight",
        }
        return (
            w(f"{context['location_category']}_weight") +
            w(f"{context['weather_category']}_weight") +
            w(day_map.get(context["day_of_week"], "")) +
            w(f"{context['time_of_day_category']}_weight")
        )

    # sort & return top N
    sorted_songs = sorted(songs, key=context_score, reverse=True)
    return sorted_songs[:top_n]

# --- POOL 2: Groq 100 ---
def build_prompt(context, top_songs: List[Dict]):
    song_list = "\n".join([f"- '{s['song_name']}' by {s['artist']}" for s in top_songs])
    prompt = f"""
You are a music expert. Based on the following context:

Location: {context['location_category']}
Weather: {context['weather_category']}
Day of Week: {context['day_of_week']}
Time of Day: {context['time_of_day_category']}

And based on these songs the user previously enjoyed:
{song_list}

Tell me what the songs have most in common: lyrics/theme, audio/mood/genre.
If it's lyrics/theme, suggest exactly 100 new songs that would match this context and be similar to seed songs in lyrics/theme.
If it's audio/mood/genre, suggest exactly 100 new songs that would match this context and be similar to seed songs in audio/mood/genre.
If it's balanced, suggest exactly 50 new songs that would match this context and be similar to seed songs in lyrics/theme and exactly 50 new songs that would match this context and be similar to seed songs in audio/mood/genre.

Return this format, only the JSON object—no additional text, no markdown fences, no ellipses:
{{
  "recommended_songs": [
    {{ "song_name": "...", "artist": "..." }},
    ...
  ],
  "dominant_commonality": "determine if most songs are similar by their lyrics/theme or audio/mood/genre.  Or if there is a mix of lyrics/theme similarity and audio/mood/genre similarity",
  "reason": "determine why exactly the songs are similar"
}}
"""
    return prompt

# --- Send to Groq ---
def query_groq(prompt: str) -> dict:
    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type": "application/json"
    }
    payload = {
        "model": "llama3-70b-8192",
        "messages": [{"role": "user", "content": prompt}]
    }
    url = "https://api.groq.com/openai/v1/chat/completions"

    res = requests.post(url, json=payload, headers=headers)
    raw = res.json()

    print("📦 Raw Groq response:\n", json.dumps(raw, indent=2))

    try:
        raw_content = raw["choices"][0]["message"]["content"]
        start = raw_content.find("{")
        json_string = raw_content[start:]
        parsed_result = json.loads(json_string)
        return parsed_result
    except Exception as e:
        print(f"❌ Failed to parse Groq response: {e}")
        return {}

# --- Fallback: search track with song_name + artist or just song_name ---
def search_spotify_track(song_name: str, artist: str) -> str:
    query = f"{song_name} {artist}"
    headers = {"Authorization": f"Bearer {SPOTIFY_TOKEN}"}

    res = requests.get(
        "https://api.spotify.com/v1/search",
        params={"q": query, "type": "track", "limit": 3},
        headers=headers
    )
    tracks = res.json().get("tracks", {}).get("items", [])
    for t in tracks:
        if artist.lower() in t["artists"][0]["name"].lower():
            return t["id"]

    res2 = requests.get(
        "https://api.spotify.com/v1/search",
        params={"q": song_name, "type": "track", "limit": 5},
        headers=headers
    )
    fallback_tracks = res2.json().get("tracks", {}).get("items", [])
    for ft in fallback_tracks:
        if artist.lower() in ft["artists"][0]["name"].lower():
            return ft["id"]

    print(f"⚠️ Could not find track for: {song_name} by {artist}")
    return None

# --- POOL 3: New releases ---
def get_new_releases_from_seed_artists(seed_songs, spotify_token, max_per_artist=2):
    """
    For each artist in the seed_songs list, get their latest album or single releases.
    Limit the total pool to around 10 songs.
    """
    headers = {"Authorization": f"Bearer {spotify_token}"}
    new_release_songs = []
    seen_tracks = set()

    for seed in seed_songs:
        artist_name = seed["artist"]

        # 1. Search for the artist to get their Spotify artist ID
        search_url = "https://api.spotify.com/v1/search"
        params = {"q": artist_name, "type": "artist", "limit": 1}
        r = requests.get(search_url, headers=headers, params=params)
        items = r.json().get("artists", {}).get("items", [])
        if not items:
            continue
        artist_id = items[0]["id"]

        # 2. Get the artist’s albums/singles
        albums_url = f"https://api.spotify.com/v1/artists/{artist_id}/albums"
        params = {"include_groups": "album,single", "limit": max_per_artist, "market": "US"}
        r = requests.get(albums_url, headers=headers, params=params)
        albums = r.json().get("items", [])

        for album in albums:
            album_id = album["id"]
            album_tracks_url = f"https://api.spotify.com/v1/albums/{album_id}/tracks"
            r = requests.get(album_tracks_url, headers=headers)
            tracks = r.json().get("items", [])
            for track in tracks:
                track_key = (track["name"], artist_name)
                if track_key not in seen_tracks:
                    new_release_songs.append({
                        "song_name": track["name"],
                        "artist": artist_name,
                        "spotify_id": track["id"]
                    })
                    seen_tracks.add(track_key)
                    if len(new_release_songs) >= 10:
                        return new_release_songs

    return new_release_songs

# --- MAIN ---
if __name__ == "__main__":
    print("\n🔍 STEP 1: Getting current context from Supabase...")
    context = get_current_context()
    if not context:
        raise ValueError("❌ No context found in user_locations. Aborting.")
    print("✅ Current context:\n", json.dumps(context, indent=2))

    print("\n🔍 STEP 2: Fetching top context-weighted songs...")
    top_songs = get_top_songs(context)
    if not top_songs:
        raise ValueError("❌ No songs found in songs table for this user. Aborting.")
    print(f"✅ Retrieved {len(top_songs)} songs with context weights:")
    for song in top_songs:
        print(f"  - {song['song_name']} by {song['artist']}")

    print("\n🧠 STEP 3: Building Groq prompt...")
    prompt = build_prompt(context, top_songs)
    print("✅ Prompt preview:\n", prompt[:500], "...\n")

    print("\n📡 STEP 4: Querying Groq...")
    groq_result = query_groq(prompt)
    seed_songs = []
    recommended_songs = []

    # STEP 4B: Process Groq response
    if groq_result:
        try:
            pool2_songs = groq_result.get("recommended_songs_lyrics_theme", [])
            pool2_songs = enrich_with_spotify_ids(pool2_songs)

            print("🎧 Pool 2 (Groq recommendations):")
            for song in pool2_songs[:5]:
                print(f"  - {song['song_name']} by {song['artist']} (ID: {song.get('track_id')})")

            seed_songs = groq_result.get("seed_songs", [])
            recommended_songs = groq_result.get("recommended_songs", [])

            print("🎵 Seed songs returned:")
            for s in seed_songs:
                print(f"  - {s['song_name']} by {s['artist']}")

            print("🎯 Dominant commonality:", groq_result.get("dominant_commonality", "N/A"))
            print("📝 Reason:", groq_result.get("reason", "N/A"))

        except Exception as e:
            print(f"❌ Failed to parse Groq response: {e}")
            groq_result = {}
            seed_songs = []
            recommended_songs = []
    else:
        print("⚠️ Groq response was empty.")

    print("\n📂 STEP 5: Reviewing exploration pools...")

    # Pool 1: Context-weighted seeds
    print(f"\n🌱 Pool 1 (seed songs): {len(top_songs)}")
    for s in top_songs:
        print(f"  - {s['song_name']} by {s['artist']}")

    # Pool 2: Groq-based
    if recommended_songs:
        print(f"\n🔍 Pool 2 (Groq recommendations): {len(recommended_songs)}")
        for s in recommended_songs[:10]:
            print(f"  - {s['song_name']} by {s['artist']}")
    else:
        print("\n⚠️ Pool 2 is missing or incomplete.")

    # Pool 3: New releases
    print("\n🆕 Pool 3: New releases from seed artists:")
    new_releases = get_new_releases_from_seed_artists(seed_songs or top_songs, SPOTIFY_TOKEN)
    if new_releases:
        for s in new_releases:
            print(f"  - {s['song_name']} by {s['artist']}")
    else:
        print("⚠️ No new releases found.")