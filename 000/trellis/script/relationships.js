// Derived relationships only: no tile generation, state writes or random draws.
export function supportRelations(state, rules, x, y) {
  const inside = (a, b) =>
    Number.isInteger(a) &&
    Number.isInteger(b) &&
    a >= 0 &&
    b >= 0 &&
    a < rules.mapWidth &&
    b < rules.mapHeight;
  if (!inside(x, y)) return [];
  const tile = state.map[`${x},${y}`];
  if (!tile?.plantType) return [];
  const neighbors = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]
    .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
    .filter((p) => inside(p.x, p.y));
  return (rules.relationships ?? [])
    .filter(
      (r) =>
        r.kind === "climbing-support" &&
        [r.climber, r.supporter].includes(tile.plantType),
    )
    .map((definition) => {
      const role =
        tile.plantType === definition.climber ? "climber" : "supporter";
      const nearby = neighbors.flatMap((p) => {
        const neighbor = state.map[`${p.x},${p.y}`],
          type = role === "climber" ? definition.supporter : definition.climber;
        if (neighbor?.plantType !== type) return [];
        const stage =
          role === "climber" ? neighbor.growthStage : tile.growthStage;
        return [
          { ...p, stage, available: definition.supportStages.includes(stage) },
        ];
      });
      const available = nearby.filter((p) => p.available);
      return {
        definition,
        role,
        nearby,
        available,
        ready:
          role === "supporter" &&
          definition.supportStages.includes(tile.growthStage),
      };
    });
}
