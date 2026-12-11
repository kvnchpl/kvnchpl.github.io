import { createLivingGarden, MAX_WEEKS } from "./living-garden.mjs";
import { valueAt } from "../script/random.js";

// Authored recruitment rules, not species-specific dispersal or recruitment claims.
// Only opening mature plants supply local seeds; offspring cannot spread in the
// same interval. Draws are keyed by seed/week/target, independent of map order.
export function advanceWithRecruitment(authored, garden, { watered = true, spread = true, seedRain = true, forcing = null, reservePlayer = false } = {}) {
  if (garden.week >= MAX_WEEKS) return { garden, births: 0, watered: 0 };
  const opening = garden.snapshot(), prepared = structuredClone(opening);
  let addedWater = 0;
  if (watered) for (const tile of Object.values(prepared.garden.map)) {
    if (!["soil", "tilled", "rockySoil"].includes(tile.tile)) continue;
    const added = Math.max(0, 60 - tile.moisture);
    tile.moisture += added; addedWater += added;
  }
  let next = createLivingGarden(authored, { saved: JSON.stringify(prepared) });
  const result = next.dispatch({ type: "completeDay", forcing });
  if (result.status !== "changed") throw Error(result.message ?? "The garden could not advance.");
  const ending = next.snapshot(), candidates = Object.keys(next.rules.species).sort();
  let births = 0; const placements = [];
  for (const key of Object.keys(ending.garden.map).sort()) {
    const tile = ending.garden.map[key];
    if(reservePlayer && key===`${opening.garden.player.x},${opening.garden.player.y}`)continue;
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
    if (id) { placements.push({key,id}); births++; }
  }
  if (births) next.establishSeedlings(placements);
  return { garden: next, births, watered: addedWater };
}
export function seedPlant(snapshot, rules, key, id) {
  Object.assign(snapshot.garden.map[key], { tile: "tilled", plantType: id,
    growthStage: rules.species[id].growthStages[0], growthProgress: 0,
    readyToHarvest: false, plantVariant: null });
  snapshot.plants[key] = { credit: 0, cover: id === "winterSquash" ? 0.1 : 0 };
}
