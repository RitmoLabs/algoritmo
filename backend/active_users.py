# active_users.py
import os
from dotenv import load_dotenv
from supabase import create_client
from track_user_behavior import track_user_behavior
from datetime import datetime, timedelta, timezone

load_dotenv()

supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

def get_active_listeners():
    """Fetch all users currently marked as listening."""
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token, last_checked")
        .eq("is_listening", True)
        .execute()
    )
    return res.data or []

def mark_inactive_users(listeners, inactivity_minutes=10):
    """Set is_listening = false if last_checked is too old."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=inactivity_minutes)

    for listener in listeners:
        last_checked = listener.get("last_checked")
        if last_checked is None:
            continue

        # Parse to datetime if Supabase returns it as string
        if isinstance(last_checked, str):
            last_checked = datetime.fromisoformat(last_checked.replace("Z", "+00:00"))

        if last_checked < cutoff:
            print(f"🛑 Marking {listener['user_id']} as inactive.")
            supabase.table("active_listeners").update({
                "is_listening": False
            }).eq("user_id", listener["user_id"]).execute()

if __name__ == "__main__":
    listeners = get_active_listeners()

    # 1. Mark inactive users
    mark_inactive_users(listeners)

    # 2. Track behavior for those still active
    for l in listeners:
        if l.get("is_listening") is True:
            user_id = l["user_id"]
            refresh_token = l["spotify_refresh_token"]
            print(f"▶️ Tracking behavior for {user_id}")
            track_user_behavior(user_id, refresh_token)