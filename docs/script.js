const RAW = "https://raw.githubusercontent.com/gennaro-tedesco/mysticon/master";

const ABOUT_TEXT = `
  <p class="drawer-body">Mysticon is a collection of ereader dictionaries for fantasy series. Characters, locations, trivia and much more at your fingertip, while reading your favourite series.</p>
  <ul class="drawer-list">
    <li>Download the relevant dictionary</li>
    <li>Copy it into the appropriate folder on your target device</li>
  </ul>
  <p class="drawer-copyright">&copy; Gennaro Tedesco</p>
`;

// Theme toggle
if (typeof lucide !== "undefined") lucide.createIcons();

const themeBtn = document.getElementById("theme-toggle");
if (themeBtn) {
  themeBtn.addEventListener("click", () => {
    const next =
      document.documentElement.getAttribute("data-theme") === "dark"
        ? "light"
        : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("theme", next);
  });
}

// Mobile nav menu (hamburger, visible at <=640px via CSS)
const navMenuBtn = document.getElementById("nav-menu");
const navLinks = document.getElementById("nav-links");

function closeNavMenu(returnFocus = false) {
  if (!navMenuBtn || !navLinks) return;
  const wasOpen = navLinks.classList.contains("open");
  navLinks.classList.remove("open");
  navMenuBtn.setAttribute("aria-expanded", "false");
  if (returnFocus && wasOpen) navMenuBtn.focus();
}

if (navMenuBtn && navLinks) {
  navMenuBtn.addEventListener("click", () => {
    const open = navLinks.classList.toggle("open");
    navMenuBtn.setAttribute("aria-expanded", String(open));
  });
  navLinks.addEventListener("click", (e) => {
    if (e.target.closest("a, button")) closeNavMenu();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest(".nav-links, #nav-menu")) closeNavMenu();
  });
  window
    .matchMedia("(max-width: 640px)")
    .addEventListener("change", (e) => {
      if (!e.matches) closeNavMenu();
    });
}

// Illustration fade-in once the artwork is available
document.querySelectorAll(".hero-logo, .collections-art").forEach((el) => {
  const img = el.querySelector("img");
  const reveal = () => el.classList.add("is-visible");

  if (!img || img.complete) {
    reveal();
    return;
  }

  img.addEventListener("load", reveal, { once: true });
  img.addEventListener("error", reveal, { once: true });
});

// Drawer (all pages)
const drawer = document.getElementById("drawer");
const drawerOverlay = document.getElementById("drawer-overlay");

function makeFocusTrap(container) {
  function onKeyDown(e) {
    if (e.key !== "Tab") return;
    const focusable = Array.from(
      container.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
  container.addEventListener("keydown", onKeyDown);
  return () => container.removeEventListener("keydown", onKeyDown);
}

let _drawerOpener = null;
let _releaseDrawerTrap = null;

function openDrawer() {
  _drawerOpener = document.activeElement;
  drawer.removeAttribute("aria-hidden");
  drawer.classList.add("open");
  drawerOverlay.classList.add("visible");
  document.getElementById("drawer-close").focus();
  _releaseDrawerTrap = makeFocusTrap(drawer);
}
function closeDrawer() {
  if (_releaseDrawerTrap) {
    _releaseDrawerTrap();
    _releaseDrawerTrap = null;
  }
  drawer.setAttribute("aria-hidden", "true");
  drawer.classList.remove("open");
  drawerOverlay.classList.remove("visible");
  // Opener may be hidden inside a closed mobile nav panel; fall back to the hamburger.
  const opener =
    _drawerOpener && _drawerOpener.offsetParent ? _drawerOpener : navMenuBtn;
  opener?.focus();
  _drawerOpener = null;
}

document
  .querySelector(".drawer-content")
  ?.insertAdjacentHTML("beforeend", ABOUT_TEXT);
document.getElementById("about-btn")?.addEventListener("click", openDrawer);
document.getElementById("drawer-close")?.addEventListener("click", closeDrawer);
drawerOverlay?.addEventListener("click", closeDrawer);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (drawer.classList.contains("open")) closeDrawer();
  else closeNavMenu(true);
});

