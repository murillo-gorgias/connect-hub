/*
  The tiles on the Connect Hub homepage, in the order they show.

  To add a page:
    1. Put its files in a folder at the top of this repo, with an index.html inside.
    2. Save a tile image in thumbs/, 1600 x 1000 px (16:10).
    3. Add an entry below, where it should sit in the grid.

  Fields:
    title        Short name shown on the tile.
    description  One or two sentences. Longer text is cut off after three lines.
    kind         A one-word label, for example "Page" or "Tool".
    href         The page's folder, ending in a slash, or a full address. Leave it out while the page is not ready.
    image        Path to the tile image. Leave it out while the page is not ready.

  A tile without href shows as "To be created" and opens nothing.
*/
window.HUB_PROJECTS = [
  {
    title: 'Reveal page',
    description:
      'The scroll-driven concept page. The glass Gorgias symbol turns into each city landmark, then back.',
    kind: 'Page',
    href: 'reveal-v3/',
    image: 'thumbs/reveal.png',
  },
  {
    title: 'Applications',
    description:
      'The design on event assets: stage screen, roll-up banners, badge, bag, poster and notebook, three ways.',
    kind: 'Mockups',
    href: 'applications/',
    image: 'thumbs/applications.png',
  },
  {
    title: 'Figma file',
    description: 'The Connect 2027 design file in Figma.',
    kind: 'Figma',
    href: 'https://www.figma.com/design/mVhbXBJEUgIxUBkZf6AR0k/Gorgias-Connect-2027?node-id=109-13821',
    image: 'thumbs/figma.png',
  },
  {
    title: 'Event landing page',
    description: 'The landing page where people apply to attend.',
    kind: 'Page',
  },
  {
    title: 'Canvas editor',
    description:
      'Lay out the key visual on any format by hand, then export the whole art or its layers for Figma. Works on a desktop.',
    kind: 'Tool',
    href: 'canvas/',
    image: 'thumbs/canvas.png',
  },
];
