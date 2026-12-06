FROM node:20-bookworm-slim

WORKDIR /app

# Python 3.11 in Debian Bookworm is within scikit-learn==1.6.1's supported 3.10-3.13 range
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY requirements.txt ./
RUN python3 -m venv /app/.venv \
  && /app/.venv/bin/pip install --no-cache-dir --upgrade pip \
  && /app/.venv/bin/pip install --no-cache-dir -r requirements.txt

COPY . .

ENV NODE_ENV=production
ENV MODEL_PORT=8001

EXPOSE 8000

CMD ["npm", "start"]
