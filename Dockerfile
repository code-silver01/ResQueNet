# Lightweight Node 20 runtime (Playwright Chromium runs on presenter laptop via `npm run agent`, not on the web container)
FROM node:20-bookworm-slim

WORKDIR /app

# Build tools needed only if native modules (better-sqlite3) compile from source
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Skip downloading headless Chromium inside the Render web server container
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV HUSKY=0
ENV NEXT_TELEMETRY_DISABLED=1

COPY package*.json ./
RUN npm install

# Copy application source and schema files
COPY . .

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0

RUN npm run build && npm prune --omit=dev

EXPOSE 3000

# Run Next.js directly (respects Render's injected $PORT, defaults to 3000 locally)
CMD ["./node_modules/.bin/next", "start", "-H", "0.0.0.0"]
