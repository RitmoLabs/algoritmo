import requests
import os
import json
from datetime import datetime, timezone
from dotenv import load_dotenv
from supabase import create_client
import time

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
    """Fetch the currently playing track from Spotify API. Auto-refresh token if expired."""
    global SPOTIFY_ACCESS_TOKEN
    
    headers = {"Authorization": f"Bearer {SPOTIFY_ACCESS_TOKEN}"}
    response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    # 🔹 If token expired, refresh and retry ONCE
    if response.status_code == 401:
        print("🔄 Token expired. Refreshing...")
        refresh_spotify_access_token()
        headers = {"Authorization": f"Bearer {SPOTIFY_ACCESS_TOKEN}"}
        response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    print(f"🔎 DEBUG: Spotify API Response - Status {response.status_code}")
    
    try:
        data = response.json()
        print(json.dumps(data, indent=4))  # Print full JSON response for debugging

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
        else:
            print("🚫 No song detected.")
    except Exception as e:
        print(f"❌ Error parsing JSON response: {e}")
    
    return None

def save_listening_behavior(behavior_data):
    """Save user listening behavior in 'spotify_listening_history'."""
    
    response = supabase_client.table("spotify_listening_history").insert(behavior_data).execute()
    
    if response.data:
        print(f"✅ Listening behavior saved: {behavior_data}")
        return True
    else:
        print(f"❌ Failed to save listening behavior: {response}")
        return False

print("🎵 Starting real-time Spotify tracking...")
previous_song_id = None
previous_progress_ms = 0

while True:
    track_data = get_currently_playing()
    
    if track_data:
        song_id = track_data["song_id"]
        progress_ms = track_data["progress_ms"]
        duration_ms = track_data["duration_ms"]

        # 🔹 If a new song starts, log previous song behavior
        if previous_song_id is not None and previous_song_id != song_id:
            if duration_ms and previous_progress_ms > 0:
                listened_percentage = (previous_progress_ms / duration_ms) * 100
                skipped = listened_percentage < 50  # Skipped if listened to less than 50%
            else:
                skipped = False  # If no valid progress, assume not skipped

            print(f"🔄 Song changed - Logging previous song behavior (Skipped: {skipped})")
            save_listening_behavior({
                "song_id": previous_song_id,
                "skipped": skipped,
                "replayed": False,
                "duration_listened": previous_progress_ms
            })

        # 🔹 Detect if the same song was restarted (Replay detection)
        elif song_id == previous_song_id and progress_ms < previous_progress_ms:
            print("🔄 Song restarted - Replay detected!")

            save_listening_behavior({
                "song_id": song_id,
                "skipped": False,
                "replayed": True,
                "duration_listened": progress_ms
            })

        # 🔹 Update song tracking for next iteration
        previous_song_id = song_id
        previous_progress_ms = progress_ms

    else:
        print("🚫 No song currently playing.")
    
    time.sleep(30)  # Wait 30 seconds before checking again