// A small literal vocabulary, not evaluated code or generated botanical advice.
const clean = (s) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ");
export function parseGardenCommand(raw) {
  if (typeof raw !== "string" || raw.length > 120) return { kind: "unknown" };
  const text = raw.trim() === "?" ? "help" : clean(raw),
    directions = {
      north: [0, -1],
      south: [0, 1],
      east: [1, 0],
      west: [-1, 0],
      n: [0, -1],
      s: [0, 1],
      e: [1, 0],
      w: [-1, 0],
    };
  const direction = text.replace(/^(go|move|walk) /, "");
  if (directions[direction])
    return {
      kind: "move",
      dx: directions[direction][0],
      dy: directions[direction][1],
    };
  if (["here","look here","look at here","select here"].includes(text)) return {kind:"here"};
  if (["help", "commands", "?"].includes(text)) return { kind: "help" };
  if (["look around", "around"].includes(text)) return { kind: "around" };
  if (
    [
      "observe",
      "observe next week",
      "wait",
      "wait a week",
      "next week",
    ].includes(text)
  )
    return { kind: "observe" };
  if (["read", "read notes", "field notes"].includes(text))
    return { kind: "read" };
  if (["save", "download", "save garden"].includes(text))
    return { kind: "save" };
  const look = text.match(/^(?:look(?: at)?|inspect)(?: (.+))?$/);
  if (look)
    return { kind: "look", target: look[1]?.replace(/^the /, "") ?? null };
  if (text === "plant") return { kind: "plant", species: null };
  if (text.startsWith("plant "))
    return { kind: "plant", species: text.slice(6).replace(/ here$/, "") };
  if (["prepare", "prepare soil", "till"].includes(text))
    return { kind: "action", action: "till", target: null };
  const action = text.match(
    /^(water|mulch|harvest|clear|remove|fill)(?: (.+))?$/,
  );
  if (action)
    return {
      kind: "action",
      action: { remove: "clear", fill: "clear" }[action[1]] ?? action[1],
      target:
        action[2]
          ?.replace(/^the /, "")
          .replace(/^(?:this |selected )?(?:tile|patch)$/, "selected") ?? null,
      ...(action[1] === "fill" ? { requiresTerrain: "water" } : {}),
    };
  return { kind: "unknown" };
}
export function matchingPatches(state, query, labels) {
  const aliases = {
    strawberries: "strawberry",
    peas: "pea",
    blueberries: "blueberry",
    clover: "redClover",
    tomatoes: "tomato",
    carrots: "carrot",
    radishes: "radish",
    sunflowers: "sunflower",
    maple: "sugarMaple",
    strawberry: "strawberry",
    beans: ["poleBean", "beans"],
    bean: ["poleBean", "beans"],
    "common bean": ["poleBean", "beans"],
    "climbing common bean": "poleBean",
    corn: "corn",
    squash: "winterSquash",
    "winter squash": "winterSquash",
    flowers: "wildflowers",
    wildflowers: "wildflowers",
    "wild flowers": "wildflowers",
    rocks: "rock",
    stones: "rockySoil",
    "stony soil": "rockySoil",
    grass: "grass",
    water: "water",
    soil: "soil",
  };
  const name = clean(query),
    id = aliases[name];
  return Object.entries(state.map)
    .filter(
      ([key, t]) =>
        state.revealed[key] &&
        (id
          ? [].concat(id).includes(t.plantType ?? t.tile)
          : clean(labels(t.plantType ?? t.tile)) === name || (t.plantType ?? t.tile).toLowerCase() === name),
    )
    .map(([key]) => key);
}
export function matchingSpecies(name, species, label) {
  const aliases = {
    strawberries: "strawberry",
    peas: "pea",
    blueberries: "blueberry",
    clover: "redClover",
    tomatoes: "tomato",
    carrots: "carrot",
    radishes: "radish",
    sunflowers: "sunflower",
    maple: "sugarMaple",
    bean: ["poleBean", "beans"],
    beans: ["poleBean", "beans"],
    "common bean": ["poleBean", "beans"],
    squash: "winterSquash",
    "winter squash": "winterSquash",
  };
  return Object.keys(species).filter(
    (id) =>
      [].concat(aliases[clean(name)] ?? name).includes(id) ||
      clean(label(id)) === clean(name) ||
      id.toLowerCase() === clean(name),
  );
}

// Read-only completions from the literal vocabulary and revealed garden.
export function suggestGardenCommands(raw, state, species, label, selectedKey) {
  if (typeof raw !== "string" || raw.length > 120 || !raw.trim()) return [];
  const prefix = raw.toLowerCase().trimStart().replace(/\s+/g, " ");
  const candidates = new Map();
  const reachable = key => {
    const [x, y] = key.split(",").map(Number);
    return Math.abs(x - state.player.x) + Math.abs(y - state.player.y) <= 1;
  };
  const add = (text, outOfReach = false) => candidates.set(text, { text, outOfReach });
  for (const text of ["water", "mulch", "prepare soil", "plant", "harvest", "clear", "fill water",
    "look around", "look here", "go north", "go south", "go east", "go west", "observe next week", "read notes", "save", "help"])
    add(text, ["water", "mulch", "prepare soil", "plant", "harvest", "clear"].includes(text) && selectedKey ? !reachable(selectedKey) : false);
  for (const id of Object.keys(species)) add(`plant ${label(id).toLowerCase()}`);
  const names = new Map();
  for (const [key, tile] of Object.entries(state.map)) {
    if (!state.revealed[key]) continue;
    const name = label(tile.plantType ?? tile.tile).toLowerCase();
    const item = names.get(name) ?? { keys: [], plant: Boolean(tile.plantType), tile: tile.tile };
    item.keys.push(key);
    names.set(name, item);
  }
  for (const [name, item] of names) {
    add(`look at ${name}`);
    if (item.plant)
      for (const action of ["water", "mulch", "harvest", "remove"])
        add(`${action} ${name}`, !item.keys.some(reachable));
  }
  return [...candidates.values()].filter(c => c.text.startsWith(prefix) && c.text !== prefix).slice(0, 4);
}
