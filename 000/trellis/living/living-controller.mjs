import { NEED_LABELS } from "../script/plant-catalog.js";
import { createRecoverySlot, readRecovery, RECOVERY_KEY } from "./living-recovery.mjs";
import { installFieldControls } from "./living-controls.mjs";
import { createGardenAdventure } from "./living-adventure.mjs";
import { actionMinutes, workTime } from "../script/actions.js";
import {
  isSoil,
  terrainDescription,
  landscapeComposition,
  landscapeRemoval,
} from "../script/terrain.js";
import { validateArtwork } from "../script/artwork.js";
import { loadDefinitions } from "../script/config.js";
import { createRenderer } from "../script/renderer.js";
import { createUI } from "../script/ui.js";
import { installControls } from "../script/player.js";
import { createDebugWindow } from "../script/debug-window.js";
import {
  createLivingGarden,
  MAX_WEEKS,
} from "./living-garden.mjs";
import { previewLivingRemoval } from "./living-removal.mjs";
import {
  readLivingGardenFile,
  serializeLivingHandoff,
  MAX_NOTE_LENGTH,
  MAX_GARDEN_FILE_BYTES,
} from "./living-handoff.mjs";
import {
  describeLivingPatch,
  renderWaterAccounts,
} from "./living-observation-view.mjs";
const $ = (id) => document.getElementById(id),
  fmt = (n) => Number(n.toFixed(2)).toString();
