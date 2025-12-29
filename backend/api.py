# api.py
from flask import Flask, request, jsonify
from datetime import datetime, timezone
import os
import requests
import math
from dotenv import load_dotenv
from supabase import create_client
from main import generate_playlist_for_user_context
import base64
import pytz

load_dotenv()

app = Flask(__name__)
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_ROLE_KEY"))

# API Keys for backend location processing
GOOGLE_PLACES_API_KEY = os.getenv("GOOGLE_PLACES_API_KEY")
WEATHER_API_KEY = os.getenv("WEATHER_API_KEY")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")

def haversine(lat1, lon1, lat2, lon2):
    """Calculate distance in km between two lat/lon points"""
    R = 6371  # Earth's radius in km
    phi1 = lat1 * math.pi / 180
    phi2 = lat2 * math.pi / 180
    dphi = (lat2 - lat1) * math.pi / 180
    dlmb = (lon2 - lon1) * math.pi / 180
    
    a = math.sin(dphi/2) * math.sin(dphi/2) + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb/2) * math.sin(dlmb/2)
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

def get_location_category_backend(lat, lng):
    """Categorize location using Google Places API (backend) - prioritizes music-relevant venues"""
    try:
        # DEBUG LINES
        api_key = os.getenv("GOOGLE_PLACES_API_KEY")
        print(f"🔑 GOOGLE_PLACES_API_KEY: {'Present' if api_key else 'MISSING'}")
        if api_key:
            print(f"🔑 Key preview: {api_key[:15]}...")
        
        url = f"https://maps.googleapis.com/maps/api/place/nearbysearch/json?location={lat},{lng}&radius=50&key={api_key}"
        print(f"🌐 Request URL: {url}")
        
        response = requests.get(url)
        data = response.json()
        
        print(f"🏢 Places API response status: {response.status_code}")
        print(f"🏢 Full response: {data}")  # LOG FULL RESPONSE
        
        if response.status_code != 200:
            print(f"❌ Places API error: {data}")
            return "Other"

        # First pass: Look for music-relevant venue types within 50m
        for result in data.get('results', []):
            types = result.get('types', [])
            plat = result['geometry']['location']['lat']
            plon = result['geometry']['location']['lng']
            distance = haversine(lat, lng, plat, plon)
            
            print(f"   • {result.get('name')} | {types} | {distance:.3f}km")
            
            if distance <= 0.05:
                # Priority order: Check for music-relevant categories first
                if any(t in types for t in ["gym", "health_club"]):
                    print(f"🏢 Found priority venue: Gym")
                    return "Gym"
                elif any(t in types for t in ["school", "university"]):
                    print(f"🏢 Found priority venue: School")
                    return "School"
                elif any(t in types for t in ["library", "public_library"]):
                    print(f"🏢 Found priority venue: Library")
                    return "Library"
                elif any(t in types for t in ["office", "workplace"]):
                    print(f"🏢 Found priority venue: Work")
                    return "Work"
                elif any(t in types for t in ["cafe", "coffee", "coffee_shop"]):
                    print(f"🏢 Found priority venue: Cafe")
                    return "Cafe"
                elif any(t in types for t in ["subway_station", "bus_station", "train_station"]):
                    print(f"🏢 Found priority venue: Commute")
                    return "Commute"
                elif any(t in types for t in ["street_address", "premise", "residential"]):
                    print(f"🏢 Found priority venue: Home")
                    return "Home"

        # Second pass: If no priority venues found, use closest-distance logic for everything else
        closest = float('inf')
        best_types = []
        
        for result in data.get('results', []):
            types = result.get('types', [])
            plat = result['geometry']['location']['lat']
            plon = result['geometry']['location']['lng']
            distance = haversine(lat, lng, plat, plon)
            
            if distance <= 0.05 and distance < closest:
                closest = distance
                best_types = types

        # Map remaining types to categories
        category = "Other"
        
        if any(t in best_types for t in ["gym", "health_club"]):
            category = "Gym"
        elif any(t in best_types for t in ["school", "university"]):
            category = "School"
        elif any(t in best_types for t in ["library", "public_library"]):
            category = "Library"
        elif any(t in best_types for t in ["office", "workplace"]):
            category = "Work"
        elif any(t in best_types for t in ["cafe", "coffee", "coffee_shop"]):
            category = "Cafe"
        elif any(t in best_types for t in ["subway_station", "bus_station", "train_station"]):
            category = "Commute"
        elif any(t in best_types for t in ["street_address", "premise", "residential"]):
            category = "Home"

        print(f"🏢 Categorized as: {category}")
        return category
        
    except Exception as e:
        print(f"❌ Places API error: {e}")
        return "Other"

