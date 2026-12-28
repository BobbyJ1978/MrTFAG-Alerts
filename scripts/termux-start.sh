#!/data/data/com.termux/files/usr/bin/bash
set -e

export NODE_ENV=production
export PORT="${PORT:-3000}"

if [ ! -d "node_modules" ]; then
  echo "node_modules not found. Running npm install..."
  npm install --legacy-peer-deps
fi

if [ ! -f "dist/index.html" ]; then
  echo "dist/index.html not found. Building app..."
  npm run build
fi

if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
  echo "Termux wake-lock enabled (keeps server awake in background)."
fi

trap 'echo "Stopping MrTFAG Alerts server..."; exit 0' INT TERM

while true; do
  echo "Starting MrTFAG Alerts on http://localhost:${PORT} ..."
  npx tsx server.ts || true
  echo "Server stopped. Restarting in 3 seconds (Ctrl+C to quit)..."
  sleep 3
done
