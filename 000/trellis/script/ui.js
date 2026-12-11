import { isSoil, terrainDescription } from "./terrain.js";
import { supportRelations } from "./relationships.js";
import { growthPausedForMoisture } from "./state.js";
import {
  actionMinutes,
  workTime,
  evaluateCondition,
  getBlockedActionMessages,
} from "./actions.js";

// Presentation owns DOM and focus only. Every garden change is a command sent
// to the controller, including plant choices and completed-day confirmation.
export function createUI(
  { rules, presentation: display, strings, sources },
  renderer,
  getState,
  send,
) {
  const $ = (id) => document.getElementById(id);
  const canvas = $("game-canvas");
  const identification = document.createElement("div");
  identification.id = "tile-identification";
  identification.hidden = true;
  identification.setAttribute("role", "status");
  identification.setAttribute("aria-live", "polite");
  identification.setAttribute("aria-atomic", "true");
  $("farm-view").append(identification);
  canvas.setAttribute(
    "aria-label",
    canvas.getAttribute("aria-label") +
      " Click or tap a tile to identify it; press I to identify the selected tile, Escape to dismiss.",
  );
  function hideIdentification() {
    identification.hidden = true;
    canvas.removeAttribute("aria-describedby");
  }
  function identifyAt(clientX, clientY) {
    const hit = renderer.tileAtPoint(clientX, clientY);
    hideIdentification();
    if (!hit) return;
    const { tile } = hit;
    const title = document.createElement("strong"),
      detail = document.createElement("span");
    title.textContent = tile.plantType
      ? (display.plants.labels[tile.plantType] ?? tile.plantType)
      : (display.tiles.labels[tile.tile] ?? "Ground");
    const stages = {
      sprout: "Young plant",
      leafy: "Growing leaves",
      rosette: "Leaf rosette",
      mature: "Mature leaves",
      root: "Storage root",
      bud: "Flower buds",
      shoot: "Young plant",
      pod: "Growing pods",
      seedling: "Young plant",
      sapling: tile.plantType === "blueberry" ? "Young shrub" : "Young tree",
      flower: "Flowering",
      fruiting: "Fruiting",
      stalk: "Growing stalk",
      cob: "Growing cobs",
      vine: "Growing vine",
      tree: "Tree",
    };
    const facts = tile.plantType
      ? [
          tile.readyToHarvest
            ? "Ready to harvest"
            : (stages[tile.growthStage] ??
              tile.growthStage.replace(/([A-Z])/g, " $1")),
        ]
      : [
          ["grass", "wildflowers", "rockySoil", "rock", "water"].includes(
            tile.tile,
          )
            ? terrainDescription(tile.tile)
            : "No plant growing here",
        ];
    if (isSoil(tile))
      facts.push(tile.moisture > 0 ? "Water in the soil" : "No water left in the soil");
    if (tile.mulch) facts.push("Mulch covers the soil");
    detail.textContent = facts.join(" · ");
    identification.replaceChildren(title, detail);
    identification.hidden = false;
    canvas.setAttribute("aria-describedby", identification.id);
    const bounds = canvas.getBoundingClientRect(),
      parent = $("farm-view").getBoundingClientRect(),
      box = identification.getBoundingClientRect();
    identification.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, hit.clientX - box.width / 2)) - parent.left}px`;
    identification.style.top = `${Math.max(8, Math.min(innerHeight - box.height - 8, Math.max(bounds.top, hit.clientY - box.height - 12))) - parent.top}px`;
  }
  function identifySelected() {
    const state = getState(),
      rect = canvas.getBoundingClientRect(),
      count = display.viewport.tiles;
    identifyAt(
      rect.left +
        ((state.selector.x - state.player.x + Math.floor(count / 2) + 0.5) *
          rect.width) /
          count,
      rect.top +
        ((state.selector.y - state.player.y + Math.floor(count / 2) + 0.5) *
          rect.height) /
          count,
    );
  }
  document.addEventListener("pointerdown", (event) => {
    if (event.target !== canvas) hideIdentification();
  });
  canvas.addEventListener("blur", hideIdentification);
  window.addEventListener("resize", hideIdentification);
  let activeModal = null,
    returnFocus = null,
    returnAction = null;
  let plantButtons = [];
  let cancelHandler = null;
  function cancelDialog() { close(); cancelHandler?.(); }
  const modalOpen = () => activeModal !== null;
  function close() {
    $("plant-modal-overlay").style.display = "none";
    $("game-message-overlay").style.display = "none";
    $("top-button-bar").inert = false;
    $("game-container").inert = false;
    activeModal = null;
    const target = returnAction
      ? document.querySelector(`[data-action="${returnAction}"]`)
      : returnFocus;
    (target?.isConnected ? target : $("game-canvas")).focus({
      preventScroll: true,
    });
    returnFocus = null;
    returnAction = null;
  }
  function open(id) {
    hideIdentification();
    if (!modalOpen()) {
      returnFocus = document.activeElement;
      returnAction = returnFocus?.dataset.action || null;
    }
    $("plant-modal-overlay").style.display = "none";
    $("game-message-overlay").style.display = "none";
    activeModal = $(id);
    $(
      id === "plant-modal" ? "plant-modal-overlay" : "game-message-overlay",
    ).style.display = "flex";
    $("top-button-bar").inert = true;
    $("game-container").inert = true;
  }
  function message({
    title,
    message,
    confirmText = "OK",
    cancelText,
    onConfirm = () => {},
  }) {
    $("game-message-title").textContent = title;
    const body = $("game-message-content");
    body.replaceChildren();
    if (Array.isArray(message)) {
      const list = document.createElement("ul");
      for (const text of message) {
        const item = document.createElement("li");
        item.textContent = text;
        list.append(item);
      }
      body.append(list);
    } else {
      const text = document.createElement("div");
      text.textContent = message;
      body.append(text);
    }
    const confirm = $("game-message-confirm"),
      cancel = $("game-message-cancel");
    confirm.textContent = confirmText;
    confirm.onclick = () => {
      close();
      onConfirm();
    };
    cancel.style.display = cancelText ? "inline-block" : "none";
    cancel.textContent = cancelText || "Cancel";
    cancel.onclick = cancelDialog;
    $("game-message-overlay").onclick = (event) => {
      if (event.target === $("game-message-overlay") && cancelText) cancelDialog();
    };
    open("game-message-modal");
    confirm.focus();
  }
  function blocked(action) {
    const state = getState(),
      tile = state.map[`${state.selector.x},${state.selector.y}`];
    const reasons = getBlockedActionMessages(
      tile,
      { ...rules.actions[action], name: action },
      strings,
    );
    message({
      title: `Cannot ${strings.actions[action] || action} this tile`,
      message: reasons.length
        ? reasons
        : ["The tile does not meet the requirements for this action."],
    });
  }
  function choosePlant() {
    const container = $("plant-modal-buttons");
    container.replaceChildren();
    plantButtons = [];
    Object.keys(rules.species).forEach((id, index) => {
      const button = document.createElement("button");
      button.className = "ui-button";
      button.textContent = `[${index + 1}] ${display.plants.labels[id]}`;
      button.onclick = () => {
        close();
        send({ type: "plant", speciesId: id });
      };
      container.append(button);
      plantButtons.push(button);
    });
    open("plant-modal");
    plantButtons[0]?.focus();
  }
  function dayComplete() {
    const stats = getState().dailyStats;
    message({
      title: "DAY COMPLETE",
      message: "",
      confirmText: "Continue",
      onConfirm: () => send({ type: "completeDay" }),
    });
    const body = $("game-message-content");
    body.replaceChildren();
    for (const [label, key] of [
      ["Steps walked", "steps"],
      ["Crops planted", "planted"],
      ["Tiles tilled", "tilled"],
      ["Tiles watered", "watered"],
      ["Tiles fertilized", "fertilized"],
      ["Crops harvested", "harvested"],
    ]) {
      const line = document.createElement("div");
      line.textContent = `${label}: ${stats[key]}`;
      body.append(line);
    }
  }
  function format(tile, key) {
    let value = tile[key];
    if ((key === "tile" || key === "plantType") && value == null)
      value = "none";
    if (typeof value === "boolean") value = value ? "Yes" : "No";
    if (key === "tile") value = display.tiles.labels[value] ?? value;
    if (key === "plantType") value = display.plants.labels[value] ?? value;
    if (
      (key === "moisture" || key === "fertility") &&
      typeof value === "number"
    )
      value = `${value}%`;
    return value ?? "–";
  }
  function update(action = null, { details: showDetails = true } = {}) {
    hideIdentification();
    const state = getState(),
      tile = state.map[`${state.selector.x},${state.selector.y}`];
    const focusedAction = document.activeElement?.dataset.action;
    const time = state.time,
      hour = ((time.hour - 1) % 12) + 1;
    $("time-display").textContent =
      `${rules.seasons[time.seasonIndex]} - WEEK ${time.week} - ${hour}:${String(time.minute).padStart(2, "0")} ${time.hour < 12 ? "AM" : "PM"}`;
    const image = renderer.imageFor(tile, state.selector.x, state.selector.y);
    const preview =
      renderer.previewFor?.(tile, state.selector.x, state.selector.y) ??
      image?.src;
    $("tile-image").style.display = preview ? "block" : "none";
    if (preview) $("tile-image").src = preview;
    if (!showDetails) return;
    const details = $("tile-details");
    details.replaceChildren();
    for (const key of display.tiles.detailsOrder) {
      const line = document.createElement("p"),
        label = document.createElement("strong"),
        value = document.createElement("span");
      label.textContent = `${display.tiles.labels[key] ?? key}: `;
      value.id = `tile-value-${key}`;
      value.textContent =
        !isSoil(tile) && ["moisture", "fertility"].includes(key)
          ? "Not tracked on this surface"
          : format(tile, key);
      if (action && Object.hasOwn(rules.actions[action].effect, key))
        value.className = "value-changed";
      line.append(label, value);
      details.append(line);
    }
    const species = rules.species[tile.plantType],
      response = species?.moistureResponse;
    const care = $("plant-care");
    care.hidden = !response;
    if (care.dataset.species !== (tile.plantType ?? ""))
      care.querySelector("details").open = false;
    care.dataset.species = tile.plantType ?? "";
    if (response) {
      $("growth-condition").textContent =
        tile.growthStage === species.growthStages.at(-1)
          ? "Growth stage complete. Keep caring for the plant."
          : growthPausedForMoisture(tile, species)
            ? "Growth paused: dry soil. Water to resume."
            : "Moisture available for the next growth step.";
      $("care-explanation").textContent = response.explanation;
      $("care-model-note").textContent = response.modelNote;
      $("care-sources").replaceChildren();
      for (const id of response.sourceIds) {
        const source = sources[id],
          link = document.createElement("a");
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = `${source.title} — ${source.attribution}`;
        $("care-sources").append(link);
      }
    }
    const relation = supportRelations(
        state,
        rules,
        state.selector.x,
        state.selector.y,
      )[0],
      relationship = $("relationship-care");
    relationship.hidden = !relation;
    const relationshipKey = relation
      ? `${tile.plantType}:${relation.definition.id}`
      : "";
    if (relationship.dataset.relationship !== relationshipKey)
      relationship.querySelector("details").open = false;
    relationship.dataset.relationship = relationshipKey;
    if (relation) {
      const r = relation.definition;
      $("relationship-status").textContent =
        relation.role === "climber"
          ? relation.available.length
            ? `Corn support available: ${relation.available.length} touching stalk${relation.available.length === 1 ? "" : "s"}.`
            : relation.nearby.length
              ? "Nearby corn is still too young for this support indicator."
              : "No sturdy corn support beside this pole bean."
          : relation.ready
            ? relation.available.length
              ? `Qualifying corn support beside ${relation.available.length} pole bean${relation.available.length === 1 ? "" : "s"}.`
              : "This corn qualifies for the support indicator; no pole bean is on a touching tile."
            : "This corn is too young for the support indicator.";
      $("relationship-explanation").textContent = r.explanation;
      $("relationship-model-note").textContent =
        r.modelNote +
        " A pale green connector marks available support when either plant is selected. Other supports are not evaluated.";
      $("relationship-art-note").textContent =
        relation.role === "climber"
          ? "Pole bean is an explicitly climbing type. Generic Beans keep their unspecified habit. Pole bean currently reuses generic bean sprites."
          : "";
      $("relationship-sources").replaceChildren();
      for (const id of r.sourceIds) {
        const source = sources[id],
          link = document.createElement("a");
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = `${source.title} — ${source.attribution}`;
        $("relationship-sources").append(link);
      }
    }
    const actions = $("tile-actions");
    actions.replaceChildren();
    for (const [name, def] of Object.entries(rules.actions).sort(
      ([a], [b]) =>
        Number(display.keyBindings.actions[a]) -
        Number(display.keyBindings.actions[b]),
    )) {
      const button = document.createElement("button");
      button.className = "ui-button";
      button.dataset.action = name;
      button.title = `Tending time: ${workTime(actionMinutes(tile, rules.actions[name]))}`;
      button.textContent = `[${display.keyBindings.actions[name]}] ${name === "clear" && tile.tile === "water" ? "fill with soil" : name}`;
      if (!evaluateCondition(tile, def.condition))
        button.classList.add("disabled");
      button.onclick = () => send({ type: "action", action: name });
      actions.append(button);
    }
    if (focusedAction && !modalOpen())
      document
        .querySelector(`[data-action="${focusedAction}"]`)
        ?.focus({ preventScroll: true });
  }
  function saveStatus(status) {
    $("download-save").hidden = !status.hasPrevious;
    $("download-backup").hidden = !status.hasBackup;
    if (status.protected) {
      const messages = {
        "upgrade-backup":
          "Not saved: an upgrade backup could not be kept. Your previous save is unchanged and can be downloaded.",
        "changed-save":
          "Not saved: your saved garden changed in another tab. Reload to use it; your previous save is preserved.",
        "invalid-state":
          "Not saved: this garden could not be saved safely. Your previous save is unchanged and can be downloaded.",
      };
      $("save-size").textContent =
        messages[status.reason] ||
        "Not saved: previous save could not be loaded and is preserved. Download it before using New Game to replace it.";
    } else if (status.bytes === null)
      $("save-size").textContent =
        "Not saved: browser storage is unavailable. Progress is kept for this visit.";
    else {
      const warning =
        status.bytes > display.saveSizeCriticalKB * 1024
          ? " ⚠⚠ close to limit!"
          : status.bytes > display.saveSizeWarningKB * 1024
            ? " ⚠ nearing limit"
            : "";
      $("save-size").textContent =
        `(${(status.bytes / 1024).toFixed(2)} KB${warning})`;
    }
  }
  $("plant-modal-cancel").onclick = cancelDialog;
  $("plant-modal-overlay").onclick = (event) => {
    if (event.target === $("plant-modal-overlay")) cancelDialog();
  };
  $("new-game").onclick = () => send({ type: "requestNewGame" });
  $("end-day").onclick = () => send({ type: "requestEndDay" });
  $("download-save").onclick = () => send({ type: "downloadSave" });
  $("download-backup").onclick = () => send({ type: "downloadBackup" });
  document.addEventListener("keydown", (event) => {
    if (!modalOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
    const buttons = [...activeModal.querySelectorAll("button")].filter(
      (button) => !button.disabled && button.getClientRects().length,
    );
    const focused = document.activeElement;
    if (event.key === "Tab") {
      event.preventDefault();
      const next =
        (buttons.indexOf(focused) +
          (event.shiftKey ? -1 : 1) +
          buttons.length) %
        buttons.length;
      buttons[next]?.focus();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (activeModal.id === "plant-modal") cancelDialog();
      else if ($("game-message-cancel").getClientRects().length) cancelDialog();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (buttons.includes(focused)) focused.click();
      return;
    }
    if (activeModal.id !== "plant-modal") return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const directions = {
      ArrowRight: 1,
      d: 1,
      ArrowLeft: -1,
      a: -1,
      ArrowDown: 2,
      s: 2,
      ArrowUp: -2,
      w: -2,
    };
    if (Object.hasOwn(directions, key)) {
      event.preventDefault();
      const index = plantButtons.indexOf(focused);
      plantButtons[
        Math.max(
          0,
          Math.min(
            plantButtons.length - 1,
            (index < 0 ? 0 : index) + directions[key],
          ),
        )
      ]?.focus();
    } else if (/^[1-9]$/.test(key)) {
      event.preventDefault();
      plantButtons[Number(key) - 1]?.click();
    }
  });
  return {
    onCancel(handler) { cancelHandler = handler; },
    update,
    identifyAt,
    identifySelected,
    hideIdentification,
    saveStatus,
    modalOpen,
    message,
    blocked,
    choosePlant,
    dayComplete,
  };
}
