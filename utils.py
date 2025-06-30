import os
import uuid
import pytz
import openai
import requests
from datetime import datetime, timedelta
import base64

def enrich_weather_in_fallback(supabase_client, user_id):
    location_result = (
        supabase_client
        .from_('user_locations')
        .select('city, timestamp')
        .eq('user_id', user_id)
        .order('timestamp', desc=True)
        .limit(1)
        .execute()
    )

    if not location_result.data:
        return

    location = location_result.data[0]
    city = location['city']
    location_timestamp = datetime.fromisoformat(location['timestamp'])

    songs_result = (
        supabase_client
        .from_('fallback_songs')
        .select('song_id, timestamp')
        .eq('user_id', user_id)
        .eq('weather_category', 'unknown')
        .execute()
    )

    updates = []
    for song in songs_result.data:
        song_time = datetime.fromisoformat(song['timestamp'])
        time_diff = abs((song_time - location_timestamp).days)

        if time_diff <= 3:
            date_str = song_time.strftime('%Y-%m-%d')
            weatherapi_key = os.getenv('WEATHER_API_KEY')
            url = f"http://api.weatherapi.com/v1/history.json?key={weatherapi_key}&q={city}&dt={date_str}"

            r = requests.get(url)
            if r.status_code == 200:
                condition = r.json()['forecast']['forecastday'][0]['day']['condition']['text'].lower()
                temp_c = r.json()['forecast']['forecastday'][0]['day']['avgtemp_c']
                if 'rain' in condition or 'fog' in condition or 'overcast' in condition or 'mist' in condition:
                    category = 'gloomy'
                elif temp_c < 10:
                    category = 'cold'
                else:
                    category = 'nice'
            else:
                category = 'nice'
        else:
            category = 'nice'

        updates.append({
            "song_id": song['song_id'],
            "user_id": user_id,
            "timestamp": song['timestamp'],
            "weather_category": category
        })

    if updates:
        for update in updates:
            supabase_client.from_('fallback_songs').update({"weather_category": update["weather_category"]}).match({
                "user_id": update["user_id"],
                "song_id": update["song_id"],
                "timestamp": update["timestamp"]
            }).execute()

def get_time_of_day_category(dt):
    hour = dt.hour
    if 4 <= hour < 11:
        return 'morning'
    elif 11 <= hour < 18:
        return 'afternoon'
    else:
        return 'night'

def get_day_of_week_category_category(dt):
    return dt.strftime('%A')

def populate_fallback_songs_if_empty(supabase_client, user_id):
    existing = supabase_client.from_('fallback_songs').select('song_id').eq('user_id', user_id).execute()
    if existing.data:
        return

    headers = {"Authorization": f"Bearer {os.getenv('SPOTIFY_TOKEN')}"}
    r = requests.get("https://api.spotify.com/v1/me/player/recently-played?limit=50", headers=headers)
    recent_tracks = r.json().get('items', [])

    rows = []
    for item in recent_tracks:
        played_at = datetime.fromisoformat(item['played_at'].replace('Z', '+00:00')).astimezone(pytz.timezone("US/Eastern"))
        track = item['track']
        song_data = {
            "user_id": user_id,
            "timestamp": played_at.isoformat(),
            "song_id": track['id'],
            "song_name": track['name'],
            "artist": track['artists'][0]['name'],
            "weather_category": 'unknown',
            "time_of_day_category": get_time_of_day_category(played_at),
            "day_of_week_category": get_day_of_week_category_category(played_at),
        }
        rows.append(song_data)

    if rows:
        supabase_client.from_('fallback_songs').insert(rows).execute()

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

    context_string = f"{context['day_of_week']} {context['weather_category']} {context['location_category']}"
    prompt = f"Create a short, catchy playlist name for: {context_string}. Just give me the playlist name."

    completion = openai.ChatCompletion.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        temperature=0.7
    )
    playlist_name = completion.choices[0].message["content"].strip()

    playlist_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()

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

def get_current_context_snapshot(supabase_client, user_id):
    response = (
        supabase_client
        .from_("user_locations")
        .select("*")
        .eq("user_id", user_id)
        .order("timestamp", desc=True)
        .limit(1)
        .execute()
    )

    if not response.data:
        return None

    latest = response.data[0]

    return {
        "location_category": latest.get("location_category", "unknown"),
        "weather_category": latest.get("weather_category", "unknown"),
        "time_of_day_category": latest.get("time_of_day_category", "unknown"),
        "day_of_week_category": latest.get("day_of_week_category", "unknown")
    }

def fetch_recent_spotify_songs(supabase_client, user_id):
    refresh_token = os.getenv("SPOTIFY_REFRESH_TOKEN")
    client_id = os.getenv("SPOTIFY_CLIENT_ID")
    client_secret = os.getenv("SPOTIFY_CLIENT_SECRET")

    # 1. Refresh access token
    token_url = "https://accounts.spotify.com/api/token"
    auth_header = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/x-www-form-urlencoded"
    }
    data = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token
    }

    token_response = requests.post(token_url, headers=headers, data=data)
    if token_response.status_code != 200:
        print(f"❌ Token refresh failed: {token_response.status_code} - {token_response.text}")
        return []

    access_token = token_response.json().get("access_token")

    # 2. Fetch recently played tracks
    url = "https://api.spotify.com/v1/me/player/recently-played?limit=50"
    headers = {"Authorization": f"Bearer {access_token}"}
    response = requests.get(url, headers=headers)
    if response.status_code != 200:
        print(f"❌ Spotify API error: {response.status_code} - {response.text}")
        return []

    tracks = response.json()["items"]
    inserted_rows = []

    for item in tracks:
        track = item["track"]
        played_at = item["played_at"]
        dt = datetime.fromisoformat(played_at.replace("Z", "+00:00"))
        hour = dt.hour
        day_name = dt.strftime("%A")

        time_category = (
            "morning" if 4 <= hour < 11 else
            "afternoon" if 11 <= hour < 18 else
            "night"
        )

        song_data = {
            "user_id": user_id,
            "song_id": track["id"],
            "song_name": track["name"],
            "artist": ", ".join([a["name"] for a in track["artists"]]),
            "time_of_day_category": time_category,
            "day_of_week_category": dt.strftime("%A"), 
            "timestamp": dt.isoformat(), 
            "weather_category": None
        }

        res = supabase_client.from_("fallback_songs").insert(song_data).execute()
        if res.data:
            inserted_rows.append(res.data[0])

    return inserted_rows