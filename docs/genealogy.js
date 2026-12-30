// Tolkien genealogy page: slices, cards, search, info panel and zoom containment.
// FEATURE: Tolkien Genealogy — requires d3 v7 and the UMD build of family-chart 0.9.0 (global f3).

const f3 = window.f3;

const GENDER_SYMBOL = { M: '\u2642', F: '\u2640' };
const INFO_CHEVRON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

const DEFAULT_TREE = { key: 'default', focalName: 'Aragorn', ancestors: 4, descendants: 99, label: 'All families' };
const componentTrees = [];
const allTrees = [DEFAULT_TREE];

const byId = new Map();
const byName = new Map();
const sliceCache = new Map();
const descCache = new Map();
const descRequests = new Map();
let chart = null;
let infoToken = 0;

const chartEl = document.querySelector('#FamilyChart');
const searchInput = document.querySelector('#genealogy-search');
const resultsBox = document.querySelector('#search-results');
const treeSelect = document.querySelector('#tree-select');
const infoDrawer = document.querySelector('#info-drawer');
const infoOverlay = document.querySelector('#info-overlay');
const infoContent = document.querySelector('#info-content');
let infoOpener = null;

function normalize(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\u00f8/g, 'o').replace(/\u00e6/g, 'ae').replace(/\u00df/g, 'ss')
    .toLowerCase().trim();
}

function defaultMembers(focal, tree) {
  const included = new Set([focal.id]);

  const walk = (startId, key, depth) => {
    let frontier = [startId];
    for (let level = 0; level < depth && frontier.length; level++) {
      const next = [];
      for (const id of frontier) {
        for (const rel of byId.get(id).rels[key] || []) {
          if (!included.has(rel)) { included.add(rel); next.push(rel); }
        }
      }
      frontier = next;
    }
  };
  walk(focal.id, 'parents', tree.ancestors);
  walk(focal.id, 'children', tree.descendants);

  const spouses = new Set();
  for (const id of [...included]) {
    for (const spouse of byId.get(id).rels.spouses || []) {
      included.add(spouse);
      spouses.add(spouse);
    }
  }
  for (const id of spouses) {
    for (const parent of byId.get(id).rels.parents || []) included.add(parent);
  }
  return included;
}

function sliceFor(tree) {
  if (sliceCache.has(tree.key)) return sliceCache.get(tree.key);

  let included;
  let focalId;
  if (tree.members) {
    included = new Set(tree.members);
    focalId = tree.focalId;
  } else {
    const focal = byName.get(tree.focalName) || byId.get(componentTrees[0].focalId);
    included = defaultMembers(focal, tree);
    focalId = focal.id;
  }

  const keep = (ids) => (ids || []).filter((id) => included.has(id));
  const data = [...included].map((id) => {
    const person = byId.get(id);
    return {
      id: person.id,
      data: person.data,
      rels: {
        parents: keep(person.rels.parents),
        spouses: keep(person.rels.spouses),
        children: keep(person.rels.children),
      },
    };
  });

  const result = { data, focalId };
  sliceCache.set(tree.key, result);
  return result;
}

