import os
import uuid
import pytz
import openai
import requests
from datetime import datetime, timedelta

def enrich_weather_in_fallback(supabase_client, user_id):
    # Step 1: Get most recent location for the user
    location_result = (
        supabase_client
        .from_('user_locations')
        .select('latitude, longitude, timestamp')
        .eq('user_id', user_id)
        .order('timestamp', desc=True)
        .limit(1)
        .execute()
    )

    if not location_result.data:
        print("No recent location found. Skipping weather enrichment.")
        return

    location = location_result.data[0]
    lat = location['latitude']
    lon = location['longitude']
    location_timestamp = datetime.fromisoformat(location['timestamp'])

    # Step 2: Get fallback_songs with unknown weather
    songs_result = (
        supabase_client
        .from_('fallback_songs')
        .select('id, timestamp')
        .eq('user_id', user_id)
        .eq('weather_category', 'unknown')
        .execute()
    )

    updates = []
    for song in songs_result.data:
        song_time = datetime.fromisoformat(song['timestamp'])
        time_diff = abs((song_time - location_timestamp).days)

        if time_diff <= 3:
            # Step 3a: Call WeatherAPI for historical weather
            date_str = song_time.strftime('%Y-%m-%d')
            weatherapi_key = os.getenv('WEATHER_API_KEY')
            url = f"http://api.weatherapi.com/v1/history.json?key={weatherapi_key}&q={lat},{lon}&dt={date_str}"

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
                print(f"Weather API error for song {song['id']}")
                category = 'nice'
        else:
            # Step 3b: Default to nice
            category = 'nice'

        updates.append({
            "id": song['id'],
            "weather_category": category
        })

    # Step 4: Perform batch update
    if updates:
        supabase_client.from_('fallback_songs').update(updates).execute()
        print(f"Updated weather_category for {len(updates)} songs.")
    else:
        print("No updates needed for fallback_songs weather_category.")

def get_time_of_day_category(dt):
    hour = dt.hour
    if 4 <= hour < 11:
        return 'morning'
    elif 11 <= hour < 18:
        return 'afternoon'
    else:
        return 'night'

def get_day_of_week_category(dt):
    return dt.strftime('%A')

def populate_fallback_songs_if_empty(supabase_client, user_id):
    existing = supabase_client.table('fallback_songs').select('id').eq('user_id', user_id).execute()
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
            "day_of_week_category": get_day_of_week_category(played_at),
        }
        rows.append(song_data)

    if rows:
        supabase_client.table('fallback_songs').insert(rows).execute()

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

    context_string = f"{context['day_of_week_category']} {context['weather_category']} {context['location_category']}"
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
    # Get the latest user_locations row for this user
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