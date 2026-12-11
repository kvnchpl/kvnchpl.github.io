import {
  generatedTerrain,
  isSoil,
  blocksTravel,
} from "../script/terrain.js";
import { valueAt } from "../script/random.js";
import { createSimulation } from "../script/simulation.js";
import { createState, createTile, emptyStats } from "../script/state.js";
import { serializeGame, parseSavedGame } from "../script/saves.js";
import { supportRelations } from "../script/relationships.js";
import {
  createWeatherState as createTimingLab,
  sampleWeather as timingWeather,
  allocateWater,
  growWithWater as supportedGrowth,
} from "../script/environment.js";
export const REVISION = "living-garden-3",
  SIZE = 5,
  EXPANDED_SIZE = 15,
  EXPANDED_REVISION = "living-garden-4",
  MAX_WEEKS = 52;
const keysForSize = size => Array.from({length:size*size},(_,i)=>`${i%size},${Math.floor(i/size)}`);
export const KEYS = Object.freeze(keysForSize(SIZE));
const exact = (o, keys) =>
    o &&
    typeof o === "object" &&
    !Array.isArray(o) &&
    Object.keys(o).sort().join(",") === [...keys].sort().join(","),
  require = (ok, msg) => {
    if (!ok) throw Error(msg);
  },
  bounded = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
const stable = (v) =>
  JSON.stringify(v, (_, o) =>
    o && typeof o === "object" && !Array.isArray(o)
      ? Object.fromEntries(
          Object.keys(o)
            .sort()
            .map((k) => [k, o[k]]),
        )
      : o,
  );
export function livingRules(authored, size = SIZE) {
  require([SIZE, EXPANDED_SIZE].includes(size), "Unsupported living-garden size.");
  require(authored.weeksPerSeason === 13 &&
    authored.seasons.length === 4 &&
    authored.timeStep.weeksPerCompletedDay === 1 &&
    authored.timeStep.growthUpdatesPerCompletedDay ===
      1, "This living garden uses the declared 13-week rainfall phases and one-week tending clock.");
  const species = Object.fromEntries(
    Object.entries(authored.plantCatalog.plants)
      .filter(([, plant]) => plant.availability === "playable")
      .map(([id, plant]) => [id, structuredClone(plant.game.rules)]),
  );
  return {
    ...authored,
    mapWidth: size,
    mapHeight: size,
    revealRadius: size,
    initialTileWeights: { soil: 1 },
    species,
  };
}
const signature = (rules, revision = rules.mapWidth === EXPANDED_SIZE ? EXPANDED_REVISION : REVISION) =>
  stable({
    revision,
    species: Object.fromEntries(
      Object.entries(rules.species).filter(([id]) => [REVISION, EXPANDED_REVISION].includes(revision) || ["strawberry", "corn", "poleBean", "winterSquash"].includes(id)).map(([id, d]) => [
        id,
        Object.fromEntries(
          [
            "id",
            "growthStages",
            "growthTime",
            "harvestable",
            "moistureUse",
          ].map((k) => [k, d[k]]),
        ),
      ]),
    ),
    relationships: rules.relationships.map((r) =>
      Object.fromEntries(
        [
          "id",
          "kind",
          "climber",
          "supporter",
          "supportStages",
          "adjacency",
        ].map((k) => [k, r[k]]),
      ),
    ),
    actions: revision === "living-garden-1"
      ? {
          ...rules.actions,
          clear: {
            ...rules.actions.clear,
            timeIncrementByTerrain: undefined,
            condition: {
              or: rules.actions.clear.condition.or.filter(
                (c) => !["rockySoil", "wildflowers", "water"].includes(c.tile),
              ),
            },
          },
        }
      : rules.actions,
    clock: [
      rules.dayStartHour,
      rules.dayEndHour,
      rules.weeksPerSeason,
      rules.timeStep,
    ],
    size: rules.mapWidth,
  });
