#!/usr/bin/env bash
# Starts a Cloudflare quick tunnel → Metro bundler so Expo Go on physical
# devices can connect without hitting Replit's mTLS proxy.
set -euo pipefail

CF_BIN="${HOME}/.local/bin/cloudflared"
CF_LOG="/tmp/expo-cf-tunnel.log"
PORT="${PORT:-18115}"

# ── 1. Ensure cloudflared is available ────────────────────────────────────────
if [ ! -x "$CF_BIN" ]; then
  echo "expo-tunnel: downloading cloudflared..."
  mkdir -p "$(dirname "$CF_BIN")"
  curl -sSL \
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64" \
    -o "$CF_BIN"
  chmod +x "$CF_BIN"
fi

# ── 2. Start tunnel, log to file ──────────────────────────────────────────────
rm -f "$CF_LOG"
"$CF_BIN" tunnel --url "http://localhost:${PORT}" --no-autoupdate \
  >"$CF_LOG" 2>&1 &
CF_PID=$!

cleanup() {
  echo "expo-tunnel: shutting down cloudflared (pid $CF_PID)"
  kill "$CF_PID" 2>/dev/null || true
}
trap cleanup EXIT

# ── 3. Wait for tunnel URL (up to 30 s) ───────────────────────────────────────
echo "expo-tunnel: waiting for Cloudflare tunnel..."
TUNNEL_URL=""
for i in $(seq 1 30); do
  TUNNEL_URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$CF_LOG" 2>/dev/null | head -1 || true)
  [ -n "$TUNNEL_URL" ] && break
  sleep 1
done

if [ -z "$TUNNEL_URL" ]; then
  echo "expo-tunnel: ⚠️  tunnel URL not available after 30 s — falling back to Replit proxy"
  echo "expo-tunnel: cloudflared log:"
  cat "$CF_LOG" || true
  TUNNEL_URL="https://${REPLIT_EXPO_DEV_DOMAIN:-localhost}"
else
  TUNNEL_HOST="${TUNNEL_URL#https://}"
  echo "expo-tunnel: ✓ tunnel ready → $TUNNEL_URL"
fi

# ── 4. Start Metro with the tunnel URL as the public packager address ─────────
TUNNEL_HOST="${TUNNEL_URL#https://}"
EXPO_PACKAGER_PROXY_URL="$TUNNEL_URL" \
REACT_NATIVE_PACKAGER_HOSTNAME="$TUNNEL_HOST" \
EXPO_PUBLIC_DOMAIN="${REPLIT_DEV_DOMAIN:-localhost}" \
EXPO_PUBLIC_REPL_ID="${REPL_ID:-}" \
EXPO_UNSTABLE_HEADLESS=1 \
  pnpm exec expo start --localhost --port "$PORT"
