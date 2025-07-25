from track_user_behavior import track_user_behavior
from supabase import create_client
import os
from dotenv import load_dotenv

load_dotenv()

supabase = create_client(os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_KEY"))

def get_active_users():
    response = supabase.table("active_listeners").select("*").eq("is_listening", True).execute()
    return response.data

if __name__ == "__main__":
    active_users = get_active_users()
    for user in active_users:
        track_user_behavior(user["user_id"])