import { evaluateCondition, actionMinutes, workTime } from "../script/actions.js";
// Facing and menu state are presentation only; actual work uses the existing route.
export function installFieldControls({ getGarden, adventure, send, ui, blocked, refresh }) {
  const $ = id => document.getElementById(id);
  const canvas = $("game-canvas"), farm = $("farm-view");
  canvas.setAttribute("aria-label", "Garden. Arrow keys walk; W A S D turn in place. Space, Z or Enter opens menus; X or Escape goes back; C checks ahead. Click a patch to choose it.");
  let facing = [0,1], level = "root", resume = null, menuTarget = null;
  const cursors = new Map();
  const directions = { ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0] };
  const names = { "0,-1":"north", "0,1":"south", "-1,0":"west", "1,0":"east" };
  const controls = document.createElement("div");
  controls.id="field-controls"; controls.setAttribute("aria-label","Field controls");
  controls.innerHTML='<button type="button" id="field-menu-button">Interact <small>Space / Z / Enter</small></button><button type="button" id="field-back-button">Back <small>X / Esc</small></button><button type="button" id="field-check-button">Check ahead <small>C</small></button>';
  farm.append(controls);
  $("adventure-command").setAttribute("aria-label","Type a garden command (optional)");
  $("adventure-command").title="Typing is optional. Use the field controls or type a command.";
  const dialog = document.createElement("dialog");
  dialog.id="field-menu"; dialog.className="modal"; dialog.setAttribute("aria-labelledby","field-menu-title");
  dialog.innerHTML='<h3 id="field-menu-title"></h3><p id="field-menu-context"></p><div id="field-menu-options"></div><button type="button" id="field-menu-back">Back</button>';
  document.body.append(dialog);
  const label = tile => tile.plantType
    ? adventure.targetLabel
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
    canvas.setAttribute("aria-label", `Garden. Facing ${dir}. Arrow keys walk; W A S D turn in place. Space, Z or Enter opens menus; X or Escape goes back; C checks ahead.${adventure.pinned ? " A chosen patch stays selected until you walk." : ""}`);
  }
  function rememberCursor() {
    const active = document.activeElement;
    if (dialog.contains(active) && active.dataset.choice) cursors.set(level, active.dataset.choice);
  }
  function close() { rememberCursor(); resume=null; if(dialog.open) dialog.close(); canvas.focus({preventScroll:true}); }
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
  function open(which="root") {
    if(blocked()) return;
    rememberCursor();
    if(!dialog.open) chooseFacing(false);
    level=which;
    const s=getGarden().state,p=adventure.target??s.selector,t=s.map[`${p.x},${p.y}`];
    const key = `${p.x},${p.y}`;
    if (key !== menuTarget) { cursors.clear(); menuTarget = key; }
    $("field-menu-title").textContent=which==="root"?label(t):`Tend ${label(t)}`;
    const dx = p.x-s.player.x, dy = p.y-s.player.y;
    const location = [dx ? `${Math.abs(dx)} ${dx<0 ? "west" : "east"}` : "", dy ? `${Math.abs(dy)} ${dy<0 ? "north" : "south"}` : ""].filter(Boolean).join(", ") || "beneath you";
    $("field-menu-context").textContent = `${adventure.pinned ? "Chosen patch" : "Facing " + names[facing.join(",")]} · ${location}. ` +
      (nearby() ? `Tending time left: ${workTime(gardenMinutesLeft())}.` : "Walk closer to tend this patch.");
    const options=which==="root"?rootOptions():tendOptions();
    $("field-menu-options").replaceChildren(...options.map(([text,fn,disabled])=>{
      const button=document.createElement("button");button.type="button";button.className="ui-button";button.dataset.choice=text;button.textContent=text;button.disabled=Boolean(disabled);button.onclick=()=>{button.focus({preventScroll:true});fn();};return button;
    }));
    $("field-menu-back").textContent=which==="root"?"Close":"Back";
    if(!dialog.open) dialog.showModal();
    const buttons = [...dialog.querySelectorAll("button:not(:disabled)")];
    (buttons.find(button => button.dataset.choice && button.dataset.choice === cursors.get(which)) ?? buttons[0])?.focus({preventScroll:true});
    refresh(null,{map:false});
  }
  function gardenMinutesLeft() {
    const g = getGarden();
    return g.rules.dayEndHour*60-g.state.time.hour*60-g.state.time.minute;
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
    if(before.x===after.x && before.y===after.y) {chooseFacing(false);refresh();}
  }
  function turn(dx,dy) {
    if(blocked() || dialog.open || (facing[0]===dx && facing[1]===dy)) return;
    facing=[dx,dy];
    chooseFacing(false);
    refresh();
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
    if(directions[key]) {
      if(key.startsWith("Arrow"))walk(...directions[key]);
      else turn(...directions[key]);
    } else if(confirm)open();else if(key==="c")check();
  },true);
  dialog.addEventListener("cancel",event=>{event.preventDefault();back();});
  dialog.addEventListener("click",event=>{
    if(event.target!==dialog)return;
    const box=dialog.getBoundingClientRect();
    if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom)back();
  });
  $("field-menu-back").onclick=back;
  $("field-menu-button").onclick=()=>open();$("field-back-button").onclick=back;$("field-check-button").onclick=check;
  for(const [name,offset] of Object.entries({up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}))
    document.querySelector(`[data-control="${name}"]`).addEventListener("click",()=>walk(...offset));
  canvas.addEventListener("click",event=>{if(blocked()||dialog.open)return;const hit=ui.tileAtPoint?.(event.clientX,event.clientY);if(hit){adventure.inspect(`${hit.x},${hit.y}`,{highlight:true});if(nearby()){ui.hideIdentification();open();}else ui.identifyAt(event.clientX,event.clientY);}});
  ui.onCancel(()=>{if(resume){const previous=resume;resume=null;open(previous);}});
  document.addEventListener("click",event=>{if(["game-message-confirm","plant-modal-buttons"].includes(event.target.id)||event.target.closest?.("#plant-modal-buttons"))resume=null;},true);
  chooseFacing(false);update();
  return {get facing(){return names[facing.join(",")];},isOpen:()=>dialog.open,update,record(command){if(command.type==="move"){facing=[command.dx,command.dy];chooseFacing(false);}},reset(){close();cursors.clear();menuTarget=null;facing=[0,1];chooseFacing(false);update();}};
}
