// Read-only presentation of the existing action; never a new ecological rule.
import {
  evaluateCondition,
  applyActionEffects,
} from "../script/actions.js";
import { supportRelations } from "../script/relationships.js";
import { livingFootprint } from "./living-garden.mjs";
export function previewLivingRemoval(state, plants, rules, key, action) {
  const tile = state.map[key];
  if (
    !["clear", "harvest"].includes(action) ||
    !tile?.plantType ||
    !evaluateCondition(tile, rules.actions[action].condition)
  )
    return null;
  const next = structuredClone(state),
    remaining = structuredClone(plants);
  next.map[key] = applyActionEffects(tile, rules.actions[action], rules);
  delete remaining[key];
  const before = livingFootprint(state, plants),
    after = livingFootprint(next, remaining),
    lost = [],
    retained = [];
  if (tile.plantType === "corn")
    for (const [cell, t] of Object.entries(state.map))
      if (t.plantType === "poleBean") {
        const [x, y] = cell.split(",").map(Number),
          old = supportRelations(state, rules, x, y)[0];
        if (!old?.available.some((p) => `${p.x},${p.y}` === key)) continue;
        const current = supportRelations(next, rules, x, y)[0];
        (current.available.length ? retained : lost).push(cell);
      }
  const cover = Object.entries(before)
    .filter(([, f]) => f.shadeSources.includes(key))
    .map(([cell, f]) => ({
      cell,
      before: f.cover,
      after: after[cell].cover,
      bufferBefore: Math.max(f.cover, state.map[cell].mulch ? 1 : 0),
      bufferAfter: Math.max(after[cell].cover, next.map[cell].mulch ? 1 : 0),
    }));
  const soil =
    tile.mulch && !next.map[key].mulch
      ? "The soil keeps its water; the mulch here will be cleared too."
      : tile.mulch
        ? "The soil keeps its water and mulch."
        : "The soil keeps its water.";
  const paragraphs = [
    action === "harvest"
      ? "Harvesting here removes the whole plant. " + soil
      : "This removes the whole plant. " +
        soil +
        (tile.tile !== next.map[key].tile
          ? " You will need to till this patch before planting here again."
          : ""),
  ];
  if (lost.length)
    paragraphs.push(
      `${lost.length === 1 ? "A nearby climbing bean would" : "Some nearby climbing beans would"} no longer have corn available for support. Climbing is not shown in this garden.`,
    );
  if (retained.length)
    paragraphs.push(
      "Other corn would still be available for support beside nearby climbing beans.",
    );
  if (cover.length) {
    const reduced = cover.some((c) => c.after < c.before - 1e-10),
      bufferReduced = cover.some((c) => c.bufferAfter < c.bufferBefore - 1e-10);
    paragraphs.push(
      (reduced
        ? bufferReduced
          ? "Some soil would have less protection from water loss."
          : "Mulch would keep protecting the soil from water loss."
        : "Other squash would keep sheltering these patches.") +
        " This plant would no longer request water. Removing it does not guarantee that nearby plants will receive more water.",
    );
  }
  return {
    key,
    action,
    species: tile.plantType,
    paragraphs,
    lostSupport: lost,
    retainedSupport: retained,
    cover,
    rootCells: Object.keys(before).filter((k) =>
      before[k].requests.some((r) => r.key === key),
    ),
    waterBefore: tile.moisture,
    waterAfter: next.map[key].moisture,
    mulchBefore: tile.mulch,
    mulchAfter: next.map[key].mulch,
    groundAfter: next.map[key].tile,
  };
}
