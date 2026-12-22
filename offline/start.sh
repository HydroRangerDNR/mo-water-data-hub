#!/bin/sh
# Missouri Water Data Hub: offline copy. Start it on a Mac or on Linux.
#
# Run it from a terminal:   sh start.sh
# (or double-click it, if your computer is set to run .sh files).
#
# What it does: starts a small web server that only this computer can reach
# (server/serve_offline.py, using Python 3), then opens the hub's page in
# your web browser. Keep the terminal window open while you use the hub.
# To stop: press Ctrl+C, or close the window. Nothing is installed or
# changed on the computer, and nothing is sent anywhere.

# Work from the folder this file is in.
cd "$(dirname "$0")" || exit 1

if command -v python3 >/dev/null 2>&1; then
  exec python3 server/serve_offline.py --open --offline-copy "$@"
elif command -v python >/dev/null 2>&1; then
  exec python server/serve_offline.py --open --offline-copy "$@"
else
  echo "Python 3 is needed to run the offline copy, and it was not found."
  echo "Install it from https://www.python.org/downloads/ and run this again."
  exit 1
fi
