import { loadDefinitions } from "../script/config.js";
import { validateArtwork } from "../script/artwork.js";
import { createRenderer } from "../script/renderer.js";
import { createLivingGarden, MAX_WEEKS } from "./living-garden.mjs";
import { advanceSandbox, editSandbox } from "./living-sandbox.mjs";
const $ = id => document.getElementById(id);
async function start() {
  const [defs, art] = await Promise.all([loadDefinitions(undefined, { includeArtwork: false }),
    fetch(new URL("./living-artwork.json", import.meta.url)).then(r => { if (!r.ok) throw Error("Artwork could not load."); return r.json(); })]);
  const query = new URLSearchParams(location.search), raw = query.get("seed");
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  let seed = /^\d{1,10}$/.test(raw ?? "") && Number(raw) <= 4294967295 ? Number(raw) : newSeed();
  const authored = defs.rules;
  let garden = createLivingGarden(authored, { seed, size: 15, landscape: true }), selected = null,
    playing = false, timer = null, last = "", renderer;
  defs.rules = garden.rules; defs.presentation.viewport.tiles = 15;
  defs.artwork = validateArtwork({version:1, defaultProfile:"living", profiles:{living:art}, speciesAliases:{}}, defs.rules);
  const name = id => authored.plantCatalog.plants[id].name;
  for (const id of Object.keys(garden.rules.species).sort((a,b) => name(a).localeCompare(name(b)))) {
    const option = document.createElement("option"); option.value = id; option.textContent = name(id); $("sandbox-plant").append(option);
  }
  $("sandbox-seed").value = seed;
  const canvas = $("game-canvas");
  renderer = createRenderer(defs, () => ({...garden.state, showSelector: !!selected,
    selector: selected ? Object.fromEntries(["x","y"].map((k,i) => [k,Number(selected.split(",")[i])])) : garden.state.selector}), undefined,
    { internalTileSize:64, fitToFarm:true, showPlayer:false, lazyPlantImages:true,
      growthCredit:(_,x,y) => garden.creditAt(x,y), onImagesReady:() => draw() });
  await renderer.load();
  const options = () => ({watered:$("sandbox-water").checked, spread:$("sandbox-spread").checked, seedRain:$("sandbox-seeds").checked});
  function draw() {
    if (!renderer) return;
    renderer.render();
    const counts = Object.values(garden.composition), plants = counts.reduce((a,b) => a+b,0);
    const seasons = ["Autumn","Winter","Spring","Summer"];
    $("sandbox-status").textContent = `${playing ? "Playing" : garden.week === MAX_WEEKS ? "Run complete" : "Paused"} · ${garden.week} / 52 weeks · ${seasons[Math.min(3,Math.floor(garden.week/13))]} · ${plants} plants · ${counts.length} kinds.${last}`;
    $("sandbox-progress").value = garden.week;
    $("sandbox-play").textContent = playing ? "Pause" : "Play"; $("sandbox-play").setAttribute("aria-pressed",String(playing));
    $("sandbox-play").disabled = $("sandbox-step").disabled = garden.week >= MAX_WEEKS;
    $("sandbox-zoom").textContent = `${Math.round(renderer.view.zoom*100)}%`;
    $("sandbox-zoom-out").disabled = renderer.view.zoom <= .5; $("sandbox-zoom-in").disabled = renderer.view.zoom >= 4;
    if (selected) {
      const t = garden.state.map[selected], stages = {sprout:"Young plant",flower:"Flowering",fruiting:"Fruiting",sapling:"Young",mature:"Mature"};
      $("sandbox-inspection").textContent = `${selected}: ${t.plantType ? name(t.plantType)+" · "+(stages[t.growthStage] ?? t.growthStage) : ({soil:"Bare soil",tilled:"Prepared soil",grass:"Grass",wildflowers:"Wildflowers",rockySoil:"Stony soil",rock:"Rocks",water:"Water"}[t.tile] ?? t.tile)}.${["soil","tilled","rockySoil"].includes(t.tile) ? " Soil is "+(t.moisture <= 0 ? "dry" : t.moisture < 20 ? "getting dry" : "holding water")+"." : ""}`;
    }
  }
  function stop() { playing = false; clearTimeout(timer); timer = null; }
  function pause() { stop(); draw(); }
  function step() {
    try {
      const result = advanceSandbox(authored, garden, options()); garden = result.garden;
      last = ` ${result.births} new ${result.births === 1 ? "seedling" : "seedlings"} this week.`;
      if (garden.week >= MAX_WEEKS) stop();
      $("sandbox-error").textContent = "";
    } catch (e) { stop(); $("sandbox-error").textContent = e.message; }
    draw();
  }
  function schedule() {
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => {
      timer = null;
      if (document.hidden) { pause(); return; }
      step(); schedule();
    }, Number($("sandbox-speed").value));
  }
  function toggle() { if (playing) pause(); else if (garden.week < MAX_WEEKS && !document.hidden) { playing = true; draw(); schedule(); } }
  $("sandbox-play").onclick = toggle;
  $("sandbox-step").onclick = () => { stop(); step(); };
  $("sandbox-speed").onchange = schedule;
  for (const id of ["sandbox-water","sandbox-spread","sandbox-seeds","sandbox-tool","sandbox-plant"]) $(id).onchange = pause;
  function reset(nextSeed) {
    stop(); garden = createLivingGarden(authored, {seed:nextSeed,size:15,landscape:true}); seed = nextSeed;
    $("sandbox-seed").value = seed; selected = null; last = ""; $("sandbox-inspection").textContent = "Click or tap a tile to look closer.";
    $("sandbox-error").textContent = ""; renderer.adjustView({reset:true}); draw();
  }
  $("sandbox-reset").onclick = () => {
    const value = $("sandbox-seed").value;
    if (!/^\d{1,10}$/.test(value) || Number(value) > 4294967295) { pause(); $("sandbox-error").textContent = "Use a whole-number seed from 0 to 4294967295."; return; }
    reset(Number(value));
  };
  $("sandbox-new").onclick = () => reset(newSeed());
  const view = change => { if (renderer.adjustView(change)) draw(); };
  $("sandbox-zoom-in").onclick = () => view({factor:1.25}); $("sandbox-zoom-out").onclick = () => view({factor:1/1.25}); $("sandbox-fit").onclick = () => view({reset:true});
  canvas.addEventListener("wheel",e => { e.preventDefault(); const d=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);view({factor:Math.exp(Math.max(-.7,Math.min(.7,-d*.0015))),clientX:e.clientX,clientY:e.clientY}); },{passive:false});
  const pointers = new Map(); let drag = null, ignoreClick = false;
  canvas.addEventListener("pointerdown",e => {
    if (![0,1].includes(e.button)) return;
    if (!pointers.size) { drag={x:e.clientX,y:e.clientY,moved:false};ignoreClick=e.button===1; }
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);
    if (e.button===1) e.preventDefault(); if(pointers.size>1){drag.moved=true;ignoreClick=true;}
  });
  canvas.addEventListener("pointermove",e => {
    if (!pointers.has(e.pointerId)) return;
    const before=[...pointers.values()];pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const after=[...pointers.values()];
    if (after.length===2) {
      const center=p=>({x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2}),dist=p=>Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),a=center(before),b=center(after),d=dist(before);
      e.preventDefault();view({factor:d?dist(after)/d:1,dx:b.x-a.x,dy:b.y-a.y,clientX:a.x,clientY:a.y});
    } else if (after.length===1) {
      if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
      const dx=e.clientX-(drag.moved?before[0].x:drag.x),dy=e.clientY-(drag.moved?before[0].y:drag.y);
      drag.moved=true;ignoreClick=true;canvas.classList.add("is-panning");view({dx,dy});
    }
  });
  const end=e=>{if(!pointers.has(e.pointerId))return;pointers.delete(e.pointerId);if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(!pointers.size){drag=null;canvas.classList.remove("is-panning");}};
  for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,end);
  canvas.addEventListener("auxclick",e=>e.preventDefault());
  canvas.addEventListener("click",e => {
    if(ignoreClick){ignoreClick=false;return;}const hit=renderer.tileAtPoint(e.clientX,e.clientY);if(!hit)return;selected=`${hit.x},${hit.y}`;
    if($("sandbox-tool").value!=="inspect") {
      stop();try { garden=editSandbox(authored,garden,selected,$("sandbox-tool").value==="remove"?null:$("sandbox-plant").value);last="";$("sandbox-error").textContent=""; }
      catch(error){$("sandbox-error").textContent=error.message;}
    }
    draw();canvas.focus({preventScroll:true});
  });
  canvas.addEventListener("keydown",e=>{
    const dirs={ArrowUp:[0,1],ArrowDown:[0,-1],ArrowLeft:[1,0],ArrowRight:[-1,0]};
    if(e.key===" "){e.preventDefault();if(!e.repeat)toggle();}
    else if(dirs[e.key]){e.preventDefault();const[x,y]=dirs[e.key];view({dx:x*renderer.view.tileSize/2,dy:y*renderer.view.tileSize/2});}
    else if(["+","=","-","_","0"].includes(e.key)){e.preventDefault();view(e.key==="0"?{reset:true}:{factor:["+","="].includes(e.key)?1.25:1/1.25});}
  });
  document.addEventListener("visibilitychange",()=>{if(document.hidden)pause();}); window.addEventListener("pagehide",pause);
  const resize=()=>{if(renderer.resize())draw();};new ResizeObserver(resize).observe($("farm-view"));window.addEventListener("resize",resize);resize();draw();
}
start().catch(e=>{console.error(e);$("sandbox-error").textContent="Sandbox could not start. Your normal garden is untouched. "+e.message;});
