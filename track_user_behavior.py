import requests
import os
import json
import time
from datetime import datetime, timezone
from dotenv import load_dotenv
from supabase import create_client

# 🔹 Load environment variables
load_dotenv()

# 🔹 API Keys & Config
SPOTIFY_CURRENTLY_PLAYING_URL = "https://api.spotify.com/v1/me/player"
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
SPOTIFY_REFRESH_TOKEN = os.getenv("SPOTIFY_REFRESH_TOKEN")
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

# 🔹 Initialize Supabase client
supabase_client = create_client(SUPABASE_URL, SUPABASE_KEY)

# 🔹 Global Access Token
SPOTIFY_ACCESS_TOKEN = None

def refresh_spotify_access_token():
    """Refreshes the Spotify access token using the refresh token."""
    global SPOTIFY_ACCESS_TOKEN
    url = "https://accounts.spotify.com/api/token"
    data = {
        "grant_type": "refresh_token",
        "refresh_token": SPOTIFY_REFRESH_TOKEN,
        "client_id": SPOTIFY_CLIENT_ID,
        "client_secret": SPOTIFY_CLIENT_SECRET
    }
    
    response = requests.post(url, data=data)
    if response.status_code == 200:
        SPOTIFY_ACCESS_TOKEN = response.json().get("access_token")
        print("✅ Successfully refreshed Spotify token.")
    else:
        print(f"❌ Failed to refresh token: {response.text}")

# 🔹 Get Initial Access Token
refresh_spotify_access_token()

def get_currently_playing():
    """Fetch the currently playing track from Spotify API."""
    global SPOTIFY_ACCESS_TOKEN
    
    headers = {"Authorization": f"Bearer {SPOTIFY_ACCESS_TOKEN}"}
    response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    if response.status_code == 401:  # Token expired
        print("🔄 Token expired. Refreshing...")
        refresh_spotify_access_token()
        headers = {"Authorization": f"Bearer {SPOTIFY_ACCESS_TOKEN}"}
        response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    try:
        data = response.json()
        if response.status_code == 200 and data.get("is_playing"):
            return {
                "song_id": data["item"]["id"],
                "song_name": data["item"]["name"],
                "artist": data["item"]["artists"][0]["name"],
                "progress_ms": data["progress_ms"],
                "duration_ms": data["item"]["duration_ms"],
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "is_playing": data["is_playing"]
            }
    except Exception as e:
        print(f"❌ Error parsing JSON response: {e}")
    
    return None

def insert_song(user_id, song_id, song_name, artist, stored_timestamp):
    """Insert a new song into Supabase if it doesn't already exist."""
    print(f"🔍 Checking if {song_name} exists at {stored_timestamp}...")

    existing_entry = supabase_client.table("spotify_listening_history") \
        .select("timestamp") \
        .eq("user_id", user_id) \
        .eq("song_id", song_id) \
        .eq("timestamp", stored_timestamp) \
        .execute()

    if existing_entry.data:
        print(f"⏭️ Skipping {song_name}, already exists at {stored_timestamp}.")
        return  # ✅ Prevent duplicate insert

    print(f"🆕 Inserting {song_name} into listening history at {stored_timestamp}.")
    
    response = supabase_client.table("spotify_listening_history").insert({
        "user_id": user_id,
        "timestamp": stored_timestamp,
        "song_id": song_id,
        "song_name": song_name,
        "artist": artist,
        "skipped": None,  
        "replayed": None,
        "duration_listened": None,
        "played": None
    }).execute()
    
    if response.data:
        print(f"✅ Successfully inserted {song_name}.")
    else:
        print(f"❌ Failed to insert {song_name}: {response}")

def update_previous_song(user_id, song_id, song_name, stored_timestamp, progress_ms, duration_ms, total_listened, previous_progress_ms):
    """Finalize and update behavior of the previously played song before switching to a new one."""
    listened_percentage = (progress_ms / duration_ms) * 100 if duration_ms else 0
    skipped = listened_percentage < 50
    replayed = False  # Default state
    played = not skipped  # ✅ Played is True unless explicitly skipped

    # ✅ Fix: If the song restarted from near-zero after finishing, mark as replayed
    if previous_progress_ms > (0.9 * duration_ms) and progress_ms < 3000:
        replayed = True  
        played = True  # ✅ Ensure "Played" is always True if a song is replayed

    print(f"🔎 DEBUG: Updating user_id={user_id}, song_name={song_name}, stored_timestamp={stored_timestamp}")
    print(f"   🎵 Skipped: {skipped}, Played: {played}, Replayed: {replayed}, Total Listened: {total_listened}")

    response = supabase_client.table("spotify_listening_history").update({
        "skipped": skipped,
        "duration_listened": total_listened,
        "played": played,
        "replayed": replayed
    }).eq("user_id", user_id).eq("song_id", song_id).eq("timestamp", stored_timestamp).execute()

    if response.data:
        print(f"✅ Finalized listening behavior for {song_name} (Skipped: {skipped}, Played: {played}, Replayed: {replayed})")
    else:
        print(f"❌ Failed to finalize listening behavior: {response}")

    print(f"🔎 DEBUG: Updating user_id={user_id}, song_name={song_name}, stored_timestamp={stored_timestamp}")
    print(f"   🎵 Skipped: {skipped}, Played: {played}, Replayed: {replayed}, Total Listened: {total_listened}")

    response = supabase_client.table("spotify_listening_history").update({
        "skipped": skipped,
        "duration_listened": total_listened,
        "played": played,
        "replayed": replayed
    }).eq("user_id", user_id).eq("song_id", song_id).eq("timestamp", stored_timestamp).execute()

    if response.data:
        print(f"✅ Finalized listening behavior for {song_name} (Skipped: {skipped}, Played: {played}, Replayed: {replayed})")
    else:
        print(f"❌ Failed to finalize listening behavior: {response}")

print("🎵 Starting real-time Spotify tracking...")
previous_song_id = None
previous_song_name = None
previous_timestamp = None
previous_progress_ms = 0
previous_duration_ms = 0
total_listened = 0

while True:
    track_data = get_currently_playing()
    
    if track_data:
        user_id = "test_user"
        song_id = track_data["song_id"]
        song_name = track_data["song_name"]
        artist = track_data["artist"]
        stored_timestamp = track_data["timestamp"] if previous_song_id != song_id else previous_timestamp
        progress_ms = track_data["progress_ms"]
        duration_ms = track_data["duration_ms"]
        total_listened += 30_000

        if previous_song_id and previous_song_id != song_id:
            print("🔄 Updating previous song before switching...")
            update_previous_song(user_id, previous_song_id, previous_song_name, previous_timestamp, previous_progress_ms, previous_duration_ms, total_listened, previous_progress_ms)
        
        insert_song(user_id, song_id, song_name, artist, stored_timestamp)

        previous_song_id = song_id
        previous_song_name = song_name
        previous_timestamp = stored_timestamp
        previous_progress_ms = progress_ms
        previous_duration_ms = duration_ms

    else:
        print("🚫 No song currently playing.")
    
    time.sleep(30)
