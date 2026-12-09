import {
  parseGardenCommand,
  matchingPatches,
  matchingSpecies,
} from "./living-commands.mjs";
import { evaluateCondition, actionMinutes, workTime } from "../script/actions.js";
import { blocksTravel, landscapeComposition } from "../script/terrain.js";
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
  const $ = (id) => document.getElementById(id),
    panel = $("info-panel"),
    old = [...panel.children];
  const el = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const more = el("details");
  more.id = "adventure-more";
  more.append(el("summary", "More controls and detail"));
  const section = el("section");
  section.id = "garden-adventure";
  section.setAttribute("aria-label", "Garden conversation");
  section.innerHTML =
    '<h2>Here in the garden</h2><p id="adventure-description"></p><div id="adventure-actions" aria-label="Actions for this patch"></div><div id="adventure-choices" aria-label="Choose a patch"></div><h3>Your garden journal</h3><ol id="adventure-journal" role="log" aria-live="polite" aria-relevant="additions" tabindex="0" aria-label="Recent garden conversation"></ol><form id="adventure-form"><label for="adventure-command">What would you like to do?</label><div><input id="adventure-command" type="text" maxlength="120" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="adventure-help"><button type="submit">Do</button></div></form><p id="adventure-help">Click a map patch or type a command. Save a garden file to keep this visit.</p><div id="adventure-suggestions" aria-label="Suggested commands"></div>';
  const form = section.querySelector("form"),
    help = section.querySelector("#adventure-help"),
    journalHeading = section.querySelector("h3");
  section.insertBefore(form, journalHeading);
  section.insertBefore(help, journalHeading);
  const commandList = el("details");
  commandList.id = "adventure-command-list";
  commandList.append(
    el("summary", "Commands and directions"),
    section.querySelector("#adventure-suggestions"),
  );
  section.append(commandList);
  const quick = el("div");
  quick.id = "adventure-quick";
  quick.setAttribute("aria-label", "Garden commands");
  section.insertBefore(quick, journalHeading);
  for (const node of old)
    if (!["time-display", "living-time-left"].includes(node.id))
      more.append(node);
  panel.append(section, more);
  more.append($("top-button-bar"), $("living-visit"));
  document.body.classList.add("adventure-mode");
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
  function inspect(k, { scroll = false } = {}) {
    if (blocked() || !current().revealed[k] || !current().map[k]) return;
    clearChoices();
    target = k;
    refresh();
    if (scroll && innerWidth <= 700)
      $("adventure-actions").scrollIntoView({
        block: "nearest",
        behavior: "auto",
      });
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
    if (!intent.target || intent.target === "here") {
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
        say("Try plant strawberry, plant corn, plant bean or plant squash.");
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
      read();
      say("The field notes are open.");
      return;
    }
    if (intent.kind === "save") {
      save();
      say(
        "A garden file is ready to save. This temporary conversation is not included.",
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
  $("adventure-form").onsubmit = (event) => {
    event.preventDefault();
    if (blocked()) return;
    const input = $("adventure-command"),
      raw = input.value;
    input.value = "";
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
    $("adventure-description").textContent =
      `${label(t.plantType ?? t.tile)} · ${where(k)}. ${description.plant} ${description.soil}${description.relationship ? " " + description.relationship : ""}`;
    const root = $("adventure-actions");
    root.replaceChildren();
    if (!nearby(k)) {
      root.append(
        el(
          "p",
          "Move closer to tend this patch. You can still look at it from here.",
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
          till: "Prepare soil",
          plant: "Plant",
          mulch: "Add mulch",
          harvest: "Harvest & remove plant",
          clear: t.plantType
            ? "Remove plant"
            : t.tile === "water"
              ? "Fill with soil"
              : "Clear this patch",
        }[action];
        button(
          `${name} · ${workTime(actionMinutes(t, defs.rules.actions[action]))}`,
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
      }
  }
  function record(command, { notice, elapsed = 0, headline } = {}) {
    clearChoices();
    if (["move", "select"].includes(command.type)) {
      const s = current();
      target = `${s.selector.x},${s.selector.y}`;
      if (command.type === "move")
        say(
          `You move ${command.dx > 0 ? "east" : command.dx < 0 ? "west" : command.dy > 0 ? "south" : "north"}.${elapsed ? ` ${workTime(elapsed)} passes.` : ""}`,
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
    clearChoices();
    $("adventure-command").value = "";
    $("adventure-journal").replaceChildren();
    say(
      origin === "resume" || origin === "handoff"
        ? "A saved garden is open. This conversation begins here; earlier observations were not saved."
        : "You arrive in the garden. Look around, choose a patch, or type help. Nothing advances while you pause.",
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
