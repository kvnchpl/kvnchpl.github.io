import {
  parseGardenCommand,
  suggestGardenCommands,
  matchingPatches,
  matchingSpecies,
} from "./living-commands.mjs";
import { evaluateCondition, actionMinutes, workTime } from "../script/actions.js";
import { blocksTravel, landscapeComposition, isSoil } from "../script/terrain.js";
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
  section.innerHTML = '<p id="adventure-description" hidden></p><form id="adventure-form"><label for="adventure-command">Command</label><div><input id="adventure-command" type="text" maxlength="120" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="water strawberry" aria-describedby="adventure-help"><button type="submit">Do</button></div></form><p id="adventure-help">Click a patch to choose it. Moving keeps your choice.</p><p id="adventure-response" role="status" aria-live="polite" aria-atomic="true"></p><div id="adventure-actions" aria-label="Available commands"></div><div id="adventure-progress"></div><details id="adventure-command-list"><summary>More commands</summary><div id="adventure-quick" aria-label="Garden commands"></div><div id="adventure-suggestions" aria-label="Directions and help"></div></details><div id="adventure-choices" aria-label="Choose a patch"></div><details id="adventure-more"><summary>Recent responses</summary><ol id="adventure-journal" role="log" aria-live="off" tabindex="0" aria-label="Recent garden conversation"></ol></details>';
  $("tile-actions").before(section);
  $("tile-actions").hidden = true;
  document.body.classList.add("command-mode");
  const menu=el("details");menu.id="garden-menu";menu.append(el("summary","Garden menu"));
  $("game-container").after(menu);
  // Keep the original information available without adding extra main-view cards.
  for(const id of ["living-open-learning","living-banner","living-guide","living-observations","living-landscape","living-learning","living-tools"]) if($(id))menu.append($(id));
  $("living-export").textContent="Save garden";$("game-controls").append($("living-export"));
  $("living-observe-nearby").hidden=true;
  $("adventure-progress").append($("living-time-left"), $("end-day"));$("day-controls").hidden=true;
  menu.append($("debug-toggle"));
  $("move-label").textContent="Move orb";
  const tileHeading = $("info-panel").querySelector("h2");
  tileHeading.textContent = "Tile info";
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
  $("adventure-command-list").querySelector("summary").after($("adventure-help"), $("adventure-actions"), $("adventure-progress"));
  section.append(transcript, $("adventure-form"));
  menu.before($("adventure-command-list"));
  $("adventure-form").querySelector("label").textContent = ">";
  $("adventure-command").setAttribute("aria-label", "Garden command");
  if(!document.querySelector(".portfolio-heading")){const title=el("div");title.className="portfolio-heading";title.append(el("h1","Trellis"));$("top-button-bar").before(title);}

  let pinned = false;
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
  function inspect(k, { pin = true, paint = true } = {}) {
    if (blocked() || !current().revealed[k] || !current().map[k]) return;
    clearChoices();
    target = k;
    pinned = pin;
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
      menu.open=true;
      read();
      say("The field notes are open.");
      return;
    }
    if (intent.kind === "save") {
      save();
      say(
        "Your garden file is ready to download. Open it from Garden menu when you want to return.",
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
  for (const [text, cmd] of [
    ["Look around", "look around"],
    ["North", "go north"],
    ["South", "go south"],
    ["East", "go east"],
    ["West", "go west"],
    ["Observe next week", "observe next week"],
    ["Read notes", "read notes"],
    ["Save garden", "save"],
    ["Help", "help"],
  ])
    button(
      text,
      () => run(cmd),
      ["look around", "observe next week", "save"].includes(cmd)
        ? $("adventure-quick")
        : $("adventure-suggestions"),
    );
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
    const soil = isSoil(t)
      ? (t.moisture > 0
          ? "There is water in the soil."
          : "The soil has no water left. Watering will give plants here water for growth.") +
        (t.mulch ? " Mulch covers the soil and helps it hold water." : "") +
        (!t.plantType
          ? t.tile === "tilled"
            ? " You can plant here."
            : t.tile === "rockySoil"
              ? " Clear the loose stones before preparing this patch for planting."
              : " Prepare this patch if you want to plant here."
          : "")
      : description.soil;
    const relationship = description.relationship.replace(
      "Several plants request water from this patch.",
      "Plants nearby share the water in this soil.",
    );
    $("adventure-description").textContent = [
      t.plantType ? description.plant : `${label(t.tile)}.`,
      where(k) === "here" ? "This is the patch beneath you." : `It is ${where(k)} of you.`,
      soil,
      relationship,
      !nearby(k) ? "Move closer to tend this patch." : "",
    ].filter(Boolean).join(" ");
    const root = $("adventure-actions");
    root.replaceChildren();
    if (!nearby(k)) {
      root.append(
        el(
          "p",
          "You can look at this patch from here. Move the orb closer to tend it.",
        ),
      );
      return;
    }
    const [x, y] = k.split(",").map(Number);
    if (
      (x !== s.player.x || y !== s.player.y) &&
      !blocksTravel(t) &&
      !t.plantType
    )
      button(
        "Move here",
        () => send({ type: "move", dx: x - s.player.x, dy: y - s.player.y }),
        root,
      );
    if (g.week >= 52) return;
    for (const action of [
      "water",
      "till",
      "plant",
      "mulch",
      "harvest",
      "clear",
    ])
      if (evaluateCondition(t, defs.rules.actions[action].condition)) {
        const name = {
          water: "Water",
          till: "Prepare",
          plant: "Plant",
          mulch: "Mulch",
          harvest: "Harvest & remove",
          clear: t.plantType
            ? "Remove"
            : t.tile === "water"
              ? "Fill"
              : "Clear",
        }[action];
        const minutes = actionMinutes(t, defs.rules.actions[action]);
        const shortTime = minutes >= 60
          ? `${Math.floor(minutes / 60)}h${minutes % 60 ? minutes % 60 + "m" : ""}`
          : `${minutes}m`;
        const hint = button(
          `${name} (${shortTime})`,
          () =>
            run(
              action === "till"
                ? "prepare soil"
                : action === "clear" && t.tile === "water"
                  ? "fill"
                  : action,
            ),
          root,
        );
        hint.title = `${name} · ${workTime(minutes)}`;
        hint.setAttribute("aria-label",`${name} · ${workTime(minutes)}`);
      }
  }
  function record(command, { notice, elapsed = 0, headline } = {}) {
    clearChoices();
    if (["move", "select"].includes(command.type)) {
      const s = current();
      if (command.type === "select") target = `${s.selector.x},${s.selector.y}`;
      if (command.type === "move")
        say(
          `You move ${command.dx > 0 ? "east" : command.dx < 0 ? "west" : command.dy > 0 ? "south" : "north"}.${pinned && target && !nearby(target) ? ` Your chosen ${label(s.map[target].plantType ?? s.map[target].tile)} patch is now out of reach.` : ""}`,
        );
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
    clearChoices();
    $("adventure-command").value = "";
    $("adventure-journal").replaceChildren();
    say(
      origin === "resume" || origin === "handoff"
        ? "Welcome back to the garden. Check a plant to see how it is doing, or open Tend to care for it."
        : "Welcome to your garden. Walk with the arrows or W A S D; open the menu with Z or Enter, then choose Check or Tend. You can also click a patch or type a command below. Take your time—the garden waits while you do.",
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
      return target ? { ...current(), selector: this.target } : current();
    },
  };
}
