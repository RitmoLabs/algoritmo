# api.py
from flask import Flask, request, jsonify
from datetime import datetime, timezone
import os
import requests
import math
from dotenv import load_dotenv
from supabase import create_client
from main import generate_playlist_for_user_context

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
        "google_key_preview": os.getenv("GOOGLE_PLACES_API_KEY", "MISSING")[:10] + "..." if os.getenv("GOOGLE_PLACES_API_KEY") else "MISSING"
    })

@app.route('/api/location-update', methods=['POST'])
def handle_location_update():
    """Called by mobile app when a significant move is detected"""
    try:
        data = request.json
        user_id = data.get('user_id')

        if not user_id:
            return jsonify({"error": "user_id is required"}), 400

        print(f"📱 Received location update for user: {user_id}")

        # 1. Get the raw location record that the app just inserted
        latest_res = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).single().execute()

        if not latest_res.data:
            return jsonify({"message": "No location data found for user"}), 404

        location = latest_res.data
        lat = location['latitude']
        lng = location['longitude']
        
        print(f"📍 Processing raw location: {lat}, {lng}")

        # 2. Get mobile app's category first
        mobile_category = location.get('location_category', 'Other')
        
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

        # 3. Get time context from mobile
        mobile_time_category = location.get('time_of_day_category', 'afternoon')
        mobile_day_category = location.get('day_of_week_category', 4)

        # 4. Build the complete context object
        context = {
            "location_category": location_category,
            "weather_category": "gloomy" if any(w in weather_data.get('weather', '').lower() for w in ['rain', 'drizzle', 'storm', 'fog', 'mist', 'overcast']) else "nice",
            "time_of_day_category": mobile_time_category,  # Use mobile app's calculation
            "day_of_week_category": mobile_day_category    # Use mobile app's calculation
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
            'time_of_day': location.get('time_of_day', 12),  # Use mobile app's hour
            'day_of_week': location.get('day_of_week', 'Thursday')  # Use mobile app's day name
        }).eq('id', location['id']).execute()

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

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False)