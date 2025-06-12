import os
import requests
from dotenv import load_dotenv
from supabase import create_client, Client
from typing import List, Dict
import json

# --- SETUP ---
load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
SPOTIFY_TOKEN = os.getenv("SPOTIFY_TOKEN")

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

# --- STEP 1: Get current context ---
def get_current_context():
    res = supabase.table("user_locations").select("*").order("timestamp", desc=True).limit(1).execute()
    return res.data[0] if res.data else None

# --- STEP 2: Get top weighted songs for context ---
context = get_current_context()

print("🔎 Checking for songs with user_id:", context["user_id"])

# Check total songs
test = supabase.table("songs").select("*").execute().data
print(f"📊 Total songs in DB: {len(test)}")

# Check songs for current user
test_user_songs = supabase.table("songs").select("*").eq("user_id", context["user_id"]).execute().data
print(f"🎯 Songs found for '{context['user_id']}':", len(test_user_songs))
if test_user_songs:
    print("🧪 Example:", test_user_songs[0])
    
def get_top_songs(context, top_n=20):
    songs = supabase.table("songs").select("song_name, artist, m_weight, t_weight, w_weight, r_weight, f_weight, s_weight, u_weight, nice_weight, gloomy_weight, cold_weight, home_weight, gym_weight, commute_weight") \
        .eq("user_id", context["user_id"]).execute().data

def context_score(song):
    def safe_get(key):
        val = song.get(key)
        return val if isinstance(val, (int, float)) else 0

    day_prefix_map = {
        "Monday": "m_weight",
        "Tuesday": "t_weight",
        "Wednesday": "w_weight",
        "Thursday": "r_weight",
        "Friday": "f_weight",
        "Saturday": "s_weight",
        "Sunday": "u_weight"
    }

    day_weight_column = day_prefix_map.get(context["day_of_week"], "")

    return (
            song.get(f"{context['location_category']}_weight", 0) +
            song.get(f"{context['weather_category']}_weight", 0) +
            song.get(f"{context['day_of_week_category'][0].lower()}_weight", 0) +
            song.get(f"{context['time_of_day_category']}_weight", 0)
        )

    sorted_songs = sorted(songs, key=lambda s: context_score(s), reverse=True)
    return sorted_songs[:top_n]

# --- STEP 3: Build Groq prompt ---
def build_prompt(context, top_songs: List[Dict]):
    song_list = "\n".join([f"- '{s['title']}' by {s['artist']}" for s in top_songs])
    prompt = f"""
You are a music expert. Based on the following context:

Location: {context['location']}
Weather: {context['weather']}
Day of Week: {context['day_of_week']}
Time of Day: {context['time_of_day']}

And based on these 20 songs the user previously enjoyed:
{song_list}

Suggest 5 new songs that would match this context and be similar in theme or vibe.
Then, tell me what the 5 songs have most in common: lyrics, audio, mood, or genre.

Return this format:
{{
  "seed_songs": [
    {{ "title": "...", "artist": "..." }},
    ...
  ],
  "dominant_commonality": "...",
  "reason": "..."
}}
"""
    return prompt

# --- STEP 4: Send to Groq ---
def query_groq(prompt: str) -> Dict:
    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type": "application/json"
    }
    payload = {
        "model": "llama3-70b-8192",
        "messages": [{"role": "user", "content": prompt}]
    }
    res = requests.post("https://api.groq.com/v1/chat/completions", json=payload, headers=headers)
    return json.loads(res.json()["choices"][0]["message"]["content"])

# --- Fallback: search track with title + artist or just title ---
def search_spotify_track(title: str, artist: str) -> str:
    query = f"{title} {artist}"
    headers = {"Authorization": f"Bearer {SPOTIFY_TOKEN}"}

    res = requests.get("https://api.spotify.com/v1/search", params={"q": query, "type": "track", "limit": 3}, headers=headers)
    tracks = res.json().get("tracks", {}).get("items", [])
    for t in tracks:
        if artist.lower() in t["artists"][0]["name"].lower():
            return t["id"]

    res2 = requests.get("https://api.spotify.com/v1/search", params={"q": title, "type": "track", "limit": 5}, headers=headers)
    fallback_tracks = res2.json().get("tracks", {}).get("items", [])
    for ft in fallback_tracks:
        if artist.lower() in ft["artists"][0]["name"].lower():
            return ft["id"]

    print(f"⚠️ Could not find track for: {title} by {artist}")
    return None

# --- STEP 5: Expand playlist based on commonality ---
def expand_playlist(groq_response: Dict):
    commonality = groq_response["dominant_commonality"]
    seeds = groq_response["seed_songs"]

    if commonality == "lyrics":
        titles = "\n".join([f"- '{s['title']}' by {s['artist']}" for s in seeds])
        prompt = f"Give me 20 songs with similar lyrical themes or messages to these songs:\n{titles}"
        similar = query_groq(prompt)
        return seeds, similar

    else:
        playlist_tracks = []
        for song in seeds:
            track_id = search_spotify_track(song['title'], song['artist'])
            if track_id:
                playlist_tracks.append(track_id)
        return seeds, playlist_tracks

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
        print(f"  - {song['cong_name']} by {song['artist']}")

    print("\n🧠 STEP 3: Building Groq prompt...")
    prompt = build_prompt(context, top_songs)
    print("✅ Prompt preview:\n", prompt[:500], "...\n")

    print("\n📡 STEP 4: Querying Groq...")
    try:
        groq_result = query_groq(prompt)
        print("✅ Groq response parsed successfully.")
        print("🎵 Seed songs returned:")
        for s in groq_result['seed_songs']:
            print(f"  - {s['song_name']} by {s['artist']}")
        print("🎯 Dominant commonality:", groq_result['dominant_commonality'])
        print("📝 Reason:", groq_result['reason'])
    except Exception as e:
        raise ValueError(f"❌ Failed to parse Groq response: {e}")

    print("\n📂 STEP 5: Expanding playlist...")
    seeds, playlist_expansion = expand_playlist(groq_result)
    print("✅ Seeds confirmed:")
    for s in seeds:
        print(f"  - {s['title']} by {s['artist']}")

    if isinstance(playlist_expansion, list) and isinstance(playlist_expansion[0], dict):
        print("\n🎧 Lyrical expansion (Groq-generated songs):")
        for s in playlist_expansion:
            print(f"  - {s.get('title', 'Unknown')} by {s.get('artist', 'Unknown')}")
    elif isinstance(playlist_expansion, list):
        print("\n🎧 Audio expansion (Spotify track IDs):")
        for tid in playlist_expansion:
            print(f"  - {tid}")
    else:
        raise ValueError("❌ Playlist expansion returned an unknown format.")

    print("\n✅ End-to-end pipeline test complete.")