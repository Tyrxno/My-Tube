"use strict";
// The pages: feed, podcasts, videos, notes, settings, and the navigation. Loaded last.
function card(i){
  const blank = () => el("span", {className:"blank"});
  const img = i.img ? el("img", {alt:"", loading:"lazy", src:i.img, className:i.kind === "pod" ? "sq" : "", onerror(){ this.replaceWith(blank()); }}) : blank();
  const flag = i.flags?.includes("l") ? "Live" : i.flags?.includes("u") ? "Upcoming" : length(i.sec);
  return el("button", {type:"button", className:"card", onclick:() => openItem(i)}, el("span", {className:"pic"}, img, flag && el("span", {className:"len", textContent:flag})),
    el("strong", {textContent:i.title}), el("span", {className:"d"}, el("span", {className:"src", textContent:SOURCE[i.kind]}), " " + [i.by, day(i.at), status(i.key)].filter(Boolean).join(" · ")));
}
function row(title, details, label, action, extra){
  const b = btn(label, action); b.setAttribute("aria-label", label + ": " + title);
  return el("li", {}, el("div", {}, el("strong", {textContent:title}), el("span", {className:"d", textContent:details.filter(Boolean).join(" · ")})), b, extra);
}
function tab(name, pressed, onclick){ const b = btn(name, onclick); b.setAttribute("aria-pressed", pressed); return b; }