const configFor = (seed, rules) =>
  createTimingLab(seed, rules.species.strawberry, { persistence: 0.75 }).config;
const point = (p, size) =>
  exact(p, ["x", "y"]) &&
  Number.isInteger(p.x) &&
  Number.isInteger(p.y) &&
  p.x >= 0 &&
  p.x < size &&
  p.y >= 0 &&
  p.y < size;
export function livingFootprint(garden, plants) {
  const cells = Object.fromEntries(
    Object.keys(garden.map).map((k) => [k, { cover: 0, shadeSources: [], requests: [] }]),
  );
  for (const key of Object.keys(plants).sort()) {
    const tile = garden.map[key],
      defId = tile.plantType,
      [x, y] = key.split(",").map(Number),
      cross = [
        [0, 0],
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ]
        .map(([dx, dy]) => `${x + dx},${y + dy}`)
        .filter((k) => Object.hasOwn(cells, k));
    const roots = (defId === "winterSquash" ? cross : [key]).filter((k) =>
      isSoil(garden.map[k]),
    );
    for (const k of roots)
      cells[k].requests.push({ key, share: 1 / roots.length });
    if (defId === "winterSquash")
      for (const k of roots) {
        cells[k].cover = Math.max(cells[k].cover, plants[key].cover);
        cells[k].shadeSources.push(key);
      }
  }
  return cells;
}
export function decodeLiving(raw, authored) {
  require(typeof raw === "string" &&
    raw.length <= 8 * 1024 * 1024 &&
    new TextEncoder().encode(raw).length <=
      8 * 1024 * 1024, "Choose a living-garden checkpoint of at most 8 MiB.");
  let s;
  try {
    s = JSON.parse(raw);
  } catch {
    throw Error("Unreadable garden JSON.");
  }
  const size = s?.revision === EXPANDED_REVISION ? EXPANDED_SIZE : SIZE;
  const rules = livingRules(authored, size), keys = keysForSize(size);
  require(exact(s, [
    "kind",
    "revision",
    "signature",
    "week",
    "wet",
    "config",
    "garden",
    "plants",
  ]) &&
    s.kind === "trellis-living-garden" &&
    ([REVISION, EXPANDED_REVISION, "living-garden-2", "living-garden-1"].includes(s.revision) &&
      s.signature === signature(rules, s.revision)), "Unsupported or incompatible living garden.");
  require(exact(s.garden, [
    "version",
    "seed",
    "ecologyState",
    "player",
    "selector",
    "map",
    "revealed",
    "time",
    "dailyStats",
  ]) &&
    exact(s.garden.time, ["hour", "minute", "week", "seasonIndex"]) &&
    exact(
      s.garden.dailyStats,
      Object.keys(emptyStats()),
    ), "Invalid garden record.");
  require(Number.isSafeInteger(s.week) &&
    s.week >= 0 &&
    s.week <= MAX_WEEKS &&
    (s.week === 0
      ? s.wet === null
      : typeof s.wet === "boolean"), "Invalid ecological interval.");
  require(stable(s.config) ===
    stable(
      configFor(s.garden?.seed, rules),
    ), "Environmental assumptions differ.");
  require(exact(s.garden?.map, keys) &&
    exact(s.garden?.revealed, keys) &&
    Object.values(s.garden.revealed).every((v) => v === true) &&
    point(s.garden.player, size) &&
    point(s.garden.selector, size) &&
    !blocksTravel(s.garden.map[`${s.garden.player.x},${s.garden.player.y}`]) &&
    Math.abs(s.garden.player.x - s.garden.selector.x) +
      Math.abs(s.garden.player.y - s.garden.selector.y) <=
      1, "Invalid fixed garden or view.");
  require(s.garden.version === 2 &&
    s.garden.time.seasonIndex === (1 + Math.floor(s.week / 13)) % 4 &&
    s.garden.time.week ===
      (s.week % 13) + 1, "Clock differs from ecological week.");
  const parsed = parseSavedGame(JSON.stringify(s.garden), rules);
  parsed.selector = { ...s.garden.selector };
  const planted = keys.filter((k) => parsed.map[k].plantType);
  require(exact(
    s.plants,
    planted,
  ), "Plant response state differs from occupants.");
  for (const k of keys) {
    const t = parsed.map[k],
      d = rules.species[t.plantType];
    require(stable(t) ===
      stable(
        s.garden.map[k],
      ), "Checkpoint tile requires normalization; choose an exact current checkpoint.");
    require(exact(s.garden.map[k], Object.keys(createTile())) &&
      rules.tileTypes.includes(t.tile) &&
      (s.revision !== "living-garden-1" ||
        ["soil", "tilled"].includes(t.tile)) &&
      (isSoil(t) || (t.moisture === 0 && !t.mulch && !t.plantType)) &&
      t.fertility === 100 &&
      !t.weeds, "Unsupported terrain/fertility state.");
    if (!d)
      require(t.growthStage === null &&
        t.growthProgress === 0 &&
        !t.readyToHarvest, "Empty soil has plant progress.");
    if (d) {
      require([REVISION, EXPANDED_REVISION].includes(s.revision) || ["strawberry", "corn", "poleBean", "winterSquash"].includes(t.plantType), "Older checkpoint cannot contain new plant kinds.");
      const p = s.plants[k];
      require(t.tile === "tilled" &&
        exact(p, ["credit", "cover"]) &&
        bounded(p.credit, 0, 1) &&
        p.credit < 1 &&
        Number.isSafeInteger(t.growthProgress) &&
        t.growthProgress < d.growthTime &&
        bounded(p.cover, 0, 1) &&
        (t.plantType === "winterSquash" ? p.cover >= 0.1 : p.cover === 0) &&
        (!t.readyToHarvest || p.credit === 0), "Invalid growth/cover state.");
    }
  }
  return { ...structuredClone(s), garden: parsed };
}
// Validate the old plot first; expansion is deterministic and consumes no ecology draws.
export function expandLivingSnapshot(snapshot, authored) {
  const old = decodeLiving(JSON.stringify(snapshot), authored);
  old.garden.version=2;
  if (old.revision === EXPANDED_REVISION) return JSON.parse(JSON.stringify(old));
  const rules = livingRules(authored, EXPANDED_SIZE), offset=(EXPANDED_SIZE-SIZE)/2;
  const terrainRules={...authored,mapWidth:EXPANDED_SIZE,mapHeight:EXPANDED_SIZE};
  const shift = key => {const [x,y]=key.split(",").map(Number);return `${x+offset},${y+offset}`;};
  const map = Object.fromEntries(keysForSize(EXPANDED_SIZE).map(key=>{
    const [x,y]=key.split(",").map(Number),tile=generatedTerrain(terrainRules,old.garden.seed,x,y);
    return [key,{...createTile(tile),moisture:isSoil({tile})?20:0,fertility:100}];
  }));
  for (const [key,tile] of Object.entries(old.garden.map)) map[shift(key)]=structuredClone(tile);
  old.garden.map=map;old.garden.revealed=Object.fromEntries(Object.keys(map).map(key=>[key,true]));
  for (const name of ["player","selector"]) old.garden[name]={x:old.garden[name].x+offset,y:old.garden[name].y+offset};
  old.plants=Object.fromEntries(Object.entries(old.plants).map(([key,state])=>[shift(key),state]));
  old.revision=EXPANDED_REVISION;old.signature=signature(rules);
  decodeLiving(JSON.stringify(old),authored);
  return JSON.parse(JSON.stringify(old));
}
export function createLivingGarden(
  authored,
  { seed = 108, saved = null, starter = true, landscape = false, size = SIZE, randomStarter = size === EXPANDED_SIZE } = {},
) {
  require([SIZE,EXPANDED_SIZE].includes(size), "Unsupported living-garden size.");
  if (saved === null && size === EXPANDED_SIZE) {
    const small=createLivingGarden(authored,{seed,starter,landscape,randomStarter});
    return createLivingGarden(authored,{saved:JSON.stringify(expandLivingSnapshot(small.snapshot(),authored))});
  }
  let loaded = saved === null ? null : decodeLiving(saved, authored);
  if (loaded && size === EXPANDED_SIZE && loaded.revision !== EXPANDED_REVISION) loaded=expandLivingSnapshot({...loaded,garden:{...loaded.garden,version:2}},authored);
  const actualSize = loaded?.revision===EXPANDED_REVISION ? EXPANDED_SIZE : SIZE,
    rules = livingRules(authored,actualSize),
    keys = keysForSize(actualSize);
  let inner,
    week = loaded?.week ?? 0,
    wet = loaded?.wet ?? null,
    plants = loaded?.plants ?? {},
    observed = null,
    undo = null,
    config;
  if (loaded) {
    inner = createSimulation(rules, { savedState: loaded.garden });
    config = loaded.config;
  } else {
    require(Number.isSafeInteger(seed) &&
      seed >= 0 &&
      seed <= 4294967295, "Invalid seed.");
    const g = createState(rules, seed),
      lab = createTimingLab(seed, rules.species.strawberry, {
        persistence: 0.75,
      });
    g.ecologyState = lab.ecologyState;
    g.time = { seasonIndex: 1, week: 1, hour: rules.dayStartHour, minute: 0 };
    g.map = Object.fromEntries(
      keys.map((k) => [
        k,
        { ...createTile("tilled"), moisture: 20, fertility: 100 },
      ]),
    );
    if (landscape)
      for (const key of keys) {
        const [x, y] = key.split(",").map(Number);
        // Keep the starter bed, its root cells and two walking lanes unchanged.
        if ((x >= 1 && x <= 3 && y >= 1 && y <= 3) || key === "2,4") continue;
        const tile = generatedTerrain(authored, seed, x, y);
        g.map[key] = {
          ...createTile(tile),
          moisture: isSoil({ tile }) ? 20 : 0,
          fertility: 100,
        };
      }
    g.revealed = Object.fromEntries(keys.map((k) => [k, true]));
    // A separate coordinate-style stream chooses the initial planting without
    // advancing weather/ecology. Saved gardens bypass initialization entirely.
    const starters = randomStarter
      ? Object.keys(rules.species).sort().sort((a, b) =>
          valueAt(seed, "starter-plants", a) - valueAt(seed, "starter-plants", b)).slice(0, 4)
      : ["corn", "poleBean", "winterSquash", "strawberry"];
    if (starter)
      for (const [index, key] of ["1,1", "2,1", "2,3", "1,3"].entries()) {
        const id = starters[index];
        Object.assign(g.map[key], {
          plantType: id,
          growthStage: rules.species[id].growthStages[0],
        });
        plants[key] = { credit: 0, cover: id === "winterSquash" ? 0.1 : 0 };
      }
    inner = createSimulation(rules, { savedState: g });
    config = lab.config;
  }
  const snapshot = () =>
    structuredClone({
      kind: "trellis-living-garden",
      revision: rules.mapWidth===EXPANDED_SIZE?EXPANDED_REVISION:REVISION,
      signature: signature(rules),
      week,
      wet,
      config,
      garden: JSON.parse(serializeGame(inner.state)),
      plants,
    });
  const restore = (s) => {
    const g = structuredClone(s.garden);
    delete g.version;
    inner = createSimulation(rules, { savedState: g });
    plants = structuredClone(s.plants);
    week = s.week;
    wet = s.wet;
  };
  function advance(forcing = null) {
    require(week < MAX_WEEKS, "This 52-week observation window is complete.");
    const prior = inner.state,
      next = structuredClone(prior),
      foot = livingFootprint(prior, plants),
      pnext = structuredClone(plants),
      weatherState = { week, wet, ecologyState: prior.ecologyState, config },
      weather = timingWeather(weatherState, forcing),
      accounts = Object.fromEntries(
        Object.keys(plants)
          .sort()
          .map((k) => [
            k,
            {
              species: prior.map[k].plantType,
              requested: rules.species[prior.map[k].plantType].moistureUse,
              uptake: 0,
              unmet: 0,
            },
          ]),
      ),
      rows = {};
    for (const key of keys) {
      if (!isSoil(prior.map[key])) {
        rows[key] = {
          initial: 0,
          rain: 0,
          reserve: 0,
          evaporation: 0,
          uptake: 0,
          overflow: 0,
          residual: 0,
          cover: 0,
          mulch: false,
          modeled: false,
        };
        continue;
      }
      const t = prior.map[key],
        f = foot[key],
        requests = f.requests.map((r) => ({
          ...r,
          requested: accounts[r.key].requested * r.share,
        })),
        request = requests.reduce((n, r) => n + r.requested, 0),
        evapRequest =
          weather.demand * (1 - 0.5 * Math.max(f.cover, t.mulch ? 1 : 0));
      let reserve = t.moisture,
        evaporation = 0,
        uptake = 0,
        overflow = 0;
      for (let day = 0; day < 7; day++) {
        const a = allocateWater(
          reserve,
          day === weather.sampledDay ? weather.rain : 0,
          evapRequest / 7,
          request / 7,
          "proportional",
        );
        reserve = a.reserve;
        evaporation += a.evaporation;
        uptake += a.uptake;
        overflow += a.overflow;
        for (const r of requests)
          accounts[r.key].uptake += request
            ? (a.uptake * r.requested) / request
            : 0;
      }
      const residual =
        t.moisture + weather.rain - reserve - evaporation - uptake - overflow;
      require(Math.abs(residual) < 1e-8, "Cell water balance failed.");
      next.map[key].moisture = reserve;
      rows[key] = {
        initial: t.moisture,
        rain: weather.rain,
        reserve,
        evaporation,
        uptake,
        overflow,
        residual,
        cover: f.cover,
        mulch: t.mulch,
      };
    }
    for (const key of Object.keys(plants).sort()) {
      const a = accounts[key],
        d = rules.species[a.species];
      a.unmet = Math.max(0, a.requested - a.uptake);
      a.support = Math.min(1, a.uptake / a.requested);
      const growth = supportedGrowth(
        Object.freeze(next.map[key]),
        d,
        plants[key].credit,
        a.support,
      );
      next.map[key] = growth.tile;
      pnext[key].credit = growth.credit;
      if (a.species === "winterSquash") {
        const value = Math.min(1, plants[key].cover + 0.3 * a.support);
        pnext[key].cover = value >= 1 - 1e-12 ? 1 : value;
      }
      a.openingCover = plants[key].cover;
      a.nextCover = pnext[key].cover;
    }
    const completed = week + 1;
    next.ecologyState = weatherState.ecologyState;
    next.time = {
      seasonIndex: (1 + Math.floor(completed / 13)) % 4,
      week: (completed % 13) + 1,
      hour: rules.dayStartHour,
      minute: 0,
    };
    next.dailyStats = emptyStats();
    inner = createSimulation(rules, { savedState: next });
    plants = pnext;
    week = completed;
    wet = weatherState.wet;
    observed = { week, weather, rows, plants: accounts };
  }
  function dispatch(command) {
    const debug = command?.type === "debug",
      line =
        debug && typeof command.line === "string" ? command.line.trim() : "";
    if (debug) {
      if (line === "inspect")
        return {
          status: "debug",
          message: JSON.stringify(snapshot(), null, 2),
        };
      if (line === "help")
        return {
          status: "debug",
          message:
            "inspect · advance 1–52 within the window · undo. Edits stay in this living garden.",
        };
      if (line === "undo") {
        if (!undo) return { status: "debug", message: "No advance to undo." };
        restore(undo.state);
        observed = undo.observed;
        undo = null;
        return {
          status: "changed",
          message: "Restored complete garden, ecology and observations.",
        };
      }
      if (!/^advance \d+$/.test(line))
        return { status: "debug", message: "Use inspect, advance or undo." };
    }
    if (command?.type === "completeDay" || debug) {
      const count = debug ? Number(line.split(" ")[1]) : 1,
        before = snapshot(),
        last = structuredClone(observed);
      try {
        require(count >= 1 &&
          count <= 52 &&
          Number.isSafeInteger(count) &&
          count <= MAX_WEEKS - week, "Advance must fit the remaining window.");
        for (let i = 0; i < count; i++) advance(command.forcing ?? null);
        undo = debug ? { state: before, observed: last } : null;
        return { status: "changed", dayComplete: false };
      } catch (error) {
        restore(before);
        observed = last;
        return { status: "blocked", message: error.message };
      }
    }
    if (week >= MAX_WEEKS && !["move", "select"].includes(command?.type))
      return {
        status: "blocked",
        message:
          "The observation window is complete; inspect or export this garden.",
      };
    if (command?.action === "fertilize" || command?.action === "weed")
      return {
        status: "blocked",
        message:
          "Fertility and wild vegetation are outside this first ecosystem.",
      };
    const candidate = createSimulation(rules, { savedState: inner.state }),
      result = candidate.dispatch(command);
    if (result.status !== "changed") return result;
    const key = `${candidate.state.selector.x},${candidate.state.selector.y}`;
    if (command.type === "plant")
      plants[key] = {
        credit: 0,
        cover: command.speciesId === "winterSquash" ? 0.1 : 0,
      };
    else if (
      command.type === "action" &&
      ["clear", "harvest"].includes(command.action)
    )
      delete plants[key];
    if (week >= MAX_WEEKS && ["move", "select"].includes(command.type)) {
      candidate.state.time = { ...inner.state.time };
      result.dayComplete = false;
    }
    inner = candidate;
    undo = null;
    return result;
  }
  return {
    rules,
    dispatch,
    snapshot,
    establishSeedlings(placements) {
      const candidate = snapshot();
      for (const {key, id} of placements) {
        const tile = candidate.garden.map[key], def = rules.species[id];
        require(tile && !tile.plantType && ["soil", "tilled"].includes(tile.tile) && def, "Seedlings need empty open soil and a known plant.");
        Object.assign(tile, {tile:"tilled", plantType:id, growthStage:def.growthStages[0], growthProgress:0, readyToHarvest:false, plantVariant:null});
        candidate.plants[key] = {credit:0, cover:id === "winterSquash" ? 0.1 : 0};
      }
      const valid = createLivingGarden(authored, {saved:JSON.stringify(candidate)});
      inner = createSimulation(rules, {savedState:valid.state}); plants = valid.responses; undo = null;
      // Establishment follows the water ledger; newborn roots begin next week.
    },
    get state() {
      return inner.state;
    },
    get week() {
      return week;
    },
    get observation() {
      return structuredClone(observed);
    },
    creditAt(x, y) { return plants[`${x},${y}`]?.credit ?? 0; },
    get responses() {
      return structuredClone(plants);
    },
    get footprint() {
      return livingFootprint(inner.state, plants);
    },
    get composition() {
      const counts = Object.fromEntries(
        Object.keys(rules.species).map((id) => [id, 0]),
      );
      for (const p of Object.values(inner.state.map))
        if (p.plantType) counts[p.plantType]++;
      return Object.fromEntries(Object.entries(counts).filter(([, count]) => count > 0));
    },
    get relationships() {
      return keys.flatMap((k) => {
        const [x, y] = k.split(",").map(Number);
        return supportRelations(inner.state, rules, x, y)
          .filter((r) => r.role === "climber")
          .map((r) => ({ key: k, available: r.available.length }));
      });
    },
  };
}
