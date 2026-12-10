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
    strawberry: "strawberry",
    beans: "poleBean",
    bean: "poleBean",
    "common bean": "poleBean",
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
          ? (t.plantType ?? t.tile) === id
          : clean(labels(t.plantType ?? t.tile)) === name),
    )
    .map(([key]) => key);
}
export function matchingSpecies(name, species, label) {
  const aliases = {
    strawberries: "strawberry",
    bean: "poleBean",
    beans: "poleBean",
    "common bean": "poleBean",
    squash: "winterSquash",
    "winter squash": "winterSquash",
  };
  return Object.keys(species).filter(
    (id) =>
      id === (aliases[clean(name)] ?? name) ||
      clean(label(id)) === clean(name) ||
      id.toLowerCase() === clean(name),
  );
}
