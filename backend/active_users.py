# active_users.py - REAL VERSION with PKCE fix
import os
import time
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
from supabase import create_client
from track_user_behavior import get_currently_playing, track_user_behavior

load_dotenv()
supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

print("🚀 REAL ACTIVE_USERS STARTING...")

def reactivate_listeners():
    """Check everyone marked inactive; if they're playing now, flip them back on."""
    print("🔍 Checking for inactive users to reactivate...")
    
    now = datetime.now(timezone.utc)
    
    # Get inactive users
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token, is_listening")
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
        
        try:
            # This will call your PKCE refresh function
            track_data = get_currently_playing(token)
            
            if track_data:
                print(f"🟢 REACTIVATING {user_id} - found playing: {track_data['song_name']}")
                supabase.table("active_listeners").update({
                    "is_listening": True,
                    "last_checked": now.isoformat()
                }).eq("user_id", user_id).execute()
            else:
                print(f"⚪ {user_id} still not playing")
                
        except Exception as e:
            print(f"❌ Error checking {user_id}: {e}")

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
    print("🎯 STARTING MAIN LOOP...")
    
    iteration = 0
    while True:
        iteration += 1
        print(f"\n{'='*50}")
        print(f"🔄 CYCLE {iteration} - {datetime.now(timezone.utc).isoformat()}")
        print(f"{'='*50}")
        
        try:
            # Step 1: Try to reactivate inactive users
            reactivate_listeners()

            # Step 2: Get currently active users  
            listeners = get_active_listeners()
            
            # Step 3: Mark old users as inactive
            mark_inactive_users(listeners)

            # Step 4: Track active users (this starts the 30-second tracking loop)
            for l in listeners:
                print(f"▶️ Starting tracking for {l['user_id']}")
                try:
                    track_user_behavior(l["user_id"], l["spotify_refresh_token"])
                except Exception as e:
                    print(f"❌ Error tracking {l['user_id']}: {e}")

            print(f"✅ Cycle {iteration} completed")
            
        except Exception as e:
            print(f"❌ Error in cycle {iteration}: {e}")
            import traceback
            traceback.print_exc()

        # Wait 5 minutes before next cycle
        print("💤 Sleeping for 5 minutes...")
        time.sleep(300)