// Feed: YouTube subscriptions, Vimeo channels and podcasts, newest first
const PAGE = 48, HOUR = 36e5;
let limit = PAGE, source = "all", feedError = "", feedFailed = [], loading = 0;
// Until the user decides, hide YouTube only where its player is known not to load
const onlyHere = () => store.get("onlyhere") ?? store.get("ytplays") === "no";
function feedItems(feed){
  const [kind, id] = [source.split(":")[0], source.slice(source.indexOf(":") + 1)], one = source.includes(":"), want = k => source === "all" || kind === k, out = [];
  if (want("yt")) for (const s of subs.all()) if (!one || s.id === id) out.push(...(feed[s.id]?.v || []).map(v => ytItem(v, channelName(s, feed), s.id)));
  // A few from each, so that one busy show does not fill the page
  if (want("vimeo")) for (const c of channels) if (!one || c.user === id) out.push(...(channelCache[c.user]?.items || []).slice(0, one ? 60 : 6));
  if (want("pod")) for (const s of shows) if (!one || s.url === id) out.push(...(feedCache[s.url]?.items || []).slice(0, one ? MAX : 5));
  return out;
}
function drawFeed(){
  if ($("subscriptions").hidden) return;
  const feed = ytFeed(), mine = subs.all(), here = onlyHere(), short = store.get("hideshort", true), byName = (a, b) => a.textContent.localeCompare(b.textContent);
  const group = (label, all, list) => el("optgroup", {label}, el("option", {value:all, textContent:"All " + label}), ...list.sort(byName));
  $("source").replaceChildren(el("option", {value:"all", textContent:"Everything"}),
    group("YouTube", "yt", mine.map(s => el("option", {value:"yt:" + s.id, textContent:channelName(s, feed)}))),
    group("Vimeo", "vimeo", channels.map(c => el("option", {value:"vimeo:" + c.user, textContent:c.name}))),
    group("Podcasts", "pod", shows.map(s => el("option", {value:"pod:" + s.url, textContent:s.name}))));
  $("source").value = source; if ($("source").selectedIndex < 0) $("source").value = source = "all";
  $("here").checked = here; $("short").checked = short;
  let items = feedItems(feed); const all = items.length;
  if (here) items = items.filter(i => i.kind !== "yt"); const hiddenYt = all - items.length;
  if (short) items = items.filter(i => i.kind === "pod" || !i.sec || i.sec > 180);
  items.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  const times = mine.map(s => feed[s.id]?.at).filter(Boolean);
  $("feed-info").textContent = [loading ? "Loading." : "", mine.length && times.length ? "YouTube checked at " + new Date(Math.min(...times)).toLocaleTimeString("en-GB", {hour:"2-digit", minute:"2-digit"}) : "", "About " + quota() + " of " + UNITS.toLocaleString("en") + " free YouTube units used today"].filter(Boolean).join(" · ");
  const msgs = [];
  if (feedError) msgs.push(el("p", {className:"err", textContent:feedError}));
  if (feedFailed.length) msgs.push(el("p", {className:"err", textContent:"Could not be loaded: " + feedFailed.join(", ") + "."}));
  if (hiddenYt) msgs.push(el("p", {className:"mute"}, plural(hiddenYt, "YouTube video") + " hidden, because you chose only what plays here. ", btn("Show them", () => { store.set("onlyhere", false); drawFeed(); refreshFeed(); }, "link")));
  $("feed-msgs").replaceChildren(...msgs);
  $("feed").replaceChildren(...items.slice(0, limit).map(card));
  if (!items.length && !loading) $("feed").replaceChildren(el("p", {className:"mute", textContent:"Nothing to show with these filters."}));
  $("feed-more").hidden = items.length <= limit;
  $("subs-title").textContent = "Your YouTube channels (" + mine.length + ")";
  if ($("subs-box").open) drawSubs();
}
function drawSubs(){
  const feed = ytFeed(), q = $("subs-find").value.trim().toLowerCase();
  const list = subs.all().map(s => ({s, name:channelName(s, feed), gone:feed[s.id]?.gone})).filter(x => x.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  $("subs-list").replaceChildren(...list.map(x => row(x.name, [x.gone && "No longer on YouTube"], "Unfollow", () => { subs.set(subs.all().filter(s => s.id !== x.s.id)); drawFeed(); })));
}
$("subs-box").addEventListener("toggle", () => { if ($("subs-box").open) drawSubs(); });
$("subs-find").addEventListener("input", drawSubs);
async function refreshFeed(force){
  if (loading) return;
  if (force) for (const c of [feedCache, channelCache]) for (const v of Object.values(c)) v.at = 0;
  feedError = ""; feedFailed = [];
  const jobs = [...shows.map(s => [s.name, () => readFeed(s.url)]), ...channels.map(c => [c.name, () => readChannel(c, 1)])];
  const feed = ytFeed(), ids = subs.all().map(s => s.id), age = ids.length > 300 ? 3 * HOUR : HOUR;
  const due = onlyHere() ? [] : ids.filter(id => !feed[id] || force || feed[id].at < Date.now() - age || (!feed[id].uploads && !feed[id].gone));
  const ytJob = due.length && store.get("key") ? [["YouTube", () => loadUploads(due).catch(e => { feedError = e.message; })]] : [];
  if (due.length && !store.get("key")) feedError = "To load your YouTube channels, add your API key in Settings.";
  loading = 1; $("refresh").disabled = true; drawFeed();
  let timer = null; const soon = () => { timer ??= setTimeout(() => { timer = null; if (loading) drawFeed(); }, 400); };
  await Promise.all([...jobs, ...ytJob].map(async ([name, job]) => { try { await job(); } catch { feedFailed.push(name); } soon(); }));
  loading = 0; $("refresh").disabled = false; drawFeed();
}
$("source").onchange = () => { source = $("source").value; limit = PAGE; drawFeed(); };
$("here").onchange = () => { store.set("onlyhere", $("here").checked); drawFeed(); refreshFeed(); };
$("short").onchange = () => { store.set("hideshort", $("short").checked); drawFeed(); };
$("refresh").onclick = () => refreshFeed(true);
$("feed-more").onclick = () => { limit += PAGE; drawFeed(); };
async function follow(list, msg){
  const have = new Set(subs.all().map(s => s.id)), fresh = list.filter(s => !have.has(s.id));
  if (fresh.length && !subs.set([...subs.all(), ...fresh])) { msg.textContent = "The channels could not be saved. The browser's storage is full or switched off."; return; }
  msg.textContent = (fresh.length ? plural(fresh.length, "channel") + " added." : "You already follow " + (list.length === 1 ? "this channel." : "all of these channels.")) + (fresh.length && onlyHere() ? " YouTube videos are hidden at the moment because of the filter above." : "");
  if (!fresh.length) return;
  if (!store.get("key")) { feedError = "To load your YouTube channels, add your API key in Settings."; drawFeed(); return; }
  drawFeed(); $("feed-info").textContent = "Loading the newest videos of " + plural(fresh.length, "channel") + ".";
  try { await loadUploads(fresh.map(s => s.id)); feedError = ""; } catch (e) { feedError = e.message; }
  drawFeed();
}
$("add-sub").addEventListener("submit", async ev => {
  ev.preventDefault();
  const msg = $("sub-msg"), p = parseYouTube($("sub").value);
  if (!p) { msg.textContent = "Please paste a YouTube link or an @name."; return; }
  msg.textContent = "Checking.";
  try {
    const id = p.video ? (await readVideo(p.video)).channelId : await findChannel(p);
    $("sub").value = ""; await follow([{id}], msg);
  } catch (e) { msg.textContent = e.message; }
});
$("takeout").onchange = async () => {
  const file = $("takeout").files[0], msg = $("sub-msg"); if (!file) return;
  msg.textContent = "Reading the file.";
  try {
    const list = await readTakeout(file);
    if (list.length) await follow(list, msg); else msg.textContent = "No subscriptions were found in this file. Choose the Takeout .zip or the subscriptions .csv inside it.";
  } catch (e) { msg.textContent = e.message || "The file could not be read."; }
  $("takeout").value = "";
};

// Podcasts
let current = 0;
async function drawShows(){
  current = Math.max(0, Math.min(current, shows.length - 1));
  $("shows").replaceChildren(...shows.map((s, i) => tab(s.name, i === current, () => { current = i; drawShows(); })));
  const s = shows[current], box = $("episodes");
  if (!s) { box.replaceChildren("No shows yet. Add one below."); return; }
  if (!feedCache[s.url]) box.replaceChildren("Loading episodes.");
  let feed, error;
  try { feed = await readFeed(s.url); } catch (e) { error = e; }
  if (shows[current] !== s) return;
  const remove = btn("Remove show", () => { shows = shows.filter(x => x !== s); store.set("shows", shows); drawShows(); });
  if (error) { box.replaceChildren(el("p", {className:"err", textContent:"This show could not be loaded. " + new URL(s.url).host + " may be blocked or not allow websites to read it."}), remove); return; }
  const head = el("div", {className:"show"}, el("div", {}, el("h2", {textContent:feed.title}), el("span", {className:"d", textContent:"Newest " + feed.items.length + " episodes"})), remove);
  if (https(feed.image)) head.prepend(el("img", {alt:"", src:feed.image, onerror(){ this.remove(); }}));
  box.replaceChildren(head, el("ul", {}, ...feed.items.map(e => { const b = btn("Notes", () => openItem(e)); b.setAttribute("aria-label", "Play with notes: " + e.title); return row(e.title, [day(e.at), length(e.sec), status(e.key)], "Play", () => playItem(e), b); })));
}
function addShow(name, url){
  if (!shows.some(s => s.url === url)) { shows.push({name, url}); store.set("shows", shows); }
  current = shows.findIndex(s => s.url === url); $("found").replaceChildren(); $("q").value = ""; $("q-msg").textContent = "Added."; drawShows();
}
$("add-show").addEventListener("submit", async ev => {
  ev.preventDefault();
  const q = $("q").value.trim(), msg = $("q-msg"); if (!q) return;
  $("found").replaceChildren(); msg.textContent = "Searching.";
  if (/^https?:\/\//i.test(q)) {
    const url = q.replace(/^http:/i, "https:");
    try { addShow((await readFeed(url)).title, url); } catch { msg.textContent = "No podcast feed could be read at this address."; }
    return;
  }
  try {
    const res = await fetch("https://itunes.apple.com/search?media=podcast&limit=8&term=" + encodeURIComponent(q), {signal: AbortSignal.timeout(15000)});
    if (!res.ok) throw new Error();
    const list = (await res.json()).results.filter(r => /^https?:/.test(r.feedUrl || ""));
    msg.textContent = list.length ? "Results from Apple Podcasts" : "Nothing found.";
    $("found").replaceChildren(...list.map(r => row(r.collectionName, [r.artistName], "Add", () => addShow(r.collectionName, r.feedUrl.replace(/^http:/, "https:")))));
  } catch { msg.textContent = "Apple's podcast search could not be reached. You can paste the show's feed address instead."; }
});

// Videos that play without YouTube
let set = "latest";
function drawSuggested(){
  const left = SUGGESTED.filter(x => !channels.some(c => c.user === x.user));
  $("more").hidden = !left.length;
  $("more-list").replaceChildren(...left.map(x => btn("+ " + x.name, () => { channels.push(x); store.set("channels", channels); set = x.user; drawVideos(); $("sets").scrollIntoView({block:"start"}); })));
}
async function drawChannel(c, box, stale){
  if (!c || !channelCache[c.user] || channelCache[c.user].pages < 3) box.replaceChildren("Loading videos.");
  // "Latest" takes a few videos from each channel, so that one busy channel does not fill the page
  const results = await Promise.allSettled(c ? [readChannel(c, 3)] : channels.map(x => readChannel(x, 1)));
  if (stale()) return;
  const items = results.flatMap(x => x.status === "fulfilled" ? (c ? x.value : x.value.slice(0, 4)) : []).sort((a, b) => b.at.localeCompare(a.at));
  const failed = results.filter(x => x.status === "rejected").length, out = [];
  if (c) out.push(el("div", {className:"show"}, el("div", {}, el("h2", {textContent:c.name}), el("a", {className:"d", href:"https://vimeo.com/" + c.user, target:"_blank", rel:"noopener", textContent:"Channel on Vimeo"})),
    btn("Unfollow", () => { channels = channels.filter(x => x !== c); store.set("channels", channels); set = "latest"; drawVideos(); })));
  if (failed) out.push(el("p", {className:"err", textContent:failed === results.length ? "The video list could not be loaded from vimeo.com." : failed + " of " + results.length + " channels could not be loaded."}));
  if (items.length) out.push(el("div", {className:"grid"}, ...items.map(card)));
  else if (!failed) out.push(channels.length ? "No videos found." : "You follow no channels. Add one below.");
  box.replaceChildren(...out);
}
async function drawVideos(){
  const tabs = [["latest", "Latest"], ...channels.map(c => [c.user, c.name]), ...COURSES.map(c => [c.id, c.name]), ["saved", "My Vimeo videos"]];
  if (!tabs.some(t => t[0] === set)) set = "latest";
  drawSuggested();
  const mine = set, box = $("clips");
  $("sets").replaceChildren(...tabs.map(([id, name]) => tab(name, id === set, () => { set = id; drawVideos(); })));
  if (set === "saved") {
    box.replaceChildren(vimeos.length ? el("ul", {}, ...vimeos.map(v => row(v.title, [v.author, length(v.sec), status("vimeo/" + v.id)], "Play", () => openItem(savedVimeo(v)),
      btn("Remove", () => { vimeos = vimeos.filter(x => x !== v); store.set("vimeo", vimeos); drawVideos(); })))) : "No videos yet. Add a Vimeo link below.");
    return;
  }
  const c = COURSES.find(x => x.id === set);
  if (!c) return drawChannel(channels.find(x => x.user === set), box, () => set !== mine);
  if (!courseCache[c.id]) box.replaceChildren("Loading lectures.");
  let list;
  try { list = await readCourse(c); } catch { if (set === mine) box.replaceChildren(el("p", {className:"err", textContent:"archive.org could not be reached. It may be blocked."})); return; }
  if (set !== mine) return;
  box.replaceChildren(el("p", {className:"d"}, c.credit + ", ", el("a", {href:c.license, target:"_blank", rel:"noopener", textContent:"CC BY-NC-SA"}), ". Hosted by the Internet Archive."),
    el("ul", {}, ...list.map(i => row(i.title, [length(i.sec), status(i.key)], "Play", () => openItem(i)))));
}
$("add-vimeo").addEventListener("submit", async ev => {
  ev.preventDefault();
  const link = $("v").value.trim(), msg = $("v-msg");
  if (!/^https:\/\/(www\.)?vimeo\.com\//.test(link)) { msg.textContent = "Please paste a link that starts with https://vimeo.com/"; return; }
  msg.textContent = "Checking.";
  const user = /^https:\/\/(?:www\.)?vimeo\.com\/([a-z][\w-]*)(?:\/videos)?\/?(?:[?#].*)?$/i.exec(link)?.[1].toLowerCase();
  if (user) {
    try {
      const res = await fetch("https://vimeo.com/api/v2/" + user + "/info.json", {signal: AbortSignal.timeout(15000)});
      if (!res.ok) { msg.textContent = "No Vimeo channel was found at this address."; return; }
      const name = (await res.json()).display_name || user;
      if (!channels.some(c => c.user === user)) { channels.push({name, user}); store.set("channels", channels); }
      $("v").value = ""; msg.textContent = "You now follow " + name + "."; set = user; drawVideos();
    } catch { msg.textContent = "vimeo.com could not be reached. It may be blocked."; }
    return;
  }
  try {
    const res = await fetch("https://vimeo.com/api/oembed.json?url=" + encodeURIComponent(link), {signal: AbortSignal.timeout(15000)});
    if (!res.ok) { msg.textContent = "Vimeo does not allow this video to play on other sites, or it does not exist."; return; }
    const d = await res.json(), id = Number(d.video_id); if (!id) throw new Error();
    const h = /[?&;]h=([0-9a-f]+)/.exec(d.html || "")?.[1];
    if (!vimeos.some(v => v.id === id)) { vimeos.unshift({id, h, title:d.title, author:d.author_name, sec:d.duration}); store.set("vimeo", vimeos); }
    $("v").value = ""; msg.textContent = "Added."; set = "saved"; drawVideos();
  } catch { msg.textContent = "vimeo.com could not be reached. It may be blocked."; }
});
$("bbg").addEventListener("click", ev => { if (open(ev.target.href, "mytube-player", "popup,width=720,height=480")) ev.preventDefault(); });

// All notes
let asked = false;
async function drawNotes(){
  const q = $("notes-find").value.trim().toLowerCase(), all = Object.values(notes.all()), meta = all.some(n => n.item.kind === "yt");
  const list = all.map(n => ({item:meta && n.item.kind === "yt" ? knownVideo(n.item.id) : n.item, list:notes.of(n.item.key)}));
  const shown = list.map(x => (x.item.title + " " + (x.item.by || "")).toLowerCase().includes(q) ? x : {...x, list:x.list.filter(n => n.text.toLowerCase().includes(q))}).filter(x => x.list.length)
    .sort((a, b) => Math.max(...b.list.map(n => n.at)) - Math.max(...a.list.map(n => n.at)));
  $("notes-list").replaceChildren(...shown.map(x => el("div", {className:"panel"}, el("h2", {style:"margin:0"}, btn(x.item.title, () => openItem(x.item), "link")),
    el("p", {className:"d"}, el("span", {className:"src", textContent:SOURCE[x.item.kind]}), " " + (x.item.by || "")), el("ul", {}, ...x.list.map(n => noteRow(x.item, n))))));
  if (!shown.length) $("notes-list").replaceChildren(el("p", {className:"mute", textContent:all.length ? "No note matches." : "No notes yet. Open a video or podcast and write one beside it."}));
  // Titles of YouTube videos are kept for 30 days and then loaded again, 1 unit for 50 videos
  const missing = list.filter(x => x.item.unknown).map(x => x.item.id);
  if (missing.length && store.get("key") && !asked) { asked = true; try { rememberVideos(await videoDetails(missing)); if (!$("notes").hidden) drawNotes(); } catch {} }
}
$("notes-find").addEventListener("input", drawNotes);

// Settings
function drawSettings(){
  const key = store.get("key");
  $("key-state").textContent = key ? "A key is saved in this browser, ending in " + key.slice(-4) + "." : "No key saved yet.";
  $("key-remove").hidden = !key; $("ytplays").value = store.get("ytplays", "");
  $("quota-text").textContent = "About " + quota() + " of " + UNITS.toLocaleString("en") + " free units used today in this browser. The count starts again at midnight Pacific Time.";
  const last = store.get("exported"); $("export-state").textContent = last ? "Last export from this browser: " + day(last) + "." : "You have not exported from this browser yet.";
}
$("key-form").addEventListener("submit", async ev => {
  ev.preventDefault();
  const key = $("key").value.trim(), msg = $("key-msg"), old = store.get("key"); if (!key) return;
  msg.textContent = "Testing the key.";
  store.set("key", key);
  try { await yt("videos", {part:"id", id:"M7lc1UVf-VE"}); msg.textContent = "The key works and is saved."; $("key").value = ""; }
  catch (e) { if (e.stop) { old ? store.set("key", old) : localStorage.removeItem(PREFIX + "key"); msg.textContent = e.message + " It was not saved."; } else { msg.textContent = e.message + " The key is saved, but not tested."; $("key").value = ""; } }
  drawSettings();
});
$("key-remove").onclick = () => { localStorage.removeItem(PREFIX + "key"); $("key-msg").textContent = "The key was removed from this browser."; drawSettings(); };
$("ytplays").onchange = () => { store.set("ytplays", $("ytplays").value || null); };
$("export").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportData(), null, 1)], {type:"application/json"}));
  el("a", {href:url, download:"my-tube-" + new Date().toLocaleDateString("en-CA") + ".json"}).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  store.set("exported", Date.now()); drawSettings();
};
$("import").onchange = async () => {
  const file = $("import").files[0], box = $("import-box"); if (!file) return;
  try {
    const b = readBackup(await file.text()), d = b.data, count = n => Object.values(n || {}).reduce((a, x) => a + x.list.length, 0);
    const run = (data, replace) => { closePlayer(); if (!applyBackup(data, replace)) box.replaceChildren(el("p", {className:"err", textContent:"The data does not fit into this browser's storage. Nothing was changed."})); };
    box.replaceChildren(el("p", {textContent:"Export from " + (day(b.exported) || "an unknown day") + ": " + [plural(count(d.notes), "note"), plural((d.subs || []).length, "YouTube channel"), plural((d.channels || []).length, "Vimeo channel"), plural((d.shows || []).length, "podcast")].join(", ") + "."}),
      el("div", {className:"tools", style:"margin:0"}, btn("Add to what is here", () => { closePlayer(); run(mergeBackup(d, {shows, vimeo:vimeos, channels, subs:subs.all()})); }, "main"),
        btn("Replace what is here", () => { if (confirm("Replace all notes, channels, shows and positions in this browser with the file?")) run(d, true); }), btn("Cancel", () => box.replaceChildren())));
  } catch (e) { box.replaceChildren(el("p", {className:"err", textContent:e.message})); }
  $("import").value = "";
};
$("delete-all").onclick = () => { if (confirm("Delete everything My Tube saved in this browser, including notes and the API key? This cannot be undone.")) { closePlayer(); deleteEverything(); } };

