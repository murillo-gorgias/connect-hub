# Connect Hub

A home for the Gorgias Connect 2027 identity: its pages and tools. The homepage is a grid of tiles. Each tile opens a live page hosted in this repo, or shows "To be created" until the page exists.

**Live:** https://murillo-gorgias.github.io/connect-hub/

These are works in progress, shared for review.

## What is in here

- `index.html`, `hub.css`, `hub.js`: the homepage. Built from the design hub's homepage, in the Connect colours.
- `projects.js`: the list of tiles, in the order they show.
- `thumbs/`: the tile images, 1600 x 1000 px.
- `assets/`: the homepage's fonts, logo and icon.
- `reveal-v3/`: the reveal page. The canvas also loads its scripts, shaders, shapes and fonts.
- `applications/`: the event asset mockups.
- `canvas/`: the canvas editor.
- `sync.sh`: copies the three pages in from the project folder this repo sits in.

## Update a page

The pages are made in the project folder around this repo, in `../current/glass/`. Change them there, then:

```bash
./sync.sh
git add -A && git commit -m "Update the pages" && git push
```

## Add a tile

1. Put the page's files in a folder at the top of this repo, with an `index.html` inside. Or use a full address, for a page hosted elsewhere (the Figma file, for example).
2. Save a tile image in `thumbs/` at 1600 x 1000 px.
3. Add or fill in an entry in `projects.js`. A tile without `href` shows as "To be created".

## Run it locally

```bash
python3 -m http.server 8798
# then open http://localhost:8798
```
