/* Draws the tile grid on the Connect Hub homepage from the list in projects.js, in the list's order. */
(function () {
  'use strict';

  var REQUIRED_FIELDS = ['title', 'description', 'kind'];
  var ASTERISK = '✳︎';
  var SOON = 'To be created';

  var grid = document.getElementById('grid');
  var count = document.getElementById('count');
  var message = document.getElementById('message');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function showMessage(text) {
    message.textContent = text;
    message.hidden = false;
  }

  function filled(value) {
    return typeof value === 'string' && value.trim() !== '';
  }

  /* Returns what is wrong with an entry, or an empty string when it is complete. */
  function problemWith(project) {
    if (!project || typeof project !== 'object') return 'it is not an object';
    var missing = REQUIRED_FIELDS.filter(function (field) { return !filled(project[field]); });
    if (missing.length) return 'missing ' + missing.join(', ');
    if (filled(project.href) && !filled(project.image)) return 'a tile with href needs an image';
    return '';
  }

  function picture(project) {
    var frame = el('div', 'tile-img');
    if (!filled(project.href)) {
      frame.appendChild(el('span', 'label', SOON));
      return frame;
    }
    var image = el('img');
    image.src = project.image;
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', function () { frame.classList.add('is-missing'); });
    frame.appendChild(image);
    return frame;
  }

  function tile(project) {
    var ready = filled(project.href);
    var item = el('li');
    var card = el(ready ? 'a' : 'div', ready ? 'tile' : 'tile is-soon');
    if (ready) {
      card.href = project.href;
      card.target = '_blank';
      card.rel = 'noopener';
    }

    var body = el('div', 'tile-body');
    var label = el('div', 'label');
    label.appendChild(el('b', '', ASTERISK));
    label.appendChild(document.createTextNode(' ' + project.kind + (ready ? '' : ' · ' + SOON)));
    body.appendChild(label);
    body.appendChild(el('h3', '', project.title));
    body.appendChild(el('p', '', project.description));

    card.appendChild(picture(project));
    card.appendChild(body);
    item.appendChild(card);
    return item;
  }

  function render(projects) {
    if (!Array.isArray(projects)) {
      showMessage('The page list did not load. Check projects.js.');
      return;
    }
    var valid = projects.filter(function (project, index) {
      var problem = problemWith(project);
      if (problem) console.error('projects.js: entry ' + (index + 1) + ' was skipped, ' + problem + '.');
      return !problem;
    });
    if (!valid.length) {
      showMessage('No pages here yet.');
      return;
    }
    valid.forEach(function (project) { grid.appendChild(tile(project)); });
    count.textContent = valid.length + (valid.length === 1 ? ' page' : ' pages');
  }

  render(window.HUB_PROJECTS);
})();
