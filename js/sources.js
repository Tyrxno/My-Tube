"use strict";
// Where things to watch and hear come from. Every source returns the same kind of item:
// {kind, key, title, by, sec, at, img, text} plus what its player needs.
const OMNY = "https://www.omnycontent.com/d/playlist/e73c998e-6e60-432f-8610-ae210140c5b1/";
let shows = store.get("shows", [
  {name:"Fast Money (CNBC)", url:"https://feeds.simplecast.com/szW8tJ16"},
  {name:"Acquired", url:"https://feeds.transistor.fm/acquired"},
  {name:"Odd Lots (Bloomberg)", url:OMNY + "8a94442e-5a74-4fa2-8b8d-ae27003a8d6b/982f5071-765c-403d-969d-ae27003a8d83/podcast.rss"},
  {name:"Big Take (Bloomberg)", url:OMNY + "825d4e29-b616-46f4-afd7-ae2b0013005c/8b1dd624-a026-43e9-8b57-ae2b00130066/podcast.rss"},
  {name:"Surveillance (Bloomberg)", url:OMNY + "8e704079-ca57-4eac-9741-ae27003e2b7f/9739700c-72c3-4176-ae55-ae27003e2b96/podcast.rss"}
]);
let vimeos = store.get("vimeo", []);
const FRESH = 30 * 60000;
function plain(html){ const d = new DOMParser().parseFromString(String(html || "").replace(/<br\s*\/?>\n?|<\/p>|<\/li>/gi, "$&\n"), "text/html"); return d.body.textContent.replace(/\n{3,}/g, "\n\n").trim(); }

// Podcasts. Some feeds are over 20 MB, so reading stops after the newest episodes.
const MAX = 30, feedCache = {};
async function readFeed(url){
  if (feedCache[url]?.at > Date.now() - FRESH) return feedCache[url];
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
  let text = "";
  try {
    const res = await fetch(url, {signal: ctl.signal});
    if (!res.ok) throw new Error("status " + res.status);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let count = 0, from = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      text += value;
      for (let i; count < MAX && (i = text.indexOf("</item>", from)) >= 0; count++) from = i + 7;
      if (count >= MAX) { text = text.slice(0, from) + "</channel></rss>"; reader.cancel().catch(() => {}); break; }
    }
  } finally { clearTimeout(timer); }
  const doc = new DOMParser().parseFromString(text, "text/xml"), channel = doc.querySelector("channel");
  if (!channel || doc.querySelector("parsererror")) throw new Error("not a podcast feed");
  const own = (node, tag) => [...node.children].find(c => c.tagName === tag);
  const title = own(channel, "title")?.textContent.trim() || "Podcast", image = own(channel, "itunes:image")?.getAttribute("href");
  const items = [...doc.querySelectorAll("item")].filter(i => i.querySelector("enclosure[url]")).map(i => {
    const d = own(i, "itunes:duration")?.textContent.trim() || "", when = new Date(own(i, "pubDate")?.textContent), src = own(i, "enclosure").getAttribute("url");
    return {kind:"pod", key:own(i, "guid")?.textContent.trim() || src, title:own(i, "title")?.textContent.trim() || "Untitled", by:title, img:https(image) ? image : undefined,
      at:isNaN(when) ? "" : when.toISOString(), sec:d.split(":").reduce((a, n) => a * 60 + (+n || 0), 0), src:src.replace(/^http:/, "https:"), feed:url,
      text:own(i, "content:encoded")?.textContent || own(i, "description")?.textContent || ""};
  });
  return feedCache[url] = {at:Date.now(), title, image, items};
}

