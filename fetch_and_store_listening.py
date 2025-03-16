import requests
import os
from datetime import datetime, timezone
from dotenv import load_dotenv
from supabase import create_client

# Load environment variables
load_dotenv()

REQUIRED_ENV_VARS = [
    "SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET", "SPOTIFY_REFRESH_TOKEN",
    "SUPABASE_URL", "SUPABASE_KEY"
]

for var in REQUIRED_ENV_VARS:
    if not os.getenv(var):
        print(f"❌ ERROR: Missing {var} in .env file. Check your configuration.")
        exit(1)

# API URLs
SPOTIFY_API_URL = "https://api.spotify.com/v1/me/player/recently-played?limit=50"
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

# Initialize Supabase client
supabase_client = create_client(SUPABASE_URL, SUPABASE_KEY)

# Refresh Spotify Access Token
def refresh_spotify_access_token():
    url = "https://accounts.spotify.com/api/token"
    data = {
        "grant_type": "refresh_token",
        "refresh_token": os.getenv("SPOTIFY_REFRESH_TOKEN"),
        "client_id": os.getenv("SPOTIFY_CLIENT_ID"),
        "client_secret": os.getenv("SPOTIFY_CLIENT_SECRET")
    }
    response = requests.post(url, data=data)
    return response.json().get("access_token") if response.status_code == 200 else None

# Fetch Spotify History
def get_spotify_history():
    access_token = refresh_spotify_access_token()
    headers = {"Authorization": f"Bearer {access_token}"}
    response = requests.get(SPOTIFY_API_URL, headers=headers)
    
    if response.status_code == 200:
        items = response.json().get("items", [])
        return [{
            "song_id": item["track"]["id"],
            "song_name": item["track"]["name"],
            "artist": item["track"]["artists"][0]["name"],
            "timestamp": datetime.strptime(item["played_at"], "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc).isoformat()
        } for item in items]
    else:
        print(f"❌ ERROR: Could not fetch Spotify history. Response: {response.text}")
        return []

# Save Listening History to Supabase
def save_listening_history(user_id, song_data):
    supabase_client.table("spotify_listening_history").insert({
        "user_id": user_id,
        "timestamp": song_data["timestamp"],
        "song_id": song_data["song_id"],
        "song_name": song_data["song_name"],
        "artist": song_data["artist"]
    }).execute()

# Main execution
def main():
    user_id = "test_user"
    spotify_data = get_spotify_history()
    for song in spotify_data:
        save_listening_history(user_id, song)
    print("✅ Spotify listening history updated!")

if __name__ == "__main__":
    main()
