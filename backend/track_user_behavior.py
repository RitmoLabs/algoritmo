import requests
import os
import json
import time
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from supabase import create_client

# Load environment variables
load_dotenv()

# API Keys & Config
SPOTIFY_CURRENTLY_PLAYING_URL = "https://api.spotify.com/v1/me/player"
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

# Initialize Supabase client
supabase_client = create_client(SUPABASE_URL, SUPABASE_KEY)

def refresh_spotify_access_token(spotify_refresh_token):
    """Refresh the Spotify access token using the refresh token."""
    url = "https://accounts.spotify.com/api/token"
    
    # Try PKCE flow first (for OAuth tokens from mobile app)
    data_pkce = {
        "grant_type": "refresh_token",
        "refresh_token": spotify_refresh_token,
        "client_id": SPOTIFY_CLIENT_ID,
        # No client_secret for PKCE tokens
    }
    
    response = requests.post(url, data=data_pkce)
    
    if response.status_code == 200:
        access_token = response.json().get("access_token")
        print("✅ Successfully refreshed Spotify token (PKCE flow).")
        return access_token
    else:
        print(f"❌ PKCE refresh failed, trying with client_secret...")
        
        # Fall back to client credentials flow (for dev tokens)
        data_creds = {
            "grant_type": "refresh_token",
            "refresh_token": spotify_refresh_token,
            "client_id": SPOTIFY_CLIENT_ID,
            "client_secret": SPOTIFY_CLIENT_SECRET
        }
        
        response = requests.post(url, data=data_creds)
        
        if response.status_code == 200:
            access_token = response.json().get("access_token")
            print("✅ Successfully refreshed Spotify token (client credentials).")
            return access_token
        else:
            print(f"❌ Both refresh methods failed: {response.text}")
            return None


def get_currently_playing(spotify_refresh_token):
    """Fetch the currently playing track from the Spotify API."""
    # Get a fresh token for THIS specific user
    access_token = refresh_spotify_access_token(spotify_refresh_token)
    
    if not access_token:
        return None
        
    headers = {"Authorization": f"Bearer {access_token}"}
    response = requests.get(SPOTIFY_CURRENTLY_PLAYING_URL, headers=headers)

    if response.status_code == 401:
        print("🔄 Token expired. Refreshing...")
        access_token = refresh_spotify_access_token(spotify_refresh_token)
        if not access_token:
            return None
        headers = {"Authorization": f"Bearer {access_token}"}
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
    existing_entry = supabase_client.table("spotify_listening_history") \
        .select("timestamp") \
        .eq("user_id", user_id) \
        .eq("song_id", song_id) \
        .eq("timestamp", stored_timestamp) \
        .execute()
    if existing_entry.data:
        return
    supabase_client.table("spotify_listening_history").insert({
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


def update_previous_song(user_id, song_id, song_name, stored_timestamp, progress_ms, duration_ms, total_listened, replay_detected=False):
    listened_percentage = (progress_ms / duration_ms) * 100 if duration_ms else 0
    skipped = listened_percentage < 50
    replayed = replay_detected or (total_listened > duration_ms)
    played = not (skipped and not replayed)
    supabase_client.table("spotify_listening_history").update({
        "skipped": skipped,
        "duration_listened": total_listened,
        "played": played,
        "replayed": replayed
    }).eq("user_id", user_id).eq("song_id", song_id).eq("timestamp", stored_timestamp).execute()


def track_user_behavior(user_id, spotify_refresh_token):
    """Main loop for polling and logging behavior while music is playing."""

    previous_song_id = None
    previous_song_name = None
    previous_timestamp = None
    previous_progress_ms = 0
    previous_duration_ms = 0
    total_listened = 0

    while True:
        # Inactivity timeout: mark inactive after 10m
        row = supabase_client.table("active_listeners") \
            .select("last_checked") \
            .eq("user_id", user_id) \
            .single() \
            .execute()
        lc = row.data.get("last_checked") if row.data else None
        if lc:
            if isinstance(lc, str):
                lc = datetime.fromisoformat(lc.replace("Z","+00:00"))
            if datetime.now(timezone.utc) - lc > timedelta(minutes=10):
                supabase_client.table("active_listeners").update({"is_listening": False}) \
                    .eq("user_id", user_id).execute()
                print("🛑 No activity for 10m: marking inactive")
                break

        status = (
            supabase_client
                .table("active_listeners")
                .select("is_listening")
                .eq("user_id", user_id)
                .single()
                .execute()
        )
        if not status.data or not status.data.get("is_listening"):
            break

        track_data = get_currently_playing(spotify_refresh_token)
        if track_data:
            supabase_client.table("active_listeners").update({"last_checked": datetime.utcnow().isoformat()}) \
                .eq("user_id", user_id).execute()

            sid = track_data["song_id"]
            name = track_data["song_name"]
            prog = track_data["progress_ms"]
            dur = track_data["duration_ms"]
            ts = track_data["timestamp"]

            if previous_song_id == sid and prog < previous_progress_ms:
                update_previous_song(user_id, sid, name, previous_timestamp, previous_progress_ms, previous_duration_ms, total_listened, replay_detected=True)
                total_listened = 0
                previous_timestamp = ts
            elif previous_song_id and previous_song_id != sid:
                update_previous_song(user_id, previous_song_id, previous_song_name, previous_timestamp, previous_progress_ms, previous_duration_ms, total_listened)
                total_listened = 0
                previous_timestamp = ts
            elif not previous_song_id:
                previous_timestamp = ts

            total_listened += 30000
            insert_song(user_id, sid, name, track_data["artist"], previous_timestamp)

            previous_song_id = sid
            previous_song_name = name
            previous_progress_ms = prog
            previous_duration_ms = dur
        time.sleep(30)
