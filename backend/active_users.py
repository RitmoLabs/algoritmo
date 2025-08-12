# active_users.py - FINAL FIXED VERSION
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
    print("🔍 Checking for inactive users to reactivate...")
    now = datetime.now(timezone.utc)
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token")
        .eq("is_listening", False)
        .execute()
    )
    
    print(f"🔍 Found {len(res.data or [])} inactive users to check")
    
    for l in res.data or []:
        print(f"🎵 Checking if {l['user_id']} is now playing...")
        print(f"🔑 Using token: {l['spotify_refresh_token'][:10]}...")
        
        # check Spotify once
        track_data = get_currently_playing(l["spotify_refresh_token"])
        if track_data:
            print(f"🟢 Reactivating {l['user_id']}")
            supabase.table("active_listeners").update({
                "is_listening": True,
                "last_checked": now.isoformat()
            }).eq("user_id", l["user_id"]).execute()


def get_active_listeners():
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token, last_checked")
        .eq("is_listening", True)
        .execute()
    )
    return res.data or []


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
            print(f"🛑 Marking {l['user_id']} as inactive.")
            supabase.table("active_listeners").update({"is_listening": False}) \
                     .eq("user_id", l["user_id"]).execute()


# CRITICAL FIX: __name__ not **name**
if __name__ == "__main__":
    print("🚀 ACTIVE_USERS.PY STARTING...")
    print("=" * 50)
    
    cycle_count = 0
    
    while True:
        try:
            cycle_count += 1
            print(f"\n⏰ CYCLE #{cycle_count} - {datetime.now(timezone.utc).isoformat()}")
            print("-" * 40)
            
            # Step 1: Reactivate any inactive users who are now playing
            print("🔄 Step 1: Checking inactive users...")
            reactivate_listeners()

            # Step 2: Get currently active listeners
            print("🔄 Step 2: Getting active listeners...")
            listeners = get_active_listeners()
            print(f"👥 Found {len(listeners)} active listeners")

            # Step 3: Mark long-inactive users as inactive
            print("🔄 Step 3: Checking for timeouts...")
            mark_inactive_users(listeners)

            # Step 4: Track behavior for each active user
            print("🔄 Step 4: Tracking user behavior...")
            for l in listeners:
                print(f"▶️ Tracking behavior for {l['user_id']}")
                print(f"🔑 Token: {l['spotify_refresh_token'][:15]}...")
                try:
                    track_user_behavior(l["user_id"], l["spotify_refresh_token"])
                except Exception as e:
                    print(f"❌ Error tracking {l['user_id']}: {e}")

            print(f"✅ Cycle #{cycle_count} complete")
            print("💤 Sleeping for 5 minutes...")
            print("=" * 50)
            
            # Wait 5 minutes before the next cycle
            time.sleep(300)
            
        except KeyboardInterrupt:
            print("\n🛑 Received interrupt signal, shutting down...")
            break
        except Exception as e:
            print(f"❌ Critical error in main loop: {e}")
            print("⏱️ Waiting 30 seconds before retry...")
            time.sleep(30)