import requests
from supabase import create_client, Client
from typing import List, Dict
import json

# --- SETUP ---
SUPABASE_URL = "https://your-project.supabase.co"
SUPABASE_KEY = "your-supabase-key"
GROQ_API_KEY = "your-groq-api-key"
SPOTIFY_TOKEN = "your-spotify-access-token"

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)