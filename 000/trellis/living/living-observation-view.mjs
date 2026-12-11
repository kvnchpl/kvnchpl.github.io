import { isSoil, terrainDescription } from "../script/terrain.js";
// Presentation of existing state/accounts only. No thresholds, RNG or simulation writes.
const fmt = (n) => Number(n.toFixed(2)).toString();
const stages = {
  sprout: "Young plant",
  leafy: "Growing leaves",
  rosette: "Leaf rosette",
  mature: "Mature leaves",
  root: "Storage root",
  bud: "Flower buds",
  tree: "Tree",
  pod: "Pods showing",
  shoot: "Young shoots",
  stalk: "Growing stalk",
  flower: "Flowering",
  fruiting: "Fruit showing",
  vine: "Vine stage",
  cob: "Cobs showing",
  pods: "Pods showing",
};
export function describeLivingPatch(state, footprint, observed, key, label) {
  const tile = state.map[key],
    foot = footprint[key];
  const plant = tile.plantType
    ? `${label(tile.plantType)} · ${tile.readyToHarvest ? "Ready to harvest" : (tile.growthStage === "sapling" ? (tile.plantType === "blueberry" ? "Young shrub" : "Young tree") : (stages[tile.growthStage] ?? tile.growthStage))}.`
    : ["grass", "wildflowers"].includes(tile.tile)
      ? "No planted crop here."
      : "No plant is growing here.";
  const soil = !isSoil(tile)
    ? ({
        grass: "Grass covers this patch.",
        wildflowers: "Wildflowers cover this patch.",
        rock: "Rocks block the way here.",
        water: "Water blocks the way here.",
      }[tile.tile] ?? terrainDescription(tile.tile))
    : (tile.moisture > 0 ? "There is water in the soil." : "The soil has no water left.") +
      (tile.mulch ? " Mulch covers the soil." : "") +
      (tile.tile === "rockySoil" ? " Loose stones cover the surface." : "");
  const relationship =
    (foot.cover > 0 ? "Squash shades this soil, slowing water loss. " : "") +
    (foot.requests.length > 1 ? "Nearby roots share this soil’s water." : "");
  let care;
  if (!isSoil(tile)) {
    care = {
      grass: "You can leave the grass in place, or clear it if you want to plant here. Clearing leaves bare soil.",
      wildflowers: "You can leave these flowers growing. Clearing them makes space for planting, but removes the flowering cover.",
      rock: "You can leave these rocks, or clear them to expose soil for planting.",
      water: "You can leave this water in place. Filling it makes space for planting, but removes the open water.",
    }[tile.tile] ?? "You can leave this patch as it is.";
  } else if (tile.plantType) {
    care = tile.readyToHarvest
      ? "You can harvest this plant, or leave it in the garden. Harvesting removes the whole plant."
      : tile.moisture === 0
        ? "Watering would give this plant water for growth."
        : "You can leave this planting in place and check back next week.";
    if (!tile.mulch && !tile.readyToHarvest)
      care += tile.moisture === 0
        ? " Mulch can help hold water after watering or rain."
        : " Mulch can help the soil hold water between visits.";
  } else if (tile.tile === "rockySoil") {
    care = "Clear the loose stones before preparing this patch for planting. You can also leave it as it is.";
  } else if (tile.tile === "tilled") {
    care = tile.moisture === 0
      ? "You can plant here; watering would give new plants water for growth."
      : "You can plant here, or leave the patch open.";
  } else {
    care = "Prepare this soil if you want to plant here. You can also leave it as it is.";
  }
  let recent = "Observe a week to see what changes here.";
  if (observed?.rows[key]?.modeled === false)
    recent =
      "Last week this patch was covered by a natural feature. After clearing or filling it, watch another week to see how the exposed soil changes.";
  else if (observed) {
    const row = observed.rows[key],
      owner = observed.plants[key],
      change =
        row.reserve < row.initial - 1e-8
          ? "less"
          : row.reserve > row.initial + 1e-8
            ? "more"
            : "the same amount of";
    recent = `Week ${observed.week}: the soil ended with ${change} water than after tending.`;
    if (change === "the same amount of")
      recent = `Week ${observed.week}: the soil ended with the same amount of water as after tending.`;
    if (owner) {
      const received =
        owner.uptake === 0 ? "none" : owner.unmet > 1e-8 ? "part" : "all";
      recent += ` The ${label(owner.species)} growing here then ${received === "none" ? "had no water for new growth" : received === "part" ? "had less water than it could use" : "received the water it could use"}.`;
    }
  }
  return { plant, soil, relationship, recent, care };
}
// Report the known destination; inspection never discovers or changes a tile.
export function describeBlockedMove(state, rules, command, label) {
  const {dx, dy} = command;
  if (!Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) + Math.abs(dy) !== 1)
    return "Choose one step north, south, east or west.";
  const direction = dx > 0 ? "east" : dx < 0 ? "west" : dy > 0 ? "south" : "north";
  const x = state.player.x + dx, y = state.player.y + dy;
  if (x < 0 || y < 0 || x >= rules.mapWidth || y >= rules.mapHeight)
    return `You cannot move ${direction}. You are at the ${direction} edge of the garden.`;
  const tile = state.map[`${x},${y}`];
  if (tile?.tile === "rock") return `You cannot move ${direction}. Rocks block that patch.`;
  if (tile?.tile === "water") return `You cannot move ${direction}. Open water blocks that patch.`;
  if (tile?.plantType) return `You cannot move ${direction}. ${label(tile.plantType)} is growing in that patch.`;
  return "You cannot make that move.";
}

