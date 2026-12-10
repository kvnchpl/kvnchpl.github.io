import {
  parseGardenCommand,
  suggestGardenCommands,
  matchingPatches,
  matchingSpecies,
} from "./living-commands.mjs";
import { workTime } from "../script/actions.js";
import { landscapeComposition } from "../script/terrain.js";
import { describeLivingPatch } from "./living-observation-view.mjs";
export function createGardenAdventure({
  defs,
  getGarden,
  send,
  blocked,
  refresh,
  read,
  save,
}) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, text) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const section = el("section");
  section.id = "garden-adventure";
  section.setAttribute("aria-label", "Garden commands");
  section.innerHTML = '<p id="adventure-description" hidden></p><form id="adventure-form"><label for="adventure-command">Command</label><div><input id="adventure-command" type="text" maxlength="120" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="water strawberry" aria-describedby="adventure-help"><button type="submit">Do</button></div></form><p id="adventure-help" hidden>Click a patch to choose it. Walking returns focus to the patch ahead.</p><p id="adventure-response" role="status" aria-live="polite" aria-atomic="true"></p><div id="adventure-choices" aria-label="Choose a patch"></div><details id="adventure-more"><summary>Recent responses</summary><ol id="adventure-journal" role="log" aria-live="off" tabindex="0" aria-label="Recent garden conversation"></ol></details>';
  $("tile-actions").before(section);
  $("tile-actions").hidden = true;
  document.body.classList.add("command-mode");
  const background=el("div");background.id="living-background";background.hidden=true;
  $("game-container").after(background);
  // Keep controller-owned nodes detached from ordinary play, without menu sections.
  for(const id of ["living-open-learning","living-banner","living-guide","living-observations","living-landscape","living-learning","living-tools","living-recovery-status"]) if($(id))background.append($(id));
  $("living-export").textContent="Save garden";$("game-controls").append($("living-export"));
  $("living-observe-nearby").hidden=true;
  background.append($("living-time-left"), $("end-day"));$("day-controls").hidden=true;
  background.append($("debug-toggle"));
  $("move-label").textContent="Move orb";
  const tileHeading = $("info-panel").querySelector("h2");
  tileHeading.textContent = "This patch";
  tileHeading.id = "tile-stat-heading";
  const stats = el("section");
  stats.id = "tile-stat-panel";
  stats.setAttribute("aria-labelledby", tileHeading.id);
  $("info-panel").prepend(stats);
  stats.append($("time-display"), tileHeading, $("tile-image"), $("living-patch-overview"));
  // Keep a bounded terminal transcript above the bottom input line.
  const transcript = el("div");
  transcript.id = "adventure-more";
  transcript.append($("adventure-journal"));
  section.querySelector("details#adventure-more").replaceWith(transcript);
  section.append(transcript, $("adventure-form"));
  const openGarden = el("button", "Open garden");
  openGarden.id = "living-open-garden";
  openGarden.className = "ui-button";
  openGarden.type = "button";
  openGarden.onclick = () => { if (!blocked()) $("living-file").click(); };
  $("game-controls").append(openGarden);
  $("adventure-form").querySelector("label").textContent = ">";
  $("adventure-command").setAttribute("aria-label", "Garden command");
  if(!document.querySelector(".portfolio-heading")){const title=el("div");title.className="portfolio-heading";title.append(el("h1","Trellis"));$("top-button-bar").before(title);}

  let pinned = false, mapFocused = false;
  let target = null,
    choicesContext = null;
  const label = (id) =>
    defs.presentation.plants.labels[id] ??
    defs.presentation.tiles.labels[id] ??
    id;
  const current = () => getGarden().state;
  const nearby = (key) => {
    const [x, y] = key.split(",").map(Number),
      p = current().player;
    return Math.abs(x - p.x) + Math.abs(y - p.y) <= 1;
  };
  const where = (key) => {
    const [x, y] = key.split(",").map(Number),
      p = current().player;
    return (
      [
        x === p.x ? "" : `${Math.abs(x - p.x)} ${x < p.x ? "west" : "east"}`,
        y === p.y ? "" : `${Math.abs(y - p.y)} ${y < p.y ? "north" : "south"}`,
      ]
        .filter(Boolean)
        .join(", ") || "here"
    );
  };
  function say(text) {
    const item = el("li", text);
    $("adventure-journal").append(item);
    $("adventure-response").textContent = text;
    while ($("adventure-journal").children.length > 40)
      $("adventure-journal").firstElementChild.remove();
    $("adventure-journal").scrollTop = $("adventure-journal").scrollHeight;
  }
  function button(text, fn, root) {
    const b = el("button", text);
    b.type = "button";
    b.onclick = () => {
      if (!blocked()) fn();
    };
    root.append(b);
    return b;
  }
  function key() {
    return target ?? `${current().selector.x},${current().selector.y}`;
  }
  function clearChoices() {
    $("adventure-choices").replaceChildren();
    choicesContext = null;
  }
  function inspect(k, { pin = true, paint = true, highlight = false } = {}) {
    if (blocked() || !current().revealed[k] || !current().map[k]) return;
    clearChoices();
    target = k;
    pinned = pin;
    mapFocused = highlight;
    if (paint) refresh();

  }
  function routeAction(command) {
    const k = key(),
      s = current(),
      [x, y] = k.split(",").map(Number);
    if (!nearby(k)) {
      say("That patch is out of reach. Move closer before tending it.");
      return;
    }
    send({ type: "select", dx: x - s.player.x, dy: y - s.player.y });
    send({ ...command, careTargetReady: true });
  }
  function perform(intent, k) {
    if (k) inspect(k);
    if (intent.kind === "look") {
      say($("adventure-description").textContent);
      return;
    }
    if (
      intent.requiresTerrain &&
      current().map[key()].tile !== intent.requiresTerrain
    ) {
      say("Choose an open-water patch to fill.");
      return;
    }
    routeAction({ type: "action", action: intent.action });
  }
  function resolve(intent) {
    if (intent.target === "here") {
      const p = current().player;
      perform(intent, `${p.x},${p.y}`);
      return;
    }
    if (!intent.target || intent.target === "selected") {
      perform(intent);
      return;
    }
    const candidates = matchingPatches(current(), intent.target, label);
    if (!candidates.length) {
      say(
        `I cannot find “${intent.target}” in the revealed garden. Click a patch or try another name.`,
      );
      return;
    }
    if (candidates.length === 1) {
      perform(intent, candidates[0]);
      return;
    }
    say("Which patch do you mean? Choose one below, or click the map.");
    choicesContext = JSON.stringify(getGarden().snapshot());
    const context = choicesContext;
    for (const k of candidates)
      button(
        `${label(current().map[k].plantType ?? current().map[k].tile)} · ${where(k)}`,
        () => {
          if (context !== JSON.stringify(getGarden().snapshot())) {
            clearChoices();
            say("The garden changed. Ask again or click the patch you mean.");
            return;
          }
          clearChoices();
          perform(intent, k);
        },
        $("adventure-choices"),
      );
  }
  function run(raw) {
    if (blocked()) return;
    clearChoices();
    const text = raw.trim();
    if (!text) return;
    say(`› ${text.slice(0, 120)}`);
    const intent = parseGardenCommand(raw);
    if (intent.kind === "here") {
      const p = current().player;
      inspect(`${p.x},${p.y}`);
      say("You choose the patch under the orb.");
      return;
    }
    if (intent.kind === "move") {
      send({ type: "move", dx: intent.dx, dy: intent.dy });
      return;
    }
    if (intent.kind === "action" || intent.kind === "look") {
      resolve(intent);
      return;
    }
    if (intent.kind === "plant") {
      if (intent.species === null) {
        routeAction({ type: "action", action: "plant" });
        return;
      }
      const ids = matchingSpecies(intent.species, defs.rules.species, label);
      if (ids.length !== 1) {
        say("Choose Plant from the Tend menu to see every plant, or type its full name, such as plant strawberry or plant bush common bean.");
        return;
      }
      routeAction({ type: "plant", speciesId: ids[0] });
      return;
    }
    if (intent.kind === "observe") {
      if (getGarden().week >= 52) {
        say(
          "This observation window is complete. You can still explore or save the garden.",
        );
        return;
      }
      send({ type: "requestEndDay" });
      return;
    }
    if (intent.kind === "read") {
      const notes = $("living-learning");
      $("game-container").after(notes);
      notes.hidden = false;
      read();
      say("The field notes are open.");
      return;
    }
    if (intent.kind === "save") {
      save();
      say(
        "Your garden file is ready to download. Use Open garden when you want to return.",
      );
      return;
    }
    if (intent.kind === "around") {
      const names = Object.keys(landscapeComposition(current().map)).map(label);
      say(
        `Around you: ${names.join(", ")}. Click a patch to look closer, or move north, south, east or west.`,
      );
      return;
    }
    say(
      intent.kind === "help"
        ? "Try look around, go north, water, prepare soil, plant strawberry, mulch, harvest, clear, fill water, observe next week, read notes or save. Actions apply to the patch you are looking at."
        : "I do not know that command. Try help, or choose one of the suggested actions.",
    );
  }
  const commandInput = $("adventure-command");
  const completions = el("div");
  completions.id = "adventure-completions";
  completions.setAttribute("role", "listbox");
  completions.setAttribute("aria-label", "Command suggestions");
  completions.hidden = true;
  $("adventure-form").append(completions);
  commandInput.setAttribute("role", "combobox");
  commandInput.setAttribute("aria-autocomplete", "list");
  commandInput.setAttribute("aria-controls", completions.id);
  commandInput.setAttribute("aria-expanded", "false");
  let suggestions = [], activeSuggestion = -1;
  function dismissCompletions() {
    suggestions = [];
    activeSuggestion = -1;
    completions.hidden = true;
    completions.replaceChildren();
    commandInput.setAttribute("aria-expanded", "false");
    commandInput.removeAttribute("aria-activedescendant");
  }
  function acceptCompletion(index) {
    if (blocked() || !suggestions[index]) return;
    commandInput.value = suggestions[index].text;
    dismissCompletions();
    commandInput.focus({ preventScroll: true });
  }
  commandInput.addEventListener("input", () => {
    dismissCompletions();
    if (blocked() || commandInput.matches(":not(:focus)")) return;
    suggestions = suggestGardenCommands(commandInput.value, current(), defs.rules.species, label, key());
    for (const [index, suggestion] of suggestions.entries()) {
      const option = el("button", suggestion.text + (suggestion.outOfReach ? " — move closer" : ""));
      option.type = "button";
      option.id = `adventure-completion-${index}`;
      option.tabIndex = -1;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.addEventListener("mousedown", event => event.preventDefault());
      option.onclick = () => acceptCompletion(index);
      completions.append(option);
    }
    completions.hidden = !suggestions.length;
    commandInput.setAttribute("aria-expanded", String(Boolean(suggestions.length)));
  });
  commandInput.addEventListener("keydown", event => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || completions.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismissCompletions();
    } else if (["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      activeSuggestion = activeSuggestion < 0
        ? (event.key === "ArrowDown" ? 0 : suggestions.length - 1)
        : (activeSuggestion + (event.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length;
      for (const [index, option] of [...completions.children].entries())
        option.setAttribute("aria-selected", String(index === activeSuggestion));
      const option = completions.children[activeSuggestion];
      commandInput.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else if ((event.key === "Tab" && !event.shiftKey) || (event.key === "Enter" && activeSuggestion >= 0)) {
      event.preventDefault();
      acceptCompletion(activeSuggestion < 0 ? 0 : activeSuggestion);
    }
  });
  commandInput.addEventListener("blur", event => {
    if (!completions.contains(event.relatedTarget)) dismissCompletions();
  });
  $("adventure-form").onsubmit = (event) => {
    event.preventDefault();
    if (blocked()) return;
    const input = $("adventure-command"),
      raw = input.value;
    input.value = "";
    dismissCompletions();
    run(raw);
  };
  function update() {
    const g = getGarden(),
      s = current(),
      k = key(),
      t = s.map[k];
    if (!t) return;
    if (choicesContext && choicesContext !== JSON.stringify(g.snapshot()))
      clearChoices();
    const description = describeLivingPatch(
      s,
      g.footprint,
      g.observation,
      k,
      label,
    );
    $("adventure-description").textContent = [
      t.plantType ? description.plant : `${label(t.tile)}.`,
      where(k) === "here" ? "This is the patch beneath you." : `It is ${where(k)} of you.`,
      description.soil,
      description.relationship,
      g.week < 52 ? description.care : "You can keep exploring or save this garden.",
      !nearby(k) ? "Move closer to tend this patch." : "",
    ].filter(Boolean).join(" ");
  }
  function record(command, { notice, elapsed = 0, headline } = {}) {
    clearChoices();
    if (["move", "select"].includes(command.type)) {
      const s = current();
      if (command.type === "select") target = `${s.selector.x},${s.selector.y}`;
      if (command.type === "move") {
        target = null;
        pinned = false;
        mapFocused = false;
        say(
          `You move ${command.dx > 0 ? "east" : command.dx < 0 ? "west" : command.dy > 0 ? "south" : "north"}.`,
        );
      }
      return;
    }
    if (command.type === "completeDay") {
      say(headline ?? "A week passes. Look around to see what changed.");
      return;
    }
    if (notice)
      say(`${notice}${elapsed ? ` This took ${workTime(elapsed)}.` : ""}`);
  }
  function reset(origin) {
    target = null;
    pinned = false;
    mapFocused = false;
    clearChoices();
    $("adventure-command").value = "";
    $("adventure-journal").replaceChildren();
    say(
      origin === "resume" || origin === "handoff"
        ? "Welcome back to the garden. Check a plant to see how it is doing, or open Tend to care for it."
        : "Welcome to your garden. Walk with the arrows and turn with W A S D; open the menu with Space, Z or Enter, then choose Check or Tend. You can also click a patch or type a command below. Take your time—the garden waits while you do.",
    );
  }
  reset("start");
  update();
  return {
    run,
    say,
    update,
    record,
    reset,
    inspect,
    routeAction,
    get pinned() { return pinned; },
    get targetLabel() { const tile = current().map[key()]; return label(tile.plantType ?? tile.tile); },
    get target() {
      if (!target) return null;
      const [x, y] = target.split(",").map(Number);
      return { x, y };
    },
    viewState() {
      return { ...current(), ...(target ? { selector: this.target } : {}), showSelector: mapFocused };
    },
  };
}
