import { evaluateCondition, actionMinutes, workTime } from "../script/actions.js";
// Facing and menu state are presentation only; actual work uses the existing route.
export function installFieldControls({ getGarden, adventure, send, ui, blocked, refresh }) {
  const $ = id => document.getElementById(id);
  const canvas = $("game-canvas"), farm = $("farm-view");
  canvas.setAttribute("aria-label", "Garden. Arrow keys or W A S D walk. Z or Enter opens menus; X or Escape goes back; C checks ahead. Click a patch to choose it.");
  let facing = [0,1], level = "root", resume = null;
  const directions = { ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0] };
  const names = { "0,-1":"north", "0,1":"south", "-1,0":"west", "1,0":"east" };
  const arrows = { "0,-1":"↑", "0,1":"↓", "-1,0":"←", "1,0":"→" };
  const marker = document.createElement("span");
  marker.id = "field-facing"; marker.setAttribute("aria-hidden","true"); farm.append(marker);
  const controls = document.createElement("div");
  controls.id="field-controls"; controls.setAttribute("aria-label","Field controls");
  controls.innerHTML='<button type="button" id="field-menu-button">Menu <small>Z / Enter</small></button><button type="button" id="field-back-button">Back <small>X / Esc</small></button><button type="button" id="field-check-button">Check ahead <small>C</small></button>';
  farm.append(controls);
  const status = document.createElement("p"); status.id="field-control-status";
  $("garden-adventure").querySelector("h2").textContent="Garden";
  $("garden-adventure").querySelector("h2").after(status);
  $("adventure-command").setAttribute("aria-label","Type a garden command (optional)");
  $("adventure-command").title="Typing is optional. Use the field controls or type a command.";
  const dialog = document.createElement("dialog");
  dialog.id="field-menu"; dialog.setAttribute("aria-labelledby","field-menu-title");
  dialog.innerHTML='<h2 id="field-menu-title"></h2><p id="field-menu-context"></p><div id="field-menu-options"></div><button type="button" id="field-menu-back">Back</button>';
  document.body.append(dialog);
  const label = tile => tile.plantType
    ? document.getElementById("adventure-target-name").textContent.replace(/^Chosen: /,"")
    : ({ soil:"Bare soil",tilled:"Prepared soil",grass:"Grass",wildflowers:"Wildflowers",rock:"Rock",rockySoil:"Stony soil",water:"Water" }[tile.tile] ?? tile.tile);
  function ahead() {
    const s=getGarden().state,x=s.player.x+facing[0],y=s.player.y+facing[1],key=`${x},${y}`;
    return s.revealed[key] && s.map[key] ? key : `${s.player.x},${s.player.y}`;
  }
  function chooseFacing(paint=true) {
    if(adventure.pinned) return;
    const key=ahead(), target=adventure.target;
    if(!target || `${target.x},${target.y}`!==key) adventure.inspect(key,{pin:false,paint});
  }
  function update() {
    const dir=names[facing.join(",")];
    status.textContent=`Facing ${dir} · Arrows / WASD walk${adventure.pinned ? " · Chosen patch stays selected" : ""}`;
    const box=canvas.getBoundingClientRect(),parent=farm.getBoundingClientRect(),step=box.width/5;
    marker.textContent=arrows[facing.join(",")];
    marker.style.left=`${box.left-parent.left+box.width/2+facing[0]*step*.35}px`;
    marker.style.top=`${box.top-parent.top+box.height/2+facing[1]*step*.35-step*.08}px`;
  }
  function close() { resume=null; if(dialog.open) dialog.close(); canvas.focus({preventScroll:true}); }
  function perform(command,parent="root") {
    close(); resume=parent; adventure.run(command);
    if(!ui.modalOpen()) resume=null;
  }
  function rootOptions() {
    return [
      ["Check",()=>perform("look")], ["Tend",()=>open("tend"),!nearby() || getGarden().week>=52],
      ["Choose here",()=>{close();adventure.run("here");open("root");}],
      ["Next week",()=>perform("observe next week"),getGarden().week>=52],
      ["Field notes",()=>perform("read notes")], ["Save garden",()=>perform("save")],
    ];
  }
  function nearby() {
    const s=getGarden().state,t=adventure.target ?? s.selector;
    return Math.abs(t.x-s.player.x)+Math.abs(t.y-s.player.y)<=1;
  }
  function tendOptions() {
    const g=getGarden(),s=g.state,p=adventure.target??s.selector,t=s.map[`${p.x},${p.y}`];
    if(!nearby() || g.week>=52) return [];
    return ["water","mulch","till","plant","harvest","clear"].filter(a=>evaluateCondition(t,g.rules.actions[a].condition)).map(a=>{
      const name={water:"Water",mulch:"Add mulch",till:"Prepare soil",plant:"Plant",harvest:"Harvest & remove",clear:t.plantType?"Remove plant":t.tile==="water"?"Fill with soil":"Clear"}[a];
      return [`${name} · ${workTime(actionMinutes(t,g.rules.actions[a]))}`,()=>perform(a==="till"?"prepare soil":a==="clear"&&t.tile==="water"?"fill":a,"tend")];
    });
  }
  function positionMenu() {
    if(!dialog.open)return;
    const box=canvas.getBoundingClientRect();
    dialog.style.left=`${Math.max(12,Math.min(innerWidth-dialog.offsetWidth-12,box.left+12))}px`;
    dialog.style.top=`${Math.max(12,Math.min(innerHeight-dialog.offsetHeight-12,box.top+12))}px`;
  }
  window.addEventListener("resize",positionMenu);
  function open(which="root") {
    if(blocked()) return;
    if(!dialog.open) chooseFacing(false);
    level=which;
    const s=getGarden().state,p=adventure.target??s.selector,t=s.map[`${p.x},${p.y}`];
    $("field-menu-title").textContent=which==="root"?label(t):`Tend ${label(t)}`;
    $("field-menu-context").textContent=nearby()?"Z / Enter choose · X / Esc back":"Out of reach. Walk closer to tend this patch.";
    const options=which==="root"?rootOptions():tendOptions();
    $("field-menu-options").replaceChildren(...options.map(([text,fn,disabled])=>{
      const button=document.createElement("button");button.type="button";button.textContent=text;button.disabled=Boolean(disabled);button.onclick=fn;return button;
    }));
    $("field-menu-back").textContent=which==="root"?"Close":"Back";
    if(!dialog.open) dialog.showModal();
    positionMenu();
    dialog.querySelector("button:not(:disabled)")?.focus({preventScroll:true});
    refresh(null,{map:false});
  }
  function back() {
    if(ui.modalOpen()) {
      const cancel=$("plant-modal-overlay").getClientRects().length?$("plant-modal-cancel"):$("game-message-cancel");
      if(cancel?.getClientRects().length) cancel.click();
    } else if(dialog.open) { if(level==="tend")open("root");else close(); }
  }
  function check() {
    if(blocked() || dialog.open) return;
    adventure.inspect(ahead(),{pin:false});adventure.run("look");canvas.focus({preventScroll:true});
  }
  function walk(dx,dy) {
    if(blocked() || dialog.open) return;
    facing=[dx,dy];
    const before=getGarden().state.player;
    send({type:"move",dx,dy});
    const after=getGarden().state.player;
    if(before.x===after.x && before.y===after.y) {chooseFacing();update();}
  }
  function focusDirection(key,container) {
    const buttons=[...container.querySelectorAll("button:not(:disabled)")].filter(b=>b.getClientRects().length);
    const delta={ArrowUp:-2,w:-2,ArrowDown:2,s:2,ArrowLeft:-1,a:-1,ArrowRight:1,d:1}[key];
    const index=buttons.indexOf(document.activeElement);
    buttons[(Math.max(0,index)+delta+buttons.length)%buttons.length]?.focus({preventScroll:true});
  }
  window.addEventListener("keydown",event=>{
    if(event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const key=event.key.length===1?event.key.toLowerCase():event.key;
    if(event.target.closest?.('input,textarea,select,[contenteditable="true"]')) {
      if(event.target.id === "adventure-command" && key === "Escape" && event.target.getAttribute("aria-expanded") !== "true") {
        event.preventDefault();event.stopImmediatePropagation();canvas.focus({preventScroll:true});
      }
      return;
    }
    const confirm=["z","Enter"," "].includes(key),cancel=["x","Escape"].includes(key);
    if(!directions[key] && !confirm && !cancel && key!=="c" && key!=="Tab")return;
    if(event.repeat && !directions[key]) {event.preventDefault();event.stopImmediatePropagation();return;}
    if(ui.modalOpen()) {
      if(cancel){event.preventDefault();event.stopImmediatePropagation();back();}
      else if(confirm){event.preventDefault();event.stopImmediatePropagation();const el=document.activeElement;if(el?.tagName==="BUTTON")el.click();}
      else if(directions[key]){event.preventDefault();event.stopImmediatePropagation();focusDirection(key,document.querySelector('.modal-overlay[style*="flex"] .modal'));}
      return;
    }
    if(blocked())return;
    if(dialog.open) {
      event.preventDefault();event.stopImmediatePropagation();
      if(cancel)back();else if(confirm)document.activeElement?.click();else if(directions[key])focusDirection(key,dialog);
      else if(key==="Tab") {const buttons=[...dialog.querySelectorAll("button:not(:disabled)")];const n=(buttons.indexOf(document.activeElement)+(event.shiftKey?-1:1)+buttons.length)%buttons.length;buttons[n]?.focus();}
      return;
    }
    if(key==="Tab" || (event.target.closest?.('button,a,summary') && !event.target.closest?.("#field-controls,#touch-controls")))return;
    event.preventDefault();
    if(directions[key])walk(...directions[key]);else if(confirm)open();else if(key==="c")check();
  },true);
  dialog.addEventListener("cancel",event=>{event.preventDefault();back();});
  $("field-menu-back").onclick=back;
  $("field-menu-button").onclick=()=>open();$("field-back-button").onclick=back;$("field-check-button").onclick=check;
  for(const [name,offset] of Object.entries({up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}))
    document.querySelector(`[data-control="${name}"]`).addEventListener("click",()=>walk(...offset));
  canvas.addEventListener("click",event=>{if(blocked()||dialog.open)return;const hit=ui.tileAtPoint?.(event.clientX,event.clientY);if(hit)adventure.inspect(`${hit.x},${hit.y}`);ui.identifyAt(event.clientX,event.clientY);});
  for(const id of ["game-message-cancel","plant-modal-cancel"])$(id).addEventListener("click",()=>{if(resume){const previous=resume;resume=null;queueMicrotask(()=>{if(!ui.modalOpen())open(previous);});}});
  document.addEventListener("click",event=>{if(["game-message-confirm","plant-modal-buttons"].includes(event.target.id)||event.target.closest?.("#plant-modal-buttons"))resume=null;},true);
  chooseFacing(false);update();
  adventure.say("Walk with Arrows / WASD. Z or Enter opens the menu; X or Esc goes back; C checks ahead. You can also type a command.");
  return {isOpen:()=>dialog.open,update,record(command){if(command.type==="move"){facing=[command.dx,command.dy];chooseFacing(false);}},reset(){close();facing=[0,1];chooseFacing(false);update();}};
}
