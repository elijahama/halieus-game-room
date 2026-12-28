// This preference belongs to the browser. It never changes a player's account or the Test Lab.
export type OptionType = "signature" | "balanced";
const storageKey = "hgr-option-type";
const eventName = "hgr-option-type-changed";
export function readOptionType(): OptionType {
  try { return localStorage.getItem(storageKey) === "balanced" ? "balanced" : "signature"; }
  catch { return "signature"; }
}
export function applyOptionType(value: OptionType) {
  document.documentElement.dataset.optionType = value;
}
export function saveOptionType(value: OptionType) {
  applyOptionType(value);
  try { localStorage.setItem(storageKey, value); } catch { /* Keep the in-session selection. */ }
  window.dispatchEvent(new Event(eventName));
}
export function currentOptionType(): OptionType {
  return document.documentElement.dataset.optionType === "balanced" ? "balanced" : "signature";
}
export function watchOptionType(refresh: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key !== storageKey && event.key !== null) return;
    applyOptionType(readOptionType());
    refresh();
  };
  window.addEventListener(eventName, refresh);
  window.addEventListener("storage", sync);
  return () => {
    window.removeEventListener(eventName, refresh);
    window.removeEventListener("storage", sync);
  };
}
