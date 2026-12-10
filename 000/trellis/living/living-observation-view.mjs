import { isSoil, terrainDescription } from "../script/terrain.js";
// Presentation of existing state/accounts only. No thresholds, RNG or simulation writes.
const fmt = (n) => Number(n.toFixed(2)).toString();
const stages = {
  sprout: "Young plant",
  sapling: "Young tree or shrub",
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
    ? `${label(tile.plantType)} · ${tile.readyToHarvest ? "Ready to harvest" : (stages[tile.growthStage] ?? tile.growthStage)}.`
    : ["grass", "wildflowers"].includes(tile.tile)
      ? "No planted crop here."
      : "No plant is growing here.";
  const soil = !isSoil(tile)
    ? terrainDescription(tile.tile)
    : (tile.moisture > 0
        ? "Some stored water is available here."
        : "No stored water is available here.") +
      (tile.mulch ? " Mulch covers the soil." : "") +
      (!tile.plantType
        ? tile.tile === "tilled"
          ? " The soil is prepared for planting."
          : " Prepare the soil if you want to plant here."
        : "");
  const relationship =
    (foot.cover > 0 ? "Squash offers shelter from water loss here. " : "") +
    (foot.requests.length > 1
      ? "Several plants request water from this patch."
      : "");
  let recent = "Observe a week to see what changes here.";
  if (observed?.rows[key]?.modeled === false)
    recent =
      "No soil-water account was recorded for this surface. If it has since been cleared or filled, observe another week to begin the bare-soil record.";
  else if (observed) {
    if (observed.rows[key].modeled === false) {
      container.append(
        el(
          "p",
          "No soil-water account was recorded for this surface. Water in ponds and beneath natural cover is not measured here.",
        ),
      );
      return;
    }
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
      recent += ` The ${label(owner.species)} growing here then received ${received} of its requested water.`;
    }
  }
  return { plant, soil, relationship, recent };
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