export function renderWaterAccounts(container, observed, key, label) {
  const doc = container.ownerDocument,
    el = (tag, text) => {
      const node = doc.createElement(tag);
      if (text !== undefined) node.textContent = text;
      return node;
    };
  container.replaceChildren();
  if (!observed) {
    container.append(
      el(
        "p",
        "Observe a week to see a water record. Earlier accounts are not included in saved gardens.",
      ),
    );
    return;
  }
  const row = observed.rows[key],
    owner = observed.plants[key],
    colors = ["#80bda5", "#dcb468", "#83ccdc", "#b39acb"];
  function figure(id, title, rows, segments, stacked) {
    const f = el("figure"),
      caption = el("figcaption", title);
    f.append(caption);
    const ns = "http://www.w3.org/2000/svg",
      svg = doc.createElementNS(ns, "svg"),
      heading = doc.createElementNS(ns, "title"),
      description = doc.createElementNS(ns, "desc");
    heading.id = id + "-title";
    heading.textContent = title;
    description.id = id + "-description";
    description.textContent =
      segments.map((s) => `${s.label}: ${fmt(s.value)}`).join("; ") +
      ". Exact categories and rounded amounts are listed in the table.";
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-labelledby", heading.id + " " + description.id);
    svg.setAttribute("viewBox", stacked ? "0 0 360 30" : "0 0 360 58");
    svg.append(heading, description);
    const maximum = stacked
      ? segments.reduce((n, s) => n + s.value, 0)
      : Math.max(0, ...segments.map((s) => s.value));
    let offset = 0;
    segments.forEach((s, i) => {
      const rect = doc.createElementNS(ns, "rect"),
        width = maximum ? (s.value / maximum) * 360 : 0;
      rect.setAttribute("x", String(stacked ? offset : 0));
      rect.setAttribute("y", String(stacked ? 4 : 4 + i * 26));
      rect.setAttribute("width", String(width));
      rect.setAttribute("height", stacked ? "22" : "18");
      rect.setAttribute("fill", colors[i]);
      rect.setAttribute("stroke", "#000");
      rect.dataset.part = s.id;
      rect.dataset.value = String(s.value);
      svg.append(rect);
      if (stacked) offset += width;
    });
    f.append(svg);
    const table = el("table"),
      tc = el("caption", "Water amounts · abstract game units"),
      head = el("tr");
    for (const text of ["Part of the account", "Amount"]) {
      const th = el("th", text);
      th.scope = "col";
      head.append(th);
    }
    table.append(tc, head);
    for (const r of rows) {
      const tr = el("tr"),
        th = el("th", r.label);
      th.scope = "row";
      const colorIndex = segments.findIndex((s) => s.id === r.id);
      if (colorIndex >= 0) {
        const swatch = el("span");
        swatch.className = "living-water-swatch";
        swatch.style.backgroundColor = colors[colorIndex];
        swatch.setAttribute("aria-hidden", "true");
        th.prepend(swatch);
      }
      const td = el("td", fmt(r.value));
      td.dataset.part = r.id;
      td.dataset.value = String(r.value);
      tr.append(th, td);
      table.append(tr);
    }
    f.append(table);
    container.append(f);
  }
  container.append(
    el(
      "p",
      `Week ${observed.week} · patch (${key}). From after tending to that week’s end; later care is separate. Amounts are rounded for display, not soil-water percentages.`,
    ),
  );
  const outputs = [
    { id: "reserve", label: "Left in the soil", value: row.reserve },
    { id: "evaporation", label: "Evaporated", value: row.evaporation },
    { id: "uptake", label: "Taken up by all roots here", value: row.uptake },
    { id: "overflow", label: "Overflow", value: row.overflow },
  ];
  figure(
    "living-cell-water",
    `Where the water went · week ${observed.week}`,
    [
      { id: "initial", label: "In the soil after tending", value: row.initial },
      { id: "rain", label: "Rain added", value: row.rain },
      ...outputs,
    ],
    outputs,
    true,
  );
  if (owner) {
    const amounts = [
      {
        id: "requested",
        label: "Requested by this plant",
        value: owner.requested,
      },
      { id: "received", label: "Received by this plant", value: owner.uptake },
    ];
    figure(
      "living-plant-water",
      `Water for the ${label(owner.species)} growing here then`,
      [...amounts, { id: "unmet", label: "Not supplied", value: owner.unmet }],
      amounts,
      false,
    );
    container.append(
      el(
        "p",
        "The plant account includes all its root shares. The patch account includes all roots using this patch. These are water accounts, not health ratings, and may refer to a plant removed or replaced since then.",
      ),
    );
  } else
    container.append(
      el(
        "p",
        "No plant occupied this patch that week. Water taken up here may have gone to roots from neighboring patches.",
      ),
    );
}

