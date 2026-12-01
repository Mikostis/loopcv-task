FROM node:22-alpine
WORKDIR /app

# Copy manifests first so the npm layer is cached when only source changes.
COPY package*.json ./
RUN npm ci --omit=dev

COPY src/ ./src/
COPY shared/ ./shared/

# No CMD: docker compose sets the command per service (api / worker).
