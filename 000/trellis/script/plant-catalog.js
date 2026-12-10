// Descriptive horticulture and authored play rules share IDs, never save state.
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim().length > 0;
const check = (ok, name) => { if (!ok) throw Error("Invalid plant catalog: " + name); };
const exact = (value, fields, name) => check(record(value) &&
  Object.keys(value).sort().join(",") === [...fields].sort().join(","), name);
const strings = (values, name, nonempty = false) => check(Array.isArray(values) &&
  (!nonempty || values.length > 0) && values.every(text) && new Set(values).size === values.length, name);
export const NEED_LABELS = Object.freeze({
  habit: "How it grows", lifeCycle: "Life cycle", light: "Sunlight",
  water: "Water", soil: "Soil and drainage", temperature: "Warmth and seasons",
  reproduction: "Flowers, fruit and new plants",
});
export function validatePlantCatalog(catalog, species, sources) {
  exact(catalog, ["version", "rechecked", "plants"], "catalog fields");
  check(catalog.version === 1 && /^\d{4}-\d{2}-\d{2}$/.test(catalog.rechecked) && record(catalog.plants), "version and plants");
  const refs = (ids, name, required = false) => {
    strings(ids, name, required);
    check(ids.every(id => Object.hasOwn(sources, id)), name);
  };
  check(Object.keys(species).every(id => Object.hasOwn(catalog.plants, id)), "Classic coverage");
  let playable = 0;
  for (const [id, plant] of Object.entries(catalog.plants)) {
    exact(plant, ["id", "name", "availability", "identity", "context", "needs", "relationships", "game", "nextDecision", "proposedIdentity"], id + " fields");
    check(/^[a-z][a-zA-Z0-9]*$/.test(id) && plant.id === id &&
      [plant.name, plant.context, plant.nextDecision].every(text), id + " identity");
    check(["playable", "classic-prototype"].includes(plant.availability), id + " availability");
    if (plant.proposedIdentity !== null) {
      const proposal = plant.proposedIdentity;
      exact(proposal, ["name", "scientificName", "reason", "sourceIds"], id + " proposal fields");
      check([proposal.name, proposal.scientificName, proposal.reason].every(text), id + " proposed identity");
      refs(proposal.sourceIds, id + " proposal sources", true);
    }
    const identity = plant.identity;
    exact(identity, ["scientificName", "resolution", "cultivar", "display", "sourceIds"], id + " taxon fields");
    check(["species", "genus", "unresolved"].includes(identity.resolution) &&
      (identity.resolution === "unresolved" ? identity.scientificName === null : text(identity.scientificName)) &&
      (identity.cultivar === null || text(identity.cultivar)) && text(identity.display), id + " taxon");
    refs(identity.sourceIds, id + " identity sources", identity.resolution !== "unresolved");
    exact(plant.needs, Object.keys(NEED_LABELS), id + " needs");
    for (const [need, fact] of Object.entries(plant.needs)) {
      exact(fact, ["summary", "status", "sourceIds"], id + " " + need);
      check(text(fact.summary) && ["source-informed", "unresolved"].includes(fact.status), id + " need status");
      refs(fact.sourceIds, id + " need sources", fact.status === "source-informed");
      check(fact.status !== "unresolved" || fact.sourceIds.length === 0, id + " unresolved claim");
    }
    check(Array.isArray(plant.relationships), id + " relationships");
    for (const relation of plant.relationships) {
      exact(relation, ["kind", "summary", "sourceIds"], id + " relationship fields");
      check(["horticulture", "community-account"].includes(relation.kind) && text(relation.summary), id + " relationship context");
      refs(relation.sourceIds, id + " relationship sources", true);
    }
    exact(plant.game, ["summary", "limits", "rules"], id + " game fields");
    check(text(plant.game.summary), id + " game description");
    strings(plant.game.limits, id + " limits", true);
    if (plant.availability === "classic-prototype") {
      check(Object.hasOwn(species, id) && plant.game.rules === null, id + " prototype rules");
      continue;
    }
    playable++;
    const rules = plant.game.rules;
    const fields = ["id", "growthStages", "growthTime", "harvestable", "moistureUse", "fertilityUse", "sourceIds", "evidenceStatus", "moistureResponse"];
    if (Object.hasOwn(rules ?? {}, "growthHabit")) fields.push("growthHabit");
    exact(rules, fields, id + " rule fields");
    strings(rules.growthStages, id + " stages", true);
    check(rules.id === id && Number.isSafeInteger(rules.growthTime) && rules.growthTime > 0 &&
      typeof rules.harvestable === "boolean" && Number.isFinite(rules.moistureUse) && rules.moistureUse > 0 && rules.moistureUse <= 100 &&
      Number.isFinite(rules.fertilityUse) && rules.fertilityUse >= 0 && rules.evidenceStatus === "prototype-placeholder" &&
      (rules.growthHabit === undefined || rules.growthHabit === "climbing"), id + " authored rules");
    refs(rules.sourceIds, id + " rule sources", true);
    const response = rules.moistureResponse;
    exact(response, ["pauseAtOrBelow", "evidenceStatus", "sourceIds", "explanation", "modelNote"], id + " water fields");
    check(response.pauseAtOrBelow === 0 && response.evidenceStatus === "source-informed-simplification" &&
      text(response.explanation) && text(response.modelNote), id + " water response");
    refs(response.sourceIds, id + " water sources", true);
    check(response.sourceIds.every(source => rules.sourceIds.includes(source)), id + " water source scope");
  }
  check(playable > 0, "playable plants");
  return catalog;
}