// Collections page
const grid = document.getElementById("card-grid");
if (grid) (async () => {
  let books;
  try {
    const res = await fetch("collections.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    ({ collections: books } = await res.json());
  } catch {
    const msg = document.createElement("p");
    msg.className = "collections-empty";
    msg.textContent = "Collections could not be loaded.";
    grid.replaceWith(msg);
    return;
  }

  // Fetch a single URL, reporting byte progress via onProgress(loaded, total)
  async function fetchWithProgress(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    if (!res.body) {
      const buf = await res.arrayBuffer();
      onProgress(buf.byteLength, buf.byteLength);
      return new Uint8Array(buf);
    }
    const total = parseInt(res.headers.get("Content-Length") || "0");
    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      if (total) onProgress(loaded, total);
    }
    const out = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  // Trigger a blob download
  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function startDownload(book, btnEl, progressEl, barEl, errorEl) {
    btnEl.classList.add("hidden");
    errorEl.classList.remove("visible");
    progressEl.classList.add("visible");
    barEl.style.width = "0%";

    let succeeded = false;
    try {
      const urls = book.files.map((f) => `${RAW}/${f.path}`);
      const names = book.files.map((f) => f.name);
      const totalFiles = urls.length;
      const fileBuffers = new Array(totalFiles);

      for (let i = 0; i < totalFiles; i++) {
        const baseProgress = (i / totalFiles) * 100;
        fileBuffers[i] = await fetchWithProgress(urls[i], (loaded, total) => {
          const fileProgress = (loaded / total) * (100 / totalFiles);
          barEl.style.width = baseProgress + fileProgress + "%";
        });
      }

      barEl.style.width = "100%";

      if (book.zipName === null) {
        triggerDownload(new Blob([fileBuffers[0]]), names[0]);
      } else {
        const zipInput = {};
        names.forEach((name, i) => {
          zipInput[name] = fileBuffers[i];
        });
        const zipped = fflate.zipSync(zipInput);
        triggerDownload(
          new Blob([zipped], { type: "application/zip" }),
          book.zipName,
        );
      }

      await new Promise((r) => setTimeout(r, 400));
      succeeded = true;
    } catch {
      errorEl.textContent = "Download failed. Please try again.";
      errorEl.classList.add("visible");
    } finally {
      btnEl.classList.remove("hidden");
      progressEl.classList.remove("visible");
      barEl.style.width = "0%";
      if (succeeded) closeModal();
    }
  }

  const canHover = matchMedia("(hover: hover) and (pointer: fine)").matches;
  let panel = null;
  let panelTitle = null;
  let panelAuthor = null;
  let panelTags = null;

  if (canHover) {
    panel = document.createElement("div");
    panel.className = "hover-panel";
    panel.innerHTML = `
      <div class="hover-panel-title"></div>
      <div class="hover-panel-author"></div>
      <div class="hover-panel-tags"></div>
    `;
    document.body.appendChild(panel);

    panelTitle = panel.querySelector(".hover-panel-title");
    panelAuthor = panel.querySelector(".hover-panel-author");
    panelTags = panel.querySelector(".hover-panel-tags");
  }

  // Modal
  const backdrop = document.getElementById("modal-backdrop");
  const modalTitle = backdrop.querySelector(".modal-title");
  const modalAuthor = backdrop.querySelector(".modal-author");
  const modalTags = backdrop.querySelector(".modal-tags");
  const modalDlBtn = document.getElementById("modal-download");
  const progressEl = document.getElementById("modal-progress");
  const barEl = document.getElementById("modal-progress-bar");
  const errorEl = document.getElementById("modal-error");

  let _modalOpener = null;
  let _releaseModalTrap = null;

  function openModal(book) {
    _modalOpener = document.activeElement;
    modalTitle.textContent = book.title;
    modalAuthor.textContent = book.author;
    modalTags.innerHTML = `
      <span class="card-tag">${book.lang}</span>
      <span class="card-tag">${book.format}</span>
    `;
    errorEl.classList.remove("visible");
    modalDlBtn.onclick = () =>
      startDownload(book, modalDlBtn, progressEl, barEl, errorEl);
    backdrop.removeAttribute("aria-hidden");
    backdrop.classList.add("visible");
    document.getElementById("modal-close").focus();
    _releaseModalTrap = makeFocusTrap(document.getElementById("modal"));
  }

  function closeModal() {
    if (_releaseModalTrap) {
      _releaseModalTrap();
      _releaseModalTrap = null;
    }
    backdrop.classList.remove("visible");
    backdrop.setAttribute("aria-hidden", "true");
    _modalOpener?.focus();
    _modalOpener = null;
  }

  document.getElementById("modal-close").addEventListener("click", closeModal);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && backdrop.classList.contains("visible"))
      closeModal();
  });

  const browser = document.getElementById("entry-browser");
  const art = document.querySelector(".collections-art");
  const entrySearch = document.getElementById("entry-search");
  const dropdown = document.getElementById("entry-dropdown");
  const entryPanel = document.getElementById("entry-panel");
  const definition = document.getElementById("entry-definition");
  const backBtn = document.getElementById("entry-back");
  const activeTitle = document.getElementById("entry-active-title");
  const hint = document.getElementById("entry-hint");
  let activeBook = null;
  let browserOpener = null;
  let savedScroll = 0;
  let entries = [];
  let currentFound = [];
  let loadToken = 0;
  const entriesCache = new Map();

  function updateHint() {
    if (!hint) return;
    hint.hidden = !(
      activeBook &&
      !entrySearch.value.trim() &&
      entryPanel.hidden &&
      dropdown.hidden
    );
  }

  function selectEntry(entry) {
    entryPanel.hidden = false;
    updateHint();
    definition.innerHTML = `<h2></h2><div class="entry-body"></div>`;
    definition.querySelector("h2").textContent = entry.names[0];
    definition.querySelector(".entry-body").innerHTML = entry.body;
    definition.scrollTop = 0;
  }

  function showMatches() {
    if (!entries.length) {
      dropdown.hidden = true;
      updateHint();
      return;
    }
    const query = entrySearch.value.trim().toLocaleLowerCase();
    if (!query) {
      dropdown.hidden = true;
      dropdown.replaceChildren();
      entryPanel.hidden = true;
      updateHint();
      return;
    }
    const matchesQuery = (searchName) =>
      searchName.lowered.startsWith(query) ||
      searchName.words.some((word) => word.startsWith(query));
    currentFound = entries.flatMap((entry) => {
      const primaryMatch = matchesQuery(entry.search[0]);
      const alias = primaryMatch
        ? undefined
        : entry.search.slice(1).find(matchesQuery)?.text;
      return primaryMatch || alias ? [{ entry, primaryMatch, alias }] : [];
    });
    dropdown.replaceChildren();
    dropdown.hidden = false;
    entryPanel.hidden = true;
    updateHint();
    const fragment = document.createDocumentFragment();
    currentFound.forEach(({ entry, primaryMatch, alias }, index) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "entry-option";
      option.dataset.index = index;
      option.textContent = entry.duplicate
        ? `${entry.names[0]} · ${entry.sourceLabel}`
        : entry.names[0];
      if (!primaryMatch && alias) {
        const aliasLabel = document.createElement("span");
        aliasLabel.className = "entry-option-alias";
        aliasLabel.textContent = ` · ${alias}`;
        option.appendChild(aliasLabel);
      }
      fragment.appendChild(option);
    });
    dropdown.appendChild(fragment);
    if (!currentFound.length) {
      const empty = document.createElement("div");
      empty.className = "entry-dropdown-empty";
      empty.textContent = "No matching entries.";
      dropdown.appendChild(empty);
    }
  }

  definition.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="bword://"]');
    if (!link) return;
    e.preventDefault();
    let reference;
    try {
      reference = decodeURIComponent(link.getAttribute("href").slice(8));
    } catch {
      return;
    }
    const separator = reference.indexOf(".stardict?");
    const source = separator < 0 ? null : reference.slice(0, separator + 9);
    const target = separator < 0 ? reference : reference.slice(separator + 10);
    const targetLowered = target.toLocaleLowerCase();
    const exact = entries.find((entry) =>
      (!source || entry.source.endsWith(`/${source}`)) &&
      entry.search.some((searchName) => searchName.lowered === targetLowered),
    );
    entrySearch.value = target;
    if (exact) {
      selectEntry(exact);
      dropdown.hidden = true;
    } else {
      showMatches();
    }
    entrySearch.focus();
  });

  async function openBrowser(book) {
    const token = ++loadToken;
    browserOpener = document.activeElement;
    activeBook = book;
    entries = [];
    currentFound = [];
    entrySearch.value = "";
    dropdown.replaceChildren();
    dropdown.hidden = true;
    entryPanel.hidden = true;
    panel?.classList.remove("visible");
    art.classList.add("browsing");
    browser.classList.add("open");
    if (!document.body.classList.contains("browser-open")) {
      savedScroll = window.scrollY;
    }
    document.body.classList.add("browser-open");
    if (activeTitle) activeTitle.textContent = book.title;
    if (hint) hint.textContent = `Type to search entries in ${book.title}.`;
    updateHint();
    browser.setAttribute("aria-hidden", "false");
    entrySearch.focus();
    try {
      if (entriesCache.has(book.title)) {
        entries = entriesCache.get(book.title);
      } else {
        const sources = await Promise.all(book.sources.map(async (path) => {
          const response = await fetch(`${RAW}/${path}`);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return { path, text: await response.text() };
        }));
        if (token !== loadToken || activeBook !== book) return;
        entries = sources.flatMap(({ path, text }) => text.split(/\r?\n/).flatMap((line) => {
          const tab = line.indexOf("\t");
          return tab < 0 ? [] : [{
            names: line.slice(0, tab).split("|"),
            body: line.slice(tab + 1),
            source: path,
          }];
        })).sort((a, b) => a.names[0].localeCompare(b.names[0]));
        const nameCounts = new Map();
        for (const entry of entries) {
          nameCounts.set(entry.names[0], (nameCounts.get(entry.names[0]) || 0) + 1);
        }
        for (const entry of entries) {
          entry.duplicate = nameCounts.get(entry.names[0]) > 1;
          entry.sourceLabel = entry.source.split("/").pop().replace(".stardict", "");
          entry.search = entry.names.map((name) => {
            const lowered = name.toLocaleLowerCase();
            return { text: name, lowered, words: lowered.split(/[^\p{L}\p{N}]+/u) };
          });
        }
        entriesCache.set(book.title, entries);
      }
      if (token !== loadToken || activeBook !== book) return;
      showMatches();
    } catch {
      if (token === loadToken && activeBook === book) {
        entryPanel.hidden = false;
        definition.textContent = "Entries could not be loaded.";
        updateHint();
      }
    }
  }

  function closeBrowser(deferFocus = false) {
    loadToken++;
    activeBook = null;
    entries = [];
    currentFound = [];
    dropdown.hidden = true;
    entryPanel.hidden = true;
    const opener = browserOpener;
    browserOpener = null;
    browser.classList.remove("open");
    document.body.classList.remove("browser-open");
    if (activeTitle) activeTitle.textContent = "";
    updateHint();
    // Move focus out before aria-hidden, or it can be blocked while a
    // descendant (back button / search input) still holds focus.
    if (!deferFocus) {
      opener?.focus({ preventScroll: true });
    } else if (browser.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    browser.setAttribute("aria-hidden", "true");
    art.classList.remove("browsing");
    // Hiding the panel clamped the scroll offset to 0 on short viewports
    // where the list overflows; restore it now the panel is back.
    requestAnimationFrame(() => window.scrollTo(0, savedScroll));
    if (deferFocus) {
      setTimeout(() => {
        if (document.activeElement === document.body) opener?.focus();
      }, 0);
    }
  }

  entrySearch.addEventListener("input", showMatches);
  backBtn?.addEventListener("click", () => closeBrowser());
  dropdown.addEventListener("click", (e) => {
    const option = e.target.closest(".entry-option");
    const entry = option && currentFound[Number(option.dataset.index)]?.entry;
    if (!entry) return;
    entrySearch.value = entry.names[0];
    selectEntry(entry);
    dropdown.hidden = true;
    entrySearch.focus();
  });
  document.addEventListener("pointerdown", (e) => {
    if (activeBook && !browser.contains(e.target)) closeBrowser(true);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && activeBook) closeBrowser();
  });

  const cardEntries = [];
  books.forEach((book) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.setAttribute("aria-label", `${book.sources ? "Browse" : "Download options for"} ${book.title}`);
    card.innerHTML = `<span class="card-title">${book.title}</span>`;

    card.addEventListener("click", () => book.sources ? openBrowser(book) : openModal(book));

    const row = document.createElement("div");
    row.className = "card-row";
    const download = document.createElement("button");
    download.type = "button";
    download.className = "card-download";
    download.setAttribute("aria-label", `Download ${book.title}`);
    download.innerHTML = '<i data-lucide="download" aria-hidden="true"></i>';
    download.addEventListener("click", () => openModal(book));
    row.append(card, download);
    if (canHover) {
      row.addEventListener("mouseenter", () => {
        panel.classList.remove("visible");
        panel.classList.add("reset");

        panelTitle.textContent = book.title;
        panelAuthor.textContent = book.author;
        panelTags.innerHTML = `
          <span class="card-tag">${book.lang}</span>
          <span class="card-tag">${book.format}</span>
        `;

        panel.offsetHeight;

        const gridRect = grid.getBoundingClientRect();
        panel.style.top =
          gridRect.top + (gridRect.height - panel.offsetHeight) / 2 + "px";

        panel.classList.remove("reset");
        panel.classList.add("visible");
      });

      row.addEventListener("mouseleave", () =>
        panel.classList.remove("visible"),
      );
    }
    cardEntries.push({ el: row, book });
    grid.appendChild(row);
  });
  if (typeof lucide !== "undefined") lucide.createIcons();

  const searchInput = document.getElementById("collection-search");
  const emptyEl = document.getElementById("collections-empty");

  searchInput?.addEventListener("input", () => {
    const query = searchInput.value.trim().toLowerCase();
    let visible = 0;

    cardEntries.forEach(({ el, book }) => {
      const match = book.title.toLowerCase().includes(query);
      el.hidden = !match;
      if (match) visible++;
    });

    emptyEl.hidden = visible > 0;
    grid.scrollTop = 0;
    if (panel) panel.classList.remove("visible");
  });
})();