function buildComponentTrees(people) {
  const adjacency = new Map(people.map((person) => [person.id, new Set()]));
  for (const person of people) {
    for (const key of ['parents', 'spouses', 'children']) {
      for (const rel of person.rels[key] || []) {
        if (!adjacency.has(rel)) continue;
        adjacency.get(person.id).add(rel);
        adjacency.get(rel).add(person.id);
      }
    }
  }

  const seen = new Set();
  const trees = [];
  for (const person of people) {
    if (seen.has(person.id)) continue;
    const stack = [person.id];
    const members = [];
    seen.add(person.id);
    while (stack.length) {
      const id = stack.pop();
      members.push(id);
      for (const next of adjacency.get(id)) {
        if (!seen.has(next)) { seen.add(next); stack.push(next); }
      }
    }
    const focalId = members.reduce((best, id) => (
      adjacency.get(id).size > adjacency.get(best).size ? id : best
    ), members[0]);
    const focal = byId.get(focalId);
    const raw = focal.data.family || focal.data.people || '';
    const house = raw.split(/[;,(]/)[0].replace(/^founded the /i, '').trim();
    trees.push({
      key: focalId,
      focalId,
      members: members.sort(),
      label: house ? house + ' \u2014 ' + focal.data.name : focal.data.name,
    });
  }
  return trees.sort((a, b) => b.members.length - a.members.length);
}

function decorateLinks() {
  for (const path of chartEl.querySelectorAll('.links_view path.link')) {
    const link = path.__data__;
    if (!link) continue;
    path.classList.toggle('link-spouse', link.spouse === true);
  }
}

function renderTree(tree, focalIdOverride) {
  const { data, focalId } = sliceFor(tree);
  const mainId = focalIdOverride || focalId;
  chartEl.innerHTML = '';

  chart = f3.createChart('#FamilyChart', data)
    .setTransitionTime(600)
    .setCardXSpacing(250)
    .setCardYSpacing(150)
    .setShowSiblingsOfMain(true);

  const cardHtml = chart.setCardHtml();

  cardHtml.setOnCardClick((e, datum) => {
    if (!datum.data.data.name) return;
    chart.updateMainId(datum.data.id);
    chart.updateTree({ tree_position: 'main_to_middle' });
    decorateLinks();
  });

  cardHtml.setOnCardUpdate(function (datum) {
    const label = this.querySelector('.card-label');
    if (!label) return;
    const data = datum.data.data;

    if (!data.name) {
      this.style.display = 'none';
      const card = this.closest('.card');
      if (card) card.style.visibility = 'hidden';
      label.innerHTML = '';
      return;
    }

    const sub = [data.race, GENDER_SYMBOL[data.gender]].filter(Boolean).join(' \u00b7 ');
    label.innerHTML = '<span class="genealogy-card-name" title="'
      + data.name.replace(/"/g, '&quot;') + '">' + data.name + '</span>'
      + (sub ? '<span class="genealogy-card-sub">' + sub + '</span>' : '');

    const button = document.createElement('button');
    button.className = 'genealogy-info-btn';
    button.dataset.info = datum.data.id;
    button.setAttribute('aria-label', 'Character information');
    button.innerHTML = INFO_CHEVRON;
    label.parentElement.appendChild(button);
  });

  chart.updateMainId(mainId);
  chart.updateTree({ initial: true });
  decorateLinks();
}

function matches(person, query) {
  return normalize(person.data.name).startsWith(query);
}

searchInput.addEventListener('input', () => {
  const query = normalize(searchInput.value).replace(/\s+/g, ' ');
  resultsBox.innerHTML = '';
  if (!query) { resultsBox.hidden = true; return; }

  const hits = [...byName.values()].filter((person) => matches(person, query)).slice(0, 20);
  for (const person of hits) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'entry-option';
    option.textContent = person.data.name;
    option.addEventListener('click', () => selectPerson(person));
    resultsBox.appendChild(option);
  }
  resultsBox.hidden = hits.length === 0;
});

function treeContains(tree, personId) {
  if (tree.members) return tree.members.includes(personId);
  return sliceFor(tree).data.some((entry) => entry.id === personId);
}

function selectPerson(person) {
  resultsBox.hidden = true;
  const tree = allTrees.find((candidate) => treeContains(candidate, person.id));
  if (!tree) return;

  if (treeSelect.value !== tree.key) {
    treeSelect.value = tree.key;
    renderTree(tree, person.id);
    return;
  }
  chart.updateMainId(person.id);
  chart.updateTree({ tree_position: 'main_to_middle' });
  decorateLinks();
}

async function loadDescription(person) {
  let text = '';
  try {
    const title = decodeURIComponent(person.data.tolkienGateway.split('/wiki/')[1] || '');
    const api = 'https://tolkiengateway.net/w/api.php?action=query&prop=extracts&explaintext=1'
      + '&exintro=1&format=json&origin=*&titles=' + encodeURIComponent(title);
    const json = await fetch(api).then((response) => response.json());
    const page = Object.values(json.query.pages)[0] || {};
    const paragraph = (page.extract || '').split('\n\n')
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .find((part) => part.length > 40);
    text = paragraph ? paragraph.replace(/\[\d+\]/g, '') : '';
  } catch {
    return '';
  }
  descCache.set(person.id, text);
  return text;
}

function fetchDescription(person) {
  if (descCache.has(person.id)) return Promise.resolve(descCache.get(person.id));
  if (descRequests.has(person.id)) return descRequests.get(person.id);

  const request = loadDescription(person);
  descRequests.set(person.id, request);
  request.finally(() => descRequests.delete(person.id));
  return request;
}

function openInfo(person) {
  const data = person.data;
  const dates = [data.birth, data.death].filter(Boolean).join(' \u2013 ');

  const cells = [
    ['Race', [data.race, GENDER_SYMBOL[data.gender]].filter(Boolean).join(' ')],
    ['Birth \u2013 Death', dates],
  ];

  let table = '';
  if (cells.some(([, value]) => value)) {
    table = '<div class="info-table">'
      + cells.map(([label]) => '<span class="info-label">' + label + '</span>').join('')
      + cells.map(([, value]) => '<span class="info-value">' + value + '</span>').join('')
      + '</div>';
  }

  let link = '';
  if (data.tolkienGateway) {
    link = '<div class="info-row"><span class="info-label">Tolkien Gateway</span>'
      + '<span class="info-value"><a href="' + data.tolkienGateway
      + '" target="_blank" rel="noopener">' + data.tolkienGateway + '</a></span></div>';
  }

  infoContent.innerHTML = '<h2 class="drawer-title" id="info-heading-el">' + data.name + '</h2>'
    + table + '<div class="info-desc" id="info-desc"></div>' + link;

  const desc = infoContent.querySelector('#info-desc');
  infoToken += 1;
  const token = infoToken;

  infoOpener = document.activeElement;
  infoDrawer.removeAttribute('aria-hidden');
  infoDrawer.classList.add('open');
  infoOverlay.classList.add('visible');
  document.querySelector('#info-close').focus();

  if (!data.tolkienGateway) return;
  fetchDescription(person).then((description) => {
    if (!description || token !== infoToken) return;
    desc.textContent = description;
  });
}

function closeInfo() {
  if (!infoDrawer.classList.contains('open')) return;
  infoToken += 1;
  infoDrawer.setAttribute('aria-hidden', 'true');
  infoDrawer.classList.remove('open');
  infoOverlay.classList.remove('visible');
  infoOpener?.focus();
}

document.querySelector('#info-close').addEventListener('click', closeInfo);
infoOverlay.addEventListener('click', closeInfo);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeInfo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && ['+', '-', '=', '0', '_'].includes(event.key)) {
    event.preventDefault();
  }
});

