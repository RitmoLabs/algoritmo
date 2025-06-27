import openai
from datetime import datetime
import uuid
import requests
import pytz
from supabase import create_client
import os
from dotenv import load_dotenv

load_dotenv()

SPOTIFY_TOKEN = os.getenv("SPOTIFY_TOKEN")
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

def populate_fallback_songs_if_empty():
    def get_time_of_day_category(dt):
    hour = dt.hour
    if 5 <= hour < 12:
        return 'morning'
    elif 12 <= hour < 17:
        return 'afternoon'
    elif 17 <= hour < 21:
        return 'evening'
    else:
        return 'night'

def get_day_of_week_category(dt):
    return dt.strftime('%A').lower()  # e.g., 'monday'

def populate_fallback_songs_if_empty(user_id):
    # Check if fallback songs already exist
    existing = supabase.table('fallback_songs').select('id').eq('user_id', user_id).execute()
    if existing.data:
        return  # Already populated

    headers = {"Authorization": f"Bearer {SPOTIFY_TOKEN}"}
    r = requests.get("https://api.spotify.com/v1/me/player/recently-played?limit=50", headers=headers)
    recent_tracks = r.json().get('items', [])

    rows = []
    for item in recent_tracks:
        played_at = datetime.fromisoformat(item['played_at'].replace('Z', '+00:00')).astimezone(pytz.UTC)
        track = item['track']
        song_data = {
            "user_id": user_id,
            "timestamp": played_at.isoformat(),
            "song_id": track['id'],
            "song_name": track['name'],
            "artist": track['artists'][0]['name'],
            "weather_category": 'unknown',  # Placeholder
            "time_of_day_category": get_time_of_day_category(played_at),
            "day_of_week_category": get_day_of_week_category(played_at),
        }
        rows.append(song_data)

    if rows:
        supabase.table('fallback_songs').insert(rows).execute()

def get_current_context_snapshot(supabase_client, user_id):
    result = (
        supabase_client
        .from_("user_locations")
        .select("*")
        .eq("user_id", user_id)
        .order("timestamp", desc=True)
        .limit(1)
        .execute()
    )

    if result.data and len(result.data) > 0:
        row = result.data[0]
        return {
            "location_category": row.get("location_category"),
            "weather_category": row.get("weather_category"),
            "time_of_day_category": row.get("time_of_day_category"),
            "day_of_week_category": row.get("day_of_week_category")
        }
    return None


def fetch_playlist_for_context(supabase_client, user_id, context):
    query = (
        supabase_client
        .from_("personalized_playlists")
        .select("*")
        .eq("user_id", user_id)
        .eq("location_category", context["location_category"])
        .eq("weather_category", context["weather_category"])
        .eq("time_of_day_category", context["time_of_day_category"])
        .eq("day_of_week_category", context["day_of_week_category"])
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )

    return query.data[0] if query.data else None


def create_playlist_from_fallback(supabase_client, user_id, context):
    fallback_query = (
        supabase_client
        .from_("fallback_songs")
        .select("*")
        .eq("user_id", user_id)
        .eq("weather_category", context["weather_category"])
        .eq("time_of_day_category", context["time_of_day_category"])
        .eq("day_of_week_category", context["day_of_week_category"])
        .limit(30)
        .execute()
    )

    songs = fallback_query.data
    if not songs:
        return None

    # Generate playlist name via OpenAI
    context_string = f"{context['day_of_week_category']} {context['weather_category']} {context['location_category']}"
    prompt = f"Create a short, catchy playlist name for: {context_string}.  Just give me the playlist name."
    completion = openai.ChatCompletion.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        temperature=0.7
    )
    playlist_name = completion.choices[0].message["content"].strip()

    playlist_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()

    # Insert into personalized_playlists
    supabase_client.from_("personalized_playlists").insert({
        "playlist_id": playlist_id,
        "playlist_name": playlist_name,
        "user_id": user_id,
        "created_at": now,
        "last_updated": now,
        "context_snapshot": context_string,
        "location_category": context["location_category"],
        "weather_category": context["weather_category"],
        "time_of_day_category": context["time_of_day_category"],
        "day_of_week_category": context["day_of_week_category"]
    }).execute()

    # Insert songs into playlist_songs
    playlist_song_entries = [{
        "playlist_id": playlist_id,
        "user_id": user_id,
        "song_id": song["song_id"],
        "rank": idx + 1,
        "context_snapshot": context_string,
        "source": "fallback"
    } for idx, song in enumerate(songs)]

    supabase_client.from_("playlist_songs").insert(playlist_song_entries).execute()

    return {
        "playlist_id": playlist_id,
        "playlist_name": playlist_name
    }