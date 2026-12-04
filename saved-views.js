import { surfaces } from "./math.js";
import { MATERIAL_MODES, MATERIAL_MODE_LABELS } from "./materials.js";
import { BACKGROUND_IDS } from "./backgrounds.js";

const storageKey = "minimalSurfaceNamedViewsV1";
const vector = (items, size) => Array.isArray(items) && items.length === size
  && items.every(value => Number.isFinite(value) && Math.abs(value) < 1e6);
const range = items => vector(items, 2) && items[0] <= items[1];

const nameMotifs = {
  space: ["Mondfalter", "Kometenschweif", "Sternenband", "Umlaufbahn"],
  park: ["Blattwirbel", "Weidenbogen", "Blütenkelch", "Flügelschlag"],
  mountains: ["Gipfelgrat", "Felsbogen", "Gletscherfalte", "Bergkristall"],
  aurora: ["Polarwirbel", "Lichtschleier", "Himmelsbogen", "Nachtfalter"],
  theater: ["Maskenspiel", "Vorhangfalte", "Pirouette", "Kulissentanz"],
  desert: ["Dünenwelle", "Sandwirbel", "Wüstenrose", "Sichelmond"]
};
export const suggestViewName = (entry, taken) => {
  const motifs = nameMotifs[entry.background];
  const candidates = motifs.flatMap(motif => [motif, motif + " in " + MATERIAL_MODE_LABELS[entry.materialMode]]);
  const available = candidates.filter(title => !taken.has(title));
  if (available.length) return available[Math.floor(Math.random() * available.length)];
  const base = candidates[1];
  let number = 2;
  while (taken.has(base + " " + number)) number++;
  return base + " " + number;
};

export const isSavedView = entry => {
  if (entry?.version !== 1 || typeof entry.name !== "string" || !entry.name.trim()
    || entry.name.length > 80) return false;
  const surface = surfaces.find(item => item.name === entry.surface);
  if (!surface || !MATERIAL_MODES.includes(entry.materialMode) || !BACKGROUND_IDS.includes(entry.background)) return false;
  if (!entry.parameters || typeof entry.parameters !== "object" || Array.isArray(entry.parameters)) return false;
  const specs = Object.entries(surface.parameters || {});
  if (Object.keys(entry.parameters).length !== specs.length || !specs.every(([key, spec]) => {
    const value = entry.parameters[key];
    return Number.isFinite(value) && value >= spec.min && value <= spec.max;
  })) return false;
  const view = entry.view;
  return range(entry.domain?.uRange) && range(entry.domain?.vRange)
    && ["x", "y", "z"].every(key => Number.isFinite(entry.position?.[key]) && Math.abs(entry.position[key]) <= 1.5)
    && Number.isFinite(entry.hammerFactor) && entry.hammerFactor >= 0 && entry.hammerFactor <= 2
    && vector(view?.camera, 3) && vector(view.target, 3)
    && vector(view.orientation, 4) && Math.abs(Math.hypot(...view.orientation) - 1) < 1e-5;
};

export const shareUrl = ({ preview, ...entry }, href) => {
  const source = new URL(href);
  const localHost = ["appassets.androidplatform.net", "localhost", "127.0.0.1", "[::1]"].includes(source.hostname);
  const url = localHost ? new URL("https://eb58.github.io/Non-Orientable-Minimal-Surfaces/") : source;
  url.search = "";
  url.hash = new URLSearchParams({ view: JSON.stringify(entry) }).toString();
  return url.href;
};

export const readSharedView = hash => {
  if (!hash.startsWith("#view=")) return null;
  if (hash.length <= 12000) {
    const entry = JSON.parse(new URLSearchParams(hash.slice(1)).get("view"));
    if (isSavedView(entry)) return entry;
  }
  throw new Error("Ungültiger Ansichtslink");
};