async function start() {
  const fetchJSON = async path => {
    const response = await fetch(path);
    if (!response.ok) throw Error(`Could not load ${path}`);
    return response.json();
  };
  const [defs, livingArtwork] = await Promise.all([
    loadDefinitions(undefined, { includeArtwork: false }),
    fetchJSON(new URL("./living-artwork.json", import.meta.url)),
  ]),
    authored = defs.rules,
    query = new URLSearchParams(location.search);
  const study = query.get("landscape") === "study";
  const terminalMode = !study && query.get("interface") !== "classic";
  const fixedSeed =
    /^\d{1,10}$/.test(query.get("seed") ?? "") &&
    Number(query.get("seed")) <= 4294967295;
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  let seed =
      /^\d{1,10}$/.test(query.get("seed") ?? "") &&
      Number(query.get("seed")) <= 4294967295
        ? Number(query.get("seed"))
        : study
          ? 108
          : newSeed(),
    sim = createLivingGarden(authored, { seed, landscape: !study }),
    ui,
    debug,
    adventure = null,
    fieldControls = null,
    busy = false;
  defs.rules = sim.rules;
  const IDENTITIES = Object.fromEntries(Object.entries(authored.plantCatalog.plants)
    .map(([id, plant]) => [id, plant.identity.display]));
  defs.presentation.viewport.tiles = 5;
  defs.presentation.tiles.detailsOrder =
    defs.presentation.tiles.detailsOrder.filter(
      (key) => !["fertility", "weeds"].includes(key),
    );
  defs.presentation.plants.labels = {
    ...defs.presentation.plants.labels,
    ...Object.fromEntries(Object.keys(sim.rules.species).map(id =>
      [id, authored.plantCatalog.plants[id].name])),
  };
  defs.presentation.plants.yields.winterSquash = "Winter squash";
  defs.artwork = validateArtwork({
    version: 1,
    defaultProfile: "living",
    profiles: { living: livingArtwork },
    speciesAliases: {},
  }, defs.rules);
  let learningCatalog = { notes: [], sources: {} }, learningLoad = null;
  const viewState = () => {
    const state = adventure?.viewState() ?? sim.state;
    return fieldControls ? { ...state, playerFacing: fieldControls.facing } : state;
  };
  const internalTileSize = query.get("pixels") === "display" ? null : query.get("pixels") === "32" ? 32 : 64;
  const base = createRenderer(defs, viewState, undefined, { internalTileSize, fitToFarm: terminalMode, lazyPlantImages: true, growthCredit: (tile, x, y) => tile === sim.state.map[`${x},${y}`] ? sim.creditAt(x, y) : 0, onImagesReady: () => { if (ui) refresh(); } });
  await base.load();
  const renderer = {
    ...base,
    render() {
      base.render();
      const s = sim.state,
        foot = sim.footprint,
        canvas = $("game-canvas"),
        ctx = canvas.getContext("2d"),
        size = parseFloat(canvas.style.width) / 5;
      ctx.save();
      for (const [key, f] of Object.entries(foot)) {
        const [x, y] = key.split(",").map(Number),
          sx = (x - s.player.x + 2) * size,
          sy = (y - s.player.y + 2) * size;
        if (f.cover > 0) {
          ctx.strokeStyle = `rgba(182,223,138,${0.25 + 0.75 * f.cover})`;
          ctx.lineWidth = Math.max(2, internalTileSize ? size / internalTileSize : 2);
          ctx.strokeRect(sx + 4, sy + 4, size - 8, size - 8);
        }
        if (f.requests.length > 1) {
          ctx.strokeStyle = "#dbac76";
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(sx + 8, sy + 8, size - 16, size - 16);
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    },
  };
  const overview = document.createElement("section");
  overview.id = "living-patch-overview";
  overview.setAttribute("aria-label", "About this patch");
  overview.innerHTML =
    '<p id="living-patch-plant"></p><p id="living-patch-soil"></p><p id="living-patch-relationships"></p><p id="living-patch-care"></p><p id="living-patch-recent"></p>';
  $("tile-actions").before(overview);
  $("info-panel").querySelector("h2").textContent = "This patch";
  const panel = document.createElement("section");
  panel.id = "living-observations";
  panel.innerHTML =
    '<details id="living-patch-details"><summary>Look more closely</summary><p>Numbers describe this garden’s model, not measured soil conditions or a plant-health rating.</p><div id="living-patch-measurements"></div><p id="living-current"></p><p id="living-last"></p><details><summary>Plant composition and relationships</summary><div id="living-composition"></div><p id="living-support"></p><p>Counts describe this planting, not a census of wild biodiversity. Water shortfall and available corn support do not combine into a general health rating.</p></details><details id="living-water-details"><summary>Read the water account</summary><p id="living-account"></p><div id="living-water-charts"></div></details></details>';
  $("info-panel").append(panel);
  for (const id of ["tile-details", "plant-care", "relationship-care"])
    $("living-patch-measurements").append($(id));
  const tools = document.createElement("section");
  tools.id = "living-tools";
  tools.innerHTML =
    '<h2>Keep and return</h2><button id="living-export" class="ui-button">Download garden</button><p>Save a garden-only file so you can return. To include a note, use Pass on this garden below.</p><label>Open a saved garden<input id="living-file" type="file" accept=".json,application/json"></label><p id="living-file-status" role="status">This visit stays in this tab. Download a garden-only file to keep the garden, or a file with your note to keep both.</p><button id="living-read-note" class="ui-button" hidden>Read the note left with this garden</button><details id="living-pass-on"><summary>Pass on this garden</summary><p>Leave a short note about what you noticed or what you might try next. The next gardener can choose what to do. Each saved copy continues on its own.</p><label for="living-handoff-note">Your note for the next gardener · optional</label><textarea id="living-handoff-note" rows="4" aria-describedby="living-handoff-help living-handoff-count"></textarea><p id="living-handoff-count"></p><p id="living-handoff-help">Only the note you write here is included. Download a copy to pass on yourself; your garden stays open here.</p><button id="living-handoff-export" class="ui-button">Download garden with note</button><p id="living-handoff-status" role="status"></p></details><p><a href="classic/">Classic garden</a></p>';
  $("game-container").after(tools);

  $("living-handoff-note").maxLength = MAX_NOTE_LENGTH;
  const updateNoteCount = () => {
    $("living-handoff-count").textContent =
      `${MAX_NOTE_LENGTH - $("living-handoff-note").value.length} characters left`;
  };
  $("living-handoff-note").addEventListener("input", () => {
    updateNoteCount();
    $("living-handoff-status").textContent = "";
  });
  updateNoteCount();
  let incomingNote = null;

  // A visit recap is presentation-only and records one completed interval.
  // Checkpoints retain future simulation state, never this temporary comparison.
  let recap = null,
    renderedRecap,
    comparisonKey = null,
    visitOrigin = "start",
    careNotice =
      "Select a plant with the arrows or touch controls. Tend it, or watch another week.";
  const visit = document.createElement("section");
  visit.id = "living-visit";
  visit.setAttribute("aria-labelledby", "living-visit-heading");
  visit.innerHTML =
    '<h2 id="living-visit-heading">This visit</h2><p id="living-visit-notice" role="status" aria-live="polite" aria-atomic="true"></p><p id="living-visit-care"></p><details id="living-visit-details" hidden><summary>What changed this week</summary><ul id="living-visit-changes"></ul><details id="living-patch-comparison"><summary>Compare a patch</summary><label>Patch<select id="living-compare-patch"></select></label><div id="living-compare-images"><figure><figcaption>After tending</figcaption><img id="living-compare-before" width="96" height="96" alt=""></figure><figure><figcaption id="living-compare-ended">Week ended</figcaption><img id="living-compare-after" width="96" height="96" alt=""></figure></div><p id="living-compare-summary"></p><details id="living-compare-numbers"><summary>Show the numbers</summary><p id="living-compare-before-state"></p><p id="living-compare-after-state"></p><p id="living-compare-growth"></p></details><button id="living-compare-back-to-reading" class="ui-button" hidden>Return to field notes</button><p>These are past snapshots. Later care changes the map, not this comparison. Inspect the map for current conditions.</p></details><p>This compares the garden after tending with the end of that interval. Later care is separate. Growth and water supply do not diagnose health.</p></details>';
  const incoming = document.createElement("details");
  incoming.id = "living-incoming-note";
  incoming.hidden = true;
  incoming.innerHTML =
    '<summary id="living-incoming-note-title"></summary><p id="living-incoming-note-text"></p><p>This is a personal note included with a saved garden. It may describe earlier conditions.</p><button id="living-note-return" class="ui-button">Return to garden</button>';
  visit.append(incoming);
  $("living-banner").append(visit);
  $("living-read-note").onclick = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy || incoming.hidden) return;
    incoming.open = true;
    $("living-incoming-note-title").focus({ preventScroll: true });
    incoming.scrollIntoView({ block: "start", behavior: "auto" });
  };
  $("living-note-return").onclick = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) return;
    incoming.open = false;
    $("game-canvas").focus({ preventScroll: true });
    $("game-container").scrollIntoView({ block: "start", behavior: "auto" });
  };
  const guide = document.createElement("details");
  guide.id = "living-guide";
  guide.innerHTML =
    "<summary>Garden guide · controls, visual cues and sources</summary><p>Use WASD to move the orb through open cells and arrows to select a neighboring plant, or use the touch controls. Planted cells block movement; select a plant from beside it to tend it. [1] plants, [3] adds water immediately and [5] adds mulch. You can also observe without tending. Download your garden before leaving if you want to return.</p><p>Inset green outlines show modeled squash cover; dotted outlines show shared root requests. These ecological footprints are separate from the artistic size of overlapping plants.</p><p>You can keep a plant, harvest it or make room for another. Before a plant is removed, you can look at what would change around it and change your mind.</p>";
  for (const detail of [
    ...$("living-banner").querySelectorAll(":scope > details"),
  ])
    guide.append(detail);
  guide.append($("graphics-key"));
  tools.append(guide);
  const label = (id) => defs.presentation.plants.labels[id] ?? id;
  const plantGuide = document.createElement("details");
  plantGuide.id = "living-plant-guide";
  plantGuide.innerHTML = '<summary>Plant guide · growing needs and behavior</summary><p>Reference needs describe real gardens. Only the behavior listed under “In this garden” affects play.</p><label>Plant<select id="living-plant-choice"></select></label><article aria-labelledby="living-plant-title"><h3 id="living-plant-title"></h3><div id="living-plant-identity"></div><p id="living-plant-context"></p><h4>Growing needs and habits</h4><div id="living-plant-needs"></div><h4>Relationships in context</h4><div id="living-plant-relations"></div><h4>In this garden</h4><p id="living-plant-behavior"></p><ul id="living-plant-limits"></ul><details><summary>Game rules and next behaviors</summary><p id="living-plant-tuning"></p><p id="living-plant-next"></p></details></article>';
  guide.before(plantGuide);
  const choice = $("living-plant-choice");
  for (const [availability, title] of [["playable", "Available to plant"]]) {
    const group = document.createElement("optgroup");
    group.label = title;
    for (const plant of Object.values(authored.plantCatalog.plants).filter(p => p.availability === availability)) {
      const option = document.createElement("option");
      option.value = plant.id;
      option.textContent = plant.name;
      group.append(option);
    }
    if (group.children.length) choice.append(group);
  }
  function referenceParagraph(summary, ids) {
    const paragraph = document.createElement("p");
    paragraph.textContent = summary;
    for (const id of ids) {
      const source = defs.sources[id], link = document.createElement("a");
      link.href = source.url;
      link.textContent = source.title;
      link.title = source.attribution;
      link.setAttribute("aria-label", source.title + " · " + source.attribution);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      paragraph.append(" · ", link);
    }
    return paragraph;
  }
  function showPlantGuide() {
    if (!plantGuide.open) return;
    const plant = authored.plantCatalog.plants[choice.value];
    $("living-plant-title").textContent = plant.name;
    $("living-plant-identity").replaceChildren(referenceParagraph(plant.identity.display, plant.identity.sourceIds));
    $("living-plant-context").textContent = plant.context;
    $("living-plant-needs").replaceChildren(...Object.entries(plant.needs).map(([key, fact]) =>
      referenceParagraph(NEED_LABELS[key] + ": " + fact.summary, fact.sourceIds)));
    $("living-plant-relations").replaceChildren(...(plant.relationships.length
      ? plant.relationships.map(relation => referenceParagraph(
        (relation.kind === "community-account" ? "Community account: " : "Horticultural guidance: ") + relation.summary, relation.sourceIds))
      : [referenceParagraph("No relationship profile has been added for this entry yet.", [])]));
    $("living-plant-behavior").textContent = plant.game.summary;
    $("living-plant-limits").replaceChildren(...plant.game.limits.map(copy => {
      const item = document.createElement("li"); item.textContent = copy; return item;
    }));
    const rules = plant.game.rules ?? authored.species[plant.id];
    $("living-plant-tuning").textContent = plant.availability === "playable"
      ? `Authored tuning: ${rules.growthTime} supplied growth opportunities per stage; ${rules.moistureUse} relative water units requested per week. Stages: ${rules.growthStages.join(" → ")}. These numbers are not measured needs or calendar weeks to harvest.`
      : "Classic uses placeholder timing and resource use. This entry has no play rules in the focused garden.";
    $("living-plant-next").textContent = plant.nextDecision;

  }
  plantGuide.addEventListener("toggle", showPlantGuide);
  choice.addEventListener("change", showPlantGuide);
  let waterChartSignature = null;
  function showWaterAccounts() {
    if (!$("living-patch-details").open || !$("living-water-details").open)
      return;
    const key = `${sim.state.selector.x},${sim.state.selector.y}`,
      observed = sim.observation,
      signature = JSON.stringify([
        key,
        observed?.week,
        observed?.rows[key],
        observed?.plants[key],
      ]);
    if (signature === waterChartSignature) return;
    renderWaterAccounts($("living-water-charts"), observed, key, label);
    waterChartSignature = signature;
  }
  for (const id of ["living-patch-details", "living-water-details"])
    $(id).addEventListener("toggle", showWaterAccounts);
  const learningSection = document.createElement("section");
  learningSection.id = "living-learning";
  learningSection.setAttribute("aria-labelledby", "living-learning-heading");
  learningSection.innerHTML =
    '<h2 id="living-learning-heading">Learn with the garden</h2><p>Follow a question about plants, relationships or care.</p><details id="living-learning-details"><summary>Read field notes</summary><label>Field note<select id="living-learning-choice"></select></label><p id="living-learning-patch"></p><article aria-labelledby="living-learning-title"><p id="living-learning-kind"></p><h3 id="living-learning-title"></h3><p id="living-learning-context"></p><div id="living-learning-body"></div><div id="living-learning-sources"><h4>Read in context</h4><div id="living-learning-links"></div></div><h4>In Trellis</h4><p id="living-learning-game"></p><details id="living-learning-observation"><summary>Look in this garden</summary><p>Current conditions and the latest completed interval, recorded by Trellis’s authored model.</p><h4>Current conditions</h4><ul id="living-learning-now"></ul><p id="living-learning-now-empty">No matching planting is currently present in this modeled garden.</p><p id="living-learning-support-now" hidden></p><h4 id="living-learning-interval-label"></h4><ul id="living-learning-intervals"></ul><p id="living-learning-evidence-note"></p></details><nav id="living-learning-related" aria-label="Related field notes"></nav><h4>Questions written for Trellis</h4><ul id="living-learning-questions"></ul></article><button id="living-learning-return" class="ui-button">Return to garden</button></details>';
  tools.before(learningSection);
  const learningKinds = {
    "horticulture": "Horticultural guidance",
    "community-account":
      "Community account · agricultural and spiritual relationships",
    "trellis-reflection": "Trellis reflection · authored for this game",
  };
  async function ensureLearning() {
    if (learningCatalog.notes.length) return true;
    if (!learningLoad) learningLoad = (async () => {
      $("living-learning-title").textContent = "Loading field notes…";
      try {
        const catalog = await fetchJSON(new URL("./living-learning.json", import.meta.url));
        if (!Array.isArray(catalog.notes) || !catalog.notes.length || !catalog.sources)
          throw Error("Invalid field notes");
        learningCatalog = catalog;
        Object.assign(defs.sources, catalog.sources);
        $("living-learning-choice").replaceChildren(...catalog.notes.map(note => {
          const option = document.createElement("option");
          option.value = note.id;
          option.textContent = note.title;
          return option;
        }));
        renderLearning();
        retryNotes.hidden = true;
        return true;
      } catch {
        $("living-learning-title").textContent = "Field notes could not load. Your garden is still playable.";
        return false;
      } finally { learningLoad = null; }
    })();
    return learningLoad;
  }
  const retryNotes = document.createElement("button");
  retryNotes.className = "ui-button";
  retryNotes.textContent = "Load field notes";
  retryNotes.onclick = () => ensureLearning();
  $("living-learning-details").append(retryNotes);
  function renderLearning() {
    const note = learningCatalog.notes.find(
      (note) => note.id === $("living-learning-choice").value,
    );
    if (!note) return;
    $("living-learning-kind").textContent = learningKinds[note.kind];
    $("living-learning-title").textContent = note.title;
    $("living-learning-context").textContent = note.context;
    $("living-learning-game").textContent = note.game;
    $("living-learning-body").replaceChildren(
      ...note.paragraphs.map((text) => {
        const p = document.createElement("p");
        p.textContent = text;
        return p;
      }),
    );
    $("living-learning-questions").replaceChildren(
      ...note.questions.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
    $("living-learning-sources").hidden = !note.sourceIds.length;
    $("living-learning-links").replaceChildren(
      ...note.sourceIds.map((id) => {
        const source = defs.sources[id],
          p = document.createElement("p"),
          a = document.createElement("a");
        a.href = source.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = source.title;
        p.append(a, document.createTextNode(" — " + source.attribution));
        return p;
      }),
    );
    $("living-learning-related").replaceChildren(
      ...(note.relatedNoteIds ?? []).map((id) => {
        const related = learningCatalog.notes.find((n) => n.id === id),
          button = document.createElement("button");
        button.className = "ui-button";
        button.dataset.noteId = id;
        button.textContent = "Read: " + related.title;
        button.onclick = () => {
          $("living-learning-choice").value = id;
          renderLearning();
          $("living-learning-choice").focus({ preventScroll: true });
          $("living-learning-title").scrollIntoView({
            block: "start",
            behavior: "auto",
          });
        };
        return button;
      }),
    );
    renderLearningEvidence();
  }

  function showLearningComparison(key) {
    if (
      ui.modalOpen() ||
      debug?.isOpen() ||
      busy ||
      !recap ||
      !Object.hasOwn(recap.before, key)
    )
      return;
    $("living-visit-details").open = true;
    $("living-patch-comparison").open = true;
    $("living-compare-patch").value = key;
    renderComparison();
    $("living-compare-back-to-reading").hidden = false;
    $("living-compare-patch").focus({ preventScroll: true });
    $("living-patch-comparison").scrollIntoView({
      block: "start",
      behavior: "auto",
    });
  }
  function renderLearningEvidence() {
    if (!$("living-learning-observation").open) return;
    const note = learningCatalog.notes.find(
      (n) => n.id === $("living-learning-choice").value,
    );
    if (!note) return;
    const s = viewState(),
      selectedKey = `${s.selector.x},${s.selector.y}`,
      observed = sim.observation;
    const relevant = (key, type) =>
      note.plants.length ? note.plants.includes(type) : key === selectedKey;
    const current = Object.entries(s.map).filter(([key, tile]) =>
      relevant(key, tile.plantType),
    );
    $("living-learning-now").replaceChildren(
      ...current.map(([key, tile]) => {
        const li = document.createElement("li");
        li.textContent = !isSoil(tile)
          ? `Now at (${key}): ${defs.presentation.tiles.labels[tile.tile]}; soil water is not tracked here.`
          : `Now at (${key}): ${tile.plantType ? label(tile.plantType) + " · " + tile.growthStage : "unplanted soil"}; reserve ${fmt(tile.moisture)} / 100; ${tile.mulch ? "mulched" : "unmulched"}.`;
        return li;
      }),
    );
    $("living-learning-now-empty").hidden = current.length > 0;
    $("living-learning-interval-label").textContent = observed
      ? `Last recorded interval · week ${observed.week}`
      : "No earlier interval account is loaded";
    const rows = [];
    if (observed) {
      for (const [key, account] of Object.entries(observed.plants))
        if (relevant(key, account.species)) {
          const li = document.createElement("li");
          li.textContent = `Week ${observed.week} occupant at (${key}), ${label(account.species)}: requested ${fmt(account.requested)}, supplied ${fmt(account.uptake)}, unmet ${fmt(account.unmet)} water units. `;
          if (recap?.week === observed.week) {
            const button = document.createElement("button");
            button.className = "ui-button";
            button.dataset.compareKey = key;
            button.textContent = `Compare week ${observed.week} at (${key})`;
            button.onclick = () => showLearningComparison(key);
            li.append(button);
          }
          rows.push(li);
        }
      if (!note.plants.length && !observed.plants[selectedKey]) {
        const row = observed.rows[selectedKey],
          li = document.createElement("li");
        li.textContent =
          row.modeled === false
            ? `Week ${observed.week} at (${selectedKey}): this surface had no soil-water account.`
            : `Week ${observed.week} soil at (${selectedKey}): after tending ${fmt(row.initial)} → ending reserve ${fmt(row.reserve)}; no plant occupied this cell in that interval. `;
        if (recap?.week === observed.week) {
          const button = document.createElement("button");
          button.className = "ui-button";
          button.dataset.compareKey = selectedKey;
          button.textContent = `Compare week ${observed.week} at (${selectedKey})`;
          button.onclick = () => showLearningComparison(selectedKey);
          li.append(button);
        }
        rows.push(li);
      }
    }
    $("living-learning-intervals").replaceChildren(...rows);
    $("living-learning-evidence-note").textContent = !observed
      ? "Observe a week, with or without tending, to gather an account. The field notes are available now."
      : !rows.length
        ? "No matching plant record exists in the last observed interval. This describes only the modeled garden."
        : `These records may predate later care, removal or a new planting, even of the same kind. They are water accounts, not health diagnoses.${recap ? "" : " Before/after images are not retained for this account."}`;
    const support =
      note.plants.includes("corn") && note.plants.includes("poleBean")
        ? sim.relationships
        : [];
    $("living-learning-support-now").hidden = !support.length;
    $("living-learning-support-now").textContent =
      support
        .map(
          (r) =>
            `Now at (${r.key}): ${r.available ? "eligible neighboring corn support available" : "no eligible neighboring corn support yet"}.`,
        )
        .join(" ") +
      " This indicator describes available support; attachment is not modeled.";
  }
  $("living-learning-observation").addEventListener("toggle", () => {
    if ($("living-learning-observation").open) renderLearningEvidence();
  });
  $("living-learning-details").addEventListener("toggle", () => {
    if ($("living-learning-details").open) {
      ensureLearning().then(loaded => { if (loaded) renderLearningEvidence(); });
    }
  });
  $("living-compare-back-to-reading").onclick = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) return;
    $("living-learning-details").open = true;
    renderLearningEvidence();
    $("living-learning-choice").focus({ preventScroll: true });
    learningSection.scrollIntoView({ block: "start", behavior: "auto" });
  };
  $("living-learning-choice").onchange = renderLearning;
  $("living-learning-return").onclick = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) return;
    $("living-learning-details").open = false;
    $("game-canvas").focus({ preventScroll: true });
    $("game-container").scrollIntoView({ block: "start", behavior: "auto" });
  };
  const learningButton = document.createElement("button");
  learningButton.id = "living-open-learning";
  learningButton.className = "ui-button";
  learningButton.textContent = "Learn with this patch";
  learningButton.onclick = async () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) return;
    $("living-learning-details").open = true;
    if (!await ensureLearning() || !$("living-learning-details").open) return;
    const s = sim.state,
      t = s.map[`${s.selector.x},${s.selector.y}`],
      note =
        learningCatalog.notes.find((n) => n.plants.includes(t.plantType)) ??
        learningCatalog.notes.find((n) => n.kind === "trellis-reflection");
    $("living-learning-choice").value = note.id;
    renderLearning();
    $("living-learning-details").open = true;
    $("living-learning-choice").focus({ preventScroll: true });
    learningSection.scrollIntoView({ block: "start", behavior: "auto" });
  };
  panel.prepend(learningButton);

  const setText = (id, value) => {
    if ($(id).textContent !== value) $(id).textContent = value;
  };
  function renderComparison() {
    if (!recap || !$("living-patch-comparison").open) return;
    const key = $("living-compare-patch").value;
    if (!Object.hasOwn(recap.before, key)) return;
    comparisonKey = key;
    const [x, y] = key.split(",").map(Number),
      opening = recap.before[key],
      ending = recap.after[key];
    for (const [side, tile, when] of [
      ["before", opening, "after tending"],
      ["after", ending, `at the end of week ${recap.week}`],
    ]) {
      const image = $(`living-compare-${side}`);
      image.src = base.previewFor(tile, x, y, recap[side === "before" ? "carryBefore" : "carryAfter"]?.[key]?.credit ?? 0);
      image.alt = `Patch (${key}), ${tile.plantType ? label(tile.plantType) + " in " + tile.growthStage + " stage" : defs.presentation.tiles.labels[tile.tile]}, ${when}`;
      setText(
        `living-compare-${side}-state`,
        isSoil(tile)
          ? `${side === "before" ? "After tending" : "Week ended"} · Reserve ${fmt(tile.moisture)} / 100 · ${tile.mulch ? "mulched" : "unmulched"}`
          : `${defs.presentation.tiles.labels[tile.tile]} · Soil water not tracked`,
      );
    }
    setText("living-compare-ended", `Week ${recap.week} ended`);
    const changed =
      ending.moisture < opening.moisture - 1e-8
        ? "less"
        : ending.moisture > opening.moisture + 1e-8
          ? "more"
          : "the same amount of";
    setText(
      "living-compare-summary",
      !isSoil(opening)
        ? `${defs.presentation.tiles.labels[opening.tile]} remained here; its water and vegetation changes were not simulated.`
        : `The soil ended with ${changed} water ${changed === "the same amount of" ? "as" : "than"} after tending.` +
            (opening.plantType
              ? opening.growthStage !== ending.growthStage
                ? ` ${label(opening.plantType)} reached a new stage.`
                : ` ${label(opening.plantType)} stayed in the same stage.`
              : " No plant grew in this patch during that week."),
    );

    setText(
      "living-compare-growth",
      opening.plantType
        ? `${label(opening.plantType)}: ${opening.growthStage} → ${ending.growthStage}. Stage progress ${opening.growthProgress} → ${ending.growthProgress}; supported-time carry ${fmt(recap.carryBefore[key].credit)} → ${fmt(recap.carryAfter[key].credit)}. Progress may accumulate before its sprite changes. These are authored game measures, not plant health.`
        : "No plant occupied this patch during the observed interval.",
    );
  }
  $("living-compare-patch").onchange = renderComparison;
  $("living-patch-comparison").addEventListener("toggle", () => {
    if ($("living-patch-comparison").open) renderComparison();
  });
  function recordVisit(before) {
    const now = sim.snapshot(),
      observed = sim.observation,
      details = [],
      stageNotices = [];
    let stages = 0,
      progress = 0;
    for (const [key, account] of Object.entries(observed.plants)) {
      const opening = before.snapshot.garden.map[key],
        ending = now.garden.map[key],
        name = `${label(account.species)} at (${key})`;
      if (opening.growthStage !== ending.growthStage) {
        stages++;
        stageNotices.push(`${label(account.species)} reached a new stage.`);
        details.push(
          `${name}: ${opening.growthStage} → ${ending.growthStage}${ending.readyToHarvest ? "; now marked ready to harvest" : ""}.`,
        );
      } else if (
        ending.growthProgress > opening.growthProgress ||
        now.plants[key].credit > before.snapshot.plants[key].credit + 1e-8
      ) {
        progress++;
        details.push(
          `${name} gained growth progress within its ${ending.growthStage} stage.`,
        );
      } else if (!ending.readyToHarvest && account.support <= 1e-8)
        details.push(
          `${name} received no water for new growth this interval. Its existing stage is retained.`,
        );
      if (account.nextCover > account.openingCover + 1e-8)
        details.push(
          `${name}: squash offered more shelter from water loss for the next week.`,
        );
    }
    const changedSupport = sim.relationships.filter(
      (r) =>
        r.available &&
        !before.relationships.some((old) => old.key === r.key && old.available),
    );
    for (const relation of changedSupport)
      details.push(
        `Corn beside the climbing bean at (${relation.key}) became available for support. Climbing is not shown.`,
      );
    const short = Object.values(observed.plants).filter(
      (p) => p.unmet > 1e-8,
    ).length;
    if (Object.keys(observed.plants).length)
      details.push(
        short
          ? `${short} planting${short === 1 ? "" : "s"} received less water than requested. Inspect a plant for its supplied amount.`
          : "All plant water requests were supplied for this interval.",
      );
    const drier = Object.values(observed.rows).filter(
        (r) => r.reserve < r.initial - 1e-8,
      ).length,
      wetter = Object.values(observed.rows).filter(
        (r) => r.reserve > r.initial + 1e-8,
      ).length;
    details.push(
      `Soil water fell in ${drier} patches and rose in ${wetter}, compared with after tending. Rain, evaporation and plant roots all played a part.`,
    );
    const weather =
      observed.weather.rain > 0
        ? "Rain reached the garden."
        : "A week passed without rain.";
    const growth =
      stages === 1
        ? stageNotices[0]
        : stages
          ? `${stages} planting${stages === 1 ? " reached a new stage" : "s reached new stages"}.`
          : progress
            ? `${progress} plant${progress === 1 ? " grew" : "s grew"} a little.`
            : "No new growth this week.";
    recap = {
      week: sim.week,
      before: before.snapshot.garden.map,
      after: now.garden.map,
      carryBefore: before.snapshot.plants,
      carryAfter: now.plants,
      selectedKey: `${viewState().selector.x},${viewState().selector.y}`,
      headline:
        weather +
        " " +
        growth +
        (changedSupport.length
          ? " Corn beside a climbing bean can now offer support."
          : "") +
        (short ? " Some plants had less water than they could use. Check their soil; watering or mulch may help next week." : "") +
        (Object.values(now.garden.map).some((t) => t.readyToHarvest) ? " There are plants ready to harvest. Harvesting removes the whole plant, so you can also leave them growing." : ""),
      details,
    };
    careNotice = "You can tend the garden now, or watch another week.";
  }
  function renderVisit() {
    setText(
      "living-visit-heading",
      sim.week >= MAX_WEEKS
        ? "The observation window is complete"
        : `This visit · week ${sim.week}`,
    );
    const observed = sim.observation;
    const notice =
      recap?.week === sim.week
        ? recap.headline
        : visitOrigin === "handoff"
          ? "A saved garden is open. Choose what to tend or leave. Earlier week-to-week changes were not saved."
          : visitOrigin === "resume"
            ? "Your garden conditions are restored. Earlier week-to-week changes were not saved."
            : observed
              ? "The latest interval account is available in Garden conditions. A week-to-week visual comparison is not retained for this debug change."
              : "No week has passed yet. Look around before deciding whether to tend or wait.";
    incoming.hidden = !incomingNote?.text.trim();
    $("living-read-note").hidden = incoming.hidden;
    setText(
      "living-incoming-note-title",
      incomingNote
        ? `A note with this garden · saved at week ${incomingNote.week}`
        : "A note with this garden",
    );
    setText("living-incoming-note-text", incomingNote?.text ?? "");
    setText("living-visit-notice", notice);
    setText(
      "living-visit-care",
      sim.week >= MAX_WEEKS
        ? "You can still look around and download this garden."
        : careNotice,
    );
    if (renderedRecap !== recap) {
      $("living-visit-details").hidden = !recap;
      $("living-visit-changes").replaceChildren(
        ...(recap?.details ?? []).map((text) => {
          const item = document.createElement("li");
          item.textContent = text;
          return item;
        }),
      );
      renderedRecap = recap;
      $("living-compare-patch").replaceChildren(
        ...Object.entries(recap?.before ?? {}).map(([key, tile]) => {
          const option = document.createElement("option");
          option.value = key;
          option.textContent = `(${key}) · ${tile.plantType ? label(tile.plantType) : "unplanted soil"}`;
          return option;
        }),
      );
      if (recap) {
        $("living-compare-patch").value = Object.hasOwn(
          recap.before,
          comparisonKey,
        )
          ? comparisonKey
          : recap.selectedKey;
        renderComparison();
      } else {
        for (const side of ["before", "after"]) {
          $(`living-compare-${side}`).removeAttribute("src");
          setText(`living-compare-${side}-state`, "");
        }
        setText("living-compare-growth", "");
        setText("living-compare-summary", "");
      }
    }
  }
  function resetVisit(origin) {
    adventure?.reset(origin);
    fieldControls?.reset();
    if (["start", "resume", "handoff"].includes(origin)) {
      incomingNote = null;
      incoming.open = false;
      $("living-handoff-note").value = "";
      updateNoteCount();
      $("living-handoff-status").textContent = "";
    }
    $("living-compare-back-to-reading").hidden = true;
    recap = null;
    comparisonKey = null;
    visitOrigin = origin;
    careNotice = ["resume", "handoff"].includes(origin)
      ? "Continue from these conditions. Tend, wait, or export again when you finish."
      : "Select a plant with the arrows or touch controls. Tend it, or watch another week.";
  }
  const timeLeft = document.createElement("p");
  timeLeft.id = "living-time-left";
  $("time-display").after(timeLeft);
  const landscapePanel = document.createElement("details");
  landscapePanel.id = "living-landscape";
  landscapePanel.innerHTML =
    '<summary>The landscape around you</summary><p id="living-landscape-counts"></p><p>These are visible surface patches, not a count of species or animals. Grass and flowering cover, rocks and open water can be left in place. Clearing or filling replaces a feature with exposed soil. Their wider ecological roles are not yet simulated.</p>';
  $("living-tools").before(landscapePanel);
  const nearbyObserve = document.createElement("button");
  nearbyObserve.id = "living-observe-nearby";
  nearbyObserve.className = "ui-button";
  nearbyObserve.textContent = "Observe next week";
  nearbyObserve.setAttribute(
    "aria-label",
    "Observe next week from the selected tile",
  );
  nearbyObserve.onclick = () => send({ type: "requestEndDay" });
  $("tile-actions").after(nearbyObserve);
  $("download-save").hidden = true;
  $("download-backup").hidden = true;
  function decorate({ details = true } = {}) {
    if (details) {
      renderVisit();
      const terrainCounts = landscapeComposition(sim.state.map);
      $("living-landscape-counts").textContent = defs.rules.tileTypes
        .map(
          (type) =>
            `${defs.presentation.tiles.labels[type]}: ${terrainCounts[type] ?? 0}`,
        )
        .join(" · ");
      if ($("living-learning-details").open) renderLearningEvidence();
      const selected =
        viewState().map[`${viewState().selector.x},${viewState().selector.y}`];
      $("living-learning-patch").textContent =
        `Selected patch (${viewState().selector.x},${viewState().selector.y}): ${selected.plantType ? IDENTITIES[selected.plantType] : defs.presentation.tiles.labels[selected.tile]}.`;
    }
    const s = viewState(),
      key = `${s.selector.x},${s.selector.y}`,
      tile = s.map[key],
      meta = sim.responses[key],
      foot = sim.footprint[key],
      last = sim.observation,
      row = last?.rows[key],
      owner = last?.plants[key];
    $("time-display").textContent = `Week ${sim.week} of ${MAX_WEEKS}`;
    timeLeft.textContent = `Tending time left: ${workTime(sim.rules.dayEndHour * 60 - s.time.hour * 60 - s.time.minute)}.`;
    $("new-game").textContent = "Restart garden";
    $("end-day").textContent = "Observe next week";
    $("end-day").disabled = sim.week >= MAX_WEEKS;
    nearbyObserve.disabled = sim.week >= MAX_WEEKS;
    updateSaveStatus();
    $("download-save").hidden = true;
    $("download-backup").hidden = true;
    const plain = describeLivingPatch(s, sim.footprint, last, key, label);
    for (const [part, text] of Object.entries(plain))
      setText(
        "living-patch-" + (part === "relationship" ? "relationships" : part),
        text,
      );
    $("living-patch-relationships").hidden = !plain.relationship;
    if (sim.week >= MAX_WEEKS)
      setText("living-patch-care", "You can keep exploring this garden or save it to return later. This garden has reached its final week.");
    showWaterAccounts();
    $("tile-image").alt =
      `${defs.presentation.tiles.labels[tile.tile]}. ${plain.plant}`;

    if (!details) return;
    $("tile-value-moisture").textContent = isSoil(tile)
      ? `${fmt(tile.moisture)} / 100 reserve units`
      : "Not tracked on this surface";
    for (const b of document.querySelectorAll("[data-action]")) {
      b.hidden = ["fertilize", "weed"].includes(b.dataset.action);
      if (b.dataset.action === "clear")
        b.textContent =
          tile.tile === "water" ? "[8] Fill with soil" : "[8] Clear";
      if (b.dataset.action === "water") b.textContent = "[3] Water";
      if (b.dataset.action === "till") b.textContent = "[2] Prepare soil";
      if (b.dataset.action === "harvest")
        b.textContent = "[7] Harvest & remove plant";
      b.disabled =
        ["fertilize", "weed"].includes(b.dataset.action) ||
        sim.week >= MAX_WEEKS;
      b.title = ["fertilize", "weed"].includes(b.dataset.action)
        ? "This first ecosystem models water, mulch, cover and support; fertility and wild vegetation remain outside it."
        : `Tending time: ${workTime(actionMinutes(tile, sim.rules.actions[b.dataset.action]))}`;
    }
    $("living-current").textContent =
      `${key}: ${tile.plantType ? IDENTITIES[tile.plantType] : defs.presentation.tiles.labels[tile.tile]}. Next authored squash cover effectiveness ${fmt(foot.cover * 100)}% within the fixed footprint; ${tile.mulch ? "mulched" : "unmulched"}. ${foot.requests.length} plant root requests reach this cell. Future rain is unknown.`;
    $("living-last").textContent = owner
      ? `Last observed occupant at ${key}: ${IDENTITIES[owner.species]}. Water requested ${fmt(owner.requested)}, supplied ${fmt(owner.uptake)}, shortfall ${fmt(owner.unmet)}; ${fmt(owner.support * 100)}% of request supplied. This account may predate later care or replanting.`
      : last
        ? "No plant occupied this cell in the last completed interval."
        : "No prior interval account is loaded. Observe a week to begin the record.";
    $("living-account").textContent =
      row?.modeled === false
        ? "This surface is outside the soil-water account. Its zeros are placeholders, not observed water amounts. Clearing or filling begins a new bare-soil account next interval."
        : row
          ? `After tending ${fmt(row.initial)} + rain ${fmt(row.rain)} = ending reserve ${fmt(row.reserve)} + evaporation ${fmt(row.evaporation)} + all plant uptake ${fmt(row.uptake)} + overflow ${fmt(row.overflow)}. ${last.weather.rain > 0 ? `Rain arrived in slot ${last.weather.sampledDay + 1}/7.` : "No rain supplied."} Later care is separate from this completed account.`
          : "Watering acts immediately before the next weather interval. Planting, tilling, harvest and clearing preserve the remaining soil reserve.";
    if (tile.plantType) {
      $("growth-condition").textContent =
        `${tile.readyToHarvest ? "Stage marker ready; water demand continues." : `Carried supported time ${fmt(meta.credit)}.`}${tile.plantType === "winterSquash" ? ` Authored cover-effectiveness index ${fmt(meta.cover * 100)}% within the fixed footprint. Existing cover is retained during shortages; roots continue requesting ${sim.rules.species.winterSquash.moistureUse} units.` : ""}`;
      $("care-model-note").textContent =
        "Water dependence is source-informed. Stage timing, requests, proportional growth credit, canopy expansion and shade strength are authored game parameters. Readiness is not health; injury, pollination and seasonal life cycles are not modeled.";
    }
    $("living-composition").replaceChildren(
      ...Object.entries(sim.composition).map(([id, count]) => {
        const p = document.createElement("p");
        p.textContent = `${IDENTITIES[id]}: ${count} `;
        const ref =
          id === "winterSquash"
            ? "nc-squash"
            : id === "poleBean"
              ? "nc-common-bean"
              : null;
        if (ref) {
          const a = document.createElement("a");
          a.href = defs.sources[ref].url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = "Identity reference";
          p.append(a);
        }
        return p;
      }),
    );
    const relations = sim.relationships;
    $("living-support").textContent = relations.length
      ? relations
          .map(
            (r) =>
              `${r.key}: ${r.available ? "eligible corn support available" : "no eligible neighboring corn support yet"}`,
          )
          .join(" · ") +
        ". Availability changes no growth, yield or fertility; attachment and stalk load remain unmodeled."
      : "No climbing common bean is currently planted. Nearby corn can provide an attributed support-availability relationship.";
  }
  const refresh = (action, { map = true } = {}) => {
    const details = !adventure || $("garden-menu").open;
    if (map) renderer.render();
    ui.update(action, { details });
    decorate({ details });
    adventure?.update();
    fieldControls?.update();
  };
  let downloaded = false, recoveryOn = false, recoveryRaw = null, recoveryCandidate = null;
  let recoveryMessage = "Recovery is off. Download your garden to keep it.";
  const recoverySlot = createRecoverySlot(() => localStorage);
  const recoveryOptions = document.createElement("details");
  recoveryOptions.id = "living-recovery";
  recoveryOptions.innerHTML = '<summary>Save recovery</summary><label><input id="living-recovery-enable" type="checkbox"> Keep a recovery copy on this browser</label><p>The copy includes this garden and your note draft. Restore it explicitly after returning. Downloads remain your portable copy.</p><button id="living-recovery-restore" class="ui-button" hidden>Restore recovery</button><button id="living-recovery-download" class="ui-button" hidden>Download recovery data</button><button id="living-recovery-forget" class="ui-button" hidden>Remove recovery copy</button>';
  $("living-tools").prepend(recoveryOptions);
  const recoveryStatus = document.createElement("p");
  recoveryStatus.id = "living-recovery-status";
  recoveryStatus.setAttribute("role", "status");
  $("game-controls").append(recoveryStatus);
  function updateSaveStatus() {
    setText("save-size", downloaded ? "Garden file generated. Keep the downloaded file." : "Garden has changes to download.");
    setText("living-recovery-status", recoveryMessage);
  }
  function inspectRecovery() {
    recoveryCandidate = null;
    $("living-recovery-restore").hidden = true;
    try {
      recoveryRaw = recoverySlot.read();
      recoveryCandidate = null;
      if (recoveryRaw !== null) {
        try { recoveryCandidate = readRecovery(recoveryRaw, authored); }
        catch { recoveryMessage = "Recovery data could not be read. It is preserved; download it before removing it."; }
        if (recoveryCandidate) recoveryMessage = "A recovery copy is available in Garden menu → Save recovery.";
      }
      $("living-recovery-enable").disabled = recoveryRaw !== null && !recoveryCandidate;
      $("living-recovery-restore").hidden = !recoveryCandidate;
      $("living-recovery-download").hidden = recoveryRaw === null;
      $("living-recovery-forget").hidden = recoveryRaw === null;
    } catch {
      recoveryMessage = "Browser recovery is unavailable. Download your garden to keep it.";
      $("living-recovery-enable").disabled = true;
    }
    updateSaveStatus();
  }
  function keepRecovery() {
    if (!recoveryOn) return;
    try {
      const draft = $("living-handoff-note").value;
      if (draft.length > MAX_NOTE_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(draft)) throw Error("Recovery note is invalid");
      const raw = JSON.stringify({ version: 1, garden: sim.snapshot(), incoming: incomingNote, draft });
      if (new TextEncoder().encode(raw).length > MAX_GARDEN_FILE_BYTES) throw Error("Recovery is too large; download the garden instead.");
      recoverySlot.write(raw);
      recoveryRaw = raw;
      recoveryMessage = "Recovery is on. This garden is kept on this browser.";
      $("living-recovery-download").hidden = false;
      $("living-recovery-forget").hidden = false;
    } catch (error) {
      recoveryOn = false;
      $("living-recovery-enable").checked = false;
      recoveryMessage = "Recovery could not be updated. Download your garden. " + (error.message.includes("another tab") ? error.message : "The earlier copy is preserved.");
    }
    updateSaveStatus();
  }
  function gardenChanged() { downloaded = false; keepRecovery(); updateSaveStatus(); }
  $("living-handoff-note").addEventListener("input", keepRecovery);
  $("living-recovery-enable").onchange = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) { $("living-recovery-enable").checked = recoveryOn; return; }
    const enable = () => { recoveryOn = true; $("living-recovery-enable").checked = true; keepRecovery(); };
    if (!$("living-recovery-enable").checked) {
      recoveryOn = false; recoveryMessage = "Recovery is off. Any earlier copy is preserved."; updateSaveStatus(); return;
    }
    $("living-recovery-enable").checked = false;
    if (recoveryRaw !== null) ui.message({ title: "Replace the recovery copy?", message: "This replaces the browser recovery with the garden currently open. You can restore or download the earlier copy first.", confirmText: "Replace recovery", cancelText: "Keep earlier copy", onConfirm: enable });
    else enable();
  };
  $("living-recovery-restore").onclick = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug.isOpen() || busy) return;
    inspectRecovery();
    if (!recoveryCandidate) return;
    const candidate = recoveryCandidate;
    ui.message({ title: "Restore this recovery?", message: `Restore week ${candidate.garden.week}? This replaces the garden and note draft in this tab. Download the open garden first to keep it.`, confirmText: "Restore garden", cancelText: "Keep current garden", onConfirm: () => {
      try {
        if (!recoverySlot.unchanged()) throw Error("changed");
      } catch { recoveryMessage = "Recovery changed or is unavailable. Try Restore again before replacing this garden."; updateSaveStatus(); return; }
      sim = candidate.garden; seed = sim.state.seed;
      resetVisit("resume"); incomingNote = candidate.incoming;
      $("living-handoff-note").value = candidate.draft;
      $("living-handoff-note").dispatchEvent(new Event("input"));
      recoveryOn = true; $("living-recovery-enable").checked = true;
      gardenChanged(); refresh();
    } });
  };
  $("living-recovery-download").onclick = () => { if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) return; if (recoveryRaw !== null) downloadFile(recoveryRaw, "trellis-recovery-data.json"); };
  $("living-recovery-forget").onclick = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) return;
    ui.message({ title: "Remove the recovery copy?", message: "Your open garden and downloaded files stay available. This removes only this browser's recovery copy.", confirmText: "Remove recovery", cancelText: "Keep recovery", onConfirm: () => {
    try { recoverySlot.forget(); recoveryOn = false; recoveryMessage = "Recovery copy removed. Download your garden to keep it."; $("living-recovery-enable").checked = false; inspectRecovery(); }
    catch { recoveryMessage = "Recovery changed or could not be removed. Reload before trying again."; updateSaveStatus(); }
  } });
  };
  inspectRecovery();
  window.addEventListener("storage", event => {
    if (event.key !== RECOVERY_KEY && event.key !== null) return;
    recoveryOn = false;
    $("living-recovery-enable").checked = false;
    inspectRecovery();
    recoveryMessage = "Recovery changed in another tab. Restore that copy or download this garden before continuing.";
    updateSaveStatus();
  });
  function downloadFile(raw, name) {
    const url = URL.createObjectURL(
        new Blob([raw], { type: "application/json" }),
      ),
      a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }
  function download() {
    downloaded = true; updateSaveStatus();
    downloadFile(
      JSON.stringify(sim.snapshot(), null, 2),
      `trellis-living-garden-${sim.state.seed}-week-${sim.week}.json`,
    );
  }
  function reviewRemoval(command) {
    const s = viewState(),
      key = `${s.selector.x},${s.selector.y}`,
      preview = previewLivingRemoval(
        s,
        sim.responses,
        sim.rules,
        key,
        command.action,
      );
    if (!preview) return false;
    const context = JSON.stringify(sim.snapshot());
    ui.message({
      title: `Remove ${label(preview.species)}?`,
      message: preview.paragraphs,
      confirmText:
        command.action === "harvest" ? "Harvest & remove" : "Remove plant",
      cancelText: "Keep this plant",
      onConfirm: () =>
        send({
          type: "confirmedRemoval",
          action: command.action,
          key,
          context,
        }),
    });
    const body = $("game-message-content");
    body.firstElementChild.id = "living-removal-copy";
    const detail = document.createElement("section");
    detail.id = "living-removal-details";
    const summary = document.createElement("button");
    summary.id = "living-removal-more";
    summary.className = "ui-button";
    summary.textContent = "Look more closely";
    summary.setAttribute("aria-expanded", "false");
    summary.setAttribute("aria-controls", "living-removal-numbers");
    const numbers = document.createElement("div");
    numbers.id = "living-removal-numbers";
    numbers.hidden = true;
    detail.append(summary, numbers);
    summary.onclick = () => {
      numbers.hidden = !numbers.hidden;
      summary.textContent = numbers.hidden
        ? "Look more closely"
        : "Hide details";
      summary.setAttribute("aria-expanded", String(!numbers.hidden));
      if (numbers.hidden || detail.dataset.loaded) return;
      detail.dataset.loaded = "true";
      const lines = [
        `This previews the next garden conditions, not the completed week’s account. Soil water here stays ${fmt(preview.waterAfter)} / 100 reserve units. This plant would stop requesting water from ${preview.rootCells.length} patch${preview.rootCells.length === 1 ? "" : "es"}, even if it received none last week.`,
      ];
      if (preview.species === "corn")
        lines.push(
          `${preview.lostSupport.length} bean(s) would lose their last eligible corn support; ${preview.retainedSupport.length} would keep another. Support availability does not change bean growth; climbing and attachment are not shown.`,
        );
      if (preview.cover.length)
        lines.push(
          "Cover effectiveness is an authored shading index within fixed patches, not measured leaf area. Mulch and overlapping squash can still shelter soil. This is not a forecast of water supply or plant health.",
        );
      lines.push(
        "Picking without removing the plant is not available yet. No plant material is returned as nutrients by this action.",
      );
      for (const text of lines) {
        const p = document.createElement("p");
        p.textContent = text;
        numbers.append(p);
      }
      if (preview.cover.length) {
        const table = document.createElement("table"),
          caption = document.createElement("caption");
        caption.textContent =
          "Modeled cover effectiveness before and after removal · fixed patches";
        table.append(caption);
        const header = document.createElement("tr");
        for (const text of ["Patch", "Before", "After"]) {
          const th = document.createElement("th");
          th.textContent = text;
          th.scope = "col";
          header.append(th);
        }
        table.append(header);
        for (const c of preview.cover) {
          const row = document.createElement("tr");
          for (const text of [
            c.cell,
            fmt(c.before * 100) + "%",
            fmt(c.after * 100) + "%",
          ]) {
            const cell = document.createElement("td");
            cell.textContent = text;
            row.append(cell);
          }
          table.append(row);
        }
        numbers.append(table);
      }
    };
    body.append(detail);
    $("game-message-cancel").focus();
    return true;
  }
  function explainBlockedAction(action) {
    const t = sim.state.map[`${sim.state.selector.x},${sim.state.selector.y}`];
    if (sim.week >= MAX_WEEKS)
      return "These 52 weeks are complete. You can still look around and download the garden.";
    if (["fertilize", "weed"].includes(action))
      return "That action is not available in this garden yet.";
    if (action === "plant")
      return t.plantType
        ? "A plant is already growing here. You can keep it, harvest it when ready, or make room for another."
        : "Prepare the soil here before planting.";
    if (action === "water")
      return t.tile !== "tilled"
        ? "Prepare the soil before watering here."
        : "This patch is holding as much water as it can.";
    if (action === "mulch")
      return t.mulch
        ? "This patch already has mulch."
        : "Prepare the soil before adding mulch here.";
    if (action === "till")
      return t.tile === "tilled"
        ? "The soil here is already prepared."
        : terrainDescription(t.tile);
    if (action === "harvest")
      return t.plantType
        ? "This plant is not ready to harvest."
        : "There is no plant to harvest here.";
    if (action === "clear")
      return "There is no plant, mulch or natural feature to clear here.";
  }
  function send(command) {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug?.isOpen() || busy) return;
    if (
      adventure &&
      ["action", "plant"].includes(command.type) &&
      !command.careTargetReady
    ) {
      adventure.routeAction(command);
      return;
    }
    if (command.type === "confirmedRemoval") {
      const s = sim.state;
      if (
        command.key !== `${s.selector.x},${s.selector.y}` ||
        command.context !== JSON.stringify(sim.snapshot())
      ) {
        ui.message({
          title: "The garden changed",
          message: "Look at this patch again before removing a plant.",
        });
        return;
      }
      command = { type: "action", action: command.action };
    } else if (
      command.type === "action" &&
      sim.week < MAX_WEEKS &&
      ["clear", "harvest"].includes(command.action) &&
      reviewRemoval(command)
    )
      return;
    if (
      command.type === "action" &&
      command.action === "clear" &&
      !command.landscapeConfirmed
    ) {
      const context = JSON.stringify(sim.snapshot()),
        key = `${sim.state.selector.x},${sim.state.selector.y}`;
      const review = landscapeRemoval(sim.state.map[key]);
      if (review) {
        ui.message({
          title: review.title,
          message: [
            ...review.message,
            `Tending time: ${workTime(actionMinutes(sim.state.map[key], sim.rules.actions.clear))}.`,
          ],
          confirmText: review.confirm,
          cancelText: "Keep this feature",
          onConfirm: () => {
            if (context === JSON.stringify(sim.snapshot()))
              send({ ...command, landscapeConfirmed: true });
          },
        });
        $("game-message-cancel").focus();
        return;
      }
    }
    if (command.type === "requestNewGame") {
      ui.message({
        title: "Restart this young garden?",
        message:
          "Download this garden first if you want to keep it. Restarting replaces this open garden." +
          ($("living-handoff-note").value.length
            ? " The note you are writing will be cleared."
            : ""),
        cancelText: "Cancel",
        onConfirm: () => {
          if (!study && !fixedSeed) seed = newSeed();
          sim = createLivingGarden(authored, { seed, landscape: !study });
          resetVisit("start");
          gardenChanged();
          refresh();
        },
      });
      return;
    }
    if (command.type === "requestEndDay") {
      ui.message({
        title: "Observe the next week?",
        message:
          "A week will pass in the garden. Any water or mulch you added is already in place. You can also watch without tending first.",
        confirmText: "Observe week",
        cancelText: "Cancel",
        onConfirm: () => send({ type: "completeDay" }),
      });
      return;
    }
    const before =
        command.type === "completeDay"
          ? { snapshot: sim.snapshot(), relationships: sim.relationships }
          : null,
      key = `${sim.state.selector.x},${sim.state.selector.y}`,
      opening = { ...sim.state.map[key] },
      openingMinutes = sim.state.time.hour * 60 + sim.state.time.minute;
    const result = sim.dispatch(command);
    if (["blocked", "error"].includes(result.status)) {
      adventure?.say(
        result.message ??
          explainBlockedAction(command.action) ??
          "That action is not available here.",
      );
      if (result.message)
        ui.message({ title: "Garden care", message: result.message });
      else if (
        command.type === "action" &&
        explainBlockedAction(command.action)
      )
        ui.message({
          title: "Garden care",
          message: explainBlockedAction(command.action),
        });
      else ui.blocked(result.action);
    } else if (result.status === "choosePlant") ui.choosePlant();
    else if (result.status === "changed") {
      if (before) recordVisit(before);
      else if (command.type === "plant")
        careNotice = `A young ${label(command.speciesId)} is planted here.`;
      else if (command.type === "action") {
        const ending = sim.state.map[key];
        if (command.action === "water")
          careNotice = `You watered ${opening.plantType ? "the soil around " + label(opening.plantType) : "this soil"}. Water is now available for plants here.`;
        else if (command.action === "mulch")
          careNotice =
            "Mulch is in place. It can help the soil hold on to water.";
        else if (["clear", "harvest"].includes(command.action))
          careNotice = landscapeRemoval(opening)
            ? `${landscapeRemoval(opening).message[0]} Bare soil is now exposed.${isSoil(opening) ? " Its water remains in the soil." : " The new soil is dry; water it before growing plants here."}`
            : `${opening.plantType ? label(opening.plantType) + " removed" : "Patch cleared"}. The soil keeps its water.${opening.mulch && !ending.mulch ? " The mulch was cleared too." : ""}`;
        else if (command.action === "till")
          careNotice = "The soil is prepared for planting.";
      }
      adventure?.record(command, {
        notice: careNotice,
        elapsed:
          sim.state.time.hour * 60 + sim.state.time.minute - openingMinutes,
        headline: recap?.headline,
      });
      fieldControls?.record(command);
      gardenChanged();
      refresh(result.action);
    }
    if (result.status === "ignored" && command.type === "move")
      adventure?.say(
        "You cannot move that way. A plant, rock, water or the garden edge may be in the way.",
      );
    if (result.status === "dayComplete" || result.dayComplete)
      send({ type: "requestEndDay" });
  }
  ui = createUI(defs, renderer, viewState, send);
  debug = createDebugWindow({
    helpText: "Living garden: inspect · advance 1–52 · undo · export",
    blocked: () => ui.modalOpen() || fieldControls?.isOpen() || busy,
    execute: (line) => {
      const result = sim.dispatch({ type: "debug", line });
      if (result.status === "changed") {
        resetVisit("debug");
        gardenChanged();
        refresh();
      }
      return result.message;
    },
    exportGarden: download,
    onClose: () => {
      if (sim.state.time.hour >= authored.dayEndHour && sim.week < MAX_WEEKS)
        send({ type: "requestEndDay" });
    },
  });
  $("living-export").onclick = () => {
    if (!ui.modalOpen() && !debug.isOpen() && !busy) download();
  };
  $("living-handoff-export").onclick = () => {
    if (ui.modalOpen() || fieldControls?.isOpen() || debug.isOpen() || busy) return;
    try {
      const raw = serializeLivingHandoff(
        sim.snapshot(),
        $("living-handoff-note").value,
        authored,
      );
      downloadFile(
        raw,
        `trellis-garden-to-pass-on-${sim.state.seed}-week-${sim.week}.json`,
      );
      downloaded = true; updateSaveStatus();
      $("living-handoff-status").textContent =
        "A garden file is ready to save and pass on. Your open garden has not changed.";
    } catch (error) {
      ui.message({
        title: "Could not prepare this garden",
        message: error.message,
      });
    }
  };
  $("living-file").onchange = async () => {
    const f = $("living-file").files?.[0];
    $("living-file").value = "";
    if (!f || busy || ui.modalOpen() || debug.isOpen()) return;
    busy = true;
    try {
      if (f.size > MAX_GARDEN_FILE_BYTES)
        throw Error("Choose a garden file of at most 8 MiB.");
      const opened = readLivingGardenFile(await f.text(), authored),
        candidate = opened.garden;
      busy = false;
      ui.message({
        title: "Open this garden?",
        message:
          `Saved at week ${candidate.week}. Opening it replaces the garden in this tab. Earlier week-to-week accounts are not included.` +
          ($("living-handoff-note").value.length
            ? " The note you are writing will be cleared."
            : ""),
        confirmText: "Open garden",
        cancelText: "Keep current garden",
        onConfirm: () => {
          sim = candidate;
          seed = sim.state.seed;
          resetVisit(opened.handoff ? "handoff" : "resume");
          incomingNote = opened.note;
          $("living-file-status").textContent =
            `Opened a garden saved at week ${sim.week}.` +
            (incomingNote?.text.trim()
              ? " A personal note is available above the garden."
              : "");
          gardenChanged();
          downloaded = true; updateSaveStatus();
          refresh();
        },
      });
      if (opened.note?.text.trim()) {
        const preview = document.createElement("section");
        preview.id = "living-handoff-preview";
        const title = document.createElement("h4"),
          text = document.createElement("p");
        title.textContent = `Note included with the week ${candidate.week} garden`;
        text.textContent = opened.note.text;
        preview.append(title, text);
        $("game-message-content").append(preview);
      }
      $("game-message-cancel").focus();
    } catch (error) {
      $("living-file-status").textContent =
        "File not opened; your garden and note are unchanged.";
      ui.message({
        title: "Could not open this garden",
        message: error.message,
      });
    } finally {
      busy = false;
    }
  };
  if (terminalMode)
    adventure = createGardenAdventure({
      defs,
      getGarden: () => sim,
      send,
      blocked: () => ui.modalOpen() || fieldControls?.isOpen() || debug.isOpen() || busy,
      refresh,
      read: () => $("living-open-learning").click(),
      save: download,
    });
  if (adventure && query.get("controls") !== "terminal") {
    fieldControls = installFieldControls({ getGarden: () => sim, adventure, send,
      ui: { ...ui, tileAtPoint: renderer.tileAtPoint },
      blocked: () => ui.modalOpen() || debug.isOpen() || busy, refresh });
  } else {
  installControls(
    defs.presentation.keyBindings,
    send,
    () => ui.modalOpen() || fieldControls?.isOpen() || debug.isOpen() || busy,
    {
      ...ui,
      identifyAt: (x, y) => {
        const hit = renderer.tileAtPoint(x, y);
        if (adventure && hit)
          adventure.inspect(`${hit.x},${hit.y}`, { scroll: true });
        ui.identifyAt(x, y);
      },
    },
  );
  }
  $("garden-menu")?.addEventListener("toggle", () => refresh(null, { map: false }));
  renderer.resize();
  refresh();
  const resizeGarden = () => { if (renderer.resize()) { renderer.render(); fieldControls?.update(); } };
  window.addEventListener("resize", resizeGarden);
  if (terminalMode) {
    const sizeObserver = new ResizeObserver(resizeGarden);
    sizeObserver.observe($("farm-view"));
  }
}
start().catch((error) => {
  console.error(error);
  document.getElementById("save-size").textContent =
    "Living garden could not start; normal gardens are untouched.";
});
