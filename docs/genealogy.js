// Tolkien genealogy page: slices, cards, search, info panel and zoom containment.
// FEATURE: Tolkien Genealogy — requires d3 v7 and the UMD build of family-chart 0.9.0 (global f3).

const f3 = window.f3;

const GENDER_SYMBOL = { M: '\u2642', F: '\u2640' };
const INFO_CHEVRON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';
const DICTIONARY_BASE = 'https://raw.githubusercontent.com/gennaro-tedesco/mysticon/master';
const DICTIONARY_SOURCES = [
  'tolkien/characters.stardict',
  'tolkien/disambiguation.stardict',
  'tolkien/locations.stardict',
  'tolkien/races.stardict',
  'tolkien/trivia.stardict',
];

const DEFAULT_TREE = { key: 'default', focalName: 'Aragorn', ancestors: 4, descendants: 99, label: 'All families' };
const componentTrees = [];
const houseTrees = [];
const allTrees = [DEFAULT_TREE];
const houseByPerson = new Map();
const componentByPerson = new Map();

const byId = new Map();
const byName = new Map();
const sliceCache = new Map();
const descCache = new Map();
const descRequests = new Map();
const aliasesByPerson = new Map();
let dictionaryEntriesPromise = null;
let chart = null;
let infoToken = 0;

const chartEl = document.querySelector('#FamilyChart');
const searchInput = document.querySelector('#genealogy-search');
const resultsBox = document.querySelector('#search-results');
const treeSelect = document.querySelector('#tree-select');
const treeSelectLabel = document.querySelector('#tree-select-label');
const treeDropdown = document.querySelector('#tree-dropdown');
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
    if (tree.key.startsWith('house:')) {
      for (const id of tree.members) {
        const rels = byId.get(id).rels;
        for (const relativeId of [...(rels.parents || []), ...(rels.spouses || []), ...(rels.children || [])]) {
          if (byId.has(relativeId)) included.add(relativeId);
        }
      }
    }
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
    trees.push({
      key: focalId,
      focalId,
      members: members.sort(),
    });
  }
  return trees.sort((a, b) => b.members.length - a.members.length);
}

const HOUSE_ALIASES = { 'Folk of Marach': 'House of Marach', Haladin: 'House of Haleth' };

function familyNames(person) {
  const raw = person.data.family || '';
  const names = [];
  const add = (name) => {
    if (name && !names.includes(name)) names.push(name);
  };

  for (const match of raw.matchAll(/House of (?:the )?[A-Z\u00c0-\u00dd][\p{L}'\u2019-]*(?:\s+(?:of\s+)?[A-Z\u00c0-\u00dd][\p{L}'\u2019-]*)*/gu)) {
    add(match[0].trim());
  }
  if (names.length) return names;

  for (const part of raw.split(/[;,]/)) {
    const name = part.trim()
      .replace(/^(founded the|descended from the|descended from)\s+/i, '')
      .replace(/\s+family$/i, '')
      .trim();
    if (!name) continue;
    if (HOUSE_ALIASES[name]) {
      add(HOUSE_ALIASES[name]);
      continue;
    }
    const royal = name.match(/royal house of (.+)$/i);
    if (royal) {
      add('House of ' + royal[1].trim());
      continue;
    }
    if (!name.includes(' ') && person.data.race === 'Hobbit') add(name);
  }
  return names;
}

function buildHouseTrees(people) {
  const groups = new Map();
  for (const person of people) {
    for (const name of familyNames(person)) {
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(person);
    }
  }

  const degree = (person) => (person.rels.parents || []).length
    + (person.rels.spouses || []).length + (person.rels.children || []).length;
  const houses = [];
  for (const [name, members] of groups) {
    const focal = members.reduce((best, person) => (degree(person) > degree(best) ? person : best), members[0]);
    const tree = {
      key: 'house:' + name,
      focalId: focal.id,
      members: members.map((m) => m.id).sort(),
      label: name,
    };
    houses.push(tree);
    for (const id of tree.members) {
      if (!houseByPerson.has(id)) houseByPerson.set(id, []);
      houseByPerson.get(id).push(tree);
    }
  }
  return houses.sort((a, b) => a.label.localeCompare(b.label));
}

