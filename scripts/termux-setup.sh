#!/data/data/com.termux/files/usr/bin/bash
set -e

echo "=========================================="
echo "  MrTFAG Alerts - Termux Installer"
echo "=========================================="

if command -v pkg >/dev/null 2>&1; then
  echo "[1/4] Updating & upgrading Termux packages..."
  pkg update -y
  pkg upgrade -y -o Dpkg::Options::="--force-confnew"
  pkg install -y nodejs-lts git termux-api
else
  echo "[1/4] Skipping pkg install (non-Termux environment)."
fi

echo "[2/4] Installing Node dependencies..."
npm install --legacy-peer-deps

echo "[3/4] Building production bundle..."
npm run build

echo "[4/4] Making start script executable..."
chmod +x scripts/termux-start.sh scripts/termux-setup.sh || true

echo ""
echo "Setup complete! Start the server anytime with:"
echo "  bash scripts/termux-start.sh"
echo ""
echo "Then open Chrome or MrTFAG Alerts APK -> http://localhost:3000"
