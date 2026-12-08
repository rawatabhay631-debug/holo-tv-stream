/* HOLO_STREAM_V=4.0 */
(function(){
  if (window.__HOLO_STREAM_V40__) return;
  window.__HOLO_STREAM_V40__ = true;
  window.__HOLO_STREAM_V38__ = true;
  window.__HOLO_STREAM_V36__ = true;

  // Clear older stream caches once so VisionQuest & all titles refresh cleanly
  try {
    Object.keys(localStorage).forEach(function(k) {
      if (/^holo_st(?:[123]|3[1-5])_/.test(k)) localStorage.removeItem(k);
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
    const spaced = base.replace(/([a-z])([A-Z])/g, "$1 $2");
    add(spaced);
    add(base);
    add(spaced.replace(/[-–—]/g, " "));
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
      const v = JSON.parse(localStorage.getItem("holo_st36_" + k) || "null");
      if (v && (Date.now() - v.t) < 1200000) return v.d;
    } catch (_) {}
    return null;
  }

  function stCacheSet(k, d) {
    try { localStorage.setItem("holo_st36_" + k, JSON.stringify({ t: Date.now(), d: d })); } catch (_) {}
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

  // Search hdplay4u.tv via BOTH /api/search.php AND /?s= HTML search
  async function searchHdplayDirect(query, isSeries) {
    if (!query || query.length < 2) return { imdb: "", urls: [] };
    const urls = [];
    let foundImdb = "";
    const seen = new Set();

    function pushUrl(u) {
      if (!u || typeof u !== "string") return;
      u = u.replace(/\\\//g, "/").trim();
      if (u.indexOf("/") === 0) u = HP_BASE + u;
      if (/^https?:\/\/[^/]*hdplay4u/i.test(u) && /\/(?:watch|series|movie)\//i.test(u) && !seen.has(u)) {
        seen.add(u);
        urls.push(u);
      }
    }

    const searchEndpoints = [
      HP_BASE + "/api/search.php?q=" + encodeURIComponent(query),
      HP_BASE + "/?s=" + encodeURIComponent(query)
    ];

    for (const ep of searchEndpoints) {
      const r = await phoneGet(ep, HP_BASE + "/", 5000);
      if (!r.ok || !r.text) continue;
      const txt = r.text.trim();
      const ttM = txt.match(/\b(tt\d{6,9})\b/i);
      if (ttM && !foundImdb) foundImdb = ttM[1];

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
        const hm = txt.match(/href=["']((?:https?:\/\/[^"']*hdplay4u[^"']*)?\/(?:watch|series|movie)\/[^"']+)["']/gi) || [];
        hm.slice(0, 6).forEach(function(m) {
          const sm = m.match(/href=["']([^"']+)["']/i);
          if (sm) pushUrl(sm[1]);
        });
      }
      if (urls.length || foundImdb) break;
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

    const keyRx = /["']?(?:video_url|m3u8_url|stream_url|hls_url|file|source|skip_url)["']?\s*[:=]\s*["']([^"']{6,})["']/gi;
    let km;
    while ((km = keyRx.exec(html)) !== null) {
      const rawV = km[1].trim();
      addCand(rawV.indexOf("pa!~") === 0 ? unsealPa4u(rawV, SEAL_KEY) : rawV);
    }
    (html.match(/(?:https?:\/\/[^"'\s<>]+)?\/?skip\.php[^"'\s<>]*/gi) || []).forEach(addCand);

    const sealed = html.match(/pa!~[A-Za-z0-9_=-]{8,}/g) || [];
    const rangeBackup = [];
    for (const tok of sealed) {
      const dec = unsealPa4u(tok, SEAL_KEY);
      if (!dec) continue;
      if (/\/range\//i.test(dec)) rangeBackup.push(dec);
      else addCand(dec);
    }
    if (!cands.length) rangeBackup.slice(0, 3).forEach(addCand);

    const m3s = html.match(/https?:\/\/[^\s"'<>\\]+?(?:\.m3u8|master\.txt|playlist\.m3u8|index\.m3u8)[^\s"'<>\\]*/gi) || [];
    m3s.forEach(addCand);

    const ifrs = html.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi) || [];
    for (const tag of ifrs) {
      const sm = tag.match(/src=["'](https?:\/\/[^"']+)["']/i);
      if (sm) addCand(sm[1]);
    }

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
      /["']episode(?:_number)?["']\s*:\s*["']?0?(\d{1,3})["']?/gi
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
          isSeries: isSeries && epsList.length > 1,
          season: s,
          episode: e,
          episodes: epsList.length > 1 ? epsList : [],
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

    const epTag = (meta.isSeries && meta.episode) ? (" • S" + meta.season + " EP " + meta.episode) : " • HD";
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

    function showCodecFallback() {
      midBar.style.display = "none";
      centerMsg.style.pointerEvents = "auto";
      centerMsg.style.display = "flex";
      centerMsg.innerHTML =
        '<div style="background:rgba(15,23,42,0.92);border:1px solid rgba(255,255,255,0.2);padding:16px 18px;border-radius:14px;max-width:300px;">' +
          '<div style="color:#fff;font-weight:800;font-size:14px;margin-bottom:6px;">MX / VLC Player Needed</div>' +
          '<div style="color:#cbd5e1;font-size:12px;margin-bottom:12px;line-height:1.4;">Ye file DD5.1 Audio / Season Pack format mein hai — MX Player ya VLC mein 100% smooth chalegi.</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button id="holoErrRetry" style="flex:1;background:#334155;color:#fff;border:none;border-radius:10px;padding:10px;font-weight:800;font-size:12px;">↻ Retry</button>' +
            '<button id="holoErrMx" style="flex:1.5;background:#16a34a;color:#fff;border:none;border-radius:10px;padding:10px;font-weight:800;font-size:13px;">▶ Open MX / VLC</button>' +
          '</div>' +
        '</div>';
      const eb = document.getElementById("holoErrMx");
      if (eb) eb.onclick = openExternalPlayer;
      const rb = document.getElementById("holoErrRetry");
      if (rb) rb.onclick = function() {
        useWorkerSeg = true;
        midBar.style.display = "flex";
        centerMsg.style.pointerEvents = "none";
        centerMsg.innerHTML = '<div style="width:34px;height:34px;border:3px solid rgba(255,255,255,0.25);border-top-color:#fff;border-radius:50%;animation:sp 0.7s linear infinite;"></div><div style="color:#fff;font-size:12px;font-weight:700;">Retrying...</div>';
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
      showCodecFallback();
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
          showCodecFallback();
        });
        return;
      }

      vid.src = getExtPlayUrl();
      vid.play().catch(function(){});
    }

    startHlsPlayback();
  }

  // Extract individual episode direct links ONLY if the page actually lists separate EP 1, EP 2... cards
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

  // Extract verified direct video links for ANY title (movies OR combined single-video series!) — NEVER disappears!
  function findAllPlayableDirectFallbacks() {
    const cards = Array.from(document.querySelectorAll("#dlSection .q-card"));
    const cands = [];
    const seen = new Set();
    for (const card of cards) {
      const cardTxt = (card.textContent || "").toLowerCase();
      const isHevc = /\b(?:hevc|x265|10bit|4k|2160p)\b/.test(cardTxt);
      const isX264 = /\bx264\b/.test(cardTxt);
      const is480or720 = /\b(?:480p|720p)\b/.test(cardTxt);
      const btns = Array.from(card.querySelectorAll(".dl-btn"));
      for (const b of btns) {
        const bTxt = (b.textContent || "").toLowerCase();
        const oc = b.getAttribute("onclick") || "";
        const m = oc.match(/openExternal\(['"](https?:\/\/[^'"]+)['"]\)/);
        if (!m) continue;
        const u = m[1];
        if (seen.has(u)) continue;
        seen.add(u);
        const isZip = /\.zip(?:\?|$)|storage\.googleapis\.com|zip/i.test(u + " " + bTxt);
        const score = (isZip ? 100 : 0) + (isHevc ? 30 : 0) + (isX264 ? 0 : 10) + (is480or720 ? 0 : 6) + (/pixeldrain/i.test(u) ? 0 : 4);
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
          '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;background:#ecfdf5;color:#047857;">HD STREAM</span>' +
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
      // 1. If individual EP 1, EP 2 cards exist on page -> show episode bar
      if (isSeries) {
        const epData = findDirectEpisodesOnPage();
        if (epData.nums.length > 0) {
          renderDirectSeriesCard(slot, epData, season, epData.nums[0], title);
          return;
        }
      }

      // 2. For movies OR combined single-video series (like VisionQuest) -> ALWAYS show clean Watch Online HD button!
      const directUrls = findAllPlayableDirectFallbacks();
      if (directUrls.length > 0) {
        const fbMeta = { found: true, isDirectFile: true, isSeries: false, m3u8: directUrls[0], fallbackUrls: directUrls, ref: "" };
        activeStreamMeta = fbMeta;
        slot.innerHTML =
          '<div style="margin-bottom:14px;padding:12px;border-radius:14px;background:#ffffff;border:1.5px solid #0f172a;box-shadow:0 2px 6px rgba(15,23,42,0.05);">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
              '<span style="font-weight:800;font-size:13px;color:#0f172a;">🎬 Online Watch Ready</span>' +
              '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;background:#ecfdf5;color:#047857;">DIRECT HD</span>' +
            '</div>' +
            '<button id="holoWatchNowBtn" style="width:100%;border:none;border-radius:10px;padding:11px;background:#0f172a;color:#fff;font-weight:800;font-size:13px;cursor:pointer;">▶ Watch Online HD</button>' +
          '</div>';
        document.getElementById("holoWatchNowBtn").onclick = function() {
          openStreamPlayer(activeStreamMeta, title);
        };
        return;
      }

      slot.innerHTML =
        '<div style="margin-bottom:14px;padding:10px 12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#64748b;font-weight:700;">' +
          '<span>🎬 Online Stream</span><span id="holoStFallbackTxt">' + (waitRetryDone ? 'Direct Download Below' : 'Preparing stream...') + '</span>' +
        '</div>';

      if (!waitRetryDone) {
        setTimeout(function() {
          if (document.body.contains(slot)) renderStreamCard(slot, meta, title, true);
        }, 2800);
      }
      return;
    }

    let epBar = "";
    if (meta.isSeries && Array.isArray(meta.episodes) && meta.episodes.length > 1) {
      epBar = '<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;margin-bottom:8px;">' +
        meta.episodes.slice(0, 30).map(function(ep) {
          const act = ep === meta.episode;
          return '<button data-ep="' + ep + '" style="flex-shrink:0;border:1px solid ' + (act ? '#0f172a' : '#cbd5e1') + ';background:' + (act ? '#0f172a' : '#fff') + ';color:' + (act ? '#fff' : '#0f172a') + ';border-radius:8px;padding:5px 10px;font-size:12px;font-weight:800;">EP ' + ep + '</button>';
        }).join("") + '</div>';
    }

    const watchLbl = (meta.isSeries && epBar) ? ("▶ Watch S" + meta.season + " EP " + meta.episode + " Online") : "▶ Watch Online HD";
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
        '<span>🎬 Checking Online Stream...</span><span>HD</span>' +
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

  /* HOLO_TG_WIDGET_START */
  (function initHoloAestheticTg() {
    const TG_URL = "https://t.me/holoapp_1";
    const TG_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="#ffffff" aria-hidden="true"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>';

    function openHoloTg() {
      if (window.AndroidBridge && window.AndroidBridge.openExternal) {
        window.AndroidBridge.openExternal(TG_URL);
      } else {
        window.open(TG_URL, "_blank");
      }
    }

    if (!document.getElementById("holoTgStyle")) {
      const st = document.createElement("style");
      st.id = "holoTgStyle";
      st.textContent =
        "@keyframes holoShimmer{0%{transform:translateX(-140%) skewX(-20deg)}35%,100%{transform:translateX(260%) skewX(-20deg)}}" +
        "@keyframes holoHalo{0%,100%{box-shadow:0 0 0 0 rgba(42,171,238,0.45)}70%{box-shadow:0 0 0 7px rgba(42,171,238,0)}}" +
        "@keyframes holoDot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.85)}}" +
        "#holoTgPill{position:fixed;right:14px;bottom:18px;z-index:9400;overflow:hidden;display:flex;align-items:center;gap:9px;padding:6px 14px 6px 7px;border-radius:999px;background:linear-gradient(135deg,rgba(255,255,255,0.92),rgba(241,245,249,0.88));border:1px solid rgba(15,23,42,0.14);box-shadow:0 12px 30px -6px rgba(15,23,42,0.22),inset 0 1px 0 rgba(255,255,255,0.95);cursor:pointer;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);transition:all .28s cubic-bezier(.22,1,.36,1);-webkit-tap-highlight-color:transparent;}" +
        "#holoTgPill::after{content:'';position:absolute;top:0;left:0;width:42%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,0.75),transparent);animation:holoShimmer 4.6s ease-in-out infinite;pointer-events:none;}" +
        "#holoTgPill:active{transform:scale(0.94);}" +
        "#holoTgPill .htg-orb{position:relative;width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#38bdf8,#0284c7);display:flex;align-items:center;justify-content:center;flex-shrink:0;animation:holoHalo 2.6s infinite;}" +
        "#holoTgPill .htg-meta{display:flex;flex-direction:column;line-height:1.15;max-width:130px;opacity:1;overflow:hidden;white-space:nowrap;transition:max-width .26s ease,opacity .18s ease;}" +
        "#holoTgPill .htg-sub{display:flex;align-items:center;gap:4px;font-size:8.5px;font-weight:800;letter-spacing:.7px;color:#64748b;text-transform:uppercase;}" +
        "#holoTgPill .htg-dot{width:5px;height:5px;border-radius:50%;background:#10b981;animation:holoDot 1.8s infinite;}" +
        "#holoTgPill .htg-handle{font-size:12px;font-weight:800;color:#0f172a;letter-spacing:-0.2px;}" +
        "#holoTgPill.htg-mini{padding:6px;gap:0;border-radius:50%;}" +
        "#holoTgPill.htg-mini .htg-meta{max-width:0;opacity:0;}" +
        "#holoTgDetailCard{position:relative;overflow:hidden;margin:16px 0 24px;padding:15px 16px;border-radius:18px;background:linear-gradient(135deg,#0f172a 0%,#1e293b 58%,#0c4a6e 100%);border:1px solid rgba(255,255,255,0.12);box-shadow:0 14px 32px -10px rgba(15,23,42,0.45);display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .2s ease;}" +
        "#holoTgDetailCard::before{content:'';position:absolute;top:-38px;right:-24px;width:120px;height:120px;border-radius:50%;background:radial-gradient(circle,rgba(56,189,248,0.38),transparent 70%);pointer-events:none;}" +
        "#holoTgDetailCard::after{content:'';position:absolute;top:0;left:0;width:36%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,0.09),transparent);animation:holoShimmer 5.5s ease-in-out infinite;pointer-events:none;}" +
        "#holoTgDetailCard:active{transform:scale(0.98);}" +
        "#holoTgDetailCard .htg-c-ico{width:42px;height:42px;border-radius:13px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.18);display:flex;align-items:center;justify-content:center;flex-shrink:0;backdrop-filter:blur(8px);}" +
        "#holoTgDetailCard .htg-c-tag{display:inline-flex;align-items:center;gap:5px;font-size:9px;font-weight:800;letter-spacing:.8px;color:#7dd3fc;text-transform:uppercase;margin-bottom:2px;}" +
        "#holoTgDetailCard .htg-c-title{font-size:14px;font-weight:800;color:#ffffff;letter-spacing:-0.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
        "#holoTgDetailCard .htg-c-desc{font-size:11px;font-weight:500;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;}" +
        "#holoTgDetailCard .htg-c-btn{position:relative;z-index:1;flex-shrink:0;background:#ffffff;color:#0f172a;padding:8px 15px;border-radius:999px;font-size:11.5px;font-weight:800;letter-spacing:-0.1px;box-shadow:0 4px 14px rgba(0,0,0,0.2);}";
      (document.head || document.documentElement).appendChild(st);
    }

    function ensurePill() {
      let pill = document.getElementById("holoTgPill");
      if (!pill && document.body) {
        pill = document.createElement("div");
        pill.id = "holoTgPill";
        pill.setAttribute("role", "button");
        pill.innerHTML =
          '<span class="htg-orb">' + TG_SVG + '</span>' +
          '<span class="htg-meta">' +
            '<span class="htg-sub"><span class="htg-dot"></span>OFFICIAL</span>' +
            '<span class="htg-handle">@holoapp_1 ◡̈</span>' +
          '</span>';
        pill.onclick = openHoloTg;
        document.body.appendChild(pill);
      }
      return pill;
    }

    function ensureDetailCard() {
      const dlSec = document.getElementById("dlSection");
      if (!dlSec || !dlSec.parentNode) return;
      if (document.getElementById("holoTgDetailCard")) return;
      const card = document.createElement("div");
      card.id = "holoTgDetailCard";
      card.innerHTML =
        '<div style="display:flex;align-items:center;gap:12px;min-width:0;position:relative;z-index:1;">' +
          '<div class="htg-c-ico">' + TG_SVG + '</div>' +
          '<div style="min-width:0;">' +
            '<div class="htg-c-tag"><span style="width:5px;height:5px;border-radius:50%;background:#34d399;display:inline-block;"></span>OFFICIAL CHANNEL ◡̈</div>' +
            '<div class="htg-c-title">HOLO TV Community</div>' +
            '<div class="htg-c-desc">@holoapp_1 • Cloud updates &amp; drops</div>' +
          '</div>' +
        '</div>' +
        '<div class="htg-c-btn">Join ↗</div>';
      card.onclick = openHoloTg;
      dlSec.parentNode.insertBefore(card, dlSec.nextSibling);
    }

    function syncTgUi() {
      const pill = ensurePill();
      const onPlayer = Boolean(document.getElementById("holoStreamModal"));
      const onDetail = Boolean(document.getElementById("streamSlot"));
      if (pill) {
        pill.style.display = (onPlayer || onDetail) ? "none" : "flex";
      }
      if (onDetail && !onPlayer) {
        ensureDetailCard();
      }
    }

    window.addEventListener("scroll", function() {
      const pill = document.getElementById("holoTgPill");
      if (!pill || pill.style.display === "none") return;
      if (window.scrollY > 80) pill.classList.add("htg-mini");
      else pill.classList.remove("htg-mini");
    }, { passive: true });

    const tgObs = new MutationObserver(syncTgUi);
    tgObs.observe(document.documentElement, { childList: true, subtree: true });
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", syncTgUi);
    } else {
      syncTgUi();
    }
    setTimeout(syncTgUi, 350);
  })();
  /* HOLO_TG_WIDGET_END */

  /* HOLO_PREMIUM_V4_START */
  (function initHoloPremiumV4() {
    if (window.__HOLO_PREMIUM_V4__) return;
    window.__HOLO_PREMIUM_V4__ = true;

    const TG_LINK = "https://t.me/holoapp_1";
    const LS_THEME = "holo_theme_v4";
    const LS_SAVED = "holo_saved_v4";
    const LS_RECENT = "holo_recent_v4";

    function readJson(k, fb) {
      try { const v = JSON.parse(localStorage.getItem(k) || ""); return Array.isArray(v) ? v : fb; }
      catch (_) { return fb; }
    }
    function writeJson(k, arr) {
      try { localStorage.setItem(k, JSON.stringify(arr.slice(0, 24))); } catch (_) {}
    }

    // 1. APPLY SAVED THEME IMMEDIATELY (Avoids white flash in AMOLED mode)
    function isAmoled() { return localStorage.getItem(LS_THEME) === "amoled"; }
    function applyTheme(dark) {
      document.documentElement.classList.toggle("holo-amoled", !!dark);
      try { localStorage.setItem(LS_THEME, dark ? "amoled" : "light"); } catch (_) {}
      const btn = document.getElementById("holoThemeBtn");
      if (btn) btn.textContent = dark ? "☀️" : "🌙";
    }
    applyTheme(isAmoled());

    // 2. INJECT PREMIUM STYLES (Splash, AMOLED, Dock, Library Sheet, Detail Actions, Pro Player)
    if (!document.getElementById("holoPremStyle")) {
      const st = document.createElement("style");
      st.id = "holoPremStyle";
      st.textContent =
        "@keyframes holoArcDraw{0%{stroke-dashoffset:96}100%{stroke-dashoffset:0}}" +
        "@keyframes holoEyeBlink{0%,42%,54%,100%{transform:scaleY(1)}48%{transform:scaleY(0.1)}}" +
        "@keyframes holoPopIn{0%{opacity:0;transform:scale(0.84) translateY(8px)}100%{opacity:1;transform:scale(1) translateY(0)}}" +
        "@keyframes holoFadeUp{0%{opacity:0;transform:translateY(10px)}100%{opacity:1;transform:translateY(0)}}" +
        "@keyframes holoSkel{0%{background-position:200% 0}100%{background-position:-200% 0}}" +
        "@keyframes holoSkipPop{0%{opacity:0;transform:scale(0.75)}25%{opacity:1;transform:scale(1.06)}100%{opacity:0;transform:scale(1.15)}}" +

        /* Opening Smiley Splash */
        "#holoSplash{position:fixed;inset:0;z-index:999999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#ffffff;color:#0f172a;transition:opacity .42s cubic-bezier(.22,1,.36,1),transform .42s cubic-bezier(.22,1,.36,1);}" +
        "html.holo-amoled #holoSplash{background:#000000;color:#ffffff;}" +
        "#holoSplash.hs-out{opacity:0;transform:scale(1.07);pointer-events:none;}" +
        "#holoSplash .hs-svg{width:88px;height:88px;animation:holoPopIn .45s cubic-bezier(.22,1,.36,1) both;}" +
        "#holoSplash .hs-eye{transform-box:fill-box;transform-origin:center;animation:holoEyeBlink 1.15s ease-in-out both;}" +
        "#holoSplash .hs-arc{stroke-dasharray:96;stroke-dashoffset:96;animation:holoArcDraw .55s .12s cubic-bezier(.22,1,.36,1) forwards;}" +
        "#holoSplash .hs-brand{font-size:13px;font-weight:900;letter-spacing:4.5px;text-transform:uppercase;opacity:0;animation:holoFadeUp .4s .25s ease forwards;}" +

        /* Smooth poster shimmer */
        "img{background:linear-gradient(110deg,rgba(148,163,184,0.14) 8%,rgba(148,163,184,0.26) 18%,rgba(148,163,184,0.14) 33%);background-size:200% 100%;animation:holoSkel 1.5s linear infinite;}" +
        "img.holo-loaded{animation:none;background:transparent;}" +

        /* Pure AMOLED Black Mode */
        "html.holo-amoled,html.holo-amoled body{background:#000000 !important;color:#f8fafc !important;}" +
        "html.holo-amoled header,html.holo-amoled nav,html.holo-amoled .header,html.holo-amoled .navbar,html.holo-amoled .topbar{background:rgba(0,0,0,0.92) !important;border-color:#1e293b !important;color:#f8fafc !important;}" +
        "html.holo-amoled input,html.holo-amoled select,html.holo-amoled textarea{background:#0d1117 !important;color:#f8fafc !important;border-color:#1f2937 !important;}" +
        "html.holo-amoled .card,html.holo-amoled .movie-card,html.holo-amoled .item,html.holo-amoled .box,html.holo-amoled .panel,html.holo-amoled #dlSection{background:#0a0c10 !important;border-color:#1e293b !important;color:#f1f5f9 !important;}" +
        "html.holo-amoled h1,html.holo-amoled h2,html.holo-amoled h3,html.holo-amoled h4,html.holo-amoled p,html.holo-amoled span,html.holo-amoled a{color:#f1f5f9;}" +
        "html.holo-amoled #holoTgPill{background:linear-gradient(135deg,rgba(15,23,42,0.92),rgba(2,6,23,0.9)) !important;border-color:rgba(255,255,255,0.16) !important;box-shadow:0 12px 28px rgba(0,0,0,0.65) !important;}" +
        "html.holo-amoled #holoTgPill .htg-handle{color:#ffffff !important;}" +
        "html.holo-amoled #holoTgPill .htg-sub{color:#94a3b8 !important;}" +

        /* Bottom-Left Glass Quick Dock */
        "#holoDock{position:fixed;left:14px;bottom:18px;z-index:9400;display:flex;align-items:center;gap:4px;padding:5px 6px;border-radius:999px;background:linear-gradient(135deg,rgba(255,255,255,0.92),rgba(241,245,249,0.88));border:1px solid rgba(15,23,42,0.14);box-shadow:0 12px 30px -6px rgba(15,23,42,0.22),inset 0 1px 0 rgba(255,255,255,0.95);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);transition:all .25s ease;}" +
        "html.holo-amoled #holoDock{background:linear-gradient(135deg,rgba(15,23,42,0.92),rgba(2,6,23,0.9));border-color:rgba(255,255,255,0.16);box-shadow:0 12px 28px rgba(0,0,0,0.65);}" +
        ".hd-btn{position:relative;width:34px;height:34px;border:none;border-radius:50%;background:transparent;color:#0f172a;font-size:15px;display:flex;align-items:center;justify-content:center;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .16s ease,background .16s ease;}" +
        "html.holo-amoled .hd-btn{color:#f8fafc;}" +
        ".hd-btn:active{transform:scale(0.88);background:rgba(148,163,184,0.22);}" +
        ".hd-badge{position:absolute;top:2px;right:2px;min-width:14px;height:14px;padding:0 3px;border-radius:999px;background:#ef4444;color:#fff;font-size:9px;font-weight:800;display:none;align-items:center;justify-content:center;}" +

        /* Library Bottom Sheet (Continue Watching & Saved) */
        "#holoLibBack{position:fixed;inset:0;z-index:9600;background:rgba(2,6,23,0.52);backdrop-filter:blur(6px);display:none;align-items:flex-end;justify-content:center;}" +
        "#holoLibSheet{width:100%;max-width:520px;max-height:72vh;overflow:hidden;display:flex;flex-direction:column;border-radius:24px 24px 0 0;background:#ffffff;color:#0f172a;border-top:1px solid rgba(15,23,42,0.1);box-shadow:0 -18px 44px rgba(15,23,42,0.28);padding:14px 16px 22px;animation:holoFadeUp .24s ease;}" +
        "html.holo-amoled #holoLibSheet{background:#0b0d12;color:#f8fafc;border-top-color:rgba(255,255,255,0.12);}" +
        ".hl-tabs{display:flex;gap:8px;margin:10px 0 12px;}" +
        ".hl-tab{flex:1;padding:8px 10px;border-radius:12px;border:1px solid rgba(148,163,184,0.28);background:transparent;font-size:12px;font-weight:800;color:inherit;cursor:pointer;}" +
        ".hl-tab.act{background:#0f172a;color:#ffffff;border-color:#0f172a;}" +
        "html.holo-amoled .hl-tab.act{background:#ffffff;color:#000000;border-color:#ffffff;}" +
        "#holoLibList{overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-bottom:6px;}" +
        ".hl-item{display:flex;align-items:center;gap:11px;padding:8px;border-radius:14px;background:rgba(148,163,184,0.1);cursor:pointer;}" +
        ".hl-item img{width:44px;height:60px;object-fit:cover;border-radius:9px;flex-shrink:0;}" +
        ".hl-rm{border:none;background:rgba(148,163,184,0.2);color:inherit;width:28px;height:28px;border-radius:50%;font-size:13px;font-weight:800;flex-shrink:0;cursor:pointer;}" +

        /* Detail Page Save + Smart Share Action Bar */
        "#holoDetailActions{display:flex;gap:10px;margin:12px 0 6px;}" +
        ".hda-btn{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;padding:11px 12px;border-radius:14px;font-size:12.5px;font-weight:800;cursor:pointer;border:1.5px solid rgba(15,23,42,0.12);background:#ffffff;color:#0f172a;box-shadow:0 4px 14px rgba(15,23,42,0.06);transition:transform .16s ease;-webkit-tap-highlight-color:transparent;}" +
        "html.holo-amoled .hda-btn{background:#0f172a;color:#f8fafc;border-color:rgba(255,255,255,0.14);}" +
        ".hda-btn:active{transform:scale(0.96);}" +
        ".hda-btn.saved{background:#fef2f2;border-color:#fca5a5;color:#dc2626;}" +
        "html.holo-amoled .hda-btn.saved{background:#3b0a12;border-color:#ef4444;color:#fca5a5;}" +

        /* Micro Smiley Toast */
        "#holoToast{position:fixed;top:16px;left:50%;transform:translateX(-50%) translateY(-18px);z-index:99990;padding:8px 16px;border-radius:999px;background:rgba(15,23,42,0.92);color:#ffffff;font-size:12px;font-weight:800;letter-spacing:-0.1px;box-shadow:0 10px 26px rgba(0,0,0,0.3);opacity:0;pointer-events:none;transition:all .24s cubic-bezier(.22,1,.36,1);white-space:nowrap;backdrop-filter:blur(10px);}" +
        "#holoToast.show{opacity:1;transform:translateX(-50%) translateY(0);}" +

        /* Pro Player Controls & Skip Overlay */
        "#holoProBar{position:fixed;top:14px;left:14px;z-index:99500;display:none;align-items:center;gap:7px;}" +
        ".hpb-pill{border:1px solid rgba(255,255,255,0.22);background:rgba(15,23,42,0.72);color:#ffffff;padding:6px 11px;border-radius:999px;font-size:11.5px;font-weight:800;backdrop-filter:blur(8px);cursor:pointer;}" +
        "#holoLockShield{position:fixed;inset:0;z-index:99450;display:none;background:transparent;}" +
        "#holoSkipBadge{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:99510;padding:12px 20px;border-radius:999px;background:rgba(0,0,0,0.72);color:#ffffff;font-size:15px;font-weight:900;pointer-events:none;display:none;}";
      (document.head || document.documentElement).appendChild(st);
    }

    // 3. CUSTOM SMILEY MICRO-TOAST
    function showToast(msg) {
      let t = document.getElementById("holoToast");
      if (!t && document.body) {
        t = document.createElement("div");
        t.id = "holoToast";
        document.body.appendChild(t);
      }
      if (!t) return;
      t.textContent = "◡̈  " + msg;
      t.classList.add("show");
      clearTimeout(t._tm);
      t._tm = setTimeout(function() { t.classList.remove("show"); }, 2100);
    }

    // 4. OPENING SMOOTH SMILEY SPLASH TRANSITION (Once per launch)
    function runOpeningSplash() {
      try {
        if (sessionStorage.getItem("holo_splash_v4")) return;
        sessionStorage.setItem("holo_splash_v4", "1");
      } catch (_) {}
      if (!document.body || document.getElementById("holoSplash")) return;
      const sp = document.createElement("div");
      sp.id = "holoSplash";
      sp.innerHTML =
        '<svg class="hs-svg" viewBox="0 0 100 100" aria-hidden="true">' +
          '<circle class="hs-eye" cx="35" cy="36" r="5.5" fill="currentColor"/>' +
          '<circle class="hs-eye" cx="65" cy="36" r="5.5" fill="currentColor"/>' +
          '<path class="hs-arc" d="M22 56 Q50 84 78 56" fill="none" stroke="currentColor" stroke-width="6.5" stroke-linecap="round"/>' +
        '</svg>' +
        '<div class="hs-brand">HOLO TV</div>';
      sp.onclick = function() { sp.classList.add("hs-out"); setTimeout(function() { sp.remove(); }, 420); };
      document.body.appendChild(sp);
      setTimeout(function() { sp.classList.add("hs-out"); }, 1120);
      setTimeout(function() { if (sp.parentNode) sp.remove(); }, 1580);
    }

    // 5. EXTRACT CURRENT DETAIL PAGE INFO & RECORD CONTINUE WATCHING
    function getDetailInfo() {
      let title = "";
      const sels = ["h1", "h2", ".detail-title", ".movie-title", "[class*='title']"];
      for (let i = 0; i < sels.length; i++) {
        const el = document.querySelector(sels[i]);
        if (el && el.textContent && el.textContent.trim().length > 1 && el.textContent.trim().length < 110 && !el.closest("#holoTgDetailCard") && !el.closest("#holoLibSheet")) {
          title = el.textContent.trim();
          break;
        }
      }
      if (!title) title = (document.title || "HOLO TV Movie").replace(/\s*[-|].*$/, "").trim();
      let poster = "";
      const imgs = document.querySelectorAll("img");
      for (let j = 0; j < imgs.length; j++) {
        const im = imgs[j];
        if (im.src && im.naturalWidth > 60 && !im.closest("#holoLibSheet")) { poster = im.src; break; }
      }
      return { title: title || "Untitled", poster: poster, url: location.href, ts: Date.now() };
    }

    let lastLoggedTitle = "";
    function logRecentDetail() {
      const info = getDetailInfo();
      if (!info.title || info.title === "HOLO TV" || info.title === lastLoggedTitle) return;
      lastLoggedTitle = info.title;
      const list = readJson(LS_RECENT, []).filter(function(x) { return x.title !== info.title; });
      list.unshift(info);
      writeJson(LS_RECENT, list);
      updateDockBadge();
    }

    function openLibraryItem(item) {
      closeLib();
      if (item.url && item.url !== location.href && item.url.indexOf("http") === 0) {
        location.href = item.url;
        return;
      }
      // Try matching visible card by title or poster
      const cards = findHomeCards();
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if ((item.title && c.textContent && c.textContent.indexOf(item.title) !== -1) || (item.poster && c.querySelector('img[src="' + item.poster + '"]'))) {
          c.click();
          return;
        }
      }
      // Fallback: auto-fill search input
      const inp = document.querySelector('input[type="search"], input[type="text"], input[placeholder*="earch"]');
      if (inp && item.title) {
        inp.value = item.title;
        inp.dispatchEvent(new Event("input", { bubbles: true }));
        inp.dispatchEvent(new Event("change", { bubbles: true }));
        inp.focus();
        showToast("Searching: " + item.title.slice(0, 22));
      }
    }

    // 6. FIND HOME CARDS FOR "SURPRISE ME"
    function findHomeCards() {
      const imgs = Array.prototype.slice.call(document.querySelectorAll("img"));
      const seen = new Set();
      const cards = [];
      imgs.forEach(function(im) {
        if (im.closest("#holoLibSheet") || im.closest("#holoTgPill") || im.closest("#holoDock")) return;
        const r = im.getBoundingClientRect();
        if (r.width < 65 || r.height < 80) return;
        const card = im.closest("a, button, [onclick], .card, .movie-card, .item, div");
        if (card && !seen.has(card)) { seen.add(card); cards.push(card); }
      });
      return cards;
    }

    function triggerSurpriseMe() {
      const cards = findHomeCards();
      if (!cards.length) { showToast("Scroll home first to pick!"); return; }
      const pick = cards[Math.floor(Math.random() * cards.length)];
      showToast("Picking something good...");
      pick.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(function() { pick.click(); }, 320);
    }

    // 7. LIBRARY BOTTOM SHEET (Continue Watching & Saved)
    let activeLibTab = "recent";
    function closeLib() {
      const bk = document.getElementById("holoLibBack");
      if (bk) bk.style.display = "none";
    }
    function renderLibList() {
      const box = document.getElementById("holoLibList");
      if (!box) return;
      const key = activeLibTab === "saved" ? LS_SAVED : LS_RECENT;
      const items = readJson(key, []);
      document.querySelectorAll(".hl-tab").forEach(function(b) {
        b.classList.toggle("act", b.dataset.tab === activeLibTab);
      });
      if (!items.length) {
        box.innerHTML = '<div style="text-align:center;padding:28px 10px;opacity:0.65;font-size:12.5px;font-weight:700;">' +
          (activeLibTab === "saved" ? "No saved movies yet — tap ♡ Save on any movie!" : "No recent watches yet — open any movie to track it!") +
          '</div>';
        return;
      }
      box.innerHTML = "";
      items.forEach(function(it, idx) {
        const row = document.createElement("div");
        row.className = "hl-item";
        const imgHtml = it.poster ? '<img src="' + it.poster + '" alt="">' : '<div style="width:44px;height:60px;border-radius:9px;background:#1e293b;display:flex;align-items:center;justify-content:center;color:#fff;font-size:18px;flex-shrink:0;">◡̈</div>';
        row.innerHTML = imgHtml +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + it.title.replace(/</g, "&lt;") + '</div>' +
            '<div style="font-size:11px;opacity:0.65;margin-top:2px;">Tap to open ↗</div>' +
          '</div>' +
          '<button class="hl-rm" title="Remove">×</button>';
        row.onclick = function(e) {
          if (e.target.classList.contains("hl-rm")) {
            const arr = readJson(key, []);
            arr.splice(idx, 1);
            writeJson(key, arr);
            updateDockBadge();
            renderLibList();
            return;
          }
          openLibraryItem(it);
        };
        box.appendChild(row);
      });
    }

    function openLib() {
      let bk = document.getElementById("holoLibBack");
      if (!bk && document.body) {
        bk = document.createElement("div");
        bk.id = "holoLibBack";
        bk.innerHTML =
          '<div id="holoLibSheet">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;">' +
              '<div style="font-size:15px;font-weight:900;letter-spacing:-0.2px;">My HOLO Space ◡̈</div>' +
              '<button id="holoLibClose" style="border:none;background:rgba(148,163,184,0.18);color:inherit;width:30px;height:30px;border-radius:50%;font-weight:900;cursor:pointer;">✕</button>' +
            '</div>' +
            '<div class="hl-tabs">' +
              '<button class="hl-tab act" data-tab="recent">🕒 Continue</button>' +
              '<button class="hl-tab" data-tab="saved">♥ Saved List</button>' +
            '</div>' +
            '<div id="holoLibList"></div>' +
          '</div>';
        bk.onclick = function(e) { if (e.target === bk) closeLib(); };
        document.body.appendChild(bk);
        document.getElementById("holoLibClose").onclick = closeLib;
        bk.querySelectorAll(".hl-tab").forEach(function(b) {
          b.onclick = function() { activeLibTab = b.dataset.tab; renderLibList(); };
        });
      }
      if (bk) { bk.style.display = "flex"; renderLibList(); }
    }

    function updateDockBadge() {
      const b = document.getElementById("holoLibBadge");
      if (!b) return;
      const cnt = readJson(LS_SAVED, []).length + readJson(LS_RECENT, []).length;
      b.style.display = cnt > 0 ? "flex" : "none";
      b.textContent = cnt > 9 ? "9+" : String(cnt);
    }

    // 8. BOTTOM-LEFT GLASS QUICK DOCK
    function ensureDock() {
      let dock = document.getElementById("holoDock");
      if (!dock && document.body) {
        dock = document.createElement("div");
        dock.id = "holoDock";
        dock.innerHTML =
          '<button class="hd-btn" id="holoLibBtn" title="Continue & Saved">♡<span class="hd-badge" id="holoLibBadge"></span></button>' +
          '<button class="hd-btn" id="holoRandBtn" title="Surprise Me">✨</button>' +
          '<button class="hd-btn" id="holoThemeBtn" title="Theme">' + (isAmoled() ? "☀️" : "🌙") + '</button>';
        document.body.appendChild(dock);
        document.getElementById("holoLibBtn").onclick = openLib;
        document.getElementById("holoRandBtn").onclick = triggerSurpriseMe;
        document.getElementById("holoThemeBtn").onclick = function() {
          const next = !isAmoled();
          applyTheme(next);
          showToast(next ? "AMOLED Dark Mode ON" : "Signature White Mode ON");
        };
        updateDockBadge();
      }
      return dock;
    }

    // 9. DETAIL PAGE: SAVE + SMART VIRAL SHARE BAR
    function ensureDetailActions() {
      const dlSec = document.getElementById("dlSection");
      if (!dlSec || !dlSec.parentNode) return;
      let bar = document.getElementById("holoDetailActions");
      const info = getDetailInfo();
      const savedArr = readJson(LS_SAVED, []);
      const alreadySaved = savedArr.some(function(x) { return x.title === info.title; });

      if (!bar) {
        bar = document.createElement("div");
        bar.id = "holoDetailActions";
        bar.innerHTML =
          '<button class="hda-btn" id="holoSaveBtn"></button>' +
          '<button class="hda-btn" id="holoShareBtn">↗ Share Movie</button>';
        dlSec.parentNode.insertBefore(bar, dlSec.nextSibling);

        document.getElementById("holoSaveBtn").onclick = function() {
          const cur = getDetailInfo();
          let arr = readJson(LS_SAVED, []);
          const exists = arr.some(function(x) { return x.title === cur.title; });
          if (exists) {
            arr = arr.filter(function(x) { return x.title !== cur.title; });
            showToast("Removed from Saved");
          } else {
            arr.unshift(cur);
            showToast("Saved to My HOLO Space ♥");
          }
          writeJson(LS_SAVED, arr);
          updateDockBadge();
          ensureDetailActions();
        };

        document.getElementById("holoShareBtn").onclick = function() {
          const cur = getDetailInfo();
          const nl = String.fromCharCode(10);
          const shareMsg = "🎬 Watch " + cur.title + " free in HD on HOLO TV ◡̈" + nl + nl + "Official App & Updates:" + nl + TG_LINK;
          if (navigator.share) {
            navigator.share({ title: cur.title + " — HOLO TV", text: shareMsg, url: TG_LINK }).catch(function() {});
          } else if (window.AndroidBridge && window.AndroidBridge.openExternal) {
            window.AndroidBridge.openExternal("https://wa.me/?text=" + encodeURIComponent(shareMsg));
          } else if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(shareMsg);
            showToast("Share link copied!");
          } else {
            window.open("https://wa.me/?text=" + encodeURIComponent(shareMsg), "_blank");
          }
        };
      }
      const sBtn = document.getElementById("holoSaveBtn");
      if (sBtn) {
        sBtn.classList.toggle("saved", alreadySaved);
        sBtn.textContent = alreadySaved ? "♥ Saved" : "♡ Save to List";
      }
    }

    // 10. PRO PLAYER GESTURES (Double-Tap ±10s Skip, Speed Cycler, Screen Lock)
    const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
    let speedIdx = 0;
    let locked = false;

    function flashSkip(label) {
      let b = document.getElementById("holoSkipBadge");
      if (!b && document.body) {
        b = document.createElement("div");
        b.id = "holoSkipBadge";
        document.body.appendChild(b);
      }
      if (!b) return;
      b.textContent = label;
      b.style.display = "block";
      b.style.animation = "none";
      void b.offsetWidth;
      b.style.animation = "holoSkipPop .55s ease forwards";
      clearTimeout(b._tm);
      b._tm = setTimeout(function() { b.style.display = "none"; }, 560);
    }

    function ensureProPlayer(active) {
      let bar = document.getElementById("holoProBar");
      let shield = document.getElementById("holoLockShield");
      if (!active) {
        if (bar) bar.style.display = "none";
        if (shield) shield.style.display = "none";
        locked = false;
        return;
      }
      const modal = document.getElementById("holoStreamModal");
      const vid = modal ? modal.querySelector("video") : document.querySelector("video");
      if (!bar && document.body) {
        bar = document.createElement("div");
        bar.id = "holoProBar";
        bar.innerHTML =
          '<button class="hpb-pill" id="hpbBack">-10s</button>' +
          '<button class="hpb-pill" id="hpbSpeed">1x</button>' +
          '<button class="hpb-pill" id="hpbFwd">+10s</button>' +
          '<button class="hpb-pill" id="hpbLock">🔒</button>';
        document.body.appendChild(bar);

        shield = document.createElement("div");
        shield.id = "holoLockShield";
        shield.onclick = function() { showToast("Screen Locked — tap 🔓 to unlock"); };
        document.body.appendChild(shield);

        document.getElementById("hpbBack").onclick = function() {
          const v = document.querySelector("#holoStreamModal video, video");
          if (v) { v.currentTime = Math.max(0, v.currentTime - 10); flashSkip("« 10s"); }
        };
        document.getElementById("hpbFwd").onclick = function() {
          const v = document.querySelector("#holoStreamModal video, video");
          if (v) { v.currentTime = Math.min(v.duration || (v.currentTime + 10), v.currentTime + 10); flashSkip("10s »"); }
        };
        document.getElementById("hpbSpeed").onclick = function() {
          speedIdx = (speedIdx + 1) % SPEEDS.length;
          const sp = SPEEDS[speedIdx];
          const v = document.querySelector("#holoStreamModal video, video");
          if (v) v.playbackRate = sp;
          this.textContent = sp + "x";
          showToast("Speed: " + sp + "x");
        };
        document.getElementById("hpbLock").onclick = function() {
          locked = !locked;
          const sh = document.getElementById("holoLockShield");
          if (sh) sh.style.display = locked ? "block" : "none";
          this.textContent = locked ? "🔓 Unlock" : "🔒";
          document.getElementById("hpbBack").style.display = locked ? "none" : "inline-block";
          document.getElementById("hpbSpeed").style.display = locked ? "none" : "inline-block";
          document.getElementById("hpbFwd").style.display = locked ? "none" : "inline-block";
        };
      }
      if (bar) bar.style.display = "flex";
      if (vid && !vid.__holoGestureBound) {
        vid.__holoGestureBound = true;
        let lastTap = 0;
        vid.addEventListener("touchend", function(e) {
          if (locked) return;
          const now = Date.now();
          if (now - lastTap < 300 && e.changedTouches && e.changedTouches[0]) {
            const x = e.changedTouches[0].clientX;
            const w = window.innerWidth || 360;
            if (x < w * 0.38) {
              vid.currentTime = Math.max(0, vid.currentTime - 10);
              flashSkip("« 10s");
            } else if (x > w * 0.62) {
              vid.currentTime = Math.min(vid.duration || (vid.currentTime + 10), vid.currentTime + 10);
              flashSkip("10s »");
            }
            lastTap = 0;
          } else {
            lastTap = now;
          }
        }, { passive: true });
      }
    }

    // 11. SYNC ALL PREMIUM UI CLEANLY
    function markLoadedImages() {
      document.querySelectorAll("img:not(.holo-loaded)").forEach(function(im) {
        if (im.complete && im.naturalWidth > 0) im.classList.add("holo-loaded");
        else im.addEventListener("load", function() { im.classList.add("holo-loaded"); }, { once: true });
      });
    }

    function syncPremiumUi() {
      const dock = ensureDock();
      const onPlayer = Boolean(document.getElementById("holoStreamModal"));
      const onDetail = Boolean(document.getElementById("streamSlot"));
      if (dock) dock.style.display = (onPlayer || onDetail) ? "none" : "flex";
      ensureProPlayer(onPlayer);
      if (onDetail && !onPlayer) {
        ensureDetailActions();
        setTimeout(logRecentDetail, 350);
      } else {
        lastLoggedTitle = "";
      }
      markLoadedImages();
    }

    const premObs = new MutationObserver(syncPremiumUi);
    premObs.observe(document.documentElement, { childList: true, subtree: true });
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function() { runOpeningSplash(); syncPremiumUi(); });
    } else {
      runOpeningSplash();
      syncPremiumUi();
    }
    setTimeout(syncPremiumUi, 400);
  })();
  /* HOLO_PREMIUM_V4_END */


})();
