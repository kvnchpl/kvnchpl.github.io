import { valueAt } from "./random.js";

// Authored terrain roles, not calibrated soil classes or habitat occupancy.
export const terrainBase = (type) =>
  ({ rockySoil: "soil", wildflowers: "grass" })[type] ?? type;
export const isSoil = (tile) =>
  ["soil", "tilled", "rockySoil"].includes(tile.tile);
export const blocksTravel = (tile) => ["rock", "water"].includes(tile.tile);
export function terrainDescription(type) {
  return (
    {
      soil: "Prepare this soil before planting.",
      tilled: "Prepared soil: ready for planting.",
      rockySoil: "Loose stones: clear this patch before preparing the soil.",
      grass: "Grass cover: leave it, or clear this patch before planting.",
      wildflowers:
        "Flowering ground cover: leave it, or clear this patch before planting.",
      rock: "Rocks block the way. Clear them to expose soil.",
      water:
        "Water blocks the way. Fill it to make bare ground; this removes the open-water patch.",
    }[type] ?? ""
  );
}
export function generatedTerrain(rules, seed, x, y) {
  if (
    rules.initialTileWeights.water > 0 &&
    Math.abs(x - Math.floor(rules.mapWidth / 2)) +
      Math.abs(y - Math.floor(rules.mapHeight / 2)) <=
      1
  )
    return "soil";
  const key = `${x},${y}`,
    size = rules.terrainPatchSize ?? 1;
  const patch =
    size > 1 && valueAt(seed, "terrain-detail", key) < 0.7
      ? `${Math.floor(x / size)},${Math.floor(y / size)}`
      : key;
  const entries = Object.entries(rules.initialTileWeights),
    target =
      valueAt(seed, "terrain", patch) * entries.reduce((n, [, w]) => n + w, 0);
  let sum = 0;
  return (
    entries.find(([, w]) => {
      sum += w;
      return target < sum;
    })?.[0] ?? entries.at(-1)[0]
  );
}

export function landscapeComposition(map) {
  const counts = {};
  for (const tile of Object.values(map))
    counts[tile.tile] = (counts[tile.tile] ?? 0) + 1;
  return counts;
}
export function landscapeRemoval(tile) {
  if (
    tile.plantType ||
    !["grass", "wildflowers", "rockySoil", "rock", "water"].includes(tile.tile)
  )
    return null;
  const loss = {
    grass: "This removes the grass cover.",
    wildflowers: "This removes the flowering cover.",
    rockySoil: "This removes the loose-stone surface.",
    rock: "This removes the rock structure.",
    water: "This fills the open-water patch. It will no longer be open water.",
  }[tile.tile];
  return {
    title:
      tile.tile === "water"
        ? "Fill this water patch?"
        : "Clear this natural feature?",
    confirm: tile.tile === "water" ? "Fill with soil" : "Clear this patch",
    message: [
      loss,
      "Bare soil will take its place. You can prepare it for planting, or leave it bare.",
      isSoil(tile)
        ? "The soil keeps its stored water; clearing adds no water or fertility."
        : "The new bare soil starts without stored water in this game; clearing or filling adds no water or fertility.",
      isSoil(tile)
        ? "Removing stones changes the surface and preparation access; it does not change the soil drying rate in this game."
        : "In the living garden, exposed soil enters the rain and drying cycle.",
      "Other life may use natural features. Animal use and the wider effects of this change are not simulated here.",
    ],
  };
}