def get_weather_backend(lat, lng):
    """Get weather using WeatherAPI (backend)"""
    try:
        url = f"http://api.weatherapi.com/v1/current.json?key={WEATHER_API_KEY}&q={lat},{lng}"
        response = requests.get(url)
        data = response.json()
        
        print(f"🌤️ Weather API response status: {response.status_code}")
        
        if response.status_code != 200:
            print(f"❌ Weather API error: {data}")
            return {"city": "Unknown", "weather": "Unknown", "temperature": None}
        
        return {
            "city": data.get("location", {}).get("name", "Unknown"),
            "weather": data["current"]["condition"]["text"],
            "temperature": data["current"]["temp_c"]
        }
        
    except Exception as e:
        print(f"❌ Weather API error: {e}")
        return {"city": "Unknown", "weather": "Unknown", "temperature": None}

@app.route('/api/debug-env', methods=['GET'])
def debug_env():
    """Debug endpoint to check environment variables"""
    return jsonify({
        "GOOGLE_PLACES_API_KEY": "Present" if os.getenv("GOOGLE_PLACES_API_KEY") else "MISSING",
        "WEATHER_API_KEY": "Present" if os.getenv("WEATHER_API_KEY") else "MISSING",
        "SUPABASE_URL": "Present" if os.getenv("SUPABASE_URL") else "MISSING",
        "SUPABASE_KEY": "Present" if os.getenv("SUPABASE_KEY") else "MISSING",
        "SPOTIFY_CLIENT_ID": "Present" if os.getenv("SPOTIFY_CLIENT_ID") else "MISSING",
        "SPOTIFY_CLIENT_SECRET": "Present" if os.getenv("SPOTIFY_CLIENT_SECRET") else "MISSING",
        "google_key_preview": os.getenv("GOOGLE_PLACES_API_KEY", "MISSING")[:10] + "..." if os.getenv("GOOGLE_PLACES_API_KEY") else "MISSING"
    })

