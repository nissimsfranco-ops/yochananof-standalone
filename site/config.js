// Per-store settings. To clone this app for another store, change this file
// (and the icons + manifest), keep everything else.
self.STORE = {
  key: "yochananof",                 // localStorage namespace
  name: "Yochananof",
  nameHe: "יוחננוף",
  defaultList: "family",            // the shared list everyone on this site sees
  brand: "#173f8a",                 // header / accent
  brandDark: "#5b8cff",
  rlBranchName: "Rami Levy Mishor Adumim",   // v3.18: the Rami Levy branch compared (store id in _worker.js RL_BRANCH)
  cacheVersion: "yoch-free-v35"
};
// v3.9 (Oct 19, yoch-v13): simple list — lines stay as typed, grey dot -> pick product = saved nickname (auto-links next time), Details toggle
// v3.20 (Nov 10, yoch-v26): branch lists always shown + read from the server when opened, never auto-clear, "Move back to online"
// v3.19 (Nov 10, yoch-v25): Compare is either/or — A online + Yochananof branch vs B online + Rami Levy branch, winner marked
// v3.18 (Nov 10, yoch-v24): Rami Levy branch — 4th price in Compare, cheapest per item, a second branch list "Rami Levy branch"
// v3.17 (Nov 5, yoch-v23): Branch list — "Move to branch" on Compare, shared list with tick boxes, Undo, clears itself after pickup day
// v3.16 (Nov 5, yoch-v22): Compare page — Yochananof online vs. Mishor Adumim branch vs. Rami Levy online, branch recommendation
// v3.15 (Oct 30, yoch-v21): master list "Add again" keeps your scroll place
// v3.14 (Oct 29, yoch-v20): picker search keeps multi-word queries · price per unit/100 g/100 ml/roll · sort by unit price
// v3.13 (Oct 22, yoch-v19): Master list below Last order (every item ever ordered, once each, Add again) · the dot deletes a line · no Bought section
