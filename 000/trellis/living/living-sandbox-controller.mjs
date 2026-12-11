import { loadDefinitions } from "../script/config.js";
import { validateArtwork } from "../script/artwork.js";
import { createRenderer } from "../script/renderer.js";
import { createLivingGarden, MAX_WEEKS } from "./living-garden.mjs";
import { advanceSandbox, editSandbox, preparePlayableCopy, paintSandboxTerrain, createBlankEditorGarden } from "./living-sandbox.mjs";
import { serializePlayableGarden, stageModeTransfer, readModeTransfer } from "./living-handoff.mjs";
const $ = id => document.getElementById(id);
async function start() {
  const [defs, art] = await Promise.all([loadDefinitions(undefined, { includeArtwork: false }),
    fetch(new URL("./living-artwork.json", import.meta.url)).then(r => { if (!r.ok) throw Error("Artwork could not load."); return r.json(); })]);
  const query = new URLSearchParams(location.search), raw = query.get("seed");
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  let seed = /^\d{1,10}$/.test(raw ?? "") && Number(raw) <= 4294967295 ? Number(raw) : newSeed();
  const authored = defs.rules;
  $("sandbox-layout").value=query.get("layout")==="blank"?"blank":"landscape";
  const freshGarden=nextSeed=>$("sandbox-layout").value==="blank"?createBlankEditorGarden(authored,nextSeed):createLivingGarden(authored,{seed:nextSeed,size:15,landscape:true});
  let garden = freshGarden(seed), selected = null,
    playing = false, timer = null, last = "", renderer, mode=query.get("mode")==="editor"||query.get("layout")==="blank"?"editor":"timelapse", startKey=null, incoming=null;
  let transferError=null;
  if(query.get("from")==="garden")try{incoming=readModeTransfer(sessionStorage,"editor",authored);garden=incoming.garden;seed=garden.state.seed;mode="editor";$("sandbox-game-type").value=garden.gameType??"tending";}catch(e){transferError=e.message;}
  defs.rules = garden.rules; defs.presentation.viewport.tiles = 15;
  defs.artwork = validateArtwork({version:1, defaultProfile:"living", profiles:{living:art}, speciesAliases:{}}, defs.rules);
  const name = id => authored.plantCatalog.plants[id].name;
  for (const id of Object.keys(garden.rules.species).sort((a,b) => name(a).localeCompare(name(b)))) {
    const option = document.createElement("option"); option.value = id; option.textContent = name(id); $("sandbox-plant").append(option);
  }
  $("sandbox-seed").value = seed;
  let terrainUndo=null;
  let retainedNote=incoming?.note?.text??null;
  const canvas = $("game-canvas");
  renderer = createRenderer(defs, () => ({...garden.state, showSelector: !!selected,
    selector: selected ? Object.fromEntries(["x","y"].map((k,i) => [k,Number(selected.split(",")[i])])) : garden.state.selector}), undefined,
    { internalTileSize:64, fitToFarm:true, showPlayer:false, lazyPlantImages:true,
      growthCredit:(_,x,y) => garden.creditAt(x,y), onImagesReady:() => draw() });
  await renderer.load();
  const options = () => ({watered:$("sandbox-water").checked, spread:$("sandbox-spread").checked, seedRain:$("sandbox-seeds").checked});
  function draw() {
    if (!renderer) return;
    document.body.dataset.mode=mode;document.body.dataset.tool=$("sandbox-tool").value;
    $("sandbox-terrain-controls").hidden=$("sandbox-tool").value!=="terrain";
    $("sandbox-plant-label").hidden=$("sandbox-tool").value!=="plant";
    $("sandbox-terrain-undo").disabled=!terrainUndo;
    $("sandbox-editor-panel").hidden=mode!=="editor";$("sandbox-timelapse-panel").hidden=mode!=="timelapse";
    for(const kind of ["editor","timelapse"])$("sandbox-mode-"+kind).setAttribute("aria-pressed",String(mode===kind));
    $("sandbox-mode-title").textContent=mode==="editor"?"Shape your garden":"Watch the garden grow";
    $("sandbox-mode-description").textContent=mode==="editor"?"Time is paused. Paint terrain, place plants or choose where the gardener enters.":"Watch time pass. Switch to Editor to change the planting.";
    $("sandbox-enter").disabled=$("sandbox-download").disabled=false;
    renderer.render();
    const marker=startKey??`${garden.state.player.x},${garden.state.player.y}`,t=garden.state.map[marker];
    if(mode==="editor"&&t&&!t.plantType&&!["water","rock"].includes(t.tile)){
      const [x,y]=marker.split(',').map(Number),r=renderer.cellBounds(x,y),ctx=canvas.getContext("2d");ctx.save();ctx.strokeStyle="#ffe4a3";ctx.lineWidth=2;ctx.strokeRect(r.x+3,r.y+3,r.size-6,r.size-6);ctx.restore();
    }
    $("sandbox-start-description").textContent=startKey?`Starting point: ${startKey}.` : "The gardener will enter on the nearest free tile (gold outline when available).";
    $("sandbox-game-type-description").textContent=$("sandbox-game-type").value==="spreading"?"Plants can spread and scattered seeds can arrive. You tend and water by hand.":"You plant and tend the garden. No spontaneous new plants.";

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
    terrainUndo=null;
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
  function toggle() { if (playing) pause(); else if (mode==="timelapse" && garden.week < MAX_WEEKS && !document.hidden) { playing = true; draw(); schedule(); } }
  $("sandbox-play").onclick = toggle;
  $("sandbox-step").onclick = () => { stop(); step(); };
  $("sandbox-speed").onchange = schedule;
  for (const id of ["sandbox-water","sandbox-spread","sandbox-seeds","sandbox-tool","sandbox-plant","sandbox-terrain","sandbox-layout"]) $(id).onchange = pause;
  function reset(nextSeed) {
    stop(); terrainUndo=null; garden = freshGarden(nextSeed); seed = nextSeed; if($("sandbox-layout").value==="blank")mode="editor";
    $("sandbox-seed").value = seed; selected = null; startKey=null; retainedNote=null; last = ""; $("sandbox-inspection").textContent = "Click or tap a tile to look closer.";
    $("sandbox-error").textContent = ""; renderer.adjustView({reset:true}); draw();
  }
  $("sandbox-reset").onclick = () => {
    const value = $("sandbox-seed").value;
    if (!/^\d{1,10}$/.test(value) || Number(value) > 4294967295) { pause(); $("sandbox-error").textContent = "Use a whole-number seed from 0 to 4294967295."; return; }
    reset(Number(value));
  };
  $("sandbox-new").onclick = () => reset(newSeed());
  for(const kind of ["editor","timelapse"])$("sandbox-mode-"+kind).onclick=()=>{stop();mode=kind;draw();};
  $("sandbox-game-type").onchange=pause;
  const playableRaw=()=>serializePlayableGarden(preparePlayableCopy(authored,garden,startKey).snapshot(),$("sandbox-game-type").value,authored,retainedNote);
  $("sandbox-enter").onclick=()=>{pause();try{stageModeTransfer(sessionStorage,playableRaw(),"play");location.assign(new URL("../?from=editor",import.meta.url));}catch(e){$("sandbox-error").textContent=e.message+" Your map is still here. Try Download playable copy, then open that file in the garden.";}};
  $("sandbox-download").onclick=()=>{pause();try{const raw=playableRaw(),url=URL.createObjectURL(new Blob([raw],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download=`trellis-edited-garden-${seed}.json`;a.click();URL.revokeObjectURL(url);}catch(e){$("sandbox-error").textContent=e.message;}};

  const view = change => { if (renderer.adjustView(change)) draw(); };
  $("sandbox-zoom-in").onclick = () => view({factor:1.25}); $("sandbox-zoom-out").onclick = () => view({factor:1/1.25}); $("sandbox-fit").onclick = () => view({reset:true});
  canvas.addEventListener("wheel",e => { e.preventDefault(); const d=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);view({factor:Math.exp(Math.max(-.7,Math.min(.7,-d*.0015))),clientX:e.clientX,clientY:e.clientY}); },{passive:false});
  const pointers = new Map(); let drag = null, ignoreClick = false;
  function paintStroke(hit,stroke){
    if(!hit){stroke.last=null;return;}
    const previous=stroke.last??hit,steps=Math.max(Math.abs(hit.x-previous.x),Math.abs(hit.y-previous.y)),keys=[];
    for(let i=0;i<=steps;i++){const f=steps?i/steps:0,key=`${Math.round(previous.x+(hit.x-previous.x)*f)},${Math.round(previous.y+(hit.y-previous.y)*f)}`;if(!stroke.seen.has(key)){keys.push(key);stroke.seen.add(key);}}
    stroke.last=hit;if(!keys.length)return;stop();
    try{
      const next=paintSandboxTerrain(authored,garden,keys,$("sandbox-terrain").value);
      terrainUndo=stroke.before;garden=next;selected=`${hit.x},${hit.y}`;last="";
      if(startKey&&["rock","water"].includes(garden.state.map[startKey].tile))startKey=null;
      $("sandbox-error").textContent="";
    }catch(e){$("sandbox-error").textContent=e.message;}
    draw();
  }
  const stroke=()=>({seen:new Set(),last:null,before:{garden,startKey,selected,last}});
  $("sandbox-terrain-undo").onclick=()=>{if(!terrainUndo)return;stop();({garden,startKey,selected,last}=terrainUndo);terrainUndo=null;$("sandbox-error").textContent="";draw();};
  canvas.addEventListener("pointerdown",e => {
    if (![0,1].includes(e.button)) return;
    if (!pointers.size) {
      drag={x:e.clientX,y:e.clientY,moved:false,paint:mode==="editor"&&$("sandbox-tool").value==="terrain"&&e.button===0&&!e.shiftKey,stroke:stroke()};ignoreClick=e.button===1||e.shiftKey;
    }
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);
    if (e.button===1) e.preventDefault();
    if(pointers.size>1){drag.paint=false;drag.moved=true;ignoreClick=true;}
    else if(drag.paint&&e.pointerType!=="touch"){paintStroke(renderer.tileAtPoint(e.clientX,e.clientY),drag.stroke);ignoreClick=true;}
  });
  canvas.addEventListener("pointermove",e => {
    if (!pointers.has(e.pointerId)) return;
    const before=[...pointers.values()];pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const after=[...pointers.values()];
    if (after.length===2) {
      const center=p=>({x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2}),dist=p=>Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),a=center(before),b=center(after),d=dist(before);
      e.preventDefault();view({factor:d?dist(after)/d:1,dx:b.x-a.x,dy:b.y-a.y,clientX:a.x,clientY:a.y});
    } else if (after.length===1) {
      if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
      if(drag.paint&&mode==="editor"&&$("sandbox-tool").value==="terrain"){
        if(!drag.moved)paintStroke(renderer.tileAtPoint(drag.x,drag.y),drag.stroke);
        drag.moved=true;ignoreClick=true;e.preventDefault();paintStroke(renderer.tileAtPoint(e.clientX,e.clientY),drag.stroke);return;
      }
      const dx=e.clientX-(drag.moved?before[0].x:drag.x),dy=e.clientY-(drag.moved?before[0].y:drag.y);
      drag.moved=true;ignoreClick=true;canvas.classList.add("is-panning");view({dx,dy});
    }
  });
  const end=e=>{
    if(!pointers.has(e.pointerId))return;
    if(e.type==="pointerup"&&pointers.size===1&&drag.paint&&mode==="editor"&&$("sandbox-tool").value==="terrain"){paintStroke(renderer.tileAtPoint(e.clientX,e.clientY),drag.stroke);ignoreClick=true;}
    pointers.delete(e.pointerId);if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(!pointers.size){drag=null;canvas.classList.remove("is-panning");}
  };
  for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,end);
  canvas.addEventListener("auxclick",e=>e.preventDefault());
  canvas.addEventListener("click",e => {
    if(ignoreClick){ignoreClick=false;return;}const hit=renderer.tileAtPoint(e.clientX,e.clientY);if(!hit)return;selected=`${hit.x},${hit.y}`;
    if(mode==="editor"&&$("sandbox-tool").value==="terrain"){paintStroke(hit,stroke());}
    else if(mode==="editor"&&$("sandbox-tool").value==="start"){stop();const t=garden.state.map[selected];if(!t.plantType&&!["rock","water"].includes(t.tile)){terrainUndo=null;startKey=selected;$("sandbox-error").textContent="";}else $("sandbox-error").textContent="Choose a starting tile without a plant, rock or water.";}
    else if(mode==="editor"&&$("sandbox-tool").value!=="inspect") {
      stop();terrainUndo=null;try { garden=editSandbox(authored,garden,selected,$("sandbox-tool").value==="remove"?null:$("sandbox-plant").value);last="";$("sandbox-error").textContent=""; }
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
  if(incoming)try{incoming.consume();}catch{}
  if(transferError)$("sandbox-error").textContent=transferError;
}
start().catch(e=>{console.error(e);$("sandbox-error").textContent="Sandbox could not start. Your normal garden is untouched. "+e.message;});