@app.route('/api/location-update', methods=['POST'])
def handle_location_update():
    """Called by mobile app when a significant move is detected OR by HomeScreen for playlist refresh"""
    try:
        data = request.json
        print(f"📥 Received raw request data: {data}")
        user_id = data.get('user_id')
        location_data = data.get('location_data')
        print(f"📥 user_id: {user_id}, location_data: {location_data}")

        if not user_id:
            return jsonify({"error": "user_id is required"}), 400
        
        # NEW: If location_data is missing, fetch the most recent location from database
        if not location_data:
            print(f"📍 No location_data provided, fetching latest from database for user {user_id}")
            
            latest_location = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).execute()
            
            if not latest_location.data:
                return jsonify({"error": "No location data found for user"}), 404
            
            # Use the most recent location from database
            location_record = latest_location.data[0]
            location_data = {
                'latitude': location_record['latitude'],
                'longitude': location_record['longitude'],
                'location_category': location_record.get('location_category', 'Other'),
                'time_of_day_category': location_record.get('time_of_day_category', 'afternoon'),
                'day_of_week_category': location_record.get('day_of_week_category', 4),
                'time_of_day': location_record.get('time_of_day', 12),
                'day_of_week': location_record.get('day_of_week', 'Thursday'),
                'timestamp': location_record['timestamp']
            }
            print(f"✅ Using cached location data from database")

        print(f"📱 Received location update for user: {user_id}")

        # Use the location data sent directly from mobile app or fetched from database
        lat = location_data['latitude']
        lng = location_data['longitude']
        
        print(f"📍 Processing location: {lat}, {lng}")

        # 2. Get mobile app's category first
        mobile_category = location_data.get('location_category', 'Other')
        
        # Only use Places API if mobile detected stationary location
        if mobile_category == "Other":
            location_category = get_location_category_backend(lat, lng)
            print(f"Backend refined stationary location to: {location_category}")
        else:
            location_category = mobile_category
            print(f"Using mobile app's movement category: {location_category}")
            
        weather_data = get_weather_backend(lat, lng)
        
        print(f"🏢 Final category: {location_category}")
        print(f"🌤️ Weather: {weather_data}")

        # 3. Backend computes ALL time context - ignore mobile time data
        # Get user's timezone from database
        user_result = supabase.table("users").select("timezone").eq("id", user_id).single().execute()
        user_timezone = user_result.data.get("timezone", "UTC") if user_result.data else "UTC"
        
        # Convert current UTC time to user's local time
        now_utc = datetime.now(timezone.utc)
        user_tz = pytz.timezone(user_timezone)
        now_local = now_utc.astimezone(user_tz)
        
        # Backend determines time categorization (NEVER use mobile data)
        time_of_day = now_local.hour
        if 5 <= time_of_day < 12:
            time_of_day_category = "morning"
        elif 12 <= time_of_day < 17:
            time_of_day_category = "afternoon" 
        elif 17 <= time_of_day < 22:
            time_of_day_category = "evening"
        else:
            time_of_day_category = "night"
        
        # Backend determines day categorization  
        day_of_week_category = now_local.weekday()

        # 4. Build the complete context object with weather inheritance for commutes
        if location_category == "Commute":
            # Get the most recent non-commute weather category
            prev_locations = supabase.table("user_locations").select("weather_category, location_category").eq("user_id", user_id).order("timestamp", desc=True).limit(5).execute()
            
            inherited_weather = "nice"  # default fallback
            if prev_locations.data:
                for prev_loc in prev_locations.data:
                    if prev_loc.get("location_category") != "Commute" and prev_loc.get("weather_category"):
                        inherited_weather = prev_loc["weather_category"]
                        break
            
            context = {
                "location_category": location_category,
                "weather_category": inherited_weather,
                "time_of_day_category": time_of_day_category,
                "day_of_week_category": day_of_week_category
            }
            print(f"🚗 Commute detected - inheriting weather: {inherited_weather}")
        else:
            # Normal weather detection for stationary locations
            context = {
                "location_category": location_category,
                "weather_category": "gloomy" if any(w in weather_data.get('weather', '').lower() for w in ['rain', 'drizzle', 'storm', 'fog', 'mist', 'overcast']) else "nice",
                "time_of_day_category": time_of_day_category,
                "day_of_week_category": day_of_week_category
            }

        # 5. UPDATE the database row with the complete, categorized data
        supabase.table("user_locations").update({
            'location_category': context['location_category'],
            'city': weather_data['city'],
            'weather': weather_data['weather'],
            'temperature': weather_data['temperature'],
            'weather_category': context['weather_category'],
            'time_of_day_category': context['time_of_day_category'],
            'day_of_week_category': context['day_of_week_category'],
            'time_of_day': now_local.hour,
            'day_of_week': now_local.strftime('%A')
        }).eq('user_id', user_id).eq('timestamp', location_data['timestamp']).execute()

        print("✅ Enriched location record with all categories")
        
        # 6. Now, generate the playlist with the complete context
        print(f"🔄 Generating playlist for context: {context}")
        playlist_result = generate_playlist_for_user_context(user_id, context)
        
        return jsonify({
            "status": "success",
            "message": "Playlist generation triggered",
            "playlist_generated": True if playlist_result else False,
            "playlist": playlist_result
        })

    except Exception as e:
        print(f"❌ Error in handle_location_update: {e}")
        return jsonify({"error": "An internal error occurred"}), 500

@app.route('/api/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    return jsonify({
        "status": "healthy",
        "service": "RITMO Location API",
        "timestamp": datetime.now(timezone.utc).isoformat()
    })