// Small original pixel symbols accompany words; text remains the accessible meaning.
const resourceSymbols = {
  water: ["#83ccdc", "M5 0H7V2H8V4H9V6H10V10H9V11H3V10H2V6H3V4H4V2H5Z"],
  soil: ["#bc8462", "M1 5H4V4H8V5H11V11H1ZM2 2H4V4H2ZM8 1H10V3H8Z"],
  mulch: ["#e0b970", "M1 3H6V5H1ZM7 2H11V4H7ZM2 7H8V9H2ZM9 6H12V8H9Z"],
  rain: ["#83ccdc", "M2 3H4V1H8V2H10V3H11V6H1V3ZM2 8H4V11H2ZM6 8H8V10H6ZM10 8H12V11H10Z"],
  time: ["#ffe4a3", "M3 0H9V1H11V3H12V9H11V11H9V12H3V11H1V9H0V3H1V1H3ZM3 2V3H2V9H3V10H9V9H10V3H9V2ZM5 3H6V6H9V7H5Z"],
};
const resourceWords = /\b(?:\d+(?:\.\d+)? hours?(?: \d+ minutes?)?|\d+(?:\.\d+)? minutes?|\d{1,2}:\d{2} [AP]M|water(?:ing)?|moisture|soil|mulch|rain(?:fall)?)\b/gi;
const renderedResourceText = new WeakMap();
export function renderGardenText(element, value) {
  const text = String(value);
  if (renderedResourceText.get(element) === text && element.textContent === text) return;
  const doc = element.ownerDocument, fragment = doc.createDocumentFragment();
  let end = 0;
  for (const match of text.matchAll(resourceWords)) {
    fragment.append(doc.createTextNode(text.slice(end, match.index)));
    const word = match[0].toLowerCase();
    const resource = /^\d/.test(word) ? "time" : /^(water|moisture)/.test(word) ? "water" : word.startsWith("rain") ? "rain" : word;
    const [color, drawing] = resourceSymbols[resource];
    const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 12 12");
    icon.setAttribute("class", "garden-resource-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    icon.dataset.resource = resource;
    const path = doc.createElementNS(icon.namespaceURI, "path");
    path.setAttribute("fill", color);path.setAttribute("fill-rule", "evenodd");path.setAttribute("d", drawing);
    const term = doc.createElement("span");term.className = "garden-resource-term";
    icon.append(path);term.append(icon, doc.createTextNode(match[0]));fragment.append(term);
    end = match.index + match[0].length;
  }
  fragment.append(doc.createTextNode(text.slice(end)));
  element.replaceChildren(fragment);
  renderedResourceText.set(element, text);
}
