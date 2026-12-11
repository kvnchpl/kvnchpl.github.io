// Optional personal text accompanies an unchanged living-garden checkpoint.
import { createPlayableGarden, GAME_TYPES } from "./living-game-types.mjs";
export const PLAYABLE_KIND="trellis-playable-garden", MODE_TRANSFER_KEY="trellisModeTransferV1";
export const HANDOFF_KIND = "trellis-living-handoff",
  HANDOFF_VERSION = 1,
  MAX_NOTE_LENGTH = 1000,
  MAX_GARDEN_FILE_BYTES = 8 * 1024 * 1024;
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const exact = (o, keys) =>
  o &&
  typeof o === "object" &&
  !Array.isArray(o) &&
  Object.keys(o).sort().join(",") === [...keys].sort().join(",");
function validateNote(note) {
  check(
    typeof note === "string" &&
      note.length <= MAX_NOTE_LENGTH &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note),
    "Write a note of up to 1,000 characters using ordinary text.",
  );
}
function validateSize(raw) {
  check(
    typeof raw === "string" &&
      raw.length <= MAX_GARDEN_FILE_BYTES &&
      new TextEncoder().encode(raw).length <= MAX_GARDEN_FILE_BYTES,
    "Choose a garden file of at most 8 MiB.",
  );
}
export function readLivingGardenFile(raw, rules) {
  validateSize(raw);
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error("This file could not be read as a saved garden.");
  }
  if (data?.kind === PLAYABLE_KIND) {
    check(exact(data,["kind","version","gameType","garden","note"]) && data.version===1 && Object.hasOwn(GAME_TYPES,data.gameType),"Unsupported garden game type or format.");
    if(data.note!==null)validateNote(data.note);
    const garden=createPlayableGarden(rules,{gameType:data.gameType,saved:JSON.stringify(data.garden)});
    return {garden,gameType:data.gameType,handoff:data.note!==null,note:data.note===null?null:{text:data.note,week:garden.week}};
  }
  if (data?.kind === HANDOFF_KIND) {
    check(
      exact(data, ["kind", "version", "garden", "note"]) &&
        data.version === HANDOFF_VERSION,
      "This garden handoff uses an unsupported format.",
    );
    validateNote(data.note);
    const garden = createPlayableGarden(rules, {
      saved: JSON.stringify(data.garden),
    });
    return {
      garden,
      handoff: true,
      note: { text: data.note, week: garden.week },
    };
  }
  return {
    garden: createPlayableGarden(rules, { saved: raw }),
    handoff: false,
    note: null,
  };
}
export function serializeLivingHandoff(snapshot, note, rules, gameType="tending") {
  if(gameType!=="tending")return serializePlayableGarden(snapshot,gameType,rules,note);
  validateNote(note);
  const garden = createPlayableGarden(rules, {
    saved: JSON.stringify(snapshot),
  }).snapshot();
  const raw = JSON.stringify({
    kind: HANDOFF_KIND,
    version: HANDOFF_VERSION,
    garden,
    note,
  });
  validateSize(raw);
  return raw;
}

export function serializePlayableGarden(snapshot,gameType,rules,note=null) {
  check(Object.hasOwn(GAME_TYPES,gameType),"Unknown garden game type.");
  if(note!==null)validateNote(note);
  const garden=createPlayableGarden(rules,{gameType,saved:JSON.stringify(snapshot)}).snapshot();
  const raw=JSON.stringify(gameType==="tending"&&note===null?garden:{kind:PLAYABLE_KIND,version:1,gameType,garden,note});
  validateSize(raw);return raw;
}
export function stageModeTransfer(storage,raw,destination) {
  validateSize(raw);check(["play","editor"].includes(destination),"Unknown garden destination.");
  const data=JSON.stringify({kind:"trellis-mode-transfer",version:1,destination,raw});validateSize(data);storage.setItem(MODE_TRANSFER_KEY,data);
  check(storage.getItem(MODE_TRANSFER_KEY)===data,"Your browser could not keep the garden for this move. Download it instead.");
}
export function readModeTransfer(storage,destination,rules) {
  const raw=storage.getItem(MODE_TRANSFER_KEY);check(raw!==null,"No garden is waiting to open. Return to the editor or open a downloaded garden.");validateSize(raw);
  const data=JSON.parse(raw);check(exact(data,["kind","version","destination","raw"])&&data.kind==="trellis-mode-transfer"&&data.version===1&&data.destination===destination,"This garden was prepared for a different mode.");
  const opened=readLivingGardenFile(data.raw,rules);
  return {...opened,consume(){if(storage.getItem(MODE_TRANSFER_KEY)===raw)storage.removeItem(MODE_TRANSFER_KEY);}};
}
