// Optional personal text accompanies an unchanged living-garden checkpoint.
import { createLivingGarden } from "./living-garden.mjs";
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
  if (data?.kind === HANDOFF_KIND) {
    check(
      exact(data, ["kind", "version", "garden", "note"]) &&
        data.version === HANDOFF_VERSION,
      "This garden handoff uses an unsupported format.",
    );
    validateNote(data.note);
    const garden = createLivingGarden(rules, {
      saved: JSON.stringify(data.garden),
    });
    return {
      garden,
      handoff: true,
      note: { text: data.note, week: garden.week },
    };
  }
  return {
    garden: createLivingGarden(rules, { saved: raw }),
    handoff: false,
    note: null,
  };
}
export function serializeLivingHandoff(snapshot, note, rules) {
  validateNote(note);
  const garden = createLivingGarden(rules, {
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