function centerTree() {
  const svg = chart.svg;
  const svgDim = svg.getBoundingClientRect();
  const tree = chart.store.getTree();
  const main = chart.store.getTreeMainDatum();
  const dim = tree.dim;
  const boundsCenter = { x: dim.width / 2 - dim.x_off, y: dim.height / 2 - dim.y_off };
  const keepsMainVisible = Math.abs(main.x - boundsCenter.x) <= svgDim.width / 2
    && Math.abs(main.y - boundsCenter.y) <= svgDim.height / 2;
  const datum = keepsMainVisible ? boundsCenter : { x: main.x, y: main.y };
  f3.handlers.cardToMiddle({
    datum,
    svg,
    svg_dim: svgDim,
    scale: 1,
    transition_time: chart.store.state.transition_time,
  });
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
    chart.updateTree({ tree_position: 'inherit' });
    centerTree();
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

    const placeholder = data.isPlaceholder === true;
    label.parentElement.classList.toggle('genealogy-card-plain', placeholder);
    if (placeholder) return;

    const button = document.createElement('button');
    button.className = 'genealogy-info-btn';
    button.dataset.info = datum.data.id;
    button.setAttribute('aria-label', 'Character information');
    button.innerHTML = INFO_CHEVRON;
    label.parentElement.appendChild(button);
  });

  chart.updateMainId(mainId);
  chart.updateTree({ initial: false, tree_position: 'inherit' });
  centerTree();
  decorateLinks();
}

function matchesSearchName(name, query) {
  const lowered = normalize(name);
  return lowered.startsWith(query)
    || lowered.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(query));
}

searchInput.addEventListener('input', () => {
  const query = normalize(searchInput.value).replace(/\s+/g, ' ');
  resultsBox.innerHTML = '';
  if (!query) { resultsBox.hidden = true; return; }

  const hits = [...byName.values()].map((person) => {
    if (matchesSearchName(person.data.name, query)) return { person, alias: null };
    const alias = (aliasesByPerson.get(person.id) || [])
      .find((name) => matchesSearchName(name, query));
    return alias ? { person, alias } : null;
  }).filter(Boolean).sort((a, b) => Number(Boolean(a.alias)) - Number(Boolean(b.alias))).slice(0, 20);

  for (const { person, alias } of hits) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'entry-option';
    option.textContent = person.data.name;
    if (alias) {
      const aliasLabel = document.createElement('span');
      aliasLabel.className = 'entry-option-alias';
      aliasLabel.textContent = ' \u00b7 ' + alias;
      option.appendChild(aliasLabel);
    }
    option.addEventListener('click', () => selectPerson(person));
    resultsBox.appendChild(option);
  }
  resultsBox.hidden = hits.length === 0;
});

let selectedTreeKey = DEFAULT_TREE.key;
let activeTreeIndex = 0;

function treeByKey(key) {
  return allTrees.find((tree) => tree.key === key) || DEFAULT_TREE;
}

function markSelectedTree() {
  for (const option of treeDropdown.children) {
    option.setAttribute('aria-selected', String(option.dataset.key === selectedTreeKey));
  }
}

function setTree(key, focalId) {
  const tree = treeByKey(key);
  selectedTreeKey = tree.key;
  treeSelectLabel.textContent = tree.label;
  markSelectedTree();
  renderTree(tree, focalId);
}

function setActiveTree(index) {
  const options = [...treeDropdown.children];
  if (!options.length) return;
  activeTreeIndex = (index + options.length) % options.length;
  options.forEach((option, i) => option.classList.toggle('is-active', i === activeTreeIndex));
  options[activeTreeIndex].scrollIntoView({ block: 'nearest' });
}

function openTreeMenu() {
  treeDropdown.hidden = false;
  treeSelect.setAttribute('aria-expanded', 'true');
  setActiveTree([...treeDropdown.children].findIndex((option) => option.dataset.key === selectedTreeKey));
}

function closeTreeMenu() {
  treeDropdown.hidden = true;
  treeSelect.setAttribute('aria-expanded', 'false');
}

function selectPerson(person) {
  resultsBox.hidden = true;
  const order = familyNames(person);
  const houses = houseByPerson.get(person.id) || [];
  const house = [...houses].sort((a, b) => order.indexOf(b.label) - order.indexOf(a.label))[0];

  if (house) {
    if (selectedTreeKey !== house.key) {
      setTree(house.key, person.id);
      return;
    }
    chart.updateMainId(person.id);
    chart.updateTree({ tree_position: 'inherit' });
    centerTree();
    decorateLinks();
    return;
  }

  const component = componentByPerson.get(person.id);
  if (!component) return;
  if (selectedTreeKey !== DEFAULT_TREE.key) {
    selectedTreeKey = DEFAULT_TREE.key;
    treeSelectLabel.textContent = DEFAULT_TREE.label;
    markSelectedTree();
  }
  renderTree(component, person.id);
}

