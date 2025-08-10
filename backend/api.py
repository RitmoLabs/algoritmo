# api.py - FIXED to use existing time fields
from flask import Flask, request, jsonify
from datetime import datetime, timezone
import os
import requests
import math
from dotenv import load_dotenv
from supabase import create_client
from location_monitor import generate_playlist_for_user, check_context_change

load_dotenv()

app = Flask(__name__)
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

# API Keys for backend location processing
GOOGLE_PLACES_API_KEY = os.getenv("GOOGLE_PLACES_API_KEY")
WEATHER_API_KEY = os.getenv("WEATHER_API_KEY")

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

        # Map types to categories (same logic as your Pythonista script)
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
            return {"city": "Unknown", "weather": "Unknown", "temperature": None, "weather_category": "gloomy"}
        
        raw_weather = data["current"]["condition"]["text"]
        temperature = data["current"]["temp_c"]
        
        # *** ADD WEATHER CATEGORIZATION LOGIC (moved from mobile) ***
        weather_category = categorize_weather(raw_weather, temperature)
        
        return {
            "city": data.get("location", {}).get("name", "Unknown"),
            "weather": raw_weather,
            "temperature": temperature,
            "weather_category": weather_category  # *** ADD THIS ***
        }
        
    except Exception as e:
        print(f"❌ Weather API error: {e}")
        return {"city": "Unknown", "weather": "Unknown", "temperature": None, "weather_category": "gloomy"}

def categorize_weather(weather, temperature):
    """Categorize weather as nice, gloomy, or cold (moved from mobile app)"""
    # Check temperature first
    if temperature and temperature < 10:
        return 'cold'
    
    # Check for gloomy conditions (case-insensitive)
    if weather and weather.lower:
        weather_lower = weather.lower()
        gloomy_conditions = ['rain', 'drizzle', 'thunderstorm', 'thunder', 'storm',
                            'showers', 'fog', 'mist', 'haze', 'overcast']
        
        if any(condition in weather_lower for condition in gloomy_conditions):
            return 'gloomy'
        # Only mark as nice if it's actually nice weather
        elif any(condition in weather_lower for condition in ['sunny', 'clear', 'partly cloudy', 'cloudy']):
            return 'nice'
        # Default to gloomy for unknown weather
        else:
            return 'gloomy'
    
    # If weather was null/undefined, default to gloomy
    return 'gloomy'

@app.route('/api/location-update', methods=['POST'])
def handle_location_update():
    """Called by mobile app when significant location change detected"""
    try:
        data = request.json
        user_id = data.get('user_id')
        
        if not user_id:
            return jsonify({"error": "user_id required"}), 400
        
        print(f"📱 Received location update for user: {user_id}")
        
        # Get user's latest raw location from database
        latest = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).execute()
        
        if not latest.data:
            return jsonify({"message": "No location data found"}), 404
        
        location = latest.data[0]
        lat = location['latitude']
        lng = location['longitude']
        
        print(f"📍 Processing location: {lat}, {lng}")
        
        # Call Google Places and Weather APIs from backend (secure)
        location_category = get_location_category_backend(lat, lng)
        weather_data = get_weather_backend(lat, lng)
        
        print(f"🏢 Location category: {location_category}")
        print(f"🌤️ Weather: {weather_data}")
        
        # *** CRITICAL FIX: Use the existing time fields instead of recalculating ***
        # The mobile app already stored the correct LOCAL time info!
        time_of_day_category = location.get('time_of_day_category', 'unknown')
        day_of_week_category = location.get('day_of_week_category', 0)
        
        print(f"⏰ Using existing time data from mobile: {time_of_day_category}, day {day_of_week_category}")
        
        # Update the record with categorized data
        update_result = supabase.table("user_locations").update({
            'location_category': location_category,
            'city': weather_data['city'],
            'weather': weather_data['weather'],
            'temperature': weather_data['temperature'],
            'weather_category': weather_data['weather_category']  # *** ADD THIS ***
        }).eq('id', location['id']).execute()
        
        print(f"✅ Updated location record with categories")
        
        # BUILD CONTEXT FOR PLAYLIST GENERATION using existing time data
        context = {
            "location_category": location_category,
            "weather_category": weather_data['weather_category'],  # *** USE CATEGORIZED WEATHER ***
            "time_of_day_category": time_of_day_category,  # From mobile device
            "day_of_week_category": day_of_week_category   # From mobile device
        }
        
        print(f"🎯 Context: {context}")
        
        # CHECK IF CONTEXT CHANGED AND GENERATE PLAYLIST IMMEDIATELY
        if check_context_change(user_id, context):
            print(f"🔄 Context change detected - generating playlist immediately")
            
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
                # Still return success for location update, even if playlist fails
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

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False)