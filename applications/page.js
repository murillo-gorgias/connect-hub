// Connect applications: the colour set switch. Each set has its own folder of stills (stills/<set>/), drawn by
// studio/studio.html. The few colours the page itself draws (title ink, straps, stars) come from the same sets:
// values copied from reveal v3, palettes.js.
(function () {
  'use strict';
  const SETS = {
    cobalt: { name: 'Cobalt', glass: ['#1FB8FF', '#1E7BFF', '#3D8CFF', '#5FD8FF', '#FF8456', '#FFC35C'], ink: ['#36405A', '#38558F', '#2E4552'] },
    prism: { name: 'Prism', glass: ['#00CFFF', '#0A66FF', '#1F4DFF', '#00E5B5', '#FF2D6F', '#FFD12E'], ink: ['#2E3440', '#2F4672', '#264A4E'] },
    ultramarine: { name: 'Ultramarine', glass: ['#3388FF', '#1446F0', '#2F6BFF', '#00B8F5', '#8BE6FF', '#FFC846'], ink: ['#2A3460', '#2A4AA0', '#253E63'] },
    lagoon: { name: 'Lagoon', glass: ['#12BEF2', '#1A7FFF', '#00CFC4', '#5CF0C9', '#FFE16A', '#FF9455'], ink: ['#2F3E4A', '#2D5A7A', '#24504F'] },
  };
  // Ultramarine was picked on 2026-12-17. While LOCKED names a set, the page always shows it and the switch stays
  // hidden. Set LOCKED to null, and remove `hidden` from .sets in index.html, to bring the switch back.
  const LOCKED = 'ultramarine';
  const STORE = 'connect-applications-set';
  const root = document.documentElement;
  const buttons = [...document.querySelectorAll('.sets button')];
  const label = document.getElementById('set-name');
  const stills = [...document.querySelectorAll('img[data-still]')];

  function show(id) {
    const set = SETS[id];
    if (!set) return;
    root.dataset.set = id;
    set.glass.forEach((colour, i) => root.style.setProperty(`--dye-${i + 1}`, colour));
    set.ink.forEach((colour, i) => root.style.setProperty(`--ink-${i + 1}`, colour));
    for (const img of stills) img.src = `stills/${id}/${img.dataset.still}.webp`;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.set === id));
    label.textContent = set.name;
    if (!LOCKED) try { localStorage.setItem(STORE, id); } catch (error) { /* private browsing: the choice is not kept */ }
  }

  for (const button of buttons) button.addEventListener('click', () => show(button.dataset.set));
  addEventListener('keydown', (event) => {
    if (LOCKED || event.metaKey || event.ctrlKey || event.altKey) return;
    const id = Object.keys(SETS)[Number(event.key) - 1];
    if (id) show(id);
  });

  const fromAddress = new URLSearchParams(location.hash.slice(1)).get('set');
  let saved = null;
  try { saved = localStorage.getItem(STORE); } catch (error) { saved = null; }
  const first = LOCKED || (SETS[fromAddress] ? fromAddress : SETS[saved] ? saved : 'cobalt');
  show(first);
})();
