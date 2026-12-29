import { renderEncounter } from "./encounter.js";
import { createEncounterMap } from "./map.js";
import { visibleNeighborhood } from "./navigation.js";

const elements = {
  aboutClose: document.querySelector("#about-close"),
  aboutPanel: document.querySelector("#about-panel"),
  aboutToggle: document.querySelector("#about-toggle"),
  form: document.querySelector("#explore-form"),
  encounterScroll: document.querySelector(".encounter-scroll"),
  loadError: document.querySelector("#load-error"),
  loadErrorMessage: document.querySelector("#load-error-message"),
  loadErrorRetry: document.querySelector("#load-error-retry"),
  optionsShowAll: document.querySelector("#options-show-all"),
  optionsShowAllPaths: document.querySelector("#options-show-all-paths"),
  optionsShowIds: document.querySelector("#options-show-ids"),
  optionsShowDetails: document.querySelector("#options-show-details"),
  optionsShowTraversed: document.querySelector("#options-show-traversed"),
  optionsData: document.querySelector("#options-data"),
  map: document.querySelector("#map"),
  media: document.querySelector("#encounter-media"),
  resetView: document.querySelector("#reset-view"),
  retrace: document.querySelector("#retrace"),
  status: document.querySelector("#status"),
  touchHint: document.querySelector("#touch-hint"),
  title: document.querySelector("#encounter-title"),
};

elements.loadErrorRetry.addEventListener("click", () => window.location.reload());

const controlMenus = [...document.querySelectorAll(".map-actions details")];
controlMenus.forEach(menu => {
  menu.addEventListener("toggle", () => {
    if (menu.open) controlMenus.filter(other => other !== menu).forEach(other => { other.open = false; });
  });
  menu.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !menu.open) return;
    menu.open = false;
    menu.querySelector("summary").focus();
  });
});

function openAbout() {
  elements.aboutPanel.show();
  elements.aboutToggle.setAttribute("aria-expanded", "true");
  elements.aboutClose.focus();
}

elements.aboutToggle.addEventListener("click", () => {
  if (elements.aboutPanel.open) {
    elements.aboutPanel.close();
    return;
  }
  openAbout();
});

elements.aboutClose.addEventListener("click", () => {
  elements.aboutPanel.close();
});

elements.aboutPanel.addEventListener("close", () => {
  elements.aboutToggle.setAttribute("aria-expanded", "false");
  elements.aboutToggle.focus();
});

elements.aboutPanel.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  elements.aboutPanel.close();
});

async function loadJson(path) {
  let response;
  try {
    response = await fetch(path);
  } catch (error) {
    throw new Error(`Could not reach ${path}`, { cause: error });
  }
  if (!response.ok) throw new Error(`Could not load ${path}: HTTP ${response.status}`);
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`Could not parse ${path}`, { cause: error });
  }
}

function validatePublicData(encounters, navigation, settings) {
  if (!Array.isArray(encounters.encounters) || !navigation.combinations || !settings.initial_encounter) {
    const error = new Error("Public data is missing required fields");
    error.publicMessage = "The published landscape is incomplete.";
    throw error;
  }
}

function selectedDimensions() {
  return [...elements.form.elements.dimension].filter((input) => input.checked).map((input) => input.value);
}

function readableCategory(value) {
  return value.replaceAll("_", " ").toLowerCase();
}

function readableTime(value) {
  if (!/^\d{4}-\d{2}$/.test(value)) return readableCategory(value);
  const [year, month] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1)));
}

function readablePlace([longitude, latitude]) {
  const northSouth = latitude >= 0 ? "n" : "s";
  const eastWest = longitude >= 0 ? "e" : "w";
  return `${Math.abs(latitude).toFixed(3)}° ${northSouth}, ${Math.abs(longitude).toFixed(3)}° ${eastWest}`;
}

