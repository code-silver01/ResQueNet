# Lightweight Node 22 runtime (matches better-sqlite3@^13.2.0 engine >=22; Playwright runs locally)
FROM node:22-bookworm-slim

WORKDIR /app

# Build tools needed only if native modules compile from source
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Skip downloading headless Chromium inside the Render web server container
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV HUSKY=0
ENV NEXT_TELEMETRY_DISABLED=1

COPY package*.json ./
RUN npm install

# Verify better-sqlite3 native binary loads cleanly on container Node ABI
RUN node -e "const DB=require('better-sqlite3'); const d=new DB(':memory:'); d.exec('SELECT 1'); d.close(); console.log('better-sqlite3 ABI OK');"

# Copy application source and schema files
COPY . .

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0

RUN npm run build && npm prune --omit=dev

ENV NODE_OPTIONS="--max-old-space-size=320"
EXPOSE 3000

# Run Next.js directly (respects Render's injected $PORT, defaults to 3000 locally)
CMD ["./node_modules/.bin/next", "start", "-H", "0.0.0.0"]
