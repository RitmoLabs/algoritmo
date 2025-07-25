# active_users.py
import os
from dotenv import load_dotenv
from supabase import create_client
from track_user_behavior import track_user_behavior

load_dotenv()

supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

def get_active_listeners():
    """Fetch all users who are currently listening and their refresh tokens."""
    res = (
        supabase
        .table("active_listeners")
        .select("user_id, spotify_refresh_token")
        .eq("is_listening", True)
        .execute()
    )
    return res.data or []

if __name__ == "__main__":
    listeners = get_active_listeners()
    for l in listeners:
        user_id = l["user_id"]
        refresh_token = l["spotify_refresh_token"]
        print(f"▶️ Tracking behavior for {user_id}")
        track_user_behavior(user_id, refresh_token)