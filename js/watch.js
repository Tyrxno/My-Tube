"use strict";
// The player, and the watch page with description, notes and more from the same channel.

// now: {item, time(), seek(seconds), pause(), blocked}. Only one thing plays at a time.
let now = null, lastSave = 0;
const audio = $("audio"), VIMEO = "https://player.vimeo.com", YOUTUBE = "https://www.youtube.com";
const COMPANY = "It may be blocked on this computer.";
function tick(item, t, duration, force){ if (force || Date.now() - lastSave > 5000) { lastSave = Date.now(); savePos(item.key, t, duration); } }
function closePlayer(){
  const old = now; now = null;
  if (old?.item.kind === "pod") { savePos(old.item.key, audio.currentTime, audio.duration); audio.pause(); }
  else if (old) old.save?.();
  $("player-box").replaceChildren(); $("player").hidden = true; $("bar").hidden = true;
}
function playItem(item, t){
  if (now?.item.key === item.key) { if (t != null) now.seek(t); return; }
  closePlayer();
  const start = t ?? progress[item.key]?.t ?? 0;
  if (item.kind === "pod") { playPodcast(item, start); return; }
  $("player").hidden = false; $("player-title").textContent = item.title;
  ({vimeo:playVimeo, course:playFile, yt:playYouTube})[item.kind](item, start);
}
const playerNote = text => $("player-box").append(el("p", {className:"err", textContent:text, style:"margin:8px 0 0"}));

function playPodcast(item, start){
  audio.src = item.src;
  now = {item, time:() => audio.currentTime, seek:t => { audio.currentTime = t; audio.play().catch(() => {}); }};
  $("now").textContent = item.title; $("now-show").textContent = item.by || ""; $("bar").hidden = false;
  audio.currentTime = start;
  audio.playbackRate = audio.defaultPlaybackRate = store.get("speed", 1);
  audio.play().catch(() => {});
}
const podcast = () => now?.item.kind === "pod" ? now.item : null;
audio.addEventListener("timeupdate", () => { if (podcast()) tick(podcast(), audio.currentTime, audio.duration); });
for (const ev of ["pause", "ended"]) audio.addEventListener(ev, () => { if (podcast()) tick(podcast(), audio.currentTime, audio.duration, true); });
audio.addEventListener("error", () => { if (podcast()) $("now-show").textContent = "The sound could not be loaded. Its server may be blocked."; });
const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
$("speed").textContent = store.get("speed", 1) + "x";
$("speed").onclick = () => {
  const n = SPEEDS[(SPEEDS.indexOf(store.get("speed", 1)) + 1) % SPEEDS.length];
  store.set("speed", n); $("speed").textContent = n + "x"; audio.playbackRate = audio.defaultPlaybackRate = n;
};

function playFile(item, start){
  const v = el("video", {controls:true, muted:true, src:"https://archive.org/download/" + item.course + "/" + encodeURIComponent(item.name)});
  now = {item, time:() => v.currentTime, seek:t => { v.currentTime = t; v.play().catch(() => {}); }, save:() => savePos(item.key, v.currentTime, v.duration)};
  v.addEventListener("timeupdate", () => tick(item, v.currentTime, v.duration));
  v.addEventListener("pause", () => tick(item, v.currentTime, v.duration, true));
  v.addEventListener("error", () => { if (v.isConnected) playerNote("The video could not be loaded. " + COMPANY); });
  $("player-box").append(v); v.currentTime = start; v.play().catch(() => {});
}

const frame = (item, src) => el("iframe", {title:item.title, allow:"autoplay; fullscreen; encrypted-media; picture-in-picture", referrerPolicy:"strict-origin-when-cross-origin", src});
// Vimeo's and YouTube's players report their position through messages. That gives "Continue at" and note times.
function playVimeo(item, start){
  const f = frame(item, VIMEO + "/video/" + item.id + "?muted=1&dnt=1&autoplay=1" + (item.h ? "&h=" + item.h : "") + (start ? "#t=" + start + "s" : ""));
  const say = (method, value) => f.contentWindow?.postMessage(JSON.stringify({method, value}), VIMEO);
  const me = now = {item, t:start, frame:f, origin:VIMEO, time:() => me.t, seek:t => { me.t = t; say("setCurrentTime", t); say("play"); }, save:() => savePos(item.key, me.t, me.dur)};
  me.onMessage = m => {
    if (m.event === "ready") { me.alive = true; for (const e of ["timeupdate", "pause"]) say("addEventListener", e); }
    else if (m.event === "timeupdate" && m.data) { me.t = m.data.seconds; me.dur = m.data.duration; tick(item, me.t, me.dur); }
    else if (m.event === "pause") tick(item, me.t, me.dur, true);
  };
  setTimeout(() => { if (now === me && !me.alive) playerNote("Vimeo's player has not answered. " + COMPANY); }, 12000);
  $("player-box").append(f);
}

