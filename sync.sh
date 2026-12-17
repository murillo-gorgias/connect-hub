#!/bin/sh
# Copies the pages in use from the BRA2-100 project (../current/glass/) into this hub.
# Run it from anywhere, after a change to one of the pages, then commit and push this repo.
# It leaves out notes (*.md), build and export tools, and the stills of colour sets the page no longer shows.
set -eu
HUB=$(cd "$(dirname "$0")" && pwd)
SRC="$HUB/../current/glass"
[ -d "$SRC/reveal-v3" ] || { echo "Cannot find $SRC/reveal-v3. This hub must sit in the BRA2-100 project folder." >&2; exit 1; }

COMMON="--delete --exclude=*.md --exclude=*.py --exclude=__pycache__ --exclude=.DS_Store --exclude=.playwright-mcp"

# The reveal page. The canvas also reads its scripts, shaders, shapes and fonts.
rsync -a $COMMON --exclude=build/ "$SRC/reveal-v3/" "$HUB/reveal-v3/"

# The applications page. It shows Ultramarine only (page.js LOCKED), so only those stills go.
rsync -a $COMMON --exclude=studio/ --exclude=figma/ --exclude=stills/ "$SRC/applications/" "$HUB/applications/"
mkdir -p "$HUB/applications/stills"
rsync -a --delete "$SRC/applications/stills/ultramarine/" "$HUB/applications/stills/ultramarine/"

# The canvas editor.
rsync -a $COMMON "$SRC/canvas/" "$HUB/canvas/"

echo "Synced reveal-v3, applications and canvas into $HUB"
