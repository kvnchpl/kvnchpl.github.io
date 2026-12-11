import { createLivingGarden, MAX_WEEKS } from "./living-garden.mjs";
import { valueAt } from "../script/random.js";

// Authored sandbox rules, not species-specific dispersal or recruitment claims.
// Only opening mature plants supply local seeds; offspring cannot spread in the
// same interval. Draws are keyed by seed/week/target, independent of map order.
export function advanceSandbox(authored, garden, { watered = true, spread = true, seedRain = true } = {}) {
  if (garden.week >= MAX_WEEKS) return { garden, births: 0, watered: 0 };
  const opening = garden.snapshot(), prepared = structuredClone(opening);
  let addedWater = 0;
  if (watered) for (const tile of Object.values(prepared.garden.map)) {
    if (!["soil", "tilled", "rockySoil"].includes(tile.tile)) continue;
    const added = Math.max(0, 60 - tile.moisture);
    tile.moisture += added; addedWater += added;
  }
  let next = createLivingGarden(authored, { saved: JSON.stringify(prepared) });
  const result = next.dispatch({ type: "completeDay" });
  if (result.status !== "changed") throw Error(result.message ?? "The sandbox could not advance.");
  const ending = next.snapshot(), candidates = Object.keys(next.rules.species).sort();
  let births = 0;
  for (const key of Object.keys(ending.garden.map).sort()) {
    const tile = ending.garden.map[key];
    if (tile.plantType || !["soil", "tilled"].includes(tile.tile)) continue;
    const [x, y] = key.split(",").map(Number);
    const parents = [[0,-1],[-1,0],[1,0],[0,1]].map(([dx,dy]) => opening.garden.map[`${x+dx},${y+dy}`])
      .filter(t => t?.plantType && t.growthStage === next.rules.species[t.plantType].growthStages.at(-1));
    let id = null;
    const draw = stream => valueAt(opening.garden.seed, stream, `${opening.week}:${key}`);
    if (spread && parents.length && draw("sandbox-local-seeds") < 0.24)
      id = parents[Math.floor(draw("sandbox-parent") * parents.length)].plantType;
    else if (seedRain && draw("sandbox-seed-rain") < 0.012)
      id = candidates[Math.floor(draw("sandbox-arriving-species") * candidates.length)];
    if (id) { plant(ending, next.rules, key, id); births++; }
  }
  if (births) next = createLivingGarden(authored, { saved: JSON.stringify(ending) });
  return { garden: next, births, watered: addedWater };
}
function plant(snapshot, rules, key, id) {
  Object.assign(snapshot.garden.map[key], { tile: "tilled", plantType: id,
    growthStage: rules.species[id].growthStages[0], growthProgress: 0,
    readyToHarvest: false, plantVariant: null });
  snapshot.plants[key] = { credit: 0, cover: id === "winterSquash" ? 0.1 : 0 };
}
export function editSandbox(authored, garden, key, id) {
  const snapshot = garden.snapshot(), tile = snapshot.garden.map[key];
  if (!tile || (id !== null && !Object.hasOwn(garden.rules.species, id))) throw Error("Choose a garden plant.");
  if (garden.week >= MAX_WEEKS) throw Error("Reset the run before planting again.");
  if (id === null) {
    if (!tile.plantType) throw Error("No plant is growing here.");
    Object.assign(tile, { plantType: null, growthStage: null, growthProgress: 0, readyToHarvest: false, plantVariant: null });
    delete snapshot.plants[key];
  } else {
    if (tile.plantType || !["soil", "tilled"].includes(tile.tile)) throw Error("Choose empty bare or prepared soil; natural cover, stones and water stay in place.");
    plant(snapshot, garden.rules, key, id);
  }
  return createLivingGarden(authored, { saved: JSON.stringify(snapshot) });
}