// YouTube's own embedded player, without its extra script. ytplays remembers for this computer whether it loads.
function playYouTube(item, start, force){
  if (!force && store.get("ytplays") === "no") return youTubeWindow(item, "YouTube's player does not load on this computer.", true);
  if (item.flags.includes("n")) return youTubeWindow(item, "The owner of this video allows it only on YouTube itself.");
  const src = t => YOUTUBE + "/embed/" + item.id + "?" + new URLSearchParams({enablejsapi:1, autoplay:1, mute:1, playsinline:1, rel:0, start:Math.floor(t), origin:location.origin});
  const f = frame(item, src(start)), say = m => f.contentWindow?.postMessage(JSON.stringify({id:1, channel:"widget", ...m}), YOUTUBE);
  const command = (func, ...args) => say({event:"command", func, args});
  const me = now = {item, t:start, frame:f, origin:YOUTUBE, time:() => me.t, save:() => { clearInterval(me.hello); clearTimeout(me.limit); if (!me.live) savePos(item.key, me.t, me.dur); },
    seek:t => { me.t = t; if (me.alive) { command("seekTo", t, true); command("playVideo"); } else f.src = src(t); }};
  me.live = item.flags.includes("l");
  me.onMessage = m => {
    if (!me.alive) { me.alive = true; clearInterval(me.hello); clearTimeout(me.limit); store.set("ytplays", "yes"); command("addEventListener", "onError"); }
    if (m.event === "onError" || m.info?.videoData?.errorCode) {
      const code = Number(m.event === "onError" ? m.info : m.info.videoData.errorCode);
      if ([101, 150].includes(code)) { closePlayer(); $("player").hidden = false; youTubeWindow(item, "The owner of this video allows it only on YouTube itself."); }
      return;
    }
    if (!m.info || typeof m.info !== "object") return;
    if (m.info.duration > 0) me.dur = m.info.duration;
    if (m.info.videoData?.isLive) me.live = true;
    if (m.info.currentTime > 0) me.t = m.info.currentTime;
    if (!me.live && me.t) tick(item, me.t, me.dur, m.info.playerState === 2 || m.info.playerState === 0);
  };
  me.hello = setInterval(() => say({event:"listening"}), 600);
  me.limit = setTimeout(() => { clearInterval(me.hello); if (now !== me) return; store.set("ytplays", "no"); $("player-box").replaceChildren(); youTubeWindow(item, "YouTube's player did not load within 10 seconds, so it may be blocked on this computer.", true); }, 10000);
  $("player-box").append(f);
}
function youTubeWindow(item, reason, retry){
  const link = t => "https://www.youtube.com/watch?v=" + item.id + (t ? "&t=" + Math.floor(t) + "s" : "");
  const go = t => { if (!open(link(t), "mytube-youtube", "popup,width=760,height=520")) $("player-box").querySelector("[role=status]").textContent = "The browser did not open the window. Use the link instead."; };
  now = {item, blocked:true, time:() => null, seek:go};
  $("player-box").replaceChildren(el("div", {className:"panel", style:"margin:0"}, el("h2", {textContent:"Not playable inside My Tube here"}),
    el("p", {textContent:reason + " You can open it in a small YouTube window beside this page. Your notes, the description and its time links work as usual."}),
    el("div", {className:"tools", style:"margin:0"}, btn("Open small YouTube window", () => go(0), "main"), retry && btn("Try the player here", () => { closePlayer(); $("player").hidden = false; playYouTube(item, progress[item.key]?.t || 0, true); }),
      el("a", {href:link(0), target:"_blank", rel:"noopener", textContent:"Open in YouTube"})), el("p", {className:"d", role:"status", style:"margin:8px 0 0"})));
}
addEventListener("message", e => {
  if (!now?.frame || e.origin !== now.origin || e.source !== now.frame.contentWindow) return;
  let m = e.data; if (typeof m === "string") { try { m = JSON.parse(m); } catch { return; } }
  if (m && typeof m === "object") now.onMessage(m);
});
$("player-close").onclick = closePlayer;
$("player-title").onclick = () => { if (now) location.hash = watchHash(now.item.key); };
$("now-notes").onclick = () => { if (now) location.hash = watchHash(now.item.key); };
addEventListener("pagehide", () => { if (now?.item.kind === "pod") savePos(now.item.key, audio.currentTime, audio.duration); else now?.save?.(); });

