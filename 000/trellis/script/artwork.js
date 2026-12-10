import { terrainBase } from "./terrain.js";
// Explicit URLs keep format, resolution, and variant count independent of biology.
export function validateArtwork(artwork, rules) {
  const check = (valid, message) => {
    if (!valid) throw new Error(`Invalid artwork: ${message}`);
  };
  const safeURL = (url) =>
    typeof url === "string" &&
    /^(?:assets\/|\/__trellis-assets\/|\/preview\/living-sprites\/)[A-Za-z0-9_./-]+\.(?:png|webp)$/.test(
      url,
    ) &&
    !url.split("/").includes("..");
  const variants = (list) =>
    Array.isArray(list) && list.length > 0 && list.every(safeURL);
  check(
    artwork?.version === 1 &&
      artwork.profiles &&
      Object.hasOwn(artwork.profiles, artwork.defaultProfile),
    "default profile",
  );
  const aliases = artwork.speciesAliases ?? {};
  check(
    aliases && typeof aliases === "object" && !Array.isArray(aliases),
    "species aliases",
  );
  for (const [id, target] of Object.entries(aliases))
    check(
      Object.hasOwn(rules.species, id) &&
        typeof target === "string" &&
        Object.hasOwn(rules.species, target) &&
        id !== target &&
        !Object.hasOwn(aliases, target),
      "one-hop species alias",
    );
  for (const [id, profile] of Object.entries(artwork.profiles)) {
    check(
      /^[a-z0-9][a-z0-9-]*$/.test(id) &&
        typeof profile.label === "string" &&
        safeURL(profile.fallback),
      "profile",
    );
    if (profile.player !== undefined)
      check(safeURL(profile.player), "player sprite");
    if (profile.playerDirections !== undefined)
      check(profile.playerDirections &&
        Object.keys(profile.playerDirections).sort().join(",") === "east,north,south,west" &&
        Object.values(profile.playerDirections).every(safeURL), "directional player sprites");
    check(
      Object.keys(profile.tiles ?? {}).every((id) =>
        rules.tileTypes.includes(id),
      ),
      "unknown terrain",
    );
    check(
      Object.keys(aliases).every(
        (id) => !Object.hasOwn(profile.plants ?? {}, id),
      ),
      "ambiguous alias artwork",
    );
    check(
      Object.keys(profile.plants ?? {}).every((id) =>
        Object.hasOwn(rules.species, id),
      ),
      "unknown species",
    );
    if (profile.plantRendering !== undefined) {
      const rendering = profile.plantRendering;
      check(
        rendering &&
          rendering.mode === "layered" &&
          Object.keys(rendering).every((key) =>
            ["mode", "scales", "growthFrames"].includes(key),
          ),
        "plant rendering mode",
      );
      check(
        rendering.scales &&
          typeof rendering.scales === "object" &&
          !Array.isArray(rendering.scales),
        "plant scales",
      );
      if (rendering.growthFrames !== undefined) {
        check(rendering.growthFrames && typeof rendering.growthFrames === "object" && !Array.isArray(rendering.growthFrames), "growth frames");
        for (const [species, frames] of Object.entries(rendering.growthFrames))
          check(Object.hasOwn(profile.plants, species) && Array.isArray(frames) && frames.length >= 5 && new Set(frames).size === frames.length && frames.every(safeURL), "growth frame sequence");
      }
      for (const [species, stages] of Object.entries(rendering.scales)) {
        check(
          Object.hasOwn(profile.plants, species) &&
            stages &&
            typeof stages === "object" &&
            !Array.isArray(stages),
          "scaled species",
        );
        for (const [stage, scale] of Object.entries(stages))
          check(
            Object.hasOwn(profile.plants[species], stage) &&
              Number.isFinite(scale) &&
              scale >= 0.5 &&
              scale <= 3,
            "stage visual scale",
          );
      }
    }
    for (const tile of rules.tileTypes)
      check(
        tile === "water" || variants(profile.tiles?.[terrainBase(tile)]),
        `terrain ${id}/${tile}`,
      );
    for (const [species, definition] of Object.entries(rules.species)) {
      for (const stage of definition.growthStages)
        check(
          variants(profile.plants?.[aliases[species] ?? species]?.[stage]),
          `plant ${id}/${species}/${stage}`,
        );
    }
  }
  return artwork;
}
export function artworkProfile(artwork, id = artwork.defaultProfile) {
  if (!Object.hasOwn(artwork.profiles, id))
    throw new Error("Unknown artwork profile");
  return artwork.profiles[id];
}
export function artworkPaths(profile) {
  return [
    ...new Set([
      profile.fallback,
      ...(profile.player ? [profile.player] : []),
      ...Object.values(profile.playerDirections ?? {}),
      ...Object.values(profile.tiles).flat(),
      ...Object.values(profile.plantRendering?.growthFrames ?? {}).flat(),
      ...Object.values(profile.plants).flatMap((stages) =>
        Object.values(stages).flat(),
      ),
    ]),
  ];
}
