# active_users.py - DEBUG VERSION
import sys
print("=" * 60)
print(f"🚀 ACTIVE_USERS.PY STARTING - {sys.version}")
print("=" * 60)

try:
    print("📦 Importing os...")
    import os
    print("✅ os imported")
    
    print("📦 Importing time...")
    import time
    print("✅ time imported")
    
    print("📦 Importing datetime...")
    from datetime import datetime, timedelta, timezone
    print("✅ datetime imported")
    
    print("📦 Importing dotenv...")
    from dotenv import load_dotenv
    print("✅ dotenv imported")
    
    print("📦 Loading environment...")
    load_dotenv()
    print("✅ environment loaded")
    
    print("📦 Importing supabase...")
    from supabase import create_client
    print("✅ supabase imported")
    
    print("📦 Creating supabase client...")
    supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))
    print("✅ supabase client created")
    
    print("📦 Importing track_user_behavior...")
    from track_user_behavior import get_currently_playing, track_user_behavior
    print("✅ track_user_behavior imported successfully!")
    
except Exception as e:
    print(f"❌ IMPORT ERROR: {e}")
    import traceback
    traceback.print_exc()
    sys.exit(1)

def reactivate_listeners():
    """Check everyone marked inactive; if they're playing now, flip them back on."""
    print("🔄 Starting reactivate_listeners...")
    try:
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
            
            try:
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
            except Exception as check_error:
                print(f"❌ Error checking {user_id}: {check_error}")
                
    except Exception as e:
        print(f"❌ Error in reactivate_listeners: {e}")
        import traceback
        traceback.print_exc()

def get_active_listeners():
    try:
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
    except Exception as e:
        print(f"❌ Error getting active listeners: {e}")
        return []

def mark_inactive_users(listeners, inactivity_minutes=10):
    try:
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
    except Exception as e:
        print(f"❌ Error marking inactive users: {e}")

if __name__ == "__main__":
    print("🎯 ENTERING MAIN FUNCTION")
    print(f"🔑 Environment check:")
    print(f"  SPOTIFY_CLIENT_ID: {'Present' if os.getenv('SPOTIFY_CLIENT_ID') else 'MISSING'}")
    print(f"  SPOTIFY_CLIENT_SECRET: {'Present' if os.getenv('SPOTIFY_CLIENT_SECRET') else 'MISSING'}")
    print(f"  SUPABASE_URL: {'Present' if os.getenv('SUPABASE_URL') else 'MISSING'}")
    print(f"  SUPABASE_KEY: {'Present' if os.getenv('SUPABASE_KEY') else 'MISSING'}")
    
    iteration = 0
    
    try:
        while True:
            iteration += 1
            print(f"\n{'='*50}")
            print(f"🔄 CYCLE {iteration} - {datetime.now(timezone.utc).isoformat()}")
            print(f"{'='*50}")
            
            try:
                # Flip any new plays on
                print("Step 1: Reactivating listeners...")
                reactivate_listeners()

                # Find and retire long‐silent users
                print("Step 2: Getting active listeners...")
                listeners = get_active_listeners()
                
                print("Step 3: Marking inactive users...")
                mark_inactive_users(listeners)

                # Track truly active users
                print("Step 4: Tracking active users...")
                for l in listeners:
                    print(f"▶️ Tracking behavior for {l['user_id']}")
                    try:
                        track_user_behavior(l["user_id"], l["spotify_refresh_token"])
                    except Exception as e:
                        print(f"❌ Error tracking {l['user_id']}: {e}")
                        import traceback
                        traceback.print_exc()

                print(f"✅ Cycle {iteration} completed successfully")
                
            except Exception as cycle_error:
                print(f"❌ Error in cycle {iteration}: {cycle_error}")
                import traceback
                traceback.print_exc()

            # Wait 5 min before the next cycle
            print(f"💤 Sleeping for 5 minutes after cycle {iteration}...")
            time.sleep(300)
            
    except Exception as main_error:
        print(f"❌ FATAL ERROR in main loop: {main_error}")
        import traceback
        traceback.print_exc()
        sys.exit(1)