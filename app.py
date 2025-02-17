import os
import spotipy
from spotipy.oauth2 import SpotifyOAuth
import supabase
import openl3
import numpy as np
import requests
import subprocess
import librosa
import qdrant_client
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Initialize Supabase
supabase_url = os.getenv("SUPABASE_URL")
supabase_key = os.getenv("SUPABASE_KEY")
supabase_client = supabase.create_client(supabase_url, supabase_key)

# Spotify Authentication
sp = spotipy.Spotify(auth_manager=SpotifyOAuth(
    client_id=os.getenv("SPOTIPY_CLIENT_ID"),
    client_secret=os.getenv("SPOTIPY_CLIENT_SECRET"),
    redirect_uri=os.getenv("SPOTIPY_REDIRECT_URI"),
    scope="user-read-recently-played"
))

# Initialize Qdrant for vector search
qdrant_client = qdrant_client.QdrantClient(os.getenv("QDRANT_URL"))

# Directory for temporary downloads
DOWNLOAD_DIR = os.path.join(os.getcwd(), 'downloads')
os.makedirs(DOWNLOAD_DIR, exist_ok=True)

# Placeholder function to fetch and analyze songs
def process_recent_tracks():
    print("🎵 Fetching and analyzing recently played tracks...")
    # Fetch from Spotify API
    # Extract audio embeddings with OpenL3
    # Store metadata & vectors in Qdrant
    pass

if __name__ == "__main__":
    process_recent_tracks()