// Watch page
const watchHash = key => "#watch/" + encodeURIComponent(key);
function openItem(item, t){
  if (item.kind !== "yt") {
    // Kept so that a reload or the back button finds the item again
    const seen = Object.entries({...store.get("seen", {}), [item.key]:{item:noteRef(item), on:Date.now()}}).sort((a, b) => b[1].on - a[1].on).slice(0, 100);
    store.set("seen", Object.fromEntries(seen));
  }
  const h = watchHash(item.key);
  if (location.hash === h) { playItem(item, t); return; }
  wanted = {key:item.key, item, t}; location.hash = h;
}
let wanted = null;
function itemFor(key){
  if (wanted?.key === key) return wanted.item;
  if (key.startsWith("yt/")) return VIDEO_ID.test(key.slice(3)) ? knownVideo(key.slice(3)) : null;
  return cleanItem(store.get("seen", {})[key]?.item, key) || notes.all()[key]?.item || null;
}
const SOURCE = {yt:"YouTube", vimeo:"Vimeo", pod:"Podcast", course:"Lecture"};
function ownLink(i){ return {yt:["https://www.youtube.com/watch?v=" + i.id, "Open in YouTube"], vimeo:["https://vimeo.com/" + i.id + (i.h ? "/" + i.h : ""), "Open on Vimeo"], course:["https://archive.org/details/" + i.course, "Course on archive.org"]}[i.kind]; }

// Description as text, with links and times that can be clicked
function richText(text, item){
  const out = []; let from = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]]|(?<![\d:.])(?:\d{1,2}:)?\d{1,2}:\d{2}(?![\d:])/g)) {
    let node;
    if (m[0].startsWith("http")) node = el("a", {href:m[0], target:"_blank", rel:"noopener noreferrer", textContent:m[0]});
    else { const t = seconds(m[0]); if (t == null || (item.sec && t > item.sec)) continue; node = btn(m[0], () => jump(item, t), "link"); }
    out.push(text.slice(from, m.index), node); from = m.index + m[0].length;
  }
  return [...out, text.slice(from)];
}
function jump(item, t){ playItem(item, t); if (now && !now.blocked && item.kind !== "pod") $("player").scrollIntoView({block:"nearest"}); }

// What the same show, channel or course has published
async function siblings(item){
  if (item.kind === "pod") return (await readFeed(item.feed)).items;
  if (item.kind === "course") return readCourse(COURSES.find(c => c.id === item.course) || {id:item.course, name:item.by});
  if (item.kind === "vimeo") return item.user ? readChannel(channels.find(c => c.user === item.user) || {user:item.user, name:item.by}, 1) : [];
  return item.channelId ? uploadsOf(item.channelId, item.by) : [];
}
const drafts = {};
let watching = null;
async function drawWatch(key){
  const item = itemFor(key), t = wanted?.key === key ? wanted.t : undefined; wanted = null;
  const box = $("watch"); watching = key;
  if (!item) { if (!podcast()) closePlayer(); box.replaceChildren(el("h1", {textContent:"Not found"}), el("p", {className:"mute", textContent:"My Tube no longer remembers this one. Please open it from the feed."})); return; }
  playItem(item, t);
  const head = el("div", {}), about = el("div", {className:"panel"}), more = el("div", {}), stale = () => watching !== key || !head.isConnected;
  const drawHead = i => {
    $("player-title").textContent = now?.item.key === key ? i.title : $("player-title").textContent;
    const own = ownLink(i);
    head.replaceChildren(el("h1", {textContent:i.title, style:"font-size:22px"}), el("p", {className:"mute"}, el("span", {className:"src", textContent:SOURCE[i.kind]}), " " + [i.by, day(i.at), length(i.sec)].filter(Boolean).join(" · ")),
      el("div", {className:"tools", style:"margin:0 0 20px"}, i.channelId && followButton(i), own && el("a", {href:own[0], target:"_blank", rel:"noopener", textContent:own[1]})));
  };
  const drawAbout = text => about.replaceChildren(el("h2", {textContent:"Description"}), text ? el("div", {className:"text"}, ...richText(text, item)) : el("p", {className:"mute", textContent:"No description."}));
  drawHead(item);
  about.replaceChildren(el("h2", {textContent:"Description"}), el("p", {className:"mute", textContent:"Loading."}));
  box.replaceChildren(head, el("div", {className:"two"}, notesPanel(item), about), more);
  let full = item;
  if (item.kind === "yt") {
    try { full = await readVideo(item.id); if (stale()) return; drawHead(full); drawAbout(full.text); }
    catch (e) { if (stale()) return; about.replaceChildren(el("h2", {textContent:"Description"}), el("p", {className:"err", textContent:e.message})); if (!full.channelId) return; }
  }
  let list = [], failed = false;
  try { list = await siblings(full); } catch { failed = true; }
  if (stale()) return;
  if (item.kind !== "yt") drawAbout(plain(list.find(x => x.key === key)?.text || item.text));
  const others = list.filter(x => x.key !== key).slice(0, 12);
  if (others.length || failed) more.replaceChildren(el("h2", {textContent:"More from " + (full.by || "this channel"), style:"margin-top:32px"}), failed ? el("p", {className:"err", textContent:"This list could not be loaded."}) : el("div", {className:"grid"}, ...others.map(x => card(x))));
}
function followButton(i){
  const has = subs.all().some(s => s.id === i.channelId);
  return btn(has ? "Unfollow channel" : "Follow channel", ev => { const a = subs.all().filter(s => s.id !== i.channelId); subs.set(has ? a : [...a, {id:i.channelId}]); ev.target.replaceWith(followButton(i)); }, "small");
}

