import { evaluateCondition, actionMinutes, workTime } from "../script/actions.js";
// Facing, pointer attention and care-menu cursor are transient presentation state.
export function installFieldControls({ getGarden, adventure, send, ui, blocked, refresh }) {
  const $ = id => document.getElementById(id);
  const canvas = $("game-canvas"), farm = $("farm-view");
  const names = {"0,-1":"north","0,1":"south","-1,0":"west","1,0":"east"};
  const directions = {ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0]};
  let facing=[0,1], resume=false, menuTarget=null, cursor=null;
  const controls=document.createElement("div");controls.id="field-controls";
  controls.setAttribute("aria-label","Garden controls");
  controls.innerHTML='<button type="button" id="field-menu-button">Check ahead <small>Space / Z / Enter</small></button><button type="button" id="field-check-button">Tend <small>T</small></button><button type="button" id="field-back-button">Back <small>X / Esc</small></button>';
  farm.append(controls);
  $("move-label").textContent="Walk";
  $("adventure-command").setAttribute("aria-label","Type a garden command (optional)");
  const dialog=document.createElement("dialog");dialog.id="field-menu";dialog.className="modal";
  dialog.setAttribute("aria-labelledby","field-menu-title");
  dialog.innerHTML='<h3 id="field-menu-title"></h3><p id="field-menu-context"></p><div id="field-menu-options"></div><button type="button" id="field-menu-back">Back</button>';
  document.body.append(dialog);
  const label=tile=>tile.plantType?adventure.targetLabel:({soil:"Bare soil",tilled:"Prepared soil",grass:"Grass",wildflowers:"Wildflowers",rock:"Rocks",rockySoil:"Stony soil",water:"Water"}[tile.tile]??tile.tile);
  function aheadKey() {
    const s=getGarden().state, key=`${s.player.x+facing[0]},${s.player.y+facing[1]}`;
    return s.revealed[key]&&s.map[key]?key:null;
  }
  function point(key) { if(!key)return null;const[x,y]=key.split(",").map(Number);return{x,y}; }
  function target() { return adventure.pinned?adventure.target:point(aheadKey()); }
  function nearby() {const t=target(),p=getGarden().state.player;return t&&Math.abs(t.x-p.x)+Math.abs(t.y-p.y)<=1;}
  function chooseFacing() {
    if(adventure.pinned)return;
    const key=aheadKey();if(key)adventure.inspect(key,{pin:false,paint:false});
  }
  function release() { adventure.releaseFocus();chooseFacing();ui.hideIdentification(); }
  function update() {
    const dir=names[facing.join(",")];
    canvas.setAttribute("aria-label",`Garden. Facing ${dir}. Arrows walk; WASD turn. Space, Z or Enter checks ahead without pausing. T opens care choices. X or Escape goes back.${adventure.pinned?" A clicked tile is selected; turning or walking looks ahead again.":""}`);
    $("field-check-button").disabled=!nearby()||getGarden().week>=52;
    $("field-check-button").title=!target()?"Turn toward a tile in the garden.":!nearby()?"Walk closer to tend the selected tile.":"Choose how to tend this tile.";
  }
  function showInfo(key) {
    if(!key)return;
    const t=point(key),g=getGarden(),r=canvas.getBoundingClientRect();
    ui.identifyAt(r.left+(t.x+.5)*r.width/g.rules.mapWidth,r.top+(t.y+.5)*r.height/g.rules.mapHeight);
  }
  function check() {
    if(blocked()||dialog.open)return;
    release();refresh();canvas.focus({preventScroll:true});
    const key=aheadKey();
    if(key){adventure.run("look");showInfo(key);}
    else adventure.say(`The garden ends to the ${names[facing.join(",")]}. There is no tile ahead.`);
  }
  function remember() {const a=document.activeElement;if(dialog.contains(a)&&a.dataset.choice)cursor=a.dataset.choice;}
  function close() {remember();resume=false;if(dialog.open)dialog.close();canvas.focus({preventScroll:true});}
  function perform(command) {close();resume=true;adventure.run(command);if(!ui.modalOpen())resume=false;}
  function openCare() {
    if(blocked()||dialog.open)return;
    chooseFacing();
    const g=getGarden(),p=target();
    if(!p||!nearby()||g.week>=52){adventure.say(!p?"There is no tile ahead. Turn toward the garden.":!nearby()?"Walk closer to tend this tile.":"This garden has reached its final week. You can still look around or save it.");return;}
    const key=`${p.x},${p.y}`,t=g.state.map[key];
    if(menuTarget!==key){menuTarget=key;cursor=null;}
    $("field-menu-title").textContent=`Tend ${label(t)}`;
    $("field-menu-context").textContent=`${adventure.pinned?"Selected tile":`Ahead · ${names[facing.join(",")]}`}. Time left: ${workTime(g.rules.dayEndHour*60-g.state.time.hour*60-g.state.time.minute)}.`;
    const options=["water","mulch","till","plant","harvest","clear"].filter(a=>evaluateCondition(t,g.rules.actions[a].condition));
    $("field-menu-options").replaceChildren(...options.map(a=>{
      const name={water:"Water",mulch:"Add mulch",till:"Prepare soil",plant:"Plant",harvest:"Harvest & remove",clear:t.plantType?"Remove plant":t.tile==="water"?"Fill with soil":"Clear"}[a];
      const button=document.createElement("button");button.type="button";button.className="ui-button";button.dataset.choice=a;
      button.textContent=`${name} · ${workTime(actionMinutes(t,g.rules.actions[a]))}`;
      button.onclick=()=>{button.focus({preventScroll:true});perform(a==="till"?"prepare soil":a==="clear"&&t.tile==="water"?"fill":a);};
      return button;
    }));
    ui.hideIdentification();dialog.showModal();
    const buttons=[...dialog.querySelectorAll("button:not(:disabled)")];
    (buttons.find(b=>b.dataset.choice&&b.dataset.choice===cursor)??buttons[0])?.focus({preventScroll:true});
    refresh(null,{map:false});
  }
  function back() {
    if(ui.modalOpen()) {const cancel=$("plant-modal-overlay").getClientRects().length?$("plant-modal-cancel"):$("game-message-cancel");if(cancel?.getClientRects().length)cancel.click();}
    else if(dialog.open)close();
    else {release();refresh();canvas.focus({preventScroll:true});}
  }
  function walk(dx,dy) {
    if(blocked()||dialog.open)return;
    facing=[dx,dy];release();
    const before=getGarden().state.player;send({type:"move",dx,dy});const after=getGarden().state.player;
    if(before.x===after.x&&before.y===after.y){chooseFacing();refresh();}
  }
  function turn(dx,dy) {
    if(blocked()||dialog.open||(!adventure.pinned&&facing[0]===dx&&facing[1]===dy))return;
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
    if(!directions[key]&&!confirm&&!cancel&&!["c","t","Tab"].includes(key))return;
    if(event.repeat&&!directions[key]){event.preventDefault();event.stopImmediatePropagation();return;}
    if(ui.modalOpen()){
      if(cancel){event.preventDefault();event.stopImmediatePropagation();back();}
      else if(confirm){event.preventDefault();event.stopImmediatePropagation();if(document.activeElement?.tagName==="BUTTON")document.activeElement.click();}
      else if(directions[key]){event.preventDefault();event.stopImmediatePropagation();focusDirection(key,document.querySelector('.modal-overlay[style*="flex"] .modal'));}return;
    }
    if(blocked())return;
    if(dialog.open){event.preventDefault();event.stopImmediatePropagation();if(cancel)back();else if(confirm)document.activeElement?.click();else if(directions[key])focusDirection(key,dialog);else if(key==="Tab"){const buttons=[...dialog.querySelectorAll("button:not(:disabled)")],n=(buttons.indexOf(document.activeElement)+(event.shiftKey?-1:1)+buttons.length)%buttons.length;buttons[n]?.focus();}return;}
    if(key==="Tab"||(event.target.closest?.('button,a,summary')&&!event.target.closest?.("#field-controls,#touch-controls")))return;
    if(confirm&&event.target.closest?.("button,a,summary"))return;
    event.preventDefault();
    if(directions[key]){if(key.startsWith("Arrow"))walk(...directions[key]);else turn(...directions[key]);}
    else if(confirm||key==="c")check();else if(key==="t")openCare();else if(cancel)back();
  },true);
  dialog.addEventListener("cancel",e=>{e.preventDefault();back();});
  dialog.addEventListener("click",e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)back();});
  $("field-menu-back").onclick=back;
  $("field-menu-button").onclick=check;$("field-check-button").onclick=openCare;$("field-back-button").onclick=back;
  for(const[name,offset]of Object.entries({up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}))document.querySelector(`[data-control="${name}"]`).addEventListener("click",()=>walk(...offset));
  canvas.addEventListener("click",e=>{if(blocked()||dialog.open)return;const hit=ui.tileAtPoint?.(e.clientX,e.clientY);if(hit){adventure.inspect(`${hit.x},${hit.y}`,{highlight:true});canvas.focus({preventScroll:true});ui.identifyAt(e.clientX,e.clientY);}});
  ui.onCancel(()=>{if(resume){resume=false;openCare();}});
  document.addEventListener("click",e=>{if(["game-message-confirm","plant-modal-buttons"].includes(e.target.id)||e.target.closest?.("#plant-modal-buttons"))resume=false;},true);
  chooseFacing();update();
  return {get facing(){return names[facing.join(",")];},get ahead(){return point(aheadKey());},get atEdge(){return !adventure.pinned&&!aheadKey();},isOpen:()=>dialog.open,update,record(command){if(command.type==="move"){facing=[command.dx,command.dy];release();}},reset(){close();cursor=null;menuTarget=null;facing=[0,1];release();update();}};
}