@app.route('/api/user/<user_id>/playlists', methods=['GET'])
def get_user_playlists(user_id):
    """Get all playlists for a user (for playlist screen)"""
    try:
        result = supabase.table("personalized_playlists").select("*").eq("user_id", user_id).order("created_at", desc=True).execute()
        
        return jsonify({
            "status": "success",
            "playlists": result.data
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/user/<user_id>/current-playlist', methods=['GET']) 
def get_current_playlist(user_id):
    """Get playlist for user's current context (for home screen)"""
    try:
        # Get latest context
        latest = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).execute()
        
        if not latest.data:
            return jsonify({"message": "No location data"}), 404
            
        context = latest.data[0]
        
        # Find matching playlist
        playlist = supabase.table("personalized_playlists").select("*").eq("user_id", user_id).eq("location_category", context["location_category"]).eq("weather_category", context["weather_category"]).eq("time_of_day_category", context["time_of_day_category"]).eq("day_of_week_category", context["day_of_week_category"]).order("created_at", desc=True).limit(1).execute()
        
        if playlist.data:
            return jsonify({
                "status": "success",
                "playlist": playlist.data[0],
                "context": context
            })
        else:
            return jsonify({
                "status": "success", 
                "message": "No playlist for current context",
                "context": context
            })
            
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/spotify-access-token', methods=['POST'])
def get_spotify_access_token():
    """
    Exchanges a refresh token for a new Spotify access token
    """
    try:
        data = request.json
        user_id = data.get('user_id')
        refresh_token = data.get('refresh_token')
        
        if not user_id or not refresh_token:
            return jsonify({'error': 'user_id and refresh_token are required'}), 400
        
        # Skip if this is a placeholder token
        if refresh_token.startswith('MANUAL_') or refresh_token == 'PENDING_REFRESH_TOKEN':
            return jsonify({'error': 'Invalid refresh token - user needs to reconnect Spotify'}), 400
        
        # Prepare Spotify token request
        client_id = os.getenv('SPOTIFY_CLIENT_ID')
        client_secret = os.getenv('SPOTIFY_CLIENT_SECRET')
        
        if not client_id or not client_secret:
            return jsonify({'error': 'Spotify credentials not configured'}), 500
        
        # Create auth header
        auth_str = f"{client_id}:{client_secret}"
        auth_bytes = auth_str.encode("ascii")
        auth_b64 = base64.b64encode(auth_bytes).decode("ascii")
        
        # Request new access token
        token_url = "https://accounts.spotify.com/api/token"
        headers = {
            "Authorization": f"Basic {auth_b64}",
            "Content-Type": "application/x-www-form-urlencoded"
        }
        
        payload = {
            "grant_type": "refresh_token",
            "refresh_token": refresh_token
        }
        
        response = requests.post(token_url, headers=headers, data=payload)
        
        if response.status_code != 200:
            print(f"Spotify token refresh failed: {response.status_code} {response.text}")
            return jsonify({'error': 'Failed to refresh Spotify token'}), 400
        
        token_data = response.json()
        access_token = token_data.get('access_token')
        
        if not access_token:
            return jsonify({'error': 'No access token in response'}), 400
        
        # If a new refresh token was provided, update it in the database
        new_refresh_token = token_data.get('refresh_token')
        if new_refresh_token:
            print(f"Updating refresh token for user {user_id}")
            try:
                supabase.table('active_listeners').update({
                    'spotify_refresh_token': new_refresh_token
                }).eq('user_id', user_id).execute()
            except Exception as e:
                print(f"Failed to update refresh token: {e}")
                # Don't fail the whole request for this
        
        return jsonify({
            'access_token': access_token,
            'expires_in': token_data.get('expires_in', 3600),
            'token_type': token_data.get('token_type', 'Bearer')
        })
        
    except Exception as e:
        print(f"Error in get_spotify_access_token: {e}")
        return jsonify({'error': 'Internal server error'}), 500


@app.route('/api/create-spotify-playlist', methods=['POST'])
def create_spotify_playlist():
    """
    Alternative endpoint to create playlist directly on backend if needed
    """
    try:
        data = request.json
        user_id = data.get('user_id')
        playlist_id = data.get('playlist_id')
        
        if not user_id or not playlist_id:
            return jsonify({'error': 'user_id and playlist_id are required'}), 400
        
        # Get playlist data
        playlist_result = supabase.table('personalized_playlists').select('*').eq('user_id', user_id).eq('playlist_id', playlist_id).execute()
        
        if not playlist_result.data:
            return jsonify({'error': 'Playlist not found'}), 404
        
        playlist = playlist_result.data[0]
        
        # Check if already created
        if playlist.get('created_on_spotify'):
            return jsonify({
                'success': True,
                'spotify_url': playlist.get('spotify_playlist_url'),
                'message': 'Playlist already exists on Spotify'
            })
        
        # Get refresh token
        listener_result = supabase.table('active_listeners').select('spotify_refresh_token').eq('user_id', user_id).execute()
        
        if not listener_result.data:
            return jsonify({'error': 'No Spotify connection found'}), 404
        
        refresh_token = listener_result.data[0]['spotify_refresh_token']
        
        # Get access token
        token_response = requests.post(f"{request.url_root}api/spotify-access-token", 
                                     json={'user_id': user_id, 'refresh_token': refresh_token})
        
        if token_response.status_code != 200:
            return jsonify({'error': 'Failed to get Spotify access token'}), 400
        
        access_token = token_response.json()['access_token']
        
        # Get user's Spotify profile
        profile_response = requests.get('https://api.spotify.com/v1/me', 
                                      headers={'Authorization': f'Bearer {access_token}'})
        
        if profile_response.status_code != 200:
            return jsonify({'error': 'Failed to get Spotify profile'}), 400
        
        profile = profile_response.json()
        
        # Create playlist
        create_response = requests.post(
            f"https://api.spotify.com/v1/users/{profile['id']}/playlists",
            headers={
                'Authorization': f'Bearer {access_token}',
                'Content-Type': 'application/json'
            },
            json={
                'name': playlist['playlist_name'],
                'description': f"Generated by RITMO • {playlist.get('location_category', 'Any location')} • {playlist.get('time_of_day_category', 'Anytime')}",
                'public': False
            }
        )
        
        if create_response.status_code != 201:
            return jsonify({'error': 'Failed to create Spotify playlist'}), 400
        
        spotify_playlist = create_response.json()
        
        # Get tracks for playlist
        tracks_result = supabase.table('playlist_songs').select('song_id').eq('playlist_id', playlist_id).eq('user_id', user_id).order('rank').execute()
        
        if tracks_result.data:
            track_uris = [f"spotify:track:{track['song_id']}" for track in tracks_result.data]
            
            # Add tracks to playlist
            add_tracks_response = requests.post(
                f"https://api.spotify.com/v1/playlists/{spotify_playlist['id']}/tracks",
                headers={
                    'Authorization': f'Bearer {access_token}',
                    'Content-Type': 'application/json'
                },
                json={'uris': track_uris}
            )
            
            if add_tracks_response.status_code != 201:
                print(f"Failed to add tracks to playlist: {add_tracks_response.text}")
        
        # Update database
        supabase.table('personalized_playlists').update({
            'spotify_playlist_id': spotify_playlist['id'],
            'spotify_playlist_url': spotify_playlist['external_urls']['spotify'],
            'created_on_spotify': True,
            'spotify_creation_error': None
        }).eq('playlist_id', playlist_id).eq('user_id', user_id).execute()
        
        return jsonify({
            'success': True,
            'spotify_url': spotify_playlist['external_urls']['spotify'],
            'spotify_id': spotify_playlist['id'],
            'message': f"Created \"{spotify_playlist['name']}\" with {len(tracks_result.data if tracks_result.data else [])} tracks"
        })
        
    except Exception as e:
        print(f"Error creating Spotify playlist: {e}")
        return jsonify({'error': 'Internal server error'}), 500

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False)