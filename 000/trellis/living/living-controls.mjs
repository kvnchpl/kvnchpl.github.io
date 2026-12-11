import { renderGardenText } from "./living-observation-view.mjs";
import { evaluateCondition, actionMinutes, workTime } from "../script/actions.js";
// Facing, pointer attention and inline care focus are transient presentation state.
export function installFieldControls({ getGarden, adventure, send, ui, blocked, refresh }) {
  const $ = id => document.getElementById(id);
  const canvas = $("game-canvas"), farm = $("farm-view");
  document.body.classList.add("overlay-garden");
  const panels = [{id:"tile-stat-panel",name:"Tile info"},{id:"info-panel",name:"Care & log"}];
  const collapsed = new Set(), toggles = document.createElement("div");toggles.id="garden-panel-toggles";
  function syncPanels() {
    const wide = matchMedia("(min-width:1100px)").matches;
    for (const {id,name} of panels) {
      const hidden = wide && collapsed.has(id);$(id).hidden=hidden;
      const button=toggles.querySelector(`[aria-controls="${id}"]`);
      button.setAttribute("aria-expanded",String(!hidden));const title=`${hidden?"Show":"Hide"} ${name}`;if(button.textContent!==title)button.textContent=title;
    }
  }
  function revealPanel(id) { collapsed.delete(id);syncPanels(); }
  for (const {id,name} of panels) {
    const button=document.createElement("button");button.type="button";button.className="ui-button";
    button.setAttribute("aria-controls",id);button.setAttribute("aria-label",`Toggle ${name}`);
    button.onclick=()=>{if(collapsed.has(id))collapsed.delete(id);else collapsed.add(id);syncPanels();};toggles.append(button);
  }
  const sandbox=document.createElement("a");sandbox.id="garden-sandbox";sandbox.className="ui-button";sandbox.textContent="Sandbox";sandbox.href=new URL("./sandbox.html",import.meta.url).pathname;sandbox.target="_blank";sandbox.rel="noopener";sandbox.title="Open a separate garden timelapse";
  $("game-controls").append(sandbox);
  $("game-container").append(toggles);syncPanels();
  const names = {"0,-1":"north","0,1":"south","-1,0":"west","1,0":"east"};
  const directions = {ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0]};
  let facing=[0,1], careSignature=null, checkedKey=null;
  const controls=document.createElement("div");controls.id="field-controls";
  controls.setAttribute("aria-label","Garden controls");
  controls.innerHTML='<button type="button" id="field-menu-button">Inspect <small>Space / Z / Enter</small></button><button type="button" id="field-back-button">Back <small>X / Esc</small></button>';
  farm.append(controls);
  const viewControls=document.createElement("div");viewControls.id="map-view-controls";
  viewControls.setAttribute("role","group");viewControls.setAttribute("aria-label","Map view");
  viewControls.innerHTML='<button type="button" id="map-zoom-out" aria-label="Zoom out" title="Zoom out (−)">−</button><output id="map-zoom" aria-label="Map zoom" aria-live="off">100%</output><button type="button" id="map-zoom-in" aria-label="Zoom in" title="Zoom in (+)">+</button><button type="button" id="map-fit" title="Fit the whole garden (0); walking follows the gardener again">Fit garden</button>';
  farm.append(viewControls);
  const changeView=options=>{if(!blocked())ui.changeView(options);};
  $("map-zoom-in").onclick=()=>changeView({factor:1.25});
  $("map-zoom-out").onclick=()=>changeView({factor:1/1.25});
  $("map-fit").onclick=()=>changeView({reset:true});
  const pointers=new Map();let drag=null,ignoreClick=false;
  canvas.addEventListener("wheel",event=>{
    if(blocked())return;event.preventDefault();
    const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?canvas.clientHeight:1);
    changeView({factor:Math.exp(Math.max(-.7,Math.min(.7,-pixels*.0015))),clientX:event.clientX,clientY:event.clientY});
  },{passive:false});
  canvas.addEventListener("pointerdown",event=>{
    if(blocked()||![0,1].includes(event.button))return;
    if(!pointers.size){ignoreClick=false;drag={x:event.clientX,y:event.clientY,moved:false};}
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});canvas.setPointerCapture(event.pointerId);
    if(event.button===1){event.preventDefault();ignoreClick=true;}
    if(pointers.size===2){drag.moved=true;ignoreClick=true;}
  });
  canvas.addEventListener("pointermove",event=>{
    if(!pointers.has(event.pointerId)||blocked())return;
    const before=[...pointers.values()];pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const after=[...pointers.values()];
    if(after.length===2){
      const center=p=>({x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2});
      const distance=p=>Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);
      const old=center(before),next=center(after),d=distance(before);
      event.preventDefault();changeView({factor:d?distance(after)/d:1,dx:next.x-old.x,dy:next.y-old.y,clientX:old.x,clientY:old.y});
    }else if(after.length===1){
      if(!drag.moved&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
      const dx=drag.moved?after[0].x-before[0].x:event.clientX-drag.x,dy=drag.moved?after[0].y-before[0].y:event.clientY-drag.y;
      drag.moved=true;ignoreClick=true;canvas.classList.add("is-panning");event.preventDefault();changeView({dx,dy});
    }
  });
  const endPointer=event=>{if(!pointers.has(event.pointerId))return;pointers.delete(event.pointerId);if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);if(!pointers.size){drag=null;canvas.classList.remove("is-panning");}};
  for(const name of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(name,endPointer);
  canvas.addEventListener("auxclick",event=>event.preventDefault());

  $("move-label").textContent="Walk";
  $("adventure-command").setAttribute("aria-label","Type a garden command (optional)");
  const care=document.createElement("section");care.id="tile-care";
  care.setAttribute("aria-label","Care for this tile");
  care.innerHTML='<div id="tile-care-actions" role="group" aria-label="Available care actions"></div>';
  $("living-background").append($("adventure-form"));
  $("garden-adventure").append(care);
  $("garden-adventure").setAttribute("aria-label","Garden log and care actions");
  const label=tile=>tile.plantType?adventure.targetLabel:({soil:"Bare soil",tilled:"Prepared soil",grass:"Grass",wildflowers:"Wildflowers",rock:"Rocks",rockySoil:"Stony soil",water:"Water"}[tile.tile]??tile.tile);
  function aheadKey() {
    const s=getGarden().state, key=`${s.player.x+facing[0]},${s.player.y+facing[1]}`;
    return s.revealed[key]&&s.map[key]?key:null;
  }
  function point(key) { if(!key)return null;const[x,y]=key.split(",").map(Number);return{x,y}; }
  function target() { return adventure.target; }
  function nearby() {const t=target(),p=getGarden().state.player;return t&&Math.abs(t.x-p.x)+Math.abs(t.y-p.y)<=1;}
  function chooseFacing() {
    const key=aheadKey();if(key)adventure.inspect(key,{pin:false,paint:false});
  }
  function release() { checkedKey=null;adventure.releaseFocus({keepTarget:true});ui.hideIdentification(); }
  function update() {
    syncPanels();
    const zoom=ui.getView().zoom,text=`${Math.round(zoom*100)}%`;
    if($("map-zoom").textContent!==text)$("map-zoom").textContent=text;
    $("map-zoom-in").disabled=zoom>=4;$("map-zoom-out").disabled=zoom<=.5;
    // Reuse the map's event-driven resize result; panel content never sizes the map.
    const size=canvas.style.height,container=$("game-container");
    if(size&&container.style.getPropertyValue("--garden-map-height")!==size)
      container.style.setProperty("--garden-map-height",size);
    const dir=names[facing.join(",")];
    canvas.setAttribute("aria-label",`Garden. Facing ${dir}. WASD walks; arrows turn. Drag to pan; wheel or plus/minus zooms; zero fits the garden; Shift with arrows pans. Walking centers the gardener again and keeps your zoom. Space, Z or Enter checks the tile; press again to choose care actions with the arrows. T also focuses care. Escape returns to the map. X or Escape goes back.${adventure.pinned?" A clicked tile is selected; turning or walking looks ahead again.":""}`);
    renderCare();
  }
  function showInfo(key) {
    if(!key)return;
    const t=point(key),r=canvas.getBoundingClientRect(),cell=ui.cellBounds(t.x,t.y);
    ui.identifyAt(r.left+cell.x+cell.size/2,r.top+cell.y+cell.size/2);
  }
  function check() {
    if(blocked())return;
    const p=adventure.pinned?target():point(aheadKey()),key=p?`${p.x},${p.y}`:null;
    if(key&&checkedKey===key){focusCare();return;}
    if(key)revealPanel("tile-stat-panel");
    if(key&&!adventure.pinned)chooseFacing();refresh();canvas.focus({preventScroll:true});
    if(key){checkedKey=key;adventure.run("look");showInfo(key);}
    else adventure.say(`The garden ends to the ${names[facing.join(",")]}. There is no tile ahead.`);
  }
  function renderCare() {
    const g=getGarden(),p=target(),key=p?`${p.x},${p.y}`:null;
    const tile=key?g.state.map[key]:null;
    const remaining=g.rules.dayEndHour*60-g.state.time.hour*60-g.state.time.minute;
    const options=tile?["water","mulch","till","plant","harvest","clear"].filter(a=>evaluateCondition(tile,g.rules.actions[a].condition)).map(action=>{
      const minutes=actionMinutes(tile,g.rules.actions[action]);
      const disabled=!nearby()||g.week>=52||remaining<=0||(Object.hasOwn(g.rules.actions[action].timeIncrementByTerrain??{},tile.tile)&&minutes>remaining);
      const name={water:"Water",mulch:"Add mulch",till:"Prepare soil",plant:"Plant",harvest:"Harvest & remove",clear:tile.plantType?"Remove plant":tile.tile==="water"?"Fill with soil":"Clear"}[action];
      return {action,minutes,disabled,name};
    }):[];
    const signature=JSON.stringify([key,tile?.plantType,remaining,g.week,options]);
    if(signature===careSignature)return;
    careSignature=signature;
    const focused=care.contains(document.activeElement)?document.activeElement.dataset.careAction:null;
    care.hidden=g.week>=52;
    care.setAttribute("aria-label",tile?`Care for ${label(tile)}`:"Care for this tile");
    $("tile-care-actions").replaceChildren(...options.map(({action,minutes,disabled,name})=>{
      const button=document.createElement("button");button.type="button";button.className="ui-button";
      button.dataset.careAction=action;button.dataset.choice=action;button.disabled=disabled;
      const title=document.createElement("span"),cost=document.createElement("small");renderGardenText(title,name);renderGardenText(cost,workTime(minutes));button.append(title,cost);
      button.title=!nearby()?"Walk closer to tend this tile.":disabled?"There is not enough tending time left for this work.":`${name} · ${workTime(minutes)}`;
      button.onclick=()=>{
        if(blocked())return;
        const current=target();
        if(!current||`${current.x},${current.y}`!==key||!nearby()||!evaluateCondition(getGarden().state.map[key],getGarden().rules.actions[action].condition)){refresh();return;}
        checkedKey=null;button.focus({preventScroll:true});ui.hideIdentification();
        adventure.run(action==="till"?"prepare soil":action==="clear"&&tile.tile==="water"?"fill":action);
      };
      return button;
    }));
    if(focused){const replacement=[...care.querySelectorAll("button:not(:disabled)")].find(b=>b.dataset.careAction===focused);(replacement??canvas).focus({preventScroll:true});}
  }
  function focusCare() {
    if(blocked())return;
    revealPanel("info-panel");renderCare();
    const first=care.querySelector("button:not(:disabled)");
    if(first&&!care.hidden){ui.hideIdentification();first.scrollIntoView({block:"nearest"});first.focus({preventScroll:true});}
    else adventure.say(!target()?"There is no tile ahead. Turn toward the garden.":!nearby()?"Walk closer to tend this tile.":"There are no care actions available here right now.");
  }
  function back() {
    if(ui.modalOpen()) {const cancel=$("plant-modal-overlay").getClientRects().length?$("plant-modal-cancel"):$("game-message-cancel");if(cancel?.getClientRects().length)cancel.click();}
    else {release();refresh();canvas.focus({preventScroll:true});}
  }
  function walk(dx,dy) {
    if(blocked())return;
    facing=[dx,dy];release();
    const before=getGarden().state.player;send({type:"move",dx,dy});const after=getGarden().state.player;
    if(before.x===after.x&&before.y===after.y)refresh();
  }
  function turn(dx,dy) {
    if(blocked()||(!adventure.pinned&&facing[0]===dx&&facing[1]===dy))return;
    facing=[dx,dy];release();refresh();
  }
  function focusDirection(key,container) {
    if (!container) return;
    const buttons=[...container.querySelectorAll("button:not(:disabled)")].filter(button=>button.getClientRects().length);
    const current = document.activeElement;
    if (!buttons.includes(current)) { buttons[0]?.focus(); return; }
    const [dx,dy] = directions[key], box=current.getBoundingClientRect();
    const cx=box.x+box.width/2, cy=box.y+box.height/2;
    const choices=buttons.filter(button=>button!==current).map(button=>{
      const r=button.getBoundingClientRect(), x=r.x+r.width/2-cx, y=r.y+r.height/2-cy;
      return {button,forward:x*dx+y*dy,across:Math.abs(x*dy-y*dx)};
    });
    const row = dx ? choices.filter(choice=>choice.across<1) : choices;
    const ahead=row.filter(choice=>choice.forward>1);
    const candidates=ahead.length?ahead:row;
    candidates.sort((a,b)=>(a.across-b.across)*10000+a.forward-b.forward);
    candidates[0]?.button.focus({preventScroll:true});
  }
  window.addEventListener("keydown",event=>{
    if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.isComposing)return;
    const key=event.key.length===1?event.key.toLowerCase():event.key;
    if(event.target.closest?.('input,textarea,select,[contenteditable="true"]')){
      if(event.target.id==="adventure-command"&&key==="Escape"&&event.target.getAttribute("aria-expanded")!=="true"){event.preventDefault();event.stopImmediatePropagation();canvas.focus({preventScroll:true});}return;
    }
    const confirm=["z","Enter"," "].includes(key),cancel=["x","Escape"].includes(key);
    if(!directions[key]&&!confirm&&!cancel&&!["c","t","Tab","+","=","-","_","0"].includes(key))return;
    if(event.repeat&&!directions[key]){event.preventDefault();event.stopImmediatePropagation();return;}
    if(ui.modalOpen()){
      if(cancel){event.preventDefault();event.stopImmediatePropagation();back();}
      else if(confirm){event.preventDefault();event.stopImmediatePropagation();if(document.activeElement?.tagName==="BUTTON")document.activeElement.click();}
      else if(directions[key]){event.preventDefault();event.stopImmediatePropagation();focusDirection(key,document.querySelector('.modal-overlay[style*="flex"] .modal'));}return;
    }
    if(blocked())return;
    if(["+","=","-","_","0"].includes(key)){
      event.preventDefault();event.stopImmediatePropagation();changeView(key==="0"?{reset:true}:{factor:["+","="].includes(key)?1.25:1/1.25});return;
    }
    if(event.shiftKey&&key.startsWith("Arrow")&&directions[key]){
      event.preventDefault();event.stopImmediatePropagation();const [dx,dy]=directions[key];changeView({dx:-dx*ui.getView().tileSize/2,dy:-dy*ui.getView().tileSize/2});return;
    }
    if(care.contains(event.target)){
      if(cancel){event.preventDefault();event.stopImmediatePropagation();back();return;}
      if(confirm){event.preventDefault();event.stopImmediatePropagation();if(event.target.tagName==="BUTTON")event.target.click();return;}
      if(directions[key]){event.preventDefault();event.stopImmediatePropagation();if(key.startsWith("Arrow")){focusDirection(key,care);document.activeElement.scrollIntoView({block:"nearest"});}else {canvas.focus({preventScroll:true});walk(...directions[key]);}return;}
    }
    if(key==="Tab"||(event.target.closest?.('button,a,summary')&&!event.target.closest?.("#field-controls,#touch-controls")))return;
    if(confirm&&event.target.closest?.("button,a,summary"))return;
    event.preventDefault();
    if(directions[key]){if(key.startsWith("Arrow"))turn(...directions[key]);else walk(...directions[key]);}
    else if(confirm||key==="c")check();else if(key==="t")focusCare();else if(cancel)back();
  },true);
  $("field-menu-button").onclick=check;$("field-back-button").onclick=back;
  for(const[name,offset]of Object.entries({up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}))document.querySelector(`[data-control="${name}"]`).addEventListener("click",()=>walk(...offset));
  canvas.addEventListener("click",e=>{if(ignoreClick){ignoreClick=false;return;}if(blocked())return;const hit=ui.tileAtPoint?.(e.clientX,e.clientY);if(hit){revealPanel("tile-stat-panel");checkedKey=`${hit.x},${hit.y}`;adventure.inspect(`${hit.x},${hit.y}`,{highlight:true});canvas.focus({preventScroll:true});ui.identifyAt(e.clientX,e.clientY);}});
  update();
  return {get facing(){return names[facing.join(",")];},get ahead(){return point(aheadKey());},get atEdge(){return !adventure.pinned&&!aheadKey();},isOpen:()=>false,update,record(command){if(command.type==="move"){facing=[command.dx,command.dy];ui.followPlayer();release();}},reset(){ui.changeView({reset:true});careSignature=null;facing=[0,1];release();update();}};
}
