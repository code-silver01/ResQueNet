# Official Playwright image with pre-installed system dependencies
FROM mcr.microsoft.com/playwright:v1.50.0-jammy

WORKDIR /app

# Install native compilation tools for better-sqlite3
RUN apt-get update && apt-get install -y python3 build-essential && rm -rf /var/lib/apt/lists/*

# Copy package manifests
COPY package*.json ./

# Install npm dependencies (using npm install for cross-platform resilience)
RUN npm install

# Ensure Playwright Chromium browser binary is installed
RUN npx playwright install chromium

# Copy application code
COPY . .

# Set environment defaults
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PLAYWRIGHT_HEADLESS=true
ENV HOSTNAME="0.0.0.0"
ENV PORT=3000
ENV NEXT_PUBLIC_BASE_URL=http://localhost:3000

# Build Next.js
RUN npm run build

# Expose server port
EXPOSE 3000

# Start production server explicitly bound to 0.0.0.0 and port 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