async function start() {
  const [encounters, navigation, settings] = await Promise.all([
    loadJson("data/encounters.json"),
    loadJson("data/navigation.json"),
    loadJson("data/settings.json"),
  ]);
  validatePublicData(encounters, navigation, settings);
  const encounterById = new Map(encounters.encounters.map((encounter) => [encounter.id, encounter]));
  const history = [settings.initial_encounter];
  const traversedPaths = new Map();
  let currentId = settings.initial_encounter;
  const map = createEncounterMap(
    elements.map,
    settings,
    navigate,
    (message) => {
      elements.status.textContent = message;
    },
    (resetAvailable) => {
      elements.resetView.disabled = !resetAvailable;
    },
  );
  elements.resetView.addEventListener("click", () => {
    map.resetView();
    elements.status.textContent = "Map view reset to the visible encounters.";
  });

  function renderEncounterDetails(current) {
    elements.optionsData.hidden = !elements.optionsShowDetails.checked;
    if (!elements.optionsShowDetails.checked) {
      elements.optionsData.replaceChildren();
      return;
    }

    const table = document.createElement("table");
    const body = table.createTBody();
    const rows = [
      ["title", current.title.toUpperCase()],
      ["id", current.id],
      ["place", readablePlace(current.place)],
      ["time", readableTime(current.time)],
      ["feeling", readableCategory(current.feeling)],
      ["knowing", readableCategory(current.knowing)],
    ];
    rows.forEach(([label, value]) => {
      const row = body.insertRow();
      const heading = document.createElement("th");
      heading.scope = "row";
      heading.textContent = label;
      row.append(heading);
      const valueCell = row.insertCell();
      valueCell.className = `options-data-${label}`;
      valueCell.textContent = value;
    });
    elements.optionsData.replaceChildren(table);
  }

  function render(announcement = "", replaceEncounter = false) {
    const current = encounterById.get(currentId);
    const dimensions = selectedDimensions();
    const neighbors = visibleNeighborhood(navigation, currentId, dimensions);
    if (replaceEncounter) {
      renderEncounter(current, elements);
      elements.encounterScroll.scrollTop = 0;
    }
    renderEncounterDetails(current);
    map.render(current, neighbors, encounterById, {
      resetOnArrival: replaceEncounter,
      allPaths: navigation.possible_paths,
      dimensions,
      showAllNodes: elements.optionsShowAll.checked,
      showAllPaths: elements.optionsShowAllPaths.checked,
      showNodeIds: elements.optionsShowIds.checked,
      showTraversedPaths: elements.optionsShowTraversed.checked,
      traversedPaths: [...traversedPaths.values()],
    });
    elements.retrace.disabled = history.length < 2;
    elements.status.textContent = announcement || `${neighbors.length} paths are near.`;
  }

  function renderWithoutScrolling(announcement) {
    const scrollTop = elements.encounterScroll.scrollTop;
    render(announcement);
    elements.encounterScroll.scrollTop = scrollTop;
  }

  function navigate(nextId) {
    if (!encounterById.has(nextId) || nextId === currentId) return;
    elements.touchHint.hidden = true;
    const pathKey = [currentId, nextId].sort().join("+");
    traversedPaths.set(pathKey, { a: currentId, b: nextId });
    currentId = nextId;
    history.push(nextId);
    render(`Arrived at ${encounterById.get(nextId).title}.`, true);
  }

  elements.form.addEventListener("change", (event) => {
    const checked = selectedDimensions();
    if (!checked.length) {
      event.target.checked = true;
      elements.status.textContent = "At least one way of exploring must remain.";
      return;
    }
    renderWithoutScrolling(`Paths now follow ${checked.join(", ")}.`);
  });

  elements.retrace.addEventListener("click", () => {
    if (history.length < 2) return;
    history.pop();
    currentId = history.at(-1);
    render(`Retraced to ${encounterById.get(currentId).title}.`, true);
  });

  elements.optionsShowAll.addEventListener("change", () => {
    renderWithoutScrolling(elements.optionsShowAll.checked ? "Every encounter position is visible." : "Only nearby encounter positions are visible.");
  });

  elements.optionsShowTraversed.addEventListener("change", () => {
    renderWithoutScrolling(elements.optionsShowTraversed.checked ? "Traversed paths are visible." : "Traversed paths are hidden.");
  });

  elements.optionsShowAllPaths.addEventListener("change", () => {
    renderWithoutScrolling(elements.optionsShowAllPaths.checked ? "Every path is visible." : "Only nearby paths are visible.");
  });

  elements.optionsShowIds.addEventListener("change", () => {
    renderWithoutScrolling(elements.optionsShowIds.checked ? "Encounter IDs are visible." : "Encounter IDs are hidden.");
  });

  elements.optionsShowDetails.addEventListener("change", () => {
    renderWithoutScrolling(elements.optionsShowDetails.checked ? "Current encounter details are visible." : "Current encounter details are hidden.");
  });

  render("", true);
}

start().catch((error) => {
  console.error(error);
  elements.status.textContent = "The landscape could not be opened.";
  elements.map.querySelector(".map-fallback")?.remove();
  elements.loadErrorMessage.textContent = error.publicMessage || "Its public data is currently unavailable.";
  elements.loadError.hidden = false;
  elements.loadErrorRetry.focus();
});
