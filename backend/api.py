# api.py - Updated with Spotify token exchange endpoint
from flask import Flask, request, jsonify
from datetime import datetime, timezone
import os
import requests
import math
import base64
from dotenv import load_dotenv
from supabase import create_client
from location_monitor import generate_playlist_for_user, check_context_change

load_dotenv()

app = Flask(__name__)
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

# API Keys for backend location processing
GOOGLE_PLACES_API_KEY = os.getenv("GOOGLE_PLACES_API_KEY")
WEATHER_API_KEY = os.getenv("WEATHER_API_KEY")

# Spotify credentials (ONLY on server, never exposed to client)
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")

@app.route('/api/spotify/exchange-token', methods=['POST'])
def exchange_spotify_token():
    """
    Exchange Spotify authorization code for tokens.
    This keeps the client_secret secure on the server.
    """
    try:
        data = request.json
        code = data.get('code')
        redirect_uri = data.get('redirect_uri')
        code_verifier = data.get('code_verifier')  # For PKCE
        
        if not code or not redirect_uri:
            return jsonify({"error": "Missing code or redirect_uri"}), 400
        
        print(f"🔄 Exchanging Spotify code for tokens...")
        print(f"📝 Code: {code[:20]}...")
        print(f"🔗 Redirect URI: {redirect_uri}")
        
        # Prepare token exchange request
        token_url = "https://accounts.spotify.com/api/token"
        
        # Try PKCE flow first (if code_verifier provided)
        if code_verifier:
            print("🔐 Using PKCE flow with code_verifier")
            token_data = {
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
                "client_id": SPOTIFY_CLIENT_ID,
                "code_verifier": code_verifier
            }
            headers = {"Content-Type": "application/x-www-form-urlencoded"}
        else:
            # Use client credentials flow (with secret)
            print("🔐 Using client credentials flow (required for refresh tokens)")
            auth_header = base64.b64encode(
                f"{SPOTIFY_CLIENT_ID}:{SPOTIFY_CLIENT_SECRET}".encode()
            ).decode()

            token_data = {
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
                # Don't include code_verifier even if provided
            }
            headers = {
                "Authorization": f"Basic {auth_header}",
                "Content-Type": "application/x-www-form-urlencoded"
            }
        
        # Exchange code for tokens
        response = requests.post(token_url, data=token_data, headers=headers)
        
        if response.status_code != 200:
            print(f"❌ Spotify token exchange failed: {response.status_code}")
            print(f"Response: {response.text}")
            return jsonify({
                "error": "Token exchange failed",
                "details": response.text
            }), response.status_code
        
        tokens = response.json()
        
        # ALWAYS get a refresh token with client credentials
        if not tokens.get('refresh_token') and not code_verifier:
            print("⚠️ No refresh token in response, this shouldn't happen with client credentials")
        
        print(f"✅ Token exchange successful!")
        print(f"🔑 Access token: {tokens.get('access_token', '')[:20]}...")
        print(f"🔑 Refresh token: {'Present' if tokens.get('refresh_token') else 'MISSING'}")
        
        # Get user profile with the new access token
        profile_response = requests.get(
            "https://api.spotify.com/v1/me",
            headers={"Authorization": f"Bearer {tokens['access_token']}"}
        )
        
        if profile_response.status_code != 200:
            print(f"❌ Failed to get Spotify profile: {profile_response.status_code}")
            return jsonify({"error": "Failed to get user profile"}), 500
        
        profile = profile_response.json()
        print(f"👤 Got profile for: {profile.get('display_name')} ({profile.get('id')})")
        
        # Return tokens and profile to mobile app
        return jsonify({
            "access_token": tokens.get("access_token"),
            "refresh_token": tokens.get("refresh_token"),
            "expires_in": tokens.get("expires_in"),
            "scope": tokens.get("scope"),
            "profile": {
                "id": profile.get("id"),
                "email": profile.get("email"),
                "display_name": profile.get("display_name"),
                "images": profile.get("images")
            }
        })
        
    except Exception as e:
        print(f"❌ Token exchange error: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/spotify/refresh-token', methods=['POST'])
def refresh_spotify_token():
    """
    Refresh a Spotify access token using a refresh token.
    This endpoint is used by the backend services.
    """
    try:
        data = request.json
        refresh_token = data.get('refresh_token')
        
        if not refresh_token:
            return jsonify({"error": "Missing refresh_token"}), 400
        
        print(f"🔄 Refreshing Spotify token...")
        
        # Use client credentials to refresh
        auth_header = base64.b64encode(
            f"{SPOTIFY_CLIENT_ID}:{SPOTIFY_CLIENT_SECRET}".encode()
        ).decode()
        
        token_url = "https://accounts.spotify.com/api/token"
        response = requests.post(
            token_url,
            data={
                "grant_type": "refresh_token",
                "refresh_token": refresh_token
            },
            headers={
                "Authorization": f"Basic {auth_header}",
                "Content-Type": "application/x-www-form-urlencoded"
            }
        )
        
        if response.status_code != 200:
            print(f"❌ Token refresh failed: {response.status_code}")
            return jsonify({
                "error": "Token refresh failed",
                "details": response.text
            }), response.status_code
        
        tokens = response.json()
        print(f"✅ Token refreshed successfully")
        
        return jsonify({
            "access_token": tokens.get("access_token"),
            "expires_in": tokens.get("expires_in")
        })
        
    except Exception as e:
        print(f"❌ Token refresh error: {e}")
        return jsonify({"error": str(e)}), 500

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
    """Categorize location using Google Places API (backend)"""
    try:
        url = f"https://maps.googleapis.com/maps/api/place/nearbysearch/json?location={lat},{lng}&radius=50&key={GOOGLE_PLACES_API_KEY}"
        response = requests.get(url)
        data = response.json()
        
        print(f"🏢 Places API response status: {response.status_code}")
        
        if response.status_code != 200:
            print(f"❌ Places API error: {data}")
            return "Other"

        closest = float('inf')
        best_types = []
        
        for result in data.get('results', []):
            types = result.get('types', [])
            plat = result['geometry']['location']['lat']
            plon = result['geometry']['location']['lng']
            distance = haversine(lat, lng, plat, plon)
            
            print(f"   • {result.get('name')} | {types} | {distance:.3f}km")
            
            if distance <= 0.05 and distance < closest:
                closest = distance
                best_types = types

        # Map types to categories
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

# In api.py, update the location-update endpoint:

@app.route('/api/location-update', methods=['POST'])
def handle_location_update():
    """Process location with user's timezone"""
    try:
        data = request.json
        user_id = data.get('user_id')
        
        if not user_id:
            return jsonify({"error": "user_id required"}), 400
        
        print(f"📱 Received location update for user: {user_id}")
        
        # Get user's timezone
        user_result = supabase.table("users").select("timezone").eq("id", user_id).single().execute()
        user_timezone = user_result.data.get("timezone", "UTC") if user_result.data else "UTC"
        print(f"🕐 User timezone: {user_timezone}")
        
        # Get latest location
        latest = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).execute()
        
        if not latest.data:
            return jsonify({"message": "No location data found"}), 404
        
        location = latest.data[0]
        
        # NEW: Check if already processed
        if location.get('location_category') and location.get('weather_category'):
            print("📍 Location already categorized, skipping API calls")
            # Still check for playlist generation with existing categories
            context = {
                "location_category": location['location_category'],
                "weather_category": location['weather_category'],
                "time_of_day_category": location['time_of_day_category'],
                "day_of_week_category": location['day_of_week_category']
            }
            
            if check_context_change(user_id, context):
                print(f"🔄 Context change detected with existing categories")
                playlist_result = generate_playlist_for_user(user_id, context)
                return jsonify({
                    "status": "success",
                    "message": "Using existing categories, playlist generated",
                    "playlist_generated": True
                })
            else:
                return jsonify({"status": "already_processed"})
        
        # If not processed, continue with categorization
        lat = location['latitude']
        lng = location['longitude']
        
        # The mobile app already sent correct local time values!
        time_of_day_category = location['time_of_day_category']
        day_of_week_category = location['day_of_week_category']
        
        print(f"📍 Processing location: {lat}, {lng}")
        print(f"⏰ Using local context: {time_of_day_category} on day {day_of_week_category}")
        
        # Call APIs for location and weather
        location_category = get_location_category_backend(lat, lng)
        weather_data = get_weather_backend(lat, lng)       
        
        # Categorize weather
        temperature = weather_data.get('temperature', 20)
        weather_text = weather_data.get('weather', 'Unknown').lower()
        
        if temperature < 10:
            weather_category = 'cold'
        elif any(w in weather_text for w in ['rain', 'drizzle', 'storm', 'fog', 'mist', 'overcast']):
            weather_category = 'gloomy'
        else:
            weather_category = 'nice'
        
        print(f"🏢 Location: {location_category}")
        print(f"🌤️ Weather: {weather_text} -> {weather_category}")
        
        # Update the record
        update_result = supabase.table("user_locations").update({
            'location_category': location_category,
            'city': weather_data['city'],
            'weather': weather_data['weather'],
            'weather_category': weather_category,
            'temperature': temperature
        }).eq('id', location['id']).execute()
        
        print(f"✅ Updated location record")
        
        # Build context using the LOCAL time values from mobile
        context = {
            "location_category": location_category,
            "weather_category": weather_category,
            "time_of_day_category": time_of_day_category,
            "day_of_week_category": day_of_week_category
        }
        
        print(f"🎯 Final context: {context}")
        
        # CHECK IF CONTEXT CHANGED AND GENERATE PLAYLIST
        if check_context_change(user_id, context):
            print(f"🔄 Context change detected - generating playlist")
            
            try:
                playlist_result = generate_playlist_for_user(user_id, context)
                print(f"🎵 Playlist generation result: {playlist_result}")
                
                return jsonify({
                    "status": "success",
                    "message": "Location categorized and playlist generated",
                    "location_category": location_category,
                    "weather": weather_data['weather'],
                    "playlist_generated": True,
                    "playlist": playlist_result
                })
                
            except Exception as playlist_error:
                print(f"❌ Playlist generation failed: {playlist_error}")
                return jsonify({
                    "status": "success",
                    "message": "Location categorized, playlist generation failed",
                    "location_category": location_category,
                    "weather": weather_data['weather'],
                    "playlist_generated": False,
                    "error": str(playlist_error)
                })
        else:
            print(f"⏭️ No context change - no new playlist needed")
            return jsonify({
                "status": "success",
                "message": "Location categorized, no context change",
                "location_category": location_category,
                "weather": weather_data['weather'],
                "playlist_generated": False
            })
            
    except Exception as e:
        print(f"❌ API Error: {e}")
        return jsonify({"error": str(e)}), 500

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
    """Get all playlists for a user"""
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
    """Get playlist for user's current context"""
    try:
        latest = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).execute()
        
        if not latest.data:
            return jsonify({"message": "No location data"}), 404
            
        context = latest.data[0]
        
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

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False)