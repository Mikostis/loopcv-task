# Build context is the project root, so paths below are relative to it.
FROM python:3.12-slim
WORKDIR /app

COPY ingest/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY ingest/*.py ./
COPY shared/ ./shared/
COPY data/ ./data/

CMD ["python", "main.py"]
