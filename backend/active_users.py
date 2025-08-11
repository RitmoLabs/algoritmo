# active_users.py - FIXED VERSION with better debugging
import os
import time
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
from supabase import create_client
from track_user_behavior import get_currently_playing, track_user_behavior

load_dotenv()
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

def reactivate_listeners():
    """Check everyone marked inactive; if they're playing now, flip them back on."""
    now = datetime.now(timezone.utc)
    
    # Get ALL users in active_listeners table for debugging
    all_res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token, is_listening, last_checked")
        .execute()
    )
    
    print(f"🔍 Total users in active_listeners: {len(all_res.data or [])}")
    for user in (all_res.data or []):
        print(f"  - {user['user_id']}: listening={user['is_listening']}, token={user['spotify_refresh_token'][:20] if user['spotify_refresh_token'] else 'NONE'}...")
    
    # Now check inactive users
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token")
        .eq("is_listening", False)
        .execute()
    )
    
    inactive_users = res.data or []
    print(f"🔍 Found {len(inactive_users)} inactive users to check")
    
    for l in inactive_users:
        user_id = l["user_id"]
        token = l["spotify_refresh_token"]
        
        print(f"🎵 Checking if {user_id} is now playing...")
        print(f"🔑 Using token: {token[:30] if token else 'NONE'}...")
        
        # Check Spotify once
        track_data = get_currently_playing(token)
        
        if track_data:
            print(f"🟢 Reactivating {user_id} - found playing: {track_data['song_name']}")
            supabase.table("active_listeners").update({
                "is_listening": True,
                "last_checked": now.isoformat()
            }).eq("user_id", user_id).execute()
        else:
            print(f"⚪ {user_id} still not playing")

def get_active_listeners():
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token, last_checked")
        .eq("is_listening", True)
        .execute()
    )
    active_users = res.data or []
    print(f"📊 Found {len(active_users)} active listeners")
    return active_users

def mark_inactive_users(listeners, inactivity_minutes=10):
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=inactivity_minutes)
    
    for l in listeners:
        lc = l.get("last_checked")
        if not lc:
            continue
            
        if isinstance(lc, str):
            lc = datetime.fromisoformat(lc.replace("Z","+00:00"))
            
        if lc < cutoff:
            print(f"🛑 Marking {l['user_id']} as inactive (last checked: {lc})")
            supabase.table("active_listeners").update({"is_listening": False}) \
                     .eq("user_id", l["user_id"]).execute()

if __name__ == "__main__":
    print("🚀 Starting active_users monitoring...")
    print(f"🔑 SPOTIFY_CLIENT_ID: {'Present' if os.getenv('SPOTIFY_CLIENT_ID') else 'MISSING'}")
    print(f"🔑 SPOTIFY_CLIENT_SECRET: {'Present' if os.getenv('SPOTIFY_CLIENT_SECRET') else 'MISSING'}")
    
    while True:
        print(f"\n⏰ {datetime.now(timezone.utc).isoformat()} - Running cycle...")
        
        # Flip any new plays on
        reactivate_listeners()

        # Find and retire long‐silent users
        listeners = get_active_listeners()
        mark_inactive_users(listeners)

        # Track truly active users
        for l in listeners:
            print(f"▶️ Tracking behavior for {l['user_id']}")
            try:
                track_user_behavior(l["user_id"], l["spotify_refresh_token"])
            except Exception as e:
                print(f"❌ Error tracking {l['user_id']}: {e}")

        # Wait 5 min before the next cycle
        print("💤 Sleeping for 5 minutes...")
        time.sleep(300)