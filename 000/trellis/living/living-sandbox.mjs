import { createLivingGarden } from "./living-garden.mjs";
import { seedPlant, advanceWithRecruitment } from "./living-propagation.mjs";
export const advanceSandbox = advanceWithRecruitment;

export function editSandbox(authored, garden, key, id) {
  const snapshot = garden.snapshot(), tile = snapshot.garden.map[key];
  if (!tile || (id !== null && !Object.hasOwn(garden.rules.species, id))) throw Error("Choose a garden plant.");
  if (id === null) {
    if (!tile.plantType) throw Error("No plant is growing here.");
    Object.assign(tile, { plantType: null, growthStage: null, growthProgress: 0, readyToHarvest: false, plantVariant: null });
    delete snapshot.plants[key];
  } else {
    if (tile.plantType || !["soil", "tilled"].includes(tile.tile)) throw Error("Choose empty bare or prepared soil; natural cover, stones and water stay in place.");
    seedPlant(snapshot, garden.rules, key, id);
  }
  return createLivingGarden(authored, { saved: JSON.stringify(snapshot) });
}

// A playable copy gets a fresh observation year, preserving plants, soil,
// individual carry/cover and the ecological random stream. The source stays intact.
export function preparePlayableCopy(authored, garden, startKey=null) {
  const snapshot=garden.snapshot(), origin=garden.state.player;
  const open=key=>{const t=snapshot.garden.map[key];return t&&!t.plantType&&!["rock","water"].includes(t.tile);};
  const keys=Object.keys(snapshot.garden.map).filter(open).sort((a,b)=>{
    const [ax,ay]=a.split(',').map(Number),[bx,by]=b.split(',').map(Number);
    return Math.abs(ax-origin.x)+Math.abs(ay-origin.y)-Math.abs(bx-origin.x)-Math.abs(by-origin.y)||ay-by||ax-bx;
  });
  if(startKey!==null&&!open(startKey))throw Error("Choose a starting tile without a plant, rock or water.");
  const key=startKey??keys[0];if(!key)throw Error("Leave at least one tile free for the gardener before entering.");
  const [x,y]=key.split(',').map(Number);snapshot.garden.player={x,y};snapshot.garden.selector={x,y};
  snapshot.week=0;snapshot.wet=null;snapshot.garden.time={seasonIndex:1,week:1,hour:garden.rules.dayStartHour,minute:0};
  snapshot.garden.dailyStats=Object.fromEntries(Object.keys(snapshot.garden.dailyStats).map(k=>[k,0]));
  return createLivingGarden(authored,{saved:JSON.stringify(snapshot)});
}
