import pandas as pd
import numpy as np
from sklearn.linear_model import BayesianRidge
from sklearn.preprocessing import OneHotEncoder
from sklearn.compose import ColumnTransformer
from supabase import create_client, Client
from sentence_transformers import SentenceTransformer
import openl3
import soundfile as sf
from qdrant_client import QdrantClient
from qdrant_client.http.models import PointStruct, VectorParams, Distance
import hashlib
import os
from dotenv import load_dotenv
import subprocess

# --- Load Environment Variables ---
load_dotenv()
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
QDRANT_URL = os.getenv("QDRANT_URL")
QDRANT_API_KEY = os.getenv("QDRANT_API_KEY")

VECTOR_DIM_LYRICS = 768
VECTOR_DIM_AUDIO = 512
LYRICS_COLLECTION = "lyrics_vectors"
AUDIO_COLLECTION = "audio_vectors"

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
qdrant = QdrantClient(url=QDRANT_URL, api_key=QDRANT_API_KEY, prefer_grpc=False)

# --- 1. Pull real listening history ---
data = supabase.table("spotify_listening_history").select("*").execute()
df = pd.DataFrame(data.data)
print(f"📊 Pulled {len(df)} listening records from Supabase.")