function notesPanel(item){
  const ul = el("ul", {}), msg = el("p", {className:"d", role:"status", style:"margin:8px 0 0"});
  const time = el("input", {id:"note-time", autocomplete:"off", placeholder:"12:30"}), text = el("textarea", {id:"note-text", placeholder:"Write a note", value:drafts[item.key] || ""});
  time.setAttribute("aria-label", "Time of the note, can be empty"); text.setAttribute("aria-label", "Note");
  const fill = () => { const t = now?.item.key === item.key ? now.time() : null; if (t != null) time.value = clock(t); return t != null; };
  text.addEventListener("focus", () => { if (!time.value && !text.value) fill(); });
  text.addEventListener("input", () => { drafts[item.key] = text.value; });
  const change = edit => { const ok = notes.change(item, edit); msg.className = ok ? "d" : "err"; msg.textContent = ok ? "" : "This could not be saved. The browser's storage is full or switched off."; if (ok) draw(); return ok; };
  const form = el("form", {onsubmit(ev){
    ev.preventDefault();
    const body = text.value.trim(), at = time.value.trim(), t = at ? seconds(at) : null;
    if (!body) { text.focus(); return; }
    if (at && t == null) { msg.className = "err"; msg.textContent = "Please write the time like 12:30 or 1:02:30, or leave it empty."; time.focus(); return; }
    if (change(l => [...l, {id:crypto.randomUUID(), t, text:body, at:Date.now()}])) { text.value = time.value = ""; delete drafts[item.key]; text.blur(); }
  }}, text, el("div", {className:"tools", style:"margin:10px 0 0"}, el("label", {htmlFor:"note-time", textContent:"At", style:"margin:0"}), time,
    btn("Use current time", () => { if (!fill()) { msg.className = "d"; msg.textContent = "The time cannot be read here. You can type it, for example 12:30."; } }, "small"), el("button", {className:"main", textContent:"Save note"})), msg);
  text.addEventListener("keydown", ev => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); form.requestSubmit(); } });
  const draw = () => ul.replaceChildren(...notes.of(item.key).map(n => noteRow(item, n, change)));
  draw();
  return el("div", {className:"panel"}, el("h2", {textContent:"My notes"}), form, el("p", {className:"d", style:"margin:8px 0", textContent:"Press N to write, Ctrl + Enter to save."}), ul);
}
function noteRow(item, n, change){
  const li = el("li", {className:"note"}), name = n.t == null ? "Note" : clock(n.t);
  li.append(n.t == null ? el("span", {className:"d link", textContent:"Note"}) : btn(name, () => now?.item.key === item.key || watching === item.key ? jump(item, n.t) : openItem(item, n.t), "link"), el("div", {}, el("p", {textContent:n.text})));
  if (change) li.append(el("span", {}, btn("Edit", () => {
    const area = el("textarea", {value:n.text}); area.setAttribute("aria-label", "Edit note at " + name);
    li.replaceChildren(el("div", {}, area, el("div", {className:"tools", style:"margin:8px 0 0"}, btn("Save", () => { const v = area.value.trim(); if (v) change(l => l.map(x => x.id === n.id ? {...x, text:v, at:Date.now()} : x)); }, "small main"), btn("Cancel", () => li.replaceWith(noteRow(item, n, change)), "small"))));
    area.focus();
  }, "small"), " ", btn("Delete", () => { if (confirm("Delete this note?")) change(l => l.filter(x => x.id !== n.id)); }, "small")));
  return li;
}
addEventListener("keydown", ev => {
  if (ev.key.toLowerCase() !== "n" || ev.ctrlKey || ev.metaKey || ev.altKey || $("watch").hidden || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
  const text = $("note-text"); if (text) { ev.preventDefault(); text.focus(); }
});
