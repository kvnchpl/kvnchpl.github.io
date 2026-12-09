import { actionMinutes, workTime } from "./actions.js";
import { landscapeRemoval } from "./terrain.js";
import { createDebugWindow } from "./debug-window.js";
import { serializeGame } from "./saves.js";
import { loadDefinitions } from "./config.js";
import { createSimulation } from "./simulation.js";
import { createBrowserStorage } from "./storage.js";
import { createRenderer } from "./renderer.js";
import { createUI } from "./ui.js";
import { installControls } from "./player.js";

// The browser controller coordinates the model and its adapters. Simulation
// modules have no dependency on this entry point, DOM, storage or artwork.
async function start() {
  const definitions = await loadDefinitions();
  const { rules, presentation } = definitions;
  const query = new URLSearchParams(location.search);
  // Only the loopback comparison server supplies preview metadata. Its saves
  // are isolated from the visitor's normal garden and from other sessions.
  const preview =
    definitions.artwork.preview === true &&
    ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  const session = query.get("preview");
  const key = preview
    ? `trellis:artwork-preview:${/^[a-z0-9-]{1,64}$/.test(session ?? "") ? session : "manual"}`
    : "trellisSave";
  const storage = createBrowserStorage(rules, () => localStorage, key);
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  let simulation = createSimulation(rules, {
    seed: newSeed(),
    savedState: storage.load(),
  });
  const getState = () => simulation.state;
  const renderer = createRenderer(
    definitions,
    getState,
    query.get("artwork") || undefined,
  );
  await renderer.load();
  function download(raw, name) {
    const url = URL.createObjectURL(
      new Blob([raw], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  let ui, debug;
  const refresh = (action) => {
    renderer.render();
    ui.update(action);
    ui.saveStatus(storage.save(getState()));
  };
  function send(command) {
    if (ui.modalOpen() || debug?.isOpen()) return;
    if (command.type === "requestNewGame") {
      ui.message({
        title: "Start a new game?",
        message: "This will replace your current farm and active save.",
        cancelText: "Cancel",
        onConfirm: () => {
          storage.replace();
          simulation = createSimulation(rules, { seed: newSeed() });
          refresh();
        },
      });
      return;
    }
    if (command.type === "requestEndDay") {
      ui.message({
        title: "End the day?",
        message: "You won’t be able to take more actions today.",
        confirmText: "End Day",
        cancelText: "Cancel",
        onConfirm: ui.dayComplete,
      });
      return;
    }
    if (command.type === "downloadSave" || command.type === "downloadBackup") {
      const raw =
        command.type === "downloadBackup"
          ? storage.readBackup()
          : storage.readRaw();
      if (raw === null) return;
      download(
        raw,
        command.type === "downloadBackup"
          ? "trellis-before-upgrade.json"
          : "trellis-previous-save.json",
      );
      return;
    }
    if (
      command.type === "action" &&
      command.action === "clear" &&
      !command.landscapeConfirmed
    ) {
      const context = serializeGame(getState()),
        state = getState();
      const review = landscapeRemoval(
        state.map[`${state.selector.x},${state.selector.y}`],
      );
      if (review) {
        ui.message({
          title: review.title,
          message: [
            ...review.message,
            `Tending time: ${workTime(actionMinutes(state.map[`${state.selector.x},${state.selector.y}`], rules.actions.clear))}.`,
          ].filter((line) => !line.startsWith("In the living garden")),
          confirmText: review.confirm,
          cancelText: "Keep this feature",
          onConfirm: () => {
            if (context === serializeGame(getState()))
              send({ ...command, landscapeConfirmed: true });
          },
        });
        document.getElementById("game-message-cancel").focus();
        return;
      }
    }
    const result = simulation.dispatch(command);
    if (result.status === "blocked") {
      if (result.message)
        ui.message({ title: "Time for this work", message: result.message });
      else ui.blocked(result.action);
    } else if (result.status === "choosePlant") ui.choosePlant();
    else if (result.status === "changed") refresh(result.action);
    if (result.status === "dayComplete" || result.dayComplete) ui.dayComplete();
  }
  ui = createUI(definitions, renderer, getState, send);
  debug = createDebugWindow({
    blocked: ui.modalOpen,
    execute: (line) => {
      const result = simulation.dispatch({ type: "debug", line });
      if (result.status === "changed") refresh();
      return result.message;
    },
    exportGarden: () =>
      download(serializeGame(getState()), "trellis-debug-garden.json"),
    onClose: () => {
      if (getState().time.hour >= rules.dayEndHour) ui.dayComplete();
    },
  });
  installControls(
    presentation.keyBindings,
    send,
    () => ui.modalOpen() || debug.isOpen(),
    ui,
  );
  renderer.resize();
  refresh();
  if (getState().time.hour >= rules.dayEndHour) ui.dayComplete();
  window.addEventListener("resize", () => {
    renderer.resize();
    renderer.render();
  });
}
start().catch((error) => {
  console.error("Error initializing game:", error);
  document.getElementById("save-size").textContent =
    "The garden could not load. Reload to try again; your previous save is unchanged.";
});
