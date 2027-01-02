"use strict";
// Helpers, storage, notes, and export and import. Loaded first.
const $ = id => document.getElementById(id);
function el(tag, props, ...kids){ const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; }
const btn = (label, onclick, className = "") => el("button", {type:"button", textContent:label, onclick, className});

// Everything is kept in this browser only
const DAY = 864e5, PREFIX = "mytube-";
const store = {
  frozen: false,
  get(k, fallback){ try { return JSON.parse(localStorage.getItem(PREFIX + k)) ?? fallback; } catch { return fallback; } },
  set(k, v){
    if (this.frozen) return false;
    const put = () => localStorage.setItem(PREFIX + k, JSON.stringify(v));
    try { put(); return true; } catch {}
    // When storage is full, give up the copies that can be loaded again
    try { for (const c of ["ytfeed", "ytmeta"]) if (c !== k) localStorage.removeItem(PREFIX + c); put(); return true; } catch { return false; }
  }
};

const progress = store.get("progress", {});
function savePos(key, t, duration){
  if (!key || !t) return;
  progress[key] = duration && t > duration - 20 ? {t:0, done:true, at:Date.now()} : {t:Math.floor(t), at:Date.now()};
  store.set("progress", progress);
}
function length(sec){ const m = Math.round(sec / 60); return !m ? "" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + m % 60 + " min"; }
function clock(sec){ const s = Math.floor(sec), h = Math.floor(s / 3600), p = n => String(n).padStart(2, "0"); return (h ? h + ":" + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ":" + p(s % 60); }
// "1:02:03", "12:30" or "45" to seconds; null when it is not a time
function seconds(text){ return /^\d{1,5}(:[0-5]?\d){0,2}$/.test(text) ? text.split(":").reduce((a, n) => a * 60 + Number(n), 0) : null; }
function day(at){ const d = new Date(at); return !at || isNaN(d) ? "" : d.toLocaleDateString("en-GB", {day:"numeric", month:"short", year:"numeric"}); }
function status(key){ const p = progress[key]; return !p ? "" : p.done ? "Played" : p.t ? "Continue at " + clock(p.t) : ""; }
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

// Notes: {key: {item, list: [{id, t, text, at}]}}. Always read fresh, so that two open tabs do not overwrite each other.
// For YouTube the item holds only the key. Titles are loaded again, because YouTube data may be kept for 30 days only.
const notes = {
  all: () => store.get("notes", {}),
  of: key => (notes.all()[key]?.list || []).sort((a, b) => (a.t ?? -1) - (b.t ?? -1) || a.at - b.at),
  change(item, edit){
    const all = notes.all(), entry = all[item.key] || {item:noteRef(item), list:[]};
    entry.list = edit(entry.list);
    if (entry.list.length) all[item.key] = entry; else delete all[item.key];
    return store.set("notes", all);
  }
};
function noteRef(i){ return i.kind === "yt" ? {kind:"yt", key:i.key, id:i.id} : Object.fromEntries(ITEM_FIELDS.filter(f => i[f] != null).map(f => [f, i[f]])); }
const ITEM_FIELDS = ["kind", "key", "id", "h", "title", "by", "sec", "at", "img", "src", "feed", "user", "course", "name"];

// Export and import. The API key, quota count and cached YouTube data are never exported.
const https = u => typeof u === "string" && /^https:\/\/[^\s"<>]+$/.test(u);
const str = (v, max = 300) => typeof v === "string" ? v.slice(0, max) : undefined;
const CHANNEL_ID = /^UC[\w-]{22}$/, VIDEO_ID = /^[\w-]{11}$/;
const list = v => Array.isArray(v) ? v : [];
function cleanItem(i, key){
  if (!i || typeof i !== "object" || i.key !== key) return null;
  if (i.kind === "yt") return VIDEO_ID.test(i.id) && key === "yt/" + i.id ? {kind:"yt", key, id:i.id} : null;
  const out = {kind:i.kind, key, title:str(i.title) || "Untitled", by:str(i.by), sec:Number(i.sec) || 0, at:str(i.at, 40), img:https(i.img) ? i.img : undefined};
  if (i.kind === "vimeo") return Number(i.id) > 0 ? {...out, id:Number(i.id), h:/^[0-9a-f]+$/.test(i.h) ? i.h : undefined, user:/^[\w-]+$/.test(i.user) ? i.user : undefined} : null;
  if (i.kind === "pod") return https(i.src) && https(i.feed) ? {...out, src:i.src, feed:i.feed} : null;
  if (i.kind === "course") return /^[\w.-]+$/.test(i.course) && str(i.name) ? {...out, course:i.course, name:str(i.name)} : null;
  return null;
}
// Each part checks what it reads, since a file could be damaged or edited
const PARTS = {
  shows: v => list(v).filter(s => https(s?.url) && str(s.name)).map(s => ({name:str(s.name), url:s.url})),
  vimeo: v => list(v).filter(x => Number(x?.id) > 0).map(x => ({id:Number(x.id), h:/^[0-9a-f]+$/.test(x.h) ? x.h : undefined, title:str(x.title) || "Vimeo video", author:str(x.author), sec:Number(x.sec) || 0})),
  channels: v => list(v).filter(c => /^[\w-]+$/.test(c?.user) && str(c.name)).map(c => { let skip = str(c.skip, 200); try { new RegExp(skip); } catch { skip = undefined; } return {name:str(c.name), user:c.user, min:Number(c.min) || undefined, skip}; }),
  subs: v => list(v).filter(s => CHANNEL_ID.test(s?.id)).map(s => ({id:s.id, name:str(s.name)})),
  progress: v => Object.fromEntries(Object.entries(v || {}).filter(([, p]) => p && p.t >= 0).map(([k, p]) => [k, {t:Number(p.t), ...(p.done === true && {done:true}), ...(p.at > 0 && {at:Number(p.at)})}])),
  notes: v => Object.fromEntries(Object.entries(v || {}).map(([k, n]) => [k, {item:cleanItem(n?.item, k), list:list(n?.list).filter(x => x && str(x.text)).map(x => ({id:str(x.id, 60) || crypto.randomUUID(), t:x.t >= 0 && typeof x.t === "number" ? x.t : null, text:str(x.text, 20000), at:Number(x.at) || 0}))}]).filter(([, n]) => n.item && n.list.length)),
  speed: v => [1, 1.25, 1.5, 1.75, 2].includes(v) ? v : 1
};
const IDS = {shows:"url", vimeo:"id", channels:"user", subs:"id"};
function exportData(){
  const data = {shows, channels, vimeo:vimeos};
  for (const k of Object.keys(PARTS)) { const v = store.get(k); if (v !== undefined) data[k] = v; }
  return {app:"My Tube", version:1, exported:new Date().toISOString(), data};
}
function readBackup(text){
  let f; try { f = JSON.parse(text); } catch { throw new Error("This file is not a My Tube export."); }
  if (f?.app !== "My Tube" || !f.data || typeof f.data !== "object") throw new Error("This file is not a My Tube export.");
  if (f.version !== 1) throw new Error("This file comes from a newer version of My Tube.");
  const data = {};
  for (const [k, clean] of Object.entries(PARTS)) if (f.data[k] != null) data[k] = clean(f.data[k]);
  return {exported:f.exported, data};
}
// current: what this browser shows now, including the starting shows that were never saved
function mergeBackup(data, current){
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (IDS[k]) { const have = new Set(current[k].map(x => x[IDS[k]])); out[k] = [...current[k], ...v.filter(x => !have.has(x[IDS[k]]))]; }
    else if (k === "progress") { out[k] = {...progress}; for (const [key, p] of Object.entries(v)) if (!out[k][key] || (p.at || 0) > (out[k][key].at || 0)) out[k][key] = p; }
    else if (k === "notes") {
      out[k] = notes.all();
      for (const [key, n] of Object.entries(v)) {
        const mine = new Map((out[k][key]?.list || []).map(x => [x.id, x]));
        for (const x of n.list) if (!mine.has(x.id) || x.at > mine.get(x.id).at) mine.set(x.id, x);
        out[k][key] = {item:n.item, list:[...mine.values()]};
      }
    }
  }
  return out;
}
// Writes everything or nothing, then reloads so that every part of the page sees the new data
function applyBackup(data, replace){
  const before = Object.keys(PARTS).map(k => [PREFIX + k, localStorage.getItem(PREFIX + k)]);
  const ok = Object.entries(data).every(([k, v]) => store.set(k, v));
  if (!ok) { for (const [k] of before) localStorage.removeItem(k); for (const [k, v] of before) if (v !== null) localStorage.setItem(k, v); return false; }
  if (replace) for (const k of Object.keys(PARTS)) if (!(k in data)) localStorage.removeItem(PREFIX + k);
  store.frozen = true; location.reload(); return true;
}
function deleteEverything(){
  store.frozen = true;
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  location.reload();
}
