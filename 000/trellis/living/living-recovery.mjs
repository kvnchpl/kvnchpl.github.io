import { readLivingGardenFile, MAX_GARDEN_FILE_BYTES, MAX_NOTE_LENGTH } from "./living-handoff.mjs";
export const RECOVERY_KEY = "trellisLivingRecoveryV1";
export function readRecovery(raw, rules) {
  if (typeof raw !== "string" || raw.length > MAX_GARDEN_FILE_BYTES || new TextEncoder().encode(raw).length > MAX_GARDEN_FILE_BYTES) throw Error("Recovery is too large");
  const record = JSON.parse(raw);
  if (!record || Object.keys(record).sort().join(",") !== "draft,garden,incoming,version" || record.version !== 1) throw Error("Unknown recovery format");
  const note = text => typeof text === "string" && text.length <= MAX_NOTE_LENGTH && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text);
  if (!note(record.draft) || (record.incoming !== null && (!record.incoming || Object.keys(record.incoming).sort().join(",") !== "text,week" || !note(record.incoming.text) || !Number.isSafeInteger(record.incoming.week) || record.incoming.week < 0 || record.incoming.week > 52))) throw Error("Invalid recovery note");
  const opened = readLivingGardenFile(JSON.stringify(record.garden), rules);
  return { garden: opened.garden, incoming: record.incoming, draft: record.draft };
}
// One dedicated slot; compare before writes so another tab's copy is preserved.
export function createRecoverySlot(storage) {
  let expected;
  return {
    read() { expected = storage().getItem(RECOVERY_KEY); return expected; },
    unchanged() { return storage().getItem(RECOVERY_KEY) === expected; },
    write(raw) {
      if (storage().getItem(RECOVERY_KEY) !== expected) throw Error("Recovery changed in another tab. Restore that copy or reload before saving here.");
      if (raw === expected) return;
      storage().setItem(RECOVERY_KEY, raw);
      expected = raw;
    },
    forget() {
      if (storage().getItem(RECOVERY_KEY) !== expected) throw Error("Recovery changed in another tab. Reload before removing it.");
      storage().removeItem(RECOVERY_KEY); expected = null;
    },
  };
}
