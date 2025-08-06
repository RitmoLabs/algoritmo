# api.py
from flask import Flask, request, jsonify
from datetime import datetime, timezone
import os
from dotenv import load_dotenv
from supabase import create_client
from location_monitor import generate_playlist_for_user, check_context_change

load_dotenv()

app = Flask(__name__)
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

@app.route('/api/location-update', methods=['POST'])
def handle_location_update():
    """Called by mobile app when significant location change detected"""
    try:
        data = request.json
        user_id = data.get('user_id')
        
        if not user_id:
            return jsonify({"error": "user_id required"}), 400
        
        print(f"📱 Received location update for user: {user_id}")
        
        # Get user's latest context from database
        latest = supabase.table("user_locations").select("*").eq("user_id", user_id).order("timestamp", desc=True).limit(1).execute()
        
        if not latest.data:
            return jsonify({"message": "No location data found"}), 404
        
        context = latest.data[0]
        context_dict = {
            "location_category": context["location_category"],
            "weather_category": context["weather_category"],
            "time_of_day_category": context["time_of_day_category"],
            "day_of_week_category": context["day_of_week_category"]
        }
        
        # Check if context actually changed
        if check_context_change(user_id, context_dict):
            print(f"🔄 Context change detected, generating playlist...")
            result = generate_playlist_for_user(user_id, context)
            
            if result:
                return jsonify({
                    "status": "success",
                    "message": "New playlist created",
                    "playlist": {
                        "name": result["playlist_name"],
                        "id": result["playlist_id"]
                    }
                })
            else:
                return jsonify({
                    "status": "error", 
                    "message": "Failed to create playlist"
                }), 500
        else:
            return jsonify({
                "status": "success",
                "message": "No context change, playlist exists"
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