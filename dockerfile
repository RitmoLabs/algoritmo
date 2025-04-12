# =============================
# Dockerfile for OpenL3 Audio Embeddings
# =============================

# =============================
# Dockerfile for OpenL3 + SpotDL Embedding
# =============================

# Dockerfile for Audio Embeddings with OpenL3 and SpotDL
# Dockerfile for Audio Embeddings with OpenL3 and SpotDL
FROM python:3.9-slim

# ---- Install system dependencies ----
RUN apt-get update && \
    apt-get install -y ffmpeg libsndfile1 curl git && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

# ---- Set working directory ----
WORKDIR /app

# ---- Copy requirements file ----
COPY requirements.txt ./

# ---- Install Python dependencies ----
RUN pip install --upgrade pip && \
    pip install --no-deps tensorflow==2.11.0 && \
    pip install -r requirements.txt && \
    pip install spotdl && pip install --upgrade yt-dlp

# ---- Copy audio embeddings script ----
COPY audio_embeddings.py ./

# ---- Entrypoint ----
CMD ["python", "audio_embeddings.py"]