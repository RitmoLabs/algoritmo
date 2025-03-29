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

# --- 2. Train Bayesian Regression ---
features = ['location_category', 'weather_category', 'time_of_day_category', 'day_of_week_category']
df = df.dropna(subset=features + ['played'])
X = df[features]
y = df['played'].astype(int)
encoder = OneHotEncoder(handle_unknown='ignore', sparse=False)
preprocessor = ColumnTransformer([('cat', encoder, features)])
X_encoded = preprocessor.fit_transform(X)
model = BayesianRidge()
model.fit(X_encoded, y)
feature_names = encoder.get_feature_names_out(features)
coefs = dict(zip(feature_names, model.coef_))

print("📈 Trained Bayesian Regression.")
print("Top feature coefficients:")
for name, weight in sorted(coefs.items(), key=lambda x: abs(x[1]), reverse=True)[:5]:
    print(f"  {name}: {weight:.4f}")