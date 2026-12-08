/* HOLO_STREAM_V=3.5 */
(function(){
  if (window.__HOLO_STREAM_V35__) return;
  window.__HOLO_STREAM_V35__ = true;
  window.__HOLO_STREAM_V34__ = true;
  window.__HOLO_STREAM_V33__ = true;
  window.__HOLO_STREAM_V32__ = true;
  window.__HOLO_STREAM_V31__ = true;

  // Clear older stream caches once so fresh multi-server & episode lists load
  try {
    Object.keys(localStorage).forEach(function(k) {
      if (/^holo_st(?:[123]|3[1234])_/.test(k)) localStorage.removeItem(k);
    });
  } catch (_) {}

  const ST_API = "https://holo-stream.holost-rawatabhay631-deb.workers.dev";
  const HP_BASE = "https://hdplay4u.tv";
  const SEAL_KEY = "pa4u-stream-seal-v1";
  let hlsInst = null;
  let activeStreamMeta = null;

  const stPending = {};
  let stSeq = 0;

  (function preloadHls() {
    if (window.Hls) return;
    const sc = document.createElement("script");
    sc.src = "https://cdn.jsdelivr.net/npm/hls.js@1.5.15/dist/hls.min.js";
    sc.async = true;
    document.head.appendChild(sc);
  })();

  function installCallbackHook() {
    const cur = window.__mb3NativeCb;
    if (cur && cur.__isHoloStreamHook) return;
    const hooked = function(id, status, finalUrl, b64) {
      if (stPending[id]) {
        const fn = stPending[id];
        delete stPending[id];
        let text = "";
        try {
          const bin = atob(b64 || "");
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          text = new TextDecoder("utf-8").decode(bytes);
        } catch (_) {
          try { text = atob(b64 || ""); } catch (_) {}
        }
        fn({ ok: status >= 200 && status < 300, status: status, finalUrl: finalUrl || "", text: text });
        return;
      }
      if (cur) cur(id, status, finalUrl, b64);
    };
    hooked.__isHoloStreamHook = true;
    window.__mb3NativeCb = hooked;
  }
  installCallbackHook();
  setTimeout(installCallbackHook, 400);

  function sEsc(s) {
    return String(s || "").replace(/[&<>"']/g, function(c) {
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }

  function cleanTitleForSearch(t) {
    return String(t || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/\([^)]*(?:season|s0?\d+|19\d{2}|20\d{2}|hindi|dub|web|bluray|part\s*\d)[^)]*\)/gi, " ")
      .replace(/\(?\b(?:19|20)\d{2}\b\)?/g, " ")
      .replace(/\b(?:season\s*\d+|s0?\d+|hindi|english|tamil|telugu|dual\s*audio|web-?dl|bluray|ds4k|4k|1080p|720p|480p|full\s*movie|all\s*episodes|hevc|x264|x265|10bit|tvseries|nf\s*series|disneyplus\s*series|primevideo|series).*$/i, "")
      .replace(/[:|()]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildSearchVariants(rawTitle) {
    const base = cleanTitleForSearch(rawTitle);
    const out = [];
    function add(q) {
      q = String(q || "").replace(/\s+/g, " ").trim();
      if (q.length >= 2 && out.indexOf(q) === -1) out.push(q);
    }
    add(base);
    // Split CamelCase titles like "VisionQuest" -> "Vision Quest", "SpiderMan" -> "Spider Man"
    const spaced = base.replace(/([a-z])([A-Z])/g, "$1 $2");
    add(spaced);
    // Remove trailing punctuation / numbers if needed
    const noDash = spaced.replace(/[-–—]/g, " ");
    add(noDash);
    return out.slice(0, 3);
  }

  function unsealPa4u(val, key) {
    if (!val || typeof val !== "string") return "";
    val = val.trim();
    if (val.indexOf("pa!~") === 0) {
      let b64 = val.slice(4).replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      try {
        const bin = atob(b64);
        const k = key || SEAL_KEY;
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          out[i] = bin.charCodeAt(i) ^ k.charCodeAt(i % k.length);
        }
        val = new TextDecoder("utf-8").decode(out).trim();
      } catch (_) {
        return "";
      }
    }
    if (val.indexOf("/") === 0) return HP_BASE + val;
    return val;
  }

  function phoneGet(url, ref, ms) {
    installCallbackHook();
    return new Promise(function(resolve) {
      if (!window.AndroidBridge || !window.AndroidBridge.fetchAsync) {
        return resolve({ ok: false, status: 0, finalUrl: url, text: "" });
      }
      const id = "st_" + (++stSeq) + "_" + Date.now();
      const timer = setTimeout(function() {
        if (stPending[id]) {
          delete stPending[id];
          resolve({ ok: false, status: 408, finalUrl: url, text: "" });
        }
      }, ms || 8000);
      stPending[id] = function(res) {
        clearTimeout(timer);
        resolve(res);
      };
      window.AndroidBridge.fetchAsync(id, url, ref || "");
    });
  }

  function stCacheGet(k) {
    try {
      const v = JSON.parse(localStorage.getItem("holo_st35_" + k) || "null");
      if (v && (Date.now() - v.t) < 1200000) return v.d;
    } catch (_) {}
    return null;
  }

  function stCacheSet(k, d) {
    try { localStorage.setItem("holo_st35_" + k, JSON.stringify({ t: Date.now(), d: d })); } catch (_) {}
  }

  async function stKvGet(key) {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(function() { ctrl.abort(); }, 1800);
      const r = await fetch(ST_API + "/api/cache?k=" + encodeURIComponent(key), { signal: ctrl.signal });
      clearTimeout(tid);
      if (r.ok) {
        const j = await r.json();
        if (j && j.found && j.m3u8) return j;
      }
    } catch (_) {}
    return null;
  }

  function stKvPut(key, obj) {
    try {
      fetch(ST_API + "/api/cache?k=" + encodeURIComponent(key), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(obj)
      }).catch(function(){});
    } catch (_) {}
  }

  // Search hdplay4u.tv directly via /api/search.php (handles IMDb IDs, VisionQuest / Vision Quest, etc.)
  async function searchHdplayDirect(query, isSeries) {
    if (!query || query.length < 2) return { imdb: "", urls: [] };
    const urls = [];
    let foundImdb = "";
    const seen = new Set();

    function pushUrl(u) {
      if (!u || typeof u !== "string") return;
      u = u.replace(/\\\//g, "/").trim();
      if (u.indexOf("/") === 0) u = HP_BASE + u;
      if (/^https?:\/\/[^/]*hdplay4u/i.test(u) && !seen.has(u)) {
        seen.add(u);
        urls.push(u);
      }
    }

    const r = await phoneGet(HP_BASE + "/api/search.php?q=" + encodeURIComponent(query), HP_BASE + "/", 5500);
    if (r.ok && r.text) {
      const txt = r.text.trim();
      const ttM = txt.match(/\b(tt\d{6,9})\b/i);
      if (ttM) foundImdb = ttM[1];

      try {
        const j = JSON.parse(txt);
        const arr = Array.isArray(j) ? j : (j.results || j.data || j.items || j.movies || j.posts || []);
        if (Array.isArray(arr)) {
          arr.slice(0, 5).forEach(function(item) {
            if (!item) return;
            const iid = item.imdb_id || item.imdb || item.tt_id || "";
            if (!foundImdb && /^tt\d{6,9}$/i.test(String(iid))) foundImdb = String(iid);
            const rawU = item.url || item.link || item.watch_url || "";
            if (rawU) pushUrl(rawU);
            else if (item.slug) pushUrl((isSeries ? "/series/" : "/watch/") + item.slug);
          });
        }
      } catch (_) {
        // Fallback if search returned HTML links
        const hm = txt.match(/href=["']((?:https?:\/\/[^"']*hdplay4u[^"']*)?\/(?:watch|series|movie)\/[^"']+)["']/gi) || [];
        hm.slice(0, 5).forEach(function(m) {
          const sm = m.match(/href=["']([^"']+)["']/i);
          if (sm) pushUrl(sm[1]);
        });
      }
    }
    return { imdb: foundImdb, urls: urls };
  }

  async function findImdbId(title, isSeries) {
    const variants = buildSearchVariants(title);
    const types = isSeries ? ["series", "movie"] : ["movie", "series"];
    for (const q of variants) {
      for (const mt of types) {
        const u = "https://v3-cinemeta.strem.io/catalog/" + mt + "/top/search=" + encodeURIComponent(q) + ".json";
        const r = await phoneGet(u, "", 5000);
        if (r.ok && r.text) {
          try {
            const j = JSON.parse(r.text);
            const metas = Array.isArray(j && j.metas) ? j.metas : [];
            if (metas.length) {
              const id = metas[0].imdb_id || metas[0].id || "";
              if (/^tt\d{6,9}$/.test(id)) return id;
            }
          } catch (_) {}
        }
      }
    }
    return "";
  }

  function streamCandScore(u) {
    const s = String(u || "").toLowerCase();
    if (/\.m3u8|master\.txt|playlist\.m3u8|index\.m3u8/.test(s)) return 1;
    if (/skip\.php|\/hls\/|\/stream|\/play|\/api\/|embed|master|video/.test(s)) return 2;
    if (/\.mp4(?:\?|$)/.test(s)) return 3;
    if (/\/range\//.test(s)) return 9;
    return 5;
  }

  function isSkipAsset(u) {
    return /\.(?:jpg|jpeg|png|webp|gif|svg|ico|css|js|woff2?|ttf|vtt|srt|zip|rar)(?:\?|$)/i.test(u)
      || /(?:youtube|youtu\.be|google|facebook|twitter|instagram|t\.me|telegram|whatsapp|tmdb\.org|imdb\.com|disqus)/i.test(u);
  }

  // Extracts ALL verified playable HLS streams from hdplay4u page so player has multi-server auto-failover!
  async function extractVerifiedStreams(html, pageUrl, depth, visited, outList) {
    outList = outList || [];
    if (!html || depth > 3 || outList.length >= 3) return outList;
    visited = visited || new Set();

    const cands = [];
    const seenLocal = new Set();
    function addCand(u) {
      if (!u || typeof u !== "string") return;
      u = u.replace(/\\\//g, "/").replace(/&amp;/g, "&").trim();
      if (u.indexOf("/") === 0) {
        try { u = new URL(u, pageUrl).href; } catch (_) {}
      }
      if (!/^https?:\/\//i.test(u) || isSkipAsset(u) || visited.has(u) || seenLocal.has(u)) return;
      seenLocal.add(u);
      cands.push(u);
    }

    // 0. Priority keys (video_url, m3u8_url, skip.php)
    const keyRx = /["']?(?:video_url|m3u8_url|stream_url|hls_url|file|source|skip_url)["']?\s*[:=]\s*["']([^"']{6,})["']/gi;
    let km;
    while ((km = keyRx.exec(html)) !== null) {
      const rawV = km[1].trim();
      addCand(rawV.indexOf("pa!~") === 0 ? unsealPa4u(rawV, SEAL_KEY) : rawV);
    }
    (html.match(/(?:https?:\/\/[^"'\s<>]+)?\/?skip\.php[^"'\s<>]*/gi) || []).forEach(addCand);

    // 1. Unseal ALL pa!~ tokens (demote /range/ traps)
    const sealed = html.match(/pa!~[A-Za-z0-9_=-]{8,}/g) || [];
    const rangeBackup = [];
    for (const tok of sealed) {
      const dec = unsealPa4u(tok, SEAL_KEY);
      if (!dec) continue;
      if (/\/range\//i.test(dec)) rangeBackup.push(dec);
      else addCand(dec);
    }
    if (!cands.length) rangeBackup.slice(0, 3).forEach(addCand);

    // 2. Direct m3u8 / master.txt links
    const m3s = html.match(/https?:\/\/[^\s"'<>\\]+?(?:\.m3u8|master\.txt|playlist\.m3u8|index\.m3u8)[^\s"'<>\\]*/gi) || [];
    m3s.forEach(addCand);

    // 3. Iframes
    const ifrs = html.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi) || [];
    for (const tag of ifrs) {
      const sm = tag.match(/src=["'](https?:\/\/[^"']+)["']/i);
      if (sm) addCand(sm[1]);
    }

    // 4. JSON fields
    const jrx = /["'](?:embed_url|iframe|link|url)["']\s*:\s*["'](https?:\\?\/\\?\/[^"']+|\/[^"']+)["']/gi;
    let jm;
    while ((jm = jrx.exec(html)) !== null) {
      if (/m3u8|master|hls|embed|play|skip\.php|stream/i.test(jm[1])) addCand(jm[1]);
    }

    cands.sort(function(a, b) { return streamCandScore(a) - streamCandScore(b); });

    for (const u of cands.slice(0, 10)) {
      if (outList.length >= 3) break;
      visited.add(u);
      if (/\.mp4(?:\?|$)/i.test(u)) {
        outList.push({ url: u, ref: pageUrl, isHls: false });
        continue;
      }
      const res = await phoneGet(u, pageUrl, 6000);
      if (!res.ok || !res.text) {
        const resNoRef = await phoneGet(u, "", 5000);
        if (resNoRef.ok && resNoRef.text && resNoRef.text.indexOf("#EXTM3U") !== -1) {
          outList.push({ url: resNoRef.finalUrl || u, ref: "", isHls: true });
        }
        continue;
      }
      const txt = res.text;
      const fUrl = res.finalUrl || u;
      if (txt.indexOf("#EXTM3U") !== -1) {
        outList.push({ url: fUrl, ref: pageUrl, isHls: true });
        continue;
      }
      if (depth < 3 && (txt.indexOf("pa!~") !== -1 || txt.indexOf(".m3u8") !== -1 || txt.indexOf("master.txt") !== -1 || txt.indexOf("<iframe") !== -1 || txt.trim().indexOf("{") === 0)) {
        await extractVerifiedStreams(txt, fUrl, depth + 1, visited, outList);
      }
    }
    return outList;
  }

  function parseSeriesEpisodesFromHtml(html, season) {
    const eps = [];
    const seen = new Set();
    const patterns = [
      new RegExp("s-0?" + season + "\\/ep-0?(\\d{1,3})", "gi"),
      /\/ep-0?(\d{1,3})\b/gi,
      /data-ep(?:isode)?=["']0?(\d{1,3})["']/gi,
      /["']episode(?:_number)?["']\s*:\s*["']?0?(\d{1,3})["']?/gi,
      /\b(?:episode|ep)\s*[-:#]?\s*0?(\d{1,3})\b/gi
    ];
    for (const rx of patterns) {
      let m;
      while ((m = rx.exec(html)) !== null) {
        const n = parseInt(m[1], 10);
        if (n > 0 && n <= 60 && !seen.has(n)) {
          seen.add(n);
          eps.push(n);
        }
      }
      if (eps.length >= 2) break;
    }
    eps.sort(function(a, b) { return a - b; });
    return eps;
  }

  function detectIsSeriesTitle(title, seasonArg) {
    return Boolean(
      seasonArg > 0 ||
      /\b(?:season\s*\d+|s0?\d+|tvseries|nf\s*series|disneyplus\s*series|web\s*series|all\s*episodes|episode\s*[-–—]?\s*\d+|\bseries\b)\b/i.test(title || "")
    );
  }

  async function resolveStream(imdb, title, season, episode, pageHintUrl) {
    const isSeries = detectIsSeriesTitle(title, season);
    const s = season > 0 ? season : (parseInt((title.match(/\b(?:season|s)\s*0?(\d{1,2})\b/i) || [])[1] || "1", 10) || 1);
    const e = episode > 0 ? episode : 1;

    let imdbId = (imdb || "").trim();
    let directPageUrls = pageHintUrl ? [pageHintUrl] : [];

    // Step 1: Search hdplay4u.tv/api/search.php directly FIRST (handles IMDb + VisionQuest / Vision Quest)
    if (!pageHintUrl) {
      const queries = [];
      if (/^tt\d{6,9}$/i.test(imdbId)) queries.push(imdbId);
      buildSearchVariants(title).forEach(function(v) { if (queries.indexOf(v) === -1) queries.push(v); });

      for (const q of queries.slice(0, 3)) {
        const sr = await searchHdplayDirect(q, isSeries);
        if (sr.imdb && !/^tt\d{6,9}$/i.test(imdbId)) imdbId = sr.imdb;
        if (sr.urls && sr.urls.length) {
          directPageUrls = directPageUrls.concat(sr.urls);
          break;
        }
      }
    }

    // Step 2: Cinemeta IMDb fallback if still no IMDb ID
    if (!/^tt\d{6,9}$/i.test(imdbId)) {
      imdbId = await findImdbId(title, isSeries);
    }

    const cacheKey = (imdbId || cleanTitleForSearch(title).toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 36))
      + (isSeries ? ("_s" + s + "_e" + e) : "_mv");

    const localHit = stCacheGet(cacheKey);
    if (localHit && localHit.found && localHit.m3u8) return localHit;

    const kvHit = await stKvGet(cacheKey);
    if (kvHit && kvHit.found && kvHit.m3u8) {
      stCacheSet(cacheKey, kvHit);
      return kvHit;
    }

    const si = String(s).padStart(2, "0");
    const ei = String(e).padStart(2, "0");
    const cands = [];
    const seenC = new Set();
    function addPage(u) {
      if (u && !seenC.has(u)) { seenC.add(u); cands.push(u); }
    }

    // Build season/episode URLs from any matched hdplay4u search URLs first
    directPageUrls.forEach(function(u) {
      const cleanU = u.replace(/\/+$/, "");
      if (isSeries) {
        if (/\/ep-\d+$/i.test(cleanU)) {
          addPage(cleanU.replace(/\/s-\d+\/ep-\d+$/i, "/s-" + si + "/ep-" + ei));
        } else if (/\/series\//i.test(cleanU)) {
          addPage(cleanU + "/s-" + si + "/ep-" + ei);
          addPage(cleanU + "/s-" + s + "/ep-" + e);
        }
      }
      addPage(cleanU);
    });

    if (/^tt\d{6,9}$/i.test(imdbId)) {
      if (isSeries) {
        addPage(HP_BASE + "/series/" + imdbId + "/s-" + si + "/ep-" + ei);
        addPage(HP_BASE + "/series/" + imdbId + "/s-" + s + "/ep-" + e);
        addPage(HP_BASE + "/watch/" + imdbId + "/s-" + si + "/ep-" + ei);
        addPage(HP_BASE + "/watch/" + imdbId + "?s=" + s + "&e=" + e);
      } else {
        addPage(HP_BASE + "/watch/" + imdbId);
        addPage(HP_BASE + "/movie/" + imdbId);
      }
    }

    let epsList = [];
    let matchedBasePage = "";
    for (const u of cands.slice(0, 6)) {
      const res = await phoneGet(u, HP_BASE + "/", 6500);
      if (!res.ok || !res.text) continue;
      const fUrl = res.finalUrl || u;
      if (isSeries && !epsList.length) {
        epsList = parseSeriesEpisodesFromHtml(res.text, s);
      }
      const streams = await extractVerifiedStreams(res.text, fUrl, 0, new Set([fUrl]), []);
      if (streams && streams.length) {
        matchedBasePage = fUrl;
        const primary = streams[0];
        const out = {
          found: true,
          source: "hdplay4u",
          isDirectFile: !primary.isHls,
          imdb: imdbId,
          basePage: matchedBasePage,
          isSeries: isSeries,
          season: s,
          episode: e,
          episodes: epsList.length ? epsList : (isSeries ? [1,2,3,4,5,6,7,8] : []),
          m3u8: primary.url,
          streamList: streams,
          ref: primary.ref || fUrl
        };
        stCacheSet(cacheKey, out);
        stKvPut(cacheKey, out);
        return out;
      }
    }
    return { found: false, imdb: imdbId, isSeries: isSeries, season: s, episode: e };
  }

  function loadHlsScript() {
    return new Promise(function(resolve) {
      if (window.Hls) return resolve(true);
      const sc = document.createElement("script");
      sc.src = "https://cdn.jsdelivr.net/npm/hls.js@1.5.15/dist/hls.min.js";
      sc.onload = function() { resolve(Boolean(window.Hls)); };
      sc.onerror = function() { resolve(false); };
      document.head.appendChild(sc);
    });
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return "00:00";
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(s).padStart(2, "0");
    return h > 0 ? (h + ":" + mm + ":" + ss) : (mm + ":" + ss);
  }

  function rewriteM3u8InJs(text, baseUrl, ref, segBase) {
    const isMaster = /#EXT-X-STREAM-INF/i.test(text);
    const lines = text.split(/\r?\n/);
    const out = [];

    function toAbs(rel) {
      try { return new URL(rel, baseUrl).href; } catch (_) { return rel; }
    }
    function wrapSeg(absUrl) {
      return segBase + "/seg?u=" + encodeURIComponent(absUrl) + "&ref=" + encodeURIComponent(ref || "");
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) { out.push(""); continue; }
      if (line.indexOf("#") === 0) {
        if (line.indexOf('URI="') !== -1) {
          const isKeyOrMap = /^#EXT-X-(?:KEY|MAP)/i.test(line);
          out.push(line.replace(/URI="([^"]+)"/g, function(_, u) {
            const abs = toAbs(u);
            return 'URI="' + (isKeyOrMap ? wrapSeg(abs) : abs) + '"';
          }));
        } else {
          out.push(line);
        }
      } else {
        const abs = toAbs(line);
        out.push(isMaster ? abs : wrapSeg(abs));
      }
    }
    return out.join("\n");
  }

  let fsListener = null;

  function closeStreamPlayer() {
    try {
      if (fsListener) {
        document.removeEventListener("fullscreenchange", fsListener);
        document.removeEventListener("webkitfullscreenchange", fsListener);
        fsListener = null;
      }
      if (document.fullscreenElement) document.exitFullscreen().catch(function(){});
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
      if (hlsInst) { hlsInst.destroy(); hlsInst = null; }
      const v = document.getElementById("holoStreamVid");
      if (v) { v.pause(); v.removeAttribute("src"); v.load(); }
      const m = document.getElementById("holoStreamModal");
      if (m) m.remove();
    } catch (_) {}
  }

  function enterLandscapeFullscreen(stageEl) {
    try {
      if (stageEl.requestFullscreen) stageEl.requestFullscreen().catch(function(){});
      else if (stageEl.webkitRequestFullscreen) stageEl.webkitRequestFullscreen();
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock("landscape").catch(function(){});
      }
    } catch (_) {}
  }

  function openStreamPlayer(meta, title) {
    closeStreamPlayer();

    const localProxyBase = (window.AndroidBridge && window.AndroidBridge.getProxyBase) ? window.AndroidBridge.getProxyBase() : "";
    const streamList = (Array.isArray(meta.streamList) && meta.streamList.length)
      ? meta.streamList.slice()
      : [{ url: meta.m3u8, ref: meta.ref || (HP_BASE + "/"), isHls: !meta.isDirectFile }];
    let streamIdx = 0;

    let isHls = Boolean(streamList[0].isHls);
    let activeUrl = streamList[0].url;
    let streamRef = streamList[0].ref || (HP_BASE + "/");

    const epTag = meta.isSeries ? (" • S" + meta.season + " EP " + meta.episode) : " • HD";
    const fullTitle = title + epTag;

    const ov = document.createElement("div");
    ov.id = "holoStreamModal";
    ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:#000;display:flex;flex-direction:column;user-select:none;-webkit-user-select:none;";

    ov.innerHTML =
      '<div id="holoStage" style="position:relative;flex:1;width:100%;height:100%;background:#000;overflow:hidden;display:flex;align-items:center;justify-content:center;">' +
        '<video id="holoStreamVid" playsinline autoplay style="width:100%;height:100%;object-fit:contain;background:#000;"></video>' +
        '<div id="holoDimmer" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:2;"></div>' +
        '<div id="holoTouchLayer" style="position:absolute;inset:0;z-index:3;touch-action:none;"></div>' +

        '<div id="holoCenterMsg" style="position:absolute;z-index:6;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;text-align:center;">' +
          '<div style="width:34px;height:34px;border:3px solid rgba(255,255,255,0.25);border-top-color:#fff;border-radius:50%;animation:sp 0.7s linear infinite;"></div>' +
          '<div id="holoLoadTxt" style="color:#fff;font-size:12px;font-weight:700;text-shadow:0 1px 4px #000;">Starting HD Stream...</div>' +
        '</div>' +

        '<div id="holoOsd" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:7;pointer-events:none;background:rgba(15,23,42,0.85);color:#fff;padding:10px 16px;border-radius:12px;font-weight:800;font-size:14px;display:none;min-width:140px;text-align:center;backdrop-filter:blur(6px);">' +
          '<div id="holoOsdTxt">🔊 100%</div>' +
          '<div id="holoOsdBarWrap" style="margin-top:6px;height:5px;background:rgba(255,255,255,0.25);border-radius:99px;overflow:hidden;"><div id="holoOsdBar" style="height:100%;width:100%;background:#22c55e;"></div></div>' +
        '</div>' +

        '<button id="holoUnlockBtn" style="position:absolute;top:16px;left:16px;z-index:9;display:none;background:rgba(15,23,42,0.8);color:#fff;border:1px solid rgba(255,255,255,0.35);border-radius:10px;padding:8px 13px;font-weight:800;font-size:12px;">🔓 Unlock</button>' +

        '<div id="holoTopBar" style="position:absolute;top:0;left:0;right:0;z-index:8;padding:10px 12px;background:linear-gradient(180deg,rgba(0,0,0,0.82),transparent);display:flex;align-items:center;justify-content:space-between;gap:8px;transition:opacity 0.2s;">' +
          '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
            '<button id="holoStClose" style="background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:6px 11px;font-weight:800;font-size:13px;">←</button>' +
            '<div style="color:#fff;font-weight:800;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + sEsc(fullTitle) + '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
            '<button id="holoTurboBtn" style="background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:5px 9px;font-weight:800;font-size:11px;">⚡100%</button>' +
            '<button id="holoCcBtn" style="background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:5px 9px;font-weight:800;font-size:11px;">CC Off</button>' +
            '<button id="holoQualBtn" style="display:none;background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:5px 9px;font-weight:800;font-size:11px;">Auto</button>' +
            '<button id="holoAudBtn" style="display:none;background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:5px 9px;font-weight:800;font-size:11px;">Audio</button>' +
            '<button id="holoExtBtn" style="background:#16a34a;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-weight:800;font-size:11px;">MX/VLC</button>' +
          '</div>' +
        '</div>' +

        '<div id="holoMidBar" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:8;display:flex;align-items:center;gap:26px;transition:opacity 0.2s;">' +
          '<button id="holoRwBtn" style="background:rgba(0,0,0,0.55);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:50%;width:46px;height:46px;font-weight:800;font-size:13px;">-10s</button>' +
          '<button id="holoPlayBtn" style="background:rgba(0,0,0,0.68);color:#fff;border:2px solid #fff;border-radius:50%;width:58px;height:58px;font-weight:800;font-size:22px;">❚❚</button>' +
          '<button id="holoFwBtn" style="background:rgba(0,0,0,0.55);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:50%;width:46px;height:46px;font-weight:800;font-size:13px;">+10s</button>' +
        '</div>' +

        '<div id="holoBotBar" style="position:absolute;bottom:0;left:0;right:0;z-index:8;padding:10px 12px 14px;background:linear-gradient(0deg,rgba(0,0,0,0.88),transparent);transition:opacity 0.2s;">' +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">' +
            '<span id="holoCurT" style="color:#fff;font-size:11px;font-weight:700;min-width:38px;">00:00</span>' +
            '<input id="holoSeek" type="range" min="0" max="1000" value="0" style="flex:1;accent-color:#22c55e;height:4px;">' +
            '<span id="holoDurT" style="color:#cbd5e1;font-size:11px;font-weight:700;min-width:38px;text-align:right;">00:00</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
            '<div style="display:flex;align-items:center;gap:6px;">' +
              '<button id="holoLockBtn" style="background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:6px 9px;font-weight:800;font-size:12px;">🔒</button>' +
              '<button id="holoSpdBtn" style="background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:6px 9px;font-weight:800;font-size:11px;">1x</button>' +
              '<button id="holoFitBtn" style="background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:6px 9px;font-weight:800;font-size:11px;">Fit</button>' +
            '</div>' +
            '<div style="color:rgba(255,255,255,0.65);font-size:10px;font-weight:700;">☀ Left • 🔊 Right</div>' +
            '<button id="holoFsBtn" style="background:#fff;color:#0f172a;border:none;border-radius:8px;padding:6px 11px;font-weight:800;font-size:12px;">⛶ Full</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(ov);

    const stage = document.getElementById("holoStage");
    enterLandscapeFullscreen(stage);

    let enteredFs = false;
    fsListener = function() {
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (isFs) enteredFs = true;
      else if (enteredFs) closeStreamPlayer();
    };
    document.addEventListener("fullscreenchange", fsListener);
    document.addEventListener("webkitfullscreenchange", fsListener);

    const vid = document.getElementById("holoStreamVid");
    const dimmer = document.getElementById("holoDimmer");
    const touchLayer = document.getElementById("holoTouchLayer");
    const centerMsg = document.getElementById("holoCenterMsg");
    const osd = document.getElementById("holoOsd");
    const osdTxt = document.getElementById("holoOsdTxt");
    const osdBarWrap = document.getElementById("holoOsdBarWrap");
    const osdBar = document.getElementById("holoOsdBar");
    const topBar = document.getElementById("holoTopBar");
    const midBar = document.getElementById("holoMidBar");
    const botBar = document.getElementById("holoBotBar");
    const unlockBtn = document.getElementById("holoUnlockBtn");
    const playBtn = document.getElementById("holoPlayBtn");
    const seekEl = document.getElementById("holoSeek");
    const curTEl = document.getElementById("holoCurT");
    const durTEl = document.getElementById("holoDurT");
    const qualBtn = document.getElementById("holoQualBtn");
    const audBtn = document.getElementById("holoAudBtn");
    const turboBtn = document.getElementById("holoTurboBtn");
    const ccBtn = document.getElementById("holoCcBtn");

    let corsReady = Boolean(isHls);
    let directUrls = (meta.fallbackUrls && meta.fallbackUrls.length) ? meta.fallbackUrls.slice() : [activeUrl];
    let directIdx = 0;
    let directTriedProxy = false;

    if (isHls) vid.crossOrigin = "anonymous";

    let audioCtx = null, gainNode = null, turboIdx = 0;
    const turboLevels = [1.0, 1.5, 2.0, 3.0];
    function ensureAudioBoost() {
      if (!corsReady) return false;
      if (gainNode) return true;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        audioCtx = new AC();
        const src = audioCtx.createMediaElementSource(vid);
        gainNode = audioCtx.createGain();
        gainNode.gain.value = 1.0;
        const comp = audioCtx.createDynamicsCompressor();
        comp.threshold.value = -6;
        comp.ratio.value = 8;
        src.connect(gainNode);
        gainNode.connect(comp);
        comp.connect(audioCtx.destination);
        return true;
      } catch (_) { return false; }
    }
    turboBtn.onclick = function() {
      if (!corsReady) {
        vid.muted = false;
        vid.volume = 1.0;
        showOsd("🔊 100% Max");
        setControls(true);
        return;
      }
      turboIdx = (turboIdx + 1) % turboLevels.length;
      const g = turboLevels[turboIdx];
      if (ensureAudioBoost()) {
        if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(function(){});
        gainNode.gain.value = g;
        vid.muted = false;
      } else {
        turboIdx = 0;
        showOsd("🔊 100% Max");
        setControls(true);
        return;
      }
      const pct = Math.round(g * 100);
      turboBtn.textContent = (pct > 100 ? "🔥" : "⚡") + pct + "%";
      turboBtn.style.background = pct > 100 ? "#16a34a" : "rgba(255,255,255,0.16)";
      showOsd((pct > 100 ? "🔥 Turbo Sound " : "🔊 Sound ") + pct + "%", Math.min(100, Math.round((pct / 300) * 100)));
      setControls(true);
    };

    let ccTrackIdx = -1;
    function applyCaptionOff() {
      try {
        if (hlsInst) hlsInst.subtitleTrack = -1;
        if (vid.textTracks) {
          for (let i = 0; i < vid.textTracks.length; i++) vid.textTracks[i].mode = "disabled";
        }
      } catch (_) {}
    }
    vid.addEventListener("loadedmetadata", applyCaptionOff);
    ccBtn.onclick = function() {
      const hlsSubs = (hlsInst && hlsInst.subtitleTracks) ? hlsInst.subtitleTracks : [];
      const nativeSubs = vid.textTracks ? Array.from(vid.textTracks) : [];
      const total = hlsSubs.length || nativeSubs.length;
      if (!total) {
        showOsd("💬 No Captions Available");
        setControls(true);
        return;
      }
      ccTrackIdx++;
      if (ccTrackIdx >= total) ccTrackIdx = -1;
      if (ccTrackIdx === -1) {
        applyCaptionOff();
        ccBtn.textContent = "CC Off";
        ccBtn.style.background = "rgba(255,255,255,0.16)";
        showOsd("💬 Captions: OFF");
      } else {
        if (hlsSubs.length) {
          hlsInst.subtitleTrack = ccTrackIdx;
          const nm = (hlsSubs[ccTrackIdx].name || hlsSubs[ccTrackIdx].lang || ("CC " + (ccTrackIdx + 1))).slice(0, 8);
          ccBtn.textContent = "CC: " + nm;
          showOsd("💬 Captions: " + nm);
        } else {
          nativeSubs.forEach(function(t, idx) { t.mode = (idx === ccTrackIdx) ? "showing" : "disabled"; });
          const nm = (nativeSubs[ccTrackIdx].label || nativeSubs[ccTrackIdx].language || ("CC " + (ccTrackIdx + 1))).slice(0, 8);
          ccBtn.textContent = "CC: " + nm;
          showOsd("💬 Captions: " + nm);
        }
        ccBtn.style.background = "#16a34a";
      }
      setControls(true);
    };

    let brightness = 1.0;
    let locked = false;
    let controlsVisible = true;
    let hideTimer = null;
    let osdTimer = null;
    let seeking = false;
    let spdIdx = 0;
    const speeds = [1, 1.25, 1.5, 2, 0.75];
    let fitIdx = 0;
    const fits = [
      { label: "Fit", val: "contain" },
      { label: "Fill", val: "cover" },
      { label: "Stretch", val: "fill" }
    ];

    let useWorkerSeg = !localProxyBase;
    let mediaRecoveryCount = 0;

    function getExtPlayUrl() {
      if (!isHls) return (directUrls[directIdx] || activeUrl);
      const base = localProxyBase || ST_API;
      return base + "/hls?u=" + encodeURIComponent(activeUrl) + "&ref=" + encodeURIComponent(streamRef);
    }

    function showOsd(text, pct) {
      osdTxt.textContent = text;
      if (typeof pct === "number") {
        osdBarWrap.style.display = "block";
        osdBar.style.width = Math.max(0, Math.min(100, pct)) + "%";
      } else {
        osdBarWrap.style.display = "none";
      }
      osd.style.display = "block";
      clearTimeout(osdTimer);
      osdTimer = setTimeout(function() { osd.style.display = "none"; }, 950);
    }

    function setControls(vis) {
      controlsVisible = vis;
      const op = (vis && !locked) ? "1" : "0";
      const pe = (vis && !locked) ? "auto" : "none";
      [topBar, midBar, botBar].forEach(function(el) {
        el.style.opacity = op;
        el.style.pointerEvents = pe;
      });
      clearTimeout(hideTimer);
      if (vis && !locked && !vid.paused) {
        hideTimer = setTimeout(function() { setControls(false); }, 3500);
      }
    }

    function openExternalPlayer() {
      try { vid.pause(); } catch (_) {}
      const eu = getExtPlayUrl();
      if (window.AndroidBridge && window.AndroidBridge.playDirectVideo) {
        window.AndroidBridge.playDirectVideo(eu, fullTitle);
      } else if (window.AndroidBridge) {
        window.AndroidBridge.openExternal(eu);
      }
    }

    function showCodecFallback(reason) {
      midBar.style.display = "none";
      centerMsg.style.pointerEvents = "auto";
      centerMsg.style.display = "flex";
      centerMsg.innerHTML =
        '<div style="background:rgba(15,23,42,0.92);border:1px solid rgba(255,255,255,0.2);padding:16px 18px;border-radius:14px;max-width:300px;">' +
          '<div style="color:#fff;font-weight:800;font-size:14px;margin-bottom:6px;">Stream Playback Issue</div>' +
          '<div style="color:#cbd5e1;font-size:12px;margin-bottom:8px;line-height:1.4;">Is format ke liye MX Player / VLC best chalta hai, ya Retry dabao.</div>' +
          (reason ? '<div style="color:#94a3b8;font-size:10px;margin-bottom:10px;word-break:break-all;">' + sEsc(reason) + '</div>' : '') +
          '<div style="display:flex;gap:8px;">' +
            '<button id="holoErrRetry" style="flex:1;background:#334155;color:#fff;border:none;border-radius:10px;padding:10px;font-weight:800;font-size:12px;">↻ Retry</button>' +
            '<button id="holoErrMx" style="flex:1.4;background:#16a34a;color:#fff;border:none;border-radius:10px;padding:10px;font-weight:800;font-size:12px;">▶ MX / VLC</button>' +
          '</div>' +
        '</div>';
      const eb = document.getElementById("holoErrMx");
      if (eb) eb.onclick = openExternalPlayer;
      const rb = document.getElementById("holoErrRetry");
      if (rb) rb.onclick = function() {
        useWorkerSeg = true;
        midBar.style.display = "flex";
        centerMsg.style.pointerEvents = "none";
        centerMsg.innerHTML = '<div style="width:34px;height:34px;border:3px solid rgba(255,255,255,0.25);border-top-color:#fff;border-radius:50%;animation:sp 0.7s linear infinite;"></div><div style="color:#fff;font-size:12px;font-weight:700;">Retrying via HD Relay...</div>';
        startHlsPlayback();
      };
    }

    document.getElementById("holoStClose").onclick = closeStreamPlayer;
    document.getElementById("holoExtBtn").onclick = openExternalPlayer;

    playBtn.onclick = function() {
      if (vid.paused) vid.play().catch(function(){});
      else vid.pause();
      setControls(true);
    };
    document.getElementById("holoRwBtn").onclick = function() {
      vid.currentTime = Math.max(0, (vid.currentTime || 0) - 10);
      showOsd("⏪ -10s");
      setControls(true);
    };
    document.getElementById("holoFwBtn").onclick = function() {
      vid.currentTime = Math.min(vid.duration || 99999, (vid.currentTime || 0) + 10);
      showOsd("⏩ +10s");
      setControls(true);
    };
    document.getElementById("holoSpdBtn").onclick = function() {
      spdIdx = (spdIdx + 1) % speeds.length;
      vid.playbackRate = speeds[spdIdx];
      this.textContent = speeds[spdIdx] + "x";
      showOsd("⚡ Speed " + speeds[spdIdx] + "x");
      setControls(true);
    };
    document.getElementById("holoFitBtn").onclick = function() {
      fitIdx = (fitIdx + 1) % fits.length;
      vid.style.objectFit = fits[fitIdx].val;
      this.textContent = fits[fitIdx].label;
      showOsd("📐 " + fits[fitIdx].label);
      setControls(true);
    };

    let unlockHideTimer = null;
    function showUnlockBriefly() {
      unlockBtn.style.display = "block";
      clearTimeout(unlockHideTimer);
      unlockHideTimer = setTimeout(function() { unlockBtn.style.display = "none"; }, 2200);
    }
    document.getElementById("holoLockBtn").onclick = function() {
      locked = true;
      setControls(false);
      showUnlockBriefly();
      showOsd("🔒 Screen Locked");
    };
    unlockBtn.onclick = function() {
      locked = false;
      clearTimeout(unlockHideTimer);
      unlockBtn.style.display = "none";
      setControls(true);
      showOsd("🔓 Unlocked");
    };

    document.getElementById("holoFsBtn").onclick = function() {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen().catch(function(){});
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else {
        enterLandscapeFullscreen(stage);
      }
      setControls(true);
    };

    seekEl.oninput = function() {
      seeking = true;
      if (vid.duration) {
        const t = (parseInt(this.value, 10) / 1000) * vid.duration;
        curTEl.textContent = fmtTime(t);
      }
    };
    seekEl.onchange = function() {
      if (vid.duration) vid.currentTime = (parseInt(this.value, 10) / 1000) * vid.duration;
      seeking = false;
      setControls(true);
    };

    let tStartX = 0, tStartY = 0, tStartVal = 0, tMode = "", lastTapTime = 0, singleTapTimer = null;
    touchLayer.addEventListener("touchstart", function(e) {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      tStartX = t.clientX;
      tStartY = t.clientY;
      tMode = "";
      if (locked) return;
      const rect = stage.getBoundingClientRect();
      const isLeftSide = (tStartX - rect.left < rect.width / 2);
      if (isLeftSide) {
        tStartVal = (window.AndroidBridge && window.AndroidBridge.getSystemBrightness) ? Number(window.AndroidBridge.getSystemBrightness()) : brightness;
      } else {
        tStartVal = (window.AndroidBridge && window.AndroidBridge.getSystemVolume) ? Number(window.AndroidBridge.getSystemVolume()) : (vid.muted ? 0 : vid.volume);
      }
    }, { passive: true });

    touchLayer.addEventListener("touchmove", function(e) {
      if (locked || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - tStartX;
      const dy = tStartY - t.clientY;
      if (!tMode && Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        const rect = stage.getBoundingClientRect();
        tMode = (tStartX - rect.left < rect.width / 2) ? "bright" : "vol";
      }
      if (!tMode) return;
      const delta = dy / 220;
      if (tMode === "bright") {
        brightness = Math.max(0.05, Math.min(1.0, tStartVal + delta));
        const pct = Math.round(brightness * 100);
        if (window.AndroidBridge && window.AndroidBridge.setSystemBrightness) {
          window.AndroidBridge.setSystemBrightness(brightness);
          dimmer.style.opacity = "0";
        } else {
          dimmer.style.opacity = String(Math.max(0, 1 - brightness).toFixed(2));
        }
        showOsd("☀️ Brightness " + pct + "%", pct);
      } else if (tMode === "vol") {
        const nv = Math.max(0, Math.min(1, tStartVal + delta));
        const pct = Math.round(nv * 100);
        if (window.AndroidBridge && window.AndroidBridge.setSystemVolume) {
          window.AndroidBridge.setSystemVolume(nv);
          vid.muted = false;
          vid.volume = 1.0;
        } else {
          vid.muted = (nv === 0);
          vid.volume = nv;
        }
        showOsd((pct === 0 ? "🔇" : "🔊") + " Volume " + pct + "%", pct);
      }
    }, { passive: true });

    touchLayer.addEventListener("touchend", function() {
      if (tMode) { tMode = ""; return; }
      if (locked) {
        if (unlockBtn.style.display === "block") {
          clearTimeout(unlockHideTimer);
          unlockBtn.style.display = "none";
        } else {
          showUnlockBriefly();
        }
        return;
      }
      const now = Date.now();
      const rect = stage.getBoundingClientRect();
      const relX = (tStartX - rect.left) / (rect.width || 1);
      if (now - lastTapTime < 280) {
        clearTimeout(singleTapTimer);
        lastTapTime = 0;
        if (relX < 0.35) {
          vid.currentTime = Math.max(0, (vid.currentTime || 0) - 10);
          showOsd("⏪ -10s");
        } else if (relX > 0.65) {
          vid.currentTime = Math.min(vid.duration || 99999, (vid.currentTime || 0) + 10);
          showOsd("⏩ +10s");
        } else {
          if (vid.paused) vid.play().catch(function(){});
          else vid.pause();
        }
      } else {
        lastTapTime = now;
        singleTapTimer = setTimeout(function() {
          setControls(!controlsVisible);
        }, 280);
      }
    });

    vid.addEventListener("playing", function() {
      centerMsg.style.display = "none";
      midBar.style.display = "flex";
      playBtn.textContent = "❚❚";
      setControls(true);
    });
    vid.addEventListener("pause", function() {
      playBtn.textContent = "▶";
      setControls(true);
    });
    vid.addEventListener("waiting", function() {
      centerMsg.style.pointerEvents = "none";
      centerMsg.style.display = "flex";
    });
    vid.addEventListener("timeupdate", function() {
      if (!seeking && vid.duration) {
        curTEl.textContent = fmtTime(vid.currentTime);
        durTEl.textContent = fmtTime(vid.duration);
        seekEl.value = String(Math.round((vid.currentTime / vid.duration) * 1000));
      }
    });
    vid.addEventListener("error", function() {
      if (!isHls) {
        if (directTriedProxy && corsReady) {
          corsReady = false;
          vid.removeAttribute("crossorigin");
          vid.src = directUrls[directIdx] || activeUrl;
          vid.play().catch(function(){});
          return;
        }
        if (directIdx + 1 < directUrls.length) {
          directIdx++;
          directTriedProxy = false;
          showOsd("↻ Trying next server...");
          startHlsPlayback();
          return;
        }
      }
      if (tryNextServer()) return;
      const code = vid.error ? ("media_err_" + vid.error.code) : "video_err";
      showCodecFallback(code);
    });

    function tryNextServer() {
      if (streamIdx + 1 < streamList.length) {
        streamIdx++;
        const nxt = streamList[streamIdx];
        isHls = Boolean(nxt.isHls);
        activeUrl = nxt.url;
        streamRef = nxt.ref || (HP_BASE + "/");
        useWorkerSeg = !localProxyBase;
        mediaRecoveryCount = 0;
        const lt = document.getElementById("holoLoadTxt");
        if (lt) lt.textContent = "Auto-switching to Server " + (streamIdx + 1) + "...";
        startHlsPlayback();
        return true;
      }
      return false;
    }

    function makePlaylistLoader(segBase) {
      return function HoloPlaylistLoader() {
        this.aborted = false;
        this.destroy = function() { this.aborted = true; };
        this.abort = function() { this.aborted = true; };
        this.load = function(context, config, callbacks) {
          const self = this;
          const start = performance.now();
          const url = context.url;
          (async function() {
            let res = await phoneGet(url, streamRef, 9000);
            if (self.aborted) return;
            let text = (res && res.ok && res.text) ? res.text : "";
            let finalUrl = (res && res.finalUrl) ? res.finalUrl : url;

            if (!text || text.indexOf("#EXTM3U") === -1) {
              const res2 = await phoneGet(url, "", 8000);
              if (self.aborted) return;
              if (res2 && res2.ok && res2.text && res2.text.indexOf("#EXTM3U") !== -1) {
                text = res2.text;
                finalUrl = res2.finalUrl || url;
              }
            }

            if (!text || text.indexOf("#EXTM3U") === -1) {
              try {
                const wr = await fetch(ST_API + "/raw_hls?u=" + encodeURIComponent(url) + "&ref=" + encodeURIComponent(streamRef));
                if (wr.ok) {
                  const wt = await wr.text();
                  if (wt.indexOf("#EXTM3U") !== -1) text = wt;
                }
              } catch (_) {}
            }
            if (self.aborted) return;

            if (!text || text.indexOf("#EXTM3U") === -1) {
              callbacks.onError({ code: (res && res.status) || 502, text: "Invalid M3U8" }, context, null, { url: finalUrl });
              return;
            }

            const rewritten = rewriteM3u8InJs(text, finalUrl, streamRef, segBase);
            const now = performance.now();
            const stats = {
              aborted: false,
              loaded: rewritten.length,
              total: rewritten.length,
              chunkCount: 1,
              bwEstimate: 0,
              loading: { start: start, first: now, end: now },
              parsing: { start: 0, end: 0 },
              buffering: { start: 0, first: 0, end: 0 }
            };
            callbacks.onSuccess({ url: finalUrl, data: rewritten }, stats, context, null);
          })();
        };
      };
    }

    async function startHlsPlayback() {
      if (hlsInst) { try { hlsInst.destroy(); } catch (_) {} hlsInst = null; }

      if (!isHls) {
        const curU = directUrls[directIdx] || activeUrl;
        if (localProxyBase && !directTriedProxy) {
          directTriedProxy = true;
          corsReady = true;
          vid.crossOrigin = "anonymous";
          vid.src = localProxyBase + "/seg?u=" + encodeURIComponent(curU) + "&ref=";
        } else {
          corsReady = false;
          vid.removeAttribute("crossorigin");
          vid.src = curU;
        }
        vid.play().catch(function(){});
        return;
      }

      corsReady = true;
      vid.crossOrigin = "anonymous";
      const hasHls = await loadHlsScript();
      if (hasHls && window.Hls && window.Hls.isSupported()) {
        const segBase = useWorkerSeg ? ST_API : localProxyBase;
        hlsInst = new window.Hls({
          enableWorker: false,
          maxBufferLength: 30,
          fragLoadingTimeOut: 15000,
          manifestLoadingTimeOut: 15000,
          pLoader: makePlaylistLoader(segBase)
        });
        hlsInst.loadSource(activeUrl);
        hlsInst.attachMedia(vid);

        hlsInst.on(window.Hls.Events.MANIFEST_PARSED, function(_, data) {
          const lvls = (data && data.levels) || [];
          if (lvls.length > 1) {
            qualBtn.style.display = "inline-block";
            let qIdx = -1;
            qualBtn.onclick = function() {
              qIdx++;
              if (qIdx >= lvls.length) qIdx = -1;
              hlsInst.currentLevel = qIdx;
              const lbl = qIdx === -1 ? "Auto" : ((lvls[qIdx].height || "HD") + "p");
              qualBtn.textContent = lbl;
              showOsd("📺 Quality: " + lbl);
            };
          }
          applyCaptionOff();
          vid.play().catch(function(){});
        });

        hlsInst.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, function(_, data) {
          const trks = (data && data.audioTracks) || [];
          if (trks.length > 1) {
            audBtn.style.display = "inline-block";
            audBtn.onclick = function() {
              const nxt = (hlsInst.audioTrack + 1) % trks.length;
              hlsInst.audioTrack = nxt;
              const nm = (trks[nxt].name || trks[nxt].lang || ("Track " + (nxt + 1))).slice(0, 10);
              audBtn.textContent = nm;
              showOsd("🎧 Audio: " + nm);
            };
          }
        });

        hlsInst.on(window.Hls.Events.ERROR, function(_, err) {
          if (!err || !err.fatal) return;
          if (err.type === window.Hls.ErrorTypes.NETWORK_ERROR && !useWorkerSeg) {
            useWorkerSeg = true;
            const lt = document.getElementById("holoLoadTxt");
            if (lt) lt.textContent = "Switching to HD Cloud Relay...";
            startHlsPlayback();
            return;
          }
          if (err.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryCount < 2) {
            mediaRecoveryCount++;
            hlsInst.recoverMediaError();
            return;
          }
          if (tryNextServer()) return;
          showCodecFallback((err.type || "") + ":" + (err.details || "fatal"));
        });
        return;
      }

      vid.src = getExtPlayUrl();
      vid.play().catch(function(){});
    }

    startHlsPlayback();
  }

  // Extract per-episode verified direct video links ONLY (for series like Dark that list EP 1, EP 2... on the page)
  function findDirectEpisodesOnPage() {
    const cards = Array.from(document.querySelectorAll("#dlSection .q-card"));
    const epMap = {};
    for (const card of cards) {
      const pill = card.querySelector(".q-pill");
      const pillTxt = pill ? (pill.textContent || "").trim() : "";
      const mEp = pillTxt.match(/^EP\s*0?(\d{1,3})$/i);
      if (!mEp) continue;
      const epNum = parseInt(mEp[1], 10);
      const btns = Array.from(card.querySelectorAll(".dl-btn"));
      const urls = [];
      for (const b of btns) {
        if (/zip/i.test(b.textContent || "")) continue;
        const oc = b.getAttribute("onclick") || "";
        const um = oc.match(/openExternal\(['"](https?:\/\/[^'"]+)['"]\)/);
        if (um && !/\.zip(?:\?|$)|storage\.googleapis\.com/i.test(um[1])) urls.push(um[1]);
      }
      if (urls.length) epMap[epNum] = urls;
    }
    const nums = Object.keys(epMap).map(Number).sort(function(a, b) { return a - b; });
    return { nums: nums, map: epMap };
  }

  // Extract single-movie verified direct video links ONLY (NEVER picks season .zip packs!)
  function findAllPlayableMovieFallbacks(isSeries) {
    if (isSeries) return [];
    const cards = Array.from(document.querySelectorAll("#dlSection .q-card"));
    const cands = [];
    const seen = new Set();
    for (const card of cards) {
      const cardTxt = (card.textContent || "").toLowerCase();
      if (/\b(?:zip|pack|batch|complete|all\s*episodes)\b/.test(cardTxt)) continue;
      const isHevc = /\b(?:hevc|x265|10bit|4k|2160p)\b/.test(cardTxt);
      const isX264 = /\bx264\b/.test(cardTxt);
      const is480or720 = /\b(?:480p|720p)\b/.test(cardTxt);
      const btns = Array.from(card.querySelectorAll(".dl-btn"));
      for (const b of btns) {
        if (/zip/i.test(b.textContent || "")) continue;
        const oc = b.getAttribute("onclick") || "";
        const m = oc.match(/openExternal\(['"](https?:\/\/[^'"]+)['"]\)/);
        if (!m) continue;
        const u = m[1];
        if (seen.has(u) || /\.zip(?:\?|$)|storage\.googleapis\.com/i.test(u)) continue;
        seen.add(u);
        const score = (isHevc ? 30 : 0) + (isX264 ? 0 : 10) + (is480or720 ? 0 : 6) + (/pixeldrain/i.test(u) ? 0 : 4);
        cands.push({ url: u, score: score });
      }
    }
    cands.sort(function(a, b) { return a.score - b.score; });
    return cands.map(function(c) { return c.url; });
  }

  function renderDirectSeriesCard(slot, epData, season, selectedEp, title) {
    const ep = epData.map[selectedEp] ? selectedEp : epData.nums[0];
    const urls = epData.map[ep] || [];
    const fbMeta = {
      found: true,
      source: "direct-ep",
      isDirectFile: true,
      isSeries: true,
      season: season,
      episode: ep,
      episodes: epData.nums,
      m3u8: urls[0],
      fallbackUrls: urls,
      ref: ""
    };
    activeStreamMeta = fbMeta;

    const epBar = '<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;margin-bottom:8px;">' +
      epData.nums.slice(0, 30).map(function(n) {
        const act = n === ep;
        return '<button data-dep="' + n + '" style="flex-shrink:0;border:1px solid ' + (act ? '#0f172a' : '#cbd5e1') + ';background:' + (act ? '#0f172a' : '#fff') + ';color:' + (act ? '#fff' : '#0f172a') + ';border-radius:8px;padding:5px 10px;font-size:12px;font-weight:800;">EP ' + n + '</button>';
      }).join("") + '</div>';

    slot.innerHTML =
      '<div style="margin-bottom:14px;padding:12px;border-radius:14px;background:#ffffff;border:1.5px solid #0f172a;box-shadow:0 2px 6px rgba(15,23,42,0.05);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
          '<span style="font-weight:800;font-size:13px;color:#0f172a;">🎬 Online Watch Ready</span>' +
          '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;background:#ecfdf5;color:#047857;">DIRECT EP STREAM</span>' +
        '</div>' +
        epBar +
        '<button id="holoWatchNowBtn" style="width:100%;border:none;border-radius:10px;padding:11px;background:#0f172a;color:#fff;font-weight:800;font-size:13px;cursor:pointer;">▶ Watch S' + season + ' EP ' + ep + ' Online</button>' +
      '</div>';

    document.getElementById("holoWatchNowBtn").onclick = function() {
      openStreamPlayer(activeStreamMeta, title);
    };
    slot.querySelectorAll("button[data-dep]").forEach(function(b) {
      b.onclick = function() {
        renderDirectSeriesCard(slot, epData, season, parseInt(b.getAttribute("data-dep"), 10), title);
      };
    });
  }

  function renderStreamCard(slot, meta, title, waitRetryDone) {
    activeStreamMeta = meta;
    const isSeries = Boolean((meta && meta.isSeries) || detectIsSeriesTitle(title, 0));
    const season = (meta && meta.season) || (parseInt((title.match(/\b(?:season|s)\s*0?(\d{1,2})\b/i) || [])[1] || "1", 10) || 1);

    if (!meta || !meta.found) {
      // 1. For Series: build EP 1 | EP 2 | ... card ONLY from real per-episode links (NEVER from .zip season packs!)
      if (isSeries) {
        const epData = findDirectEpisodesOnPage();
        if (epData.nums.length > 0) {
          renderDirectSeriesCard(slot, epData, season, epData.nums[0], title);
          return;
        }
      } else {
        // 2. For Single Movies: safe non-zip direct movie fallback
        const mvUrls = findAllPlayableMovieFallbacks(false);
        if (mvUrls.length > 0) {
          const fbMeta = { found: true, isDirectFile: true, isSeries: false, m3u8: mvUrls[0], fallbackUrls: mvUrls, ref: "" };
          activeStreamMeta = fbMeta;
          slot.innerHTML =
            '<div style="margin-bottom:14px;padding:12px;border-radius:14px;background:#ffffff;border:1.5px solid #0f172a;box-shadow:0 2px 6px rgba(15,23,42,0.05);">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
                '<span style="font-weight:800;font-size:13px;color:#0f172a;">🎬 Direct HD Stream Ready</span>' +
                '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;background:#ecfdf5;color:#047857;">DIRECT PLAY</span>' +
              '</div>' +
              '<button id="holoWatchNowBtn" style="width:100%;border:none;border-radius:10px;padding:11px;background:#0f172a;color:#fff;font-weight:800;font-size:13px;cursor:pointer;">▶ Watch Direct HD Stream</button>' +
            '</div>';
          document.getElementById("holoWatchNowBtn").onclick = function() {
            openStreamPlayer(activeStreamMeta, title);
          };
          return;
        }
      }

      slot.innerHTML =
        '<div style="margin-bottom:14px;padding:10px 12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#64748b;font-weight:700;">' +
          '<span>🎬 Online Stream</span><span id="holoStFallbackTxt">' + (waitRetryDone ? (isSeries ? 'Season Pack Download Below' : 'Direct Download Only') : 'Checking streams...') + '</span>' +
        '</div>';

      if (!waitRetryDone) {
        setTimeout(function() {
          if (document.body.contains(slot)) renderStreamCard(slot, meta, title, true);
        }, 3000);
      }
      return;
    }

    let epBar = "";
    if (meta.isSeries) {
      const eps = (Array.isArray(meta.episodes) && meta.episodes.length) ? meta.episodes : [1,2,3,4,5,6,7,8];
      epBar = '<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;margin-bottom:8px;">' +
        eps.slice(0, 30).map(function(ep) {
          const act = ep === meta.episode;
          return '<button data-ep="' + ep + '" style="flex-shrink:0;border:1px solid ' + (act ? '#0f172a' : '#cbd5e1') + ';background:' + (act ? '#0f172a' : '#fff') + ';color:' + (act ? '#fff' : '#0f172a') + ';border-radius:8px;padding:5px 10px;font-size:12px;font-weight:800;">EP ' + ep + '</button>';
        }).join("") + '</div>';
    }

    const watchLbl = meta.isSeries ? ("▶ Watch S" + meta.season + " EP " + meta.episode + " Online") : "▶ Watch Online HD";
    slot.innerHTML =
      '<div style="margin-bottom:14px;padding:12px;border-radius:14px;background:#ffffff;border:1.5px solid #0f172a;box-shadow:0 2px 6px rgba(15,23,42,0.05);">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
          '<span style="font-weight:800;font-size:13px;color:#0f172a;">🎬 Online Watch Ready</span>' +
          '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;background:#ecfdf5;color:#047857;">HD STREAM</span>' +
        '</div>' +
        epBar +
        '<button id="holoWatchNowBtn" style="width:100%;border:none;border-radius:10px;padding:11px;background:#0f172a;color:#fff;font-weight:800;font-size:13px;cursor:pointer;">' + watchLbl + '</button>' +
      '</div>';

    document.getElementById("holoWatchNowBtn").onclick = function() {
      openStreamPlayer(activeStreamMeta, title);
    };

    slot.querySelectorAll("button[data-ep]").forEach(function(b) {
      b.onclick = async function() {
        const epNum = parseInt(b.getAttribute("data-ep"), 10);
        slot.innerHTML = '<div style="margin-bottom:14px;padding:11px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;text-align:center;font-size:12px;font-weight:700;color:#64748b;">Loading S' + meta.season + ' EP ' + epNum + ' stream...</div>';
        const nextMeta = await resolveStream(meta.imdb, title, meta.season, epNum, meta.basePage || "");
        if (!document.body.contains(slot)) return;
        if (!nextMeta.found) {
          // Keep episode list visible if a specific episode isn't uploaded yet
          const fallbackMeta = Object.assign({}, meta, { episode: epNum });
          renderStreamCard(slot, fallbackMeta, title, true);
          return;
        }
        renderStreamCard(slot, nextMeta, title, true);
      };
    });
  }

  async function initStreamSlot(slot) {
    if (!slot || slot.dataset.holoBound === "1") return;
    slot.dataset.holoBound = "1";
    const imdb = slot.getAttribute("data-imdb") || "";
    const title = slot.getAttribute("data-title") || "HOLO TV";
    slot.innerHTML =
      '<div style="margin-bottom:14px;padding:10px 12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#64748b;font-weight:700;">' +
        '<span>🎬 Finding HD Stream & Episodes...</span><span>HD</span>' +
      '</div>';
    const meta = await resolveStream(imdb, title, 0, 0, "");
    if (!document.body.contains(slot)) return;
    renderStreamCard(slot, meta, title, false);
  }

  const obs = new MutationObserver(function() {
    const slot = document.getElementById("streamSlot");
    if (slot && slot.dataset.holoBound !== "1") initStreamSlot(slot);
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