// Navigation
const PAGES = {
  subscriptions: ["Feed"], podcasts: ["Podcasts"], videos: ["Videos"], notes: ["Notes"], settings: ["Settings"],
  home: ["Home", "Your personalised feed will appear here."],
  search: ["Search", "Search for videos and channels."],
  later: ["Watch later", "Things you save will appear here."],
  playlists: ["Playlists", "Your playlists by subject will appear here."],
  history: ["History", "What you watched and heard will appear here."]
};
const DRAW = {subscriptions:() => refreshFeed(), podcasts:drawShows, videos:drawVideos, notes:drawNotes, settings:drawSettings};
$("nav").append(...Object.entries(PAGES).map(([id, [name]]) => el("a", {href:"#" + id, textContent:name})));
let shownPage = "", scrolls = {};
function show(){
  const h = location.hash.slice(1), watch = h.startsWith("watch/");
  const id = watch ? "watch" : Object.hasOwn(PAGES, h) ? h : "subscriptions", soon = PAGES[id]?.[1];
  let key = ""; if (watch) try { key = decodeURIComponent(h.slice(6)); } catch {}
  for (const s of [...Object.keys(DRAW), "watch"]) $(s).hidden = s !== id;
  $("soon").hidden = !soon;
  if (soon) { $("soon-title").textContent = PAGES[id][0]; $("soon-text").textContent = soon + " Not built yet."; }
  for (const a of $("nav").children) a.hash === "#" + id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  if (!watch) { watching = null; if (now?.blocked) closePlayer(); }
  if (watch) drawWatch(key); else DRAW[id]?.();
  // Elsewhere the video keeps playing in a small, always visible player
  $("player").classList.toggle("mini", now?.item.key !== key);
  if (shownPage !== h) scrollTo(0, watch ? 0 : scrolls[id] || 0);
  shownPage = h;
}
addEventListener("scroll", () => { if (!shownPage.startsWith("watch/")) scrolls[shownPage || "subscriptions"] = scrollY; }, {passive:true});
addEventListener("hashchange", show);
navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear this site's data by itself
show();
