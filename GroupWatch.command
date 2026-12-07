#!/bin/bash
# GroupWatch launcher: double-click to start everything.
# Starts the WhatsApp connector and the dashboard, then opens the Connect page.
# Keep this window open while you use GroupWatch; close it to stop everything.

# Run from the project folder if this file is inside it; otherwise (a Desktop copy) use the install path.
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$HERE/package.json" ] && [ -d "$HERE/connector" ]; then
  APP_DIR="$HERE"
else
  APP_DIR="${GROUPWATCH_DIR:-/Users/sarang/Library/Application Support/Intent Studio/scratch/109103a9b88d4c5494a620e1bffac03d/work/groupwatch}"
fi
# Use the bundled Node if present, otherwise the one on PATH.
NODE="$APP_DIR/../tools/node/bin/node"
[ -x "$NODE" ] || NODE="$(command -v node)"
cd "$APP_DIR" || { echo "Can't find GroupWatch at $APP_DIR"; read -r -p "Press Enter to close."; exit 1; }

clear
echo "==============================================="
echo "  GroupWatch"
echo "  Keep this window open. Close it to stop."
echo "==============================================="
echo

# Stop any copies already running, so two connectors never share one WhatsApp login.
pkill -f "env-file=.env index.mjs" 2>/dev/null
pkill -f "next/dist/bin/next dev" 2>/dev/null
sleep 1
if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Something else is using port 3000. Close it (or restart the Mac) and try again."
  read -r -p "Press Enter to close."
  exit 1
fi

cleanup() {
  echo
  echo "Stopping GroupWatch..."
  kill "$CONNECTOR_PID" "$DASHBOARD_PID" 2>/dev/null
  pkill -f "env-file=.env index.mjs" 2>/dev/null
  pkill -f "next/dist/bin/next dev" 2>/dev/null
  echo "Stopped."
}
trap cleanup EXIT INT TERM HUP

echo "Starting the WhatsApp connector..."
( cd connector && CONTROL_PORT=3001 exec "$NODE" --env-file=.env index.mjs ) &
CONNECTOR_PID=$!

echo "Starting the dashboard..."
"$NODE" node_modules/next/dist/bin/next dev -p 3000 &
DASHBOARD_PID=$!

# Wait for the dashboard, then open the Connect page in the browser.
for _ in $(seq 1 60); do
  if curl -s -o /dev/null --max-time 2 http://localhost:3000/connect; then break; fi
  sleep 1
done
echo
echo "Opening http://localhost:3000/connect"
open "http://localhost:3000/connect"
echo

wait