// Vimeo. Channel lists come from Vimeo's old public interface. It needs no key, but Vimeo no longer maintains it.
// min: shortest length in seconds. skip: titles that are not about markets.
let channels = store.get("channels", [
  {name:"NYSE TV", user:"user105420612", min:180, skip:"welcomes|HLTH|head coach|weather"},
  {name:"Stifel", user:"stifel", min:180, skip:"budget bunny|commercial"},
  {name:"Trader TV", user:"tradertvnet", min:180, skip:"highlights|awards"},
  {name:"Markets in a Minute (RBC)", user:"brewindolphin", min:120, skip:"race for|programme|EMS video"},
  {name:"SIFMA", user:"user22651405", min:600},
  {name:"Hedgeweek", user:"user38261185", min:300},
  {name:"Bloomberg events", user:"bloomberg", min:600},
  {name:"The Market (German)", user:"user184302316", min:600}
]);
const SUGGESTED = [
  {name:"Bruegel (EU economy)", user:"bruegel", min:600, skip:"^test$|^untitled"},
  {name:"TAM monthly review", user:"tamassetmanagement", min:300, skip:"charity"},
  {name:"CG Asset Management", user:"user118619611", min:300},
  {name:"Cerity Partners outlook", user:"ceritypartners", min:180, skip:"careers|works with"},
  {name:"Greenwood First Week", user:"greenwoodcapital", min:300},
  {name:"Fund manager interviews", user:"thewealthadvisor", min:300},
  {name:"True Wealth (German)", user:"truewealthch", min:120}
];
// Some channels publish with their working file names, such as "195801_Name_V1"
const tidy = t => t.replace(/^\d{4,}_/, "").replace(/[ _](timeline )?v\d+$/i, "").replace(/_/g, " ").trim() || t;
const channelCache = {};
async function readChannel(c, pages){
  const have = channelCache[c.user];
  if (have && have.pages >= pages && have.at > Date.now() - FRESH) return have.items;
  // Vimeo serves at most three pages of 20
  const lists = await Promise.all(Array.from({length:pages}, async (_, i) => {
    const res = await fetch("https://vimeo.com/api/v2/" + encodeURIComponent(c.user) + "/videos.json?page=" + (i + 1), {signal: AbortSignal.timeout(20000)});
    if (!res.ok) { if (i) return []; throw new Error("status " + res.status); }
    return res.json();
  }));
  const skip = c.skip && new RegExp(c.skip, "i"), titles = new Set();
  const items = lists.flat().filter(v => v.embed_privacy === "anywhere" && v.duration >= (c.min || 0) && !(skip && skip.test(v.title)) && !titles.has(v.title) && titles.add(v.title))
    .map(v => ({kind:"vimeo", key:"vimeo/" + Number(v.id), id:Number(v.id), title:tidy(v.title), by:c.name, user:c.user, sec:v.duration, at:v.upload_date.replace(" ", "T"), img:/^https:\/\/i\.vimeocdn\.com\//.test(v.thumbnail_large) ? v.thumbnail_large : undefined, text:v.description}));
  channelCache[c.user] = {at:Date.now(), pages, items};
  return items;
}
const savedVimeo = v => ({kind:"vimeo", key:"vimeo/" + v.id, id:v.id, h:v.h, title:v.title, by:v.author, sec:v.sec});

// Lectures as files from the Internet Archive
const COURSES = [
  {name:"Finance Theory (MIT)", id:"MIT15.401F08", credit:"Andrew Lo, MIT OpenCourseWare", license:"https://creativecommons.org/licenses/by-nc-sa/3.0/"},
  {name:"Maths in Finance (MIT)", id:"MIT18.S096F13", credit:"MIT OpenCourseWare", license:"https://creativecommons.org/licenses/by-nc-sa/3.0/"}
];
const courseCache = {};
async function readCourse(c){
  if (courseCache[c.id]) return courseCache[c.id];
  const res = await fetch("https://archive.org/metadata/" + c.id, {signal: AbortSignal.timeout(25000)});
  if (!res.ok) throw new Error("status " + res.status);
  return courseCache[c.id] = (await res.json()).files.filter(f => /\.mp4$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name))
    .map(f => ({kind:"course", key:c.id + "/" + f.name, course:c.id, name:f.name, title:f.title || f.name, by:c.name, sec:Number(f.length) || 0}));
}

// YouTube Data API. Each request costs 1 of 10,000 free daily units. Searches are not used here.
// subs: [{id, name}], name only from the user's own Takeout file. ytfeed and ytmeta are copies for at most 30 days.
const UNITS = 10000;
const subs = { all: () => store.get("subs", []), set: v => store.set("subs", v) };
const pacificDay = () => new Date().toLocaleDateString("en-CA", {timeZone:"America/Los_Angeles"});
function quota(add = 0){
  const q = store.get("quota", {}), today = pacificDay(), n = (q.day === today ? q.n : 0) + add;
  if (add) store.set("quota", {day:today, n});
  return n;
}
class ApiError extends Error { constructor(text, stop){ super(text); this.stop = stop; } }
async function yt(path, params){
  const key = store.get("key");
  if (!key) throw new ApiError("Add your YouTube API key in Settings first.", true);
  let res, body;
  try {
    res = await fetch("https://www.googleapis.com/youtube/v3/" + path + "?" + new URLSearchParams({...params, key}), {signal: AbortSignal.timeout(20000)});
    quota(1); body = await res.json();
  } catch { throw new ApiError("YouTube's data service could not be reached."); }
  if (res.ok) return body;
  const reasons = [body.error?.errors?.[0]?.reason, ...(body.error?.details || []).map(d => d.reason)];
  const is = r => reasons.includes(r);
  if (is("quotaExceeded") || is("dailyLimitExceeded") || is("RATE_LIMIT_EXCEEDED")) throw new ApiError("Your free YouTube units for today are used up. They reset at midnight Pacific Time, usually 09:00 in Switzerland.", true);
  if (is("API_KEY_INVALID") || is("keyInvalid")) throw new ApiError("Google says the API key is not valid. Check it in Settings.", true);
  if (is("API_KEY_HTTP_REFERRER_BLOCKED")) throw new ApiError("The API key's website restriction does not include " + location.host + ".", true);
  if (is("API_KEY_SERVICE_BLOCKED") || is("accessNotConfigured") || is("SERVICE_DISABLED")) throw new ApiError("The API key is not allowed to use YouTube Data API v3.", true);
  const e = new ApiError(res.status === 404 ? "Not found on YouTube." : "YouTube answered with error " + res.status + ".", res.status === 403 || res.status === 429);
  e.status = res.status; throw e;
}
const chunks = (a, n) => Array.from({length:Math.ceil(a.length / n)}, (_, i) => a.slice(i * n, i * n + n));
const isoSeconds = d => { const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d || ""); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };

function young(name, age = 30 * DAY){
  const all = store.get(name, {}), keep = Object.fromEntries(Object.entries(all).filter(([, v]) => v.at > Date.now() - age));
  if (Object.keys(keep).length !== Object.keys(all).length) store.set(name, keep);
  return keep;
}
// ytfeed: {channelId: {at, title, img, uploads, v: [[id, title, published, seconds, flags]]}}, flags: n = cannot be embedded, l = live, u = upcoming
const ytFeed = () => young("ytfeed"), ytMeta = () => young("ytmeta");
function ytItem(v, channel, channelId){
  const [id, title, at, sec, flags] = v;
  return {kind:"yt", key:"yt/" + id, id, title, by:channel, channelId, at, sec, flags:flags || "", img:"https://i.ytimg.com/vi/" + id + "/mqdefault.jpg"};
}
function packVideo(v){
  const live = v.snippet.liveBroadcastContent;
  return [v.id, v.snippet.title, v.snippet.publishedAt, isoSeconds(v.contentDetails?.duration), (v.status?.embeddable === false ? "n" : "") + (live === "live" ? "l" : live === "upcoming" ? "u" : "")];
}
async function videoDetails(ids){
  const parts = await Promise.all(chunks(ids, 50).map(c => yt("videos", {part:"snippet,contentDetails,status", id:c.join(","), maxResults:50})));
  return parts.flatMap(p => p.items || []);
}
// Loads the newest uploads of the given channels into the cache: about 1.2 units per channel
const PER_CHANNEL = 10;
let lastLoad = Promise.resolve();
function loadUploads(ids){ const run = lastLoad.then(() => fetchUploads(ids)); lastLoad = run.catch(() => {}); return run; } // one at a time, so results are not overwritten
async function fetchUploads(ids){
  const feed = ytFeed(), errors = [], now = Date.now();
  const save = () => { const keep = new Set(subs.all().map(s => s.id)); store.set("ytfeed", Object.fromEntries(Object.entries(feed).filter(([id]) => keep.has(id)))); };
  const stale = ids.filter(id => !feed[id] || feed[id].infoAt < now - 7 * DAY);
  const found = {};
  for (const c of chunks(stale, 50)) for (const x of (await yt("channels", {part:"snippet,contentDetails", id:c.join(","), maxResults:50})).items || [])
    found[x.id] = {title:x.snippet.title, img:x.snippet.thumbnails?.default?.url, uploads:x.contentDetails.relatedPlaylists.uploads, infoAt:now};
  for (const id of stale) feed[id] = {...feed[id], at:feed[id]?.at || now, v:feed[id]?.v || [], ...(found[id] || {gone:true, infoAt:now})};
  const queue = ids.filter(id => feed[id].uploads), uploads = {};
  let stop = null;
  await Promise.all(Array.from({length:6}, async () => {
    while (queue.length && !stop) {
      const id = queue.shift();
      try { uploads[id] = ((await yt("playlistItems", {part:"contentDetails", playlistId:feed[id].uploads, maxResults:PER_CHANNEL})).items || []).map(x => x.contentDetails.videoId); }
      catch (e) { if (e.status === 404) uploads[id] = []; else errors.push(e); if (e.stop) stop = e; }
    }
  }));
  try {
    const details = new Map((stop ? [] : await videoDetails([...new Set(Object.values(uploads).flat())])).map(v => [v.id, packVideo(v)]));
    if (!stop) for (const [id, v] of Object.entries(uploads)) Object.assign(feed[id], {at:now, v:v.map(x => details.get(x)).filter(Boolean)});
  } catch (e) { errors.push(e); }
  save();
  if (errors.length) throw errors.find(e => e.stop) || errors[0];
  return feed;
}
const channelName = (s, feed) => feed[s.id]?.title || s.name || s.id;

// Watch page details for one video. 1 unit, or 0 when they were loaded before in this visit.
const ytText = {};
async function readVideo(id){
  if (ytText[id]) return ytText[id];
  const v = (await videoDetails([id]))[0];
  if (!v) throw new ApiError("This video is private, deleted or not available.");
  const item = {...ytItem(packVideo(v), v.snippet.channelTitle, v.snippet.channelId), text:v.snippet.description};
  rememberVideos([v]);
  return ytText[id] = item;
}
// Titles for the notes page
function rememberVideos(list){
  const meta = ytMeta();
  for (const v of list) meta[v.id] = {at:Date.now(), v:packVideo(v), by:v.snippet.channelTitle, ch:v.snippet.channelId};
  store.set("ytmeta", meta);
}
function knownVideo(id){
  for (const [ch, c] of Object.entries(ytFeed())) { const v = c.v.find(x => x[0] === id); if (v) return ytItem(v, c.title, ch); }
  const m = ytMeta()[id];
  return m ? ytItem(m.v, m.by, m.ch) : {kind:"yt", key:"yt/" + id, id, title:"YouTube video " + id, by:"", flags:"", img:"https://i.ytimg.com/vi/" + id + "/mqdefault.jpg", unknown:true};
}
const otherUploads = {};
async function uploadsOf(channelId, name){
  const c = ytFeed()[channelId];
  if (c?.v.length) return c.v.map(v => ytItem(v, c.title, channelId));
  if (otherUploads[channelId]) return otherUploads[channelId];
  const info = (await yt("channels", {part:"contentDetails", id:channelId})).items?.[0];
  if (!info) return [];
  const ids = ((await yt("playlistItems", {part:"contentDetails", playlistId:info.contentDetails.relatedPlaylists.uploads, maxResults:PER_CHANNEL})).items || []).map(x => x.contentDetails.videoId);
  return otherUploads[channelId] = ids.length ? (await videoDetails(ids)).map(v => ytItem(packVideo(v), name, channelId)) : [];
}

// A pasted YouTube link or @name: {channel: id} or {video: id}. At most 1 unit.
function parseYouTube(text){
  text = text.trim();
  if (CHANNEL_ID.test(text)) return {channel:text};
  if (/^@[^\s/?#]+$/.test(text)) return {handle:text};
  let u; try { u = new URL(/^https?:/i.test(text) ? text : "https://" + text); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, ""), path = u.pathname.split("/").filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch { return p; } });
  let video;
  if (host === "youtu.be") video = path[0];
  else if (host !== "youtube.com") return null;
  else if (path[0] === "watch") video = u.searchParams.get("v");
  else if (["shorts", "live", "embed"].includes(path[0])) video = path[1];
  else if (path[0] === "channel" && CHANNEL_ID.test(path[1])) return {channel:path[1]};
  else if (path[0]?.startsWith("@")) return {handle:path[0]};
  else if (path[0] === "user" && path[1]) return {user:path[1]};
  else if (path[0] === "c" && path[1]) return {custom:path[1]};
  return VIDEO_ID.test(video || "") ? {video} : null;
}
async function findChannel(p){
  if (p.channel) return p.channel;
  if (p.custom) throw new ApiError("YouTube cannot look up this older kind of link. Open the channel on YouTube and copy its @name instead.");
  const c = (await yt("channels", {part:"id", ...(p.handle ? {forHandle:p.handle} : {forUsername:p.user})})).items?.[0];
  if (!c) throw new ApiError("No channel was found for this link.");
  return c.id;
}

// Google Takeout: the .zip as downloaded, or its subscriptions .csv. File and column names depend on the
// account's language, so rows are recognised by the channel ID and channel address.
function readSubsCsv(text){
  const out = new Map();
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = /^"?(UC[\w-]{22})"?[,;]"?https?:\/\/www\.youtube\.com\/channel\/UC[\w-]{22}"?[,;](.*)$/.exec(line);
    if (m) out.set(m[1], m[2].trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"').slice(0, 200));
  }
  return [...out].map(([id, name]) => ({id, name}));
}
async function readTakeout(file){
  const head = new DataView(await file.slice(0, 4).arrayBuffer());
  if (head.byteLength < 4 || head.getUint32(0, true) !== 0x04034b50) return file.size < 2e7 ? readSubsCsv(await file.text()) : [];
  const from = Math.max(0, file.size - 65557), tail = new DataView(await file.slice(from).arrayBuffer());
  let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("The zip file is damaged.");
  const size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  if (start === 0xffffffff) throw new Error("This zip file is too large to read here. Unpack it and choose the subscriptions .csv file inside.");
  const buf = await file.slice(start, start + size).arrayBuffer(), dir = new DataView(buf);
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const nameLen = dir.getUint16(p + 28, true), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    const method = dir.getUint16(p + 10, true), packed = dir.getUint32(p + 20, true), at = dir.getUint32(p + 42, true), full = dir.getUint32(p + 24, true);
    if (/\.csv$/i.test(name) && full < 2e7) {
      const local = new DataView(await file.slice(at, at + 30).arrayBuffer()), data = at + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      let body = file.slice(data, data + packed).stream();
      if (method === 8) body = body.pipeThrough(new DecompressionStream("deflate-raw"));
      const found = readSubsCsv(await new Response(body).text());
      if (found.length) return found;
    }
    p += 46 + nameLen + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return [];
}