window.addEventListener('wheel', (event) => {
  if (event.ctrlKey || event.metaKey || chartEl.contains(event.target)) event.preventDefault();
}, { capture: true, passive: false });
window.addEventListener('gesturestart', (event) => event.preventDefault(), { capture: true, passive: false });
window.addEventListener('gesturechange', (event) => event.preventDefault(), { capture: true, passive: false });
window.addEventListener('touchmove', (event) => {
  if (event.touches.length > 1) event.preventDefault();
}, { capture: true, passive: false });

chartEl.addEventListener('click', (event) => {
  const button = event.target.closest('[data-info]');
  if (!button) return;
  event.stopPropagation();
  openInfo(byId.get(button.dataset.info));
}, true);

const all = await fetch('./tolkien_genealogy.json').then((response) => response.json());
for (const person of all) {
  byId.set(person.id, person);
  byName.set(person.data.name, person);
}

componentTrees.push(...buildComponentTrees(all));
allTrees.push(...componentTrees);

for (const tree of allTrees) {
  const option = document.createElement('option');
  option.value = tree.key;
  option.textContent = tree.label;
  treeSelect.appendChild(option);
}
treeSelect.addEventListener('change', () => {
  renderTree(allTrees.find((tree) => tree.key === treeSelect.value) || DEFAULT_TREE);
});

renderTree(DEFAULT_TREE);