function loadDictionaryEntries() {
  if (!dictionaryEntriesPromise) {
    dictionaryEntriesPromise = Promise.all(DICTIONARY_SOURCES.map(async (path) => {
      const response = await fetch(`${DICTIONARY_BASE}/${path}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return { path, text: await response.text() };
    })).then((sources) => sources.flatMap(({ path, text }) => text.split(/\r?\n/).flatMap((line) => {
      const tab = line.indexOf('\t');
      if (tab < 0) return [];
      const names = line.slice(0, tab).split('|');
      return [{
        path,
        names,
        search: names.map(normalize),
        body: line.slice(tab + 1),
      }];
    }))).catch(() => []);
  }
  return dictionaryEntriesPromise;
}

function findDictionaryEntry(entries, name) {
  const target = normalize(name);
  const matches = entries.filter((entry) => entry.search.includes(target));
  if (!matches.length) return null;
  const isCharacters = (entry) => entry.path.endsWith('/characters.stardict');
  const isDisambiguation = (entry) => entry.path.endsWith('/disambiguation.stardict');
  return matches.find((entry) => entry.search[0] === target && isCharacters(entry))
    || matches.find((entry) => isCharacters(entry))
    || matches.find((entry) => entry.search[0] === target && !isDisambiguation(entry))
    || matches.find((entry) => !isDisambiguation(entry))
    || matches[0];
}

function dictionaryBodyToText(body) {
  const holder = document.createElement('div');
  holder.innerHTML = body
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<\/(li|tr|p)>/gi, '\n');
  return holder.textContent.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function loadDescription(person) {
  let text = '';
  try {
    const entries = await loadDictionaryEntries();
    const entry = findDictionaryEntry(entries, person.data.name);
    if (entry) text = dictionaryBodyToText(entry.body);
  } catch {
    text = '';
  }

  if (!text) {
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
      text = '';
    }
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
    link = '<div class="info-row"><a class="info-label info-link" href="' + data.tolkienGateway
      + '" target="_blank" rel="noopener">Tolkien Gateway</a></div>';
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
    closeTreeMenu();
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

const [all, dictionaryEntries] = await Promise.all([
  fetch('./tolkien_genealogy.json').then((response) => response.json()),
  loadDictionaryEntries(),
]);
for (const person of all) {
  byId.set(person.id, person);
  byName.set(person.data.name, person);
  const entry = findDictionaryEntry(dictionaryEntries, person.data.name);
  if (!entry) continue;
  const ownName = normalize(person.data.name);
  const aliases = entry.names.filter((name) => normalize(name) !== ownName);
  if (aliases.length) aliasesByPerson.set(person.id, aliases);
}

componentTrees.push(...buildComponentTrees(all));
for (const tree of componentTrees) {
  for (const id of tree.members) componentByPerson.set(id, tree);
}

houseTrees.push(...buildHouseTrees(all));
allTrees.push(...houseTrees);

for (const tree of allTrees) {
  const option = document.createElement('button');
  option.type = 'button';
  option.className = 'entry-option genealogy-tree-option';
  option.dataset.key = tree.key;
  option.setAttribute('role', 'option');
  option.setAttribute('aria-selected', String(tree.key === selectedTreeKey));
  option.textContent = tree.label;
  treeDropdown.appendChild(option);
}
markSelectedTree();

treeSelect.addEventListener('click', () => {
  if (treeDropdown.hidden) openTreeMenu();
  else closeTreeMenu();
});

treeDropdown.addEventListener('click', (event) => {
  const option = event.target.closest('.genealogy-tree-option');
  if (!option) return;
  setTree(option.dataset.key);
  closeTreeMenu();
  treeSelect.focus();
});

treeSelect.addEventListener('keydown', (event) => {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  if (treeDropdown.hidden) openTreeMenu();
  if (event.key === 'ArrowDown') setActiveTree(activeTreeIndex + 1);
  else if (event.key === 'ArrowUp') setActiveTree(activeTreeIndex - 1);
  else if (event.key === 'Home') setActiveTree(0);
  else if (event.key === 'End') setActiveTree(treeDropdown.children.length - 1);
  else {
    const option = treeDropdown.children[activeTreeIndex];
    if (!option) return;
    setTree(option.dataset.key);
    closeTreeMenu();
  }
});

document.addEventListener('pointerdown', (event) => {
  if (!treeDropdown.hidden && !treeSelect.parentElement.contains(event.target)) closeTreeMenu();
});

renderTree(DEFAULT_TREE);