export const createViewLibrary = ({ capture, capturePreview, restore }) => {
  const dialog = document.querySelector("#view-library");
  const toggle = document.querySelector("#library-toggle");
  const form = document.querySelector("#view-form");
  const name = document.querySelector("#view-name");
  const collection = document.querySelector("#library-collection");
  const list = document.querySelector("#view-list");
  const template = document.querySelector("#view-card");
  const status = document.querySelector("#view-status");
  const linkField = document.querySelector("#view-link");
  const report = message => { status.textContent = message; };
  const readEntries = () => JSON.parse(localStorage.getItem(storageKey) || "[]").filter(isSavedView);
  let draft;
  let importedName = "";
  const proposed = new Set();
  const suggest = () => {
    let entries = [];
    try { entries = readEntries(); } catch { /* Die Namenswahl funktioniert auch offline ohne Speicher. */ }
    const taken = new Set([...proposed, ...entries.map(entry => entry.name), name.value.trim()]);
    name.value = suggestViewName(draft, taken);
    proposed.add(name.value);
  };
  document.querySelector("#suggest-name").addEventListener("click", suggest);
  const showPrint = (print, entry) => {
    print.style.backgroundImage = 'url("./backgrounds/background-' + entry.background + '.png")';
    const img = print.querySelector("img");
    img.hidden = !entry.preview?.startsWith?.("data:image/");
    if (!img.hidden) img.src = entry.preview;
  };
  const share = async entry => {
    linkField.hidden = true;
    linkField.value = shareUrl(entry, location.href);
    try {
      await navigator.clipboard.writeText(linkField.value);
      report("Link für „" + entry.name + "“ kopiert.");
    } catch {
      linkField.hidden = false;
      linkField.focus();
      linkField.select();
      report("Link zum Kopieren markiert.");
    }
  };
  const remove = entry => {
    if (!window.confirm("„" + entry.name + "“ aus der Sammlung löschen?")) return;
    try {
      const entries = readEntries().filter(item => item.name !== entry.name);
      localStorage.setItem(storageKey, JSON.stringify(entries));
      refresh();
      (list.querySelector("button") || name).focus();
      report("„" + entry.name + "“ gelöscht.");
    } catch { report("Die Ansicht konnte nicht gelöscht werden."); }
  };
  const createCard = entry => {
    const card = template.content.firstElementChild.cloneNode(true);
    const open = card.querySelector(".view-open");
    showPrint(card.querySelector(".view-print"), entry);
    card.querySelector("strong").textContent = entry.name;
    card.querySelector("small").textContent = entry.surface + " · " + MATERIAL_MODE_LABELS[entry.materialMode];
    open.setAttribute("aria-label", "„" + entry.name + "“ öffnen");
    open.addEventListener("click", () => {
      restore(entry);
      dialog.close();
    });
    card.querySelector(".view-share").addEventListener("click", () => share(entry));
    const trash = card.querySelector(".view-delete");
    trash.title = "„" + entry.name + "“ löschen";
    trash.setAttribute("aria-label", trash.title);
    trash.addEventListener("click", () => remove(entry));
    return card;
  };
  const refresh = () => {
    const entries = readEntries();
    list.replaceChildren(...entries.reverse().map(createCard));
    collection.hidden = !entries.length;
    linkField.hidden = true;
    return entries;
  };
  const loadLibrary = () => {
    try { return refresh(); }
    catch {
      report("Die Sammlung konnte nicht gelesen werden.");
      return [];
    }
  };
  toggle.addEventListener("click", () => {
    draft = capture("");
    proposed.clear();
    const entries = loadLibrary();
    if (importedName && !entries.some(entry => entry.name === importedName)) {
      name.value = importedName;
    } else {
      suggest();
    }
    importedName = "";
    try { draft.preview = capturePreview(); } catch { /* Speichern geht auch ohne Vorschaubild. */ }
    const print = document.querySelector("#current-print");
    showPrint(print, draft);
    print.querySelector("figcaption").textContent = draft.surface + " · " + MATERIAL_MODE_LABELS[draft.materialMode];
    dialog.showModal();
  });
  document.querySelector("#library-panel-toggle").addEventListener("click", () => toggle.click());
  document.querySelector("#library-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    report("");
    linkField.hidden = true;
    draft = null;
    toggle.focus();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!name.value.trim()) suggest();
    const title = name.value.trim();
    try {
      const entries = readEntries();
      if (entries.some(entry => entry.name === title)) return report("Dieser Name ist bereits vergeben.");
      const entry = { ...draft, name: title };
      if (!isSavedView(entry)) return report("Diese Ansicht konnte nicht gespeichert werden.");
      try {
        localStorage.setItem(storageKey, JSON.stringify([...entries, entry]));
      } catch (error) {
        if (error.name !== "QuotaExceededError" || !entry.preview) throw error;
        delete entry.preview;
        localStorage.setItem(storageKey, JSON.stringify([...entries, entry]));
      }
      refresh();
      suggest();
      report("„" + title + "“ gespeichert.");
    } catch { report("Die Sammlung konnte nicht gespeichert werden."); }
  });
  window.addEventListener("storage", event => {
    if (dialog.open && (event.key === storageKey || event.key === null)) loadLibrary();
  });
  const openLink = () => {
    try {
      const entry = readSharedView(location.hash);
      if (!entry) return false;
      if (dialog.open) dialog.close();
      restore(entry);
      importedName = entry.name;
      report("„" + entry.name + "“ aus Link geöffnet.");
      // Nach dem Import soll Neuladen die weiteren Änderungen wiederherstellen.
      history.replaceState(history.state, "", location.pathname + location.search);
      return true;
    } catch {
      report("Der Ansichtslink ist ungültig oder stammt aus einer anderen Version.");
      return false;
    }
  };
  window.addEventListener("hashchange", openLink);
  return { openLink };
};
