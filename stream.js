/* HOLO_STREAM_V=5.2 */
(function(){
  if (window.__HOLO_STREAM_V52__) return;
  window.__HOLO_STREAM_V52__ = true;
  window.__HOLO_STREAM_V51__ = true;
  window.__HOLO_STREAM_V50__ = true;
  window.__HOLO_STREAM_V49__ = true;
  window.__HOLO_STREAM_V48__ = true;
  window.__HOLO_STREAM_V47__ = true;
  window.__HOLO_STREAM_V46__ = true;
  window.__HOLO_STREAM_V45__ = true;
  window.__HOLO_STREAM_V44__ = true;
  window.__HOLO_STREAM_V43__ = true;
  window.__HOLO_STREAM_V42__ = true;
  window.__HOLO_STREAM_V39__ = true;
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

  /* HOLO_SPLASH_ONLY_START */
  (function runHoloSmileySplash() {
    try {
      if (sessionStorage.getItem("holo_splash_v39_done")) return;
      sessionStorage.setItem("holo_splash_v39_done", "1");
    } catch (_) {}

    const SFX_B64 = "SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYzLjE2LjEwMAAAAAAAAAAAAAAA//tQxAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAiAAAckQAODhUVFR0dHSQkJCsrKzMzMzo6OkFBQUlJSVBQUFdXV19fX2ZmZm1tbXR0dHx8fIODioqKkpKSmZmZoKCgqKior6+vtra2vr6+xcXFzMzM1NTU29vb4uLi6urq8fHx+Pj4//8AAAAATGF2YzYzLjI0AAAAAAAAAAAAAAAAJAKaAAAAAAAAHJEvvBPgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/7UMQAAQg4MPjOaMLBGIjjWcwMaAAgMghxVhmBn8dWfQATYH7HIHGhMo8IB5OnRbEjgAwANCMLAaRBykrKUsqQf6p9RjG/6tSdTv0eXeQ/7f9hv+ooTB61GTIR0MoLw2A2jjyaMjgkLHkq3CXu6EOu3Ko/D7/9sDxkU9CSgbgbOuBAaUkJEQGD8+IOT9hSR/9v/5DKeqfl+3bq/yYAdUIAYAqAYUKocujiZ+BWDlFMFw4MHQLMNQZMIQHTrR1VuZk5DAZqAm+FQA2FgTGBk0v/+1LEGYIPsWkWzqROwWMQI0nNjDiTw7Byd60tngYoKRQgiGHzvAhhgAWQgSi6pqiavQhjogC6GGxV26FayvZArvY7WsjWYrn+2urbMh0r9X5rep65XlHmuYQkmKj7UICkADDaoOIsAytRNT/zrEs3hJMJNlJocV7rZaIy9/oDjL2S7KNRGUiAynReee2s+alTqLhL4XzLOyCb1kbrd557Lm51CS3YWQSSOT9burp6Fren0ZiTW2lKahAAyoHSDz7ALXPJRNsbAwVQRoawLeOUG//7UsQMAwvdiRItJEpJUDThyPGI6QiFi5nGdGEoBVKrFNe6Zbo6qyTJ+9RKGT+/XVqsmjv/L8u17IrFv9rUb1U6kQE3yEZi3P9PJaiqsp7fdvvM7Tg9zJ7p5ra0o0gIaVAcxjGKqGlyDGMsth6OqcaD3bR/9DG9W/+jf/9v79v//q30//5SiTOKcyGHvcxWUuqK63VWaGFPuKdRLQo2koytMGWYpWAXvKFEurogZobPHOE2CpAbR3jiJZNjFknS9SX0v///84p4cSHyigmeVDPD//tSxBCDyKWvAgaAc8kStmAAoBp4K1clSAbkzsFoRTKrqDIULBYhjBkQkTEg/RboECC4bg67PAZyCJAlAGhQg1G//////////2ETj1E65Z1n6iyRJKHJuxJ9Qf86THKPwoXKuRqOkTtqtS1lEUjGo2DE81Bj5P0iVLOujmPtEgFFQFFf////////+80UgQCEh7uXZjm2FAiebKRMPLMdwi4gtFFLrILOIYaUQSDHJrtYYDRIG6QQInjjSUgSI2uLLQl0GDkClEO//////////8n/+1LEKYHJIbD+AoDTyQw2X9QQGnpJ7sDb5uYXCZ9US3BSDi3JLDaUBUkYEgbgYKpIynIFcKV00SOgcElhj+cTlJJImgK4uLIVuhnB2N0Af//////9JpED0yXtlQ0WRAk9onh6GnprskimzYmcbYSgwu3LOWlqRqeLtIQxphPg+IWmSJkjkEXD0sgOv///9oBDMBsB4CJFA1IxKPUUUQBDJJgjUIKV4JEKR1KQoUpi1GEpVCq9UhO6JQSrjOoBv//////BY41EGk72gcVKRxgCCv/7UsRBg4eBoQwgANPgybRiiAAOfEdAiuRyxlpEQUke48tgJNSeki9ZInhdsko8kiSMajrSDHahpJRk18p+eW5gkKv//////knp2SWPeMi4MpYIn2PUQI6VBR4lK9lO0iiiOum+UZSMsqHWWpDSnToz5XhO86CJmgABr////oVCChRB9EqGNMXBQrEiwTMzgMHCqJBoFwbjFVVtQKg0YCMZmFBZgxAELFMLsFgjhB////30VhNFcEC7WtDDyBHQCSixzBDpaIdgYIloBaFYWKcg//tSxGgDiBGw/iAA08jaNCIIABp9JRThxwgLChNRwji2FCVcMt947gB//////flkU8IEj2yeUxUhBC8w9Gwtt6HBBubSOE+MRXsMSUgsotRCkyRSc2f2JJpKtA0mRSSIHH7w4F///////yhrA1BB3pFEiSVAQDBRuhJZZ9GkE0mWRQKEm0BA2FYCxZSx4zoSR0MtEGk80FQBYJaMWUkB1p9VAAJ///////8IIFk9T6BnZ9hzE3crbMaIZ01RlatZRB0GQo7TKNUofsL4Ygd0kJb/+1LEioOGvZ0OQABz6Ne0IIQADn0aZDIpCknBplYe//////9osm0iFYihNqaIhjSAVqPe2jQRQQ9kqRGfg1xMxNGTeaiyy6+EyOTNoXJPppeHSfFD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bt4bmfGqftwMYHsVZv/7UsRFAgowhS1OposBQBDj5eyJaB9x1AUzXhT4YOz8ocG2r/5O6DFazyP+pQBhRkAAMAdmHWkmBSCwaPIpxgbgGGHKTQb4IKRgzBgn1oGGIo3LxfZlssktN3rP/p6fOA6vMqVZRoxERvd9DlctClLigGPp0FHYdO3s5AQXS5Zd0WAjMEoI008AegELYYbZc5xykXGE4GicweBA+HAl5/EgrC+71RKTuvdvcrZklLWLb+tpZJ/43/znMWyxyxJK/2jCNfT/+lUAktkrSUBIcA5E//tSxFICCZh5IO9oqYkyDSNJ7b0IAmRpPl4mCmF0YR7tp7XfhiII5rsBYcOQ8FDZtXOpWV2a2ktuRqJapp3/yHAB/aXWGrolb9ROpHrsXusmu/7v6f6/6XqptIV+uwwXJc5AxIiARMOpbk2cgxDBtBmOQFExCFAEPUfoi60OU07jMNjvfKdX8PyxQaDhG1LvsrA2pe1tf7neh//X93/p1///agQm1I4zZqNzMFFYyN/xYIGltyaggbJgsgyGBYBWyhd7dp2cjOJ5c0d3rfpgTY3/+1LEYwOJoEUUL3cGQSqIooXfcIi7KtGvr+j6v9P/96jGv/6f/0gADLBlgBas4DAw6jzP5DKEgTNRyjbsMXMHkMgIFiDAPVXrcgZtaCJRTGJRrtHZ7Unf/KlL+vL3PVVt4t+76aPEX//93v+2rq/oAFaEAqQwGJOWwwqcU+e1E1WM805z43xE8wSLw0pDIxCAk9mDssSa69/KST0dW9hq/TXu9+aQTN9pRxf0ybNX6L6P9v/eRzv2fnQSBRCCINFQwjKsz8AQ2JZoxYiM4SAo4//7UsR1Awf0RxhueabBJYjhCZ74SBlAwaZo3FJAy0KcJYbAmuSfTBloqmk76uSBJQEhNpETXIHQZAY+kk1LVRQUwFRTQng2K6bj4vzVTEFNRTQuMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//tSxI6DSThE/kz3AsE6ilxB3CVRVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=";
    let audioPlayed = false;

    function playSynthChime() {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        const ctx = new AC();
        if (ctx.state === "suspended") ctx.resume().catch(function() {});
        const now = ctx.currentTime + 0.01;
        const notes = [
          { f: 642, t: 0.0, d: 0.34, g: 0.16 },
          { f: 963, t: 0.11, d: 0.52, g: 0.18 },
          { f: 1284, t: 0.11, d: 0.42, g: 0.05 }
        ];
        notes.forEach(function(n) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(n.f, now + n.t);
          gain.gain.setValueAtTime(0.0001, now + n.t);
          gain.gain.exponentialRampToValueAtTime(n.g, now + n.t + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + n.t);
          osc.stop(now + n.t + n.d + 0.02);
        });
        setTimeout(function() { try { ctx.close(); } catch (_) {} }, 900);
        return true;
      } catch (_) {
        return false;
      }
    }

    function playSplashSound() {
      if (audioPlayed) return;
      audioPlayed = true;
      if (SFX_B64) {
        try {
          const a = new Audio("data:audio/mp3;base64," + SFX_B64);
          a.volume = 0.85;
          const pr = a.play();
          if (pr && pr.catch) {
            pr.catch(function() { audioPlayed = false; playSynthChime(); });
          }
          return;
        } catch (_) {}
      }
      playSynthChime();
    }

    function mountSplash() {
      if (!document.body || document.getElementById("holoSplashOnly")) return;

      const st = document.createElement("style");
      st.id = "holoSplashOnlyStyle";
      st.textContent =
        "@keyframes hsPop{0%{opacity:0;transform:scale(.82) translateY(8px)}100%{opacity:1;transform:scale(1) translateY(0)}}" +
        "@keyframes hsDraw{0%{stroke-dashoffset:104}100%{stroke-dashoffset:0}}" +
        "@keyframes hsBlink{0%,44%,56%,100%{transform:scaleY(1)}50%{transform:scaleY(.08)}}" +
        "@keyframes hsHalo{0%{opacity:.55;transform:scale(.7)}100%{opacity:0;transform:scale(1.65)}}" +
        "@keyframes hsText{0%{opacity:0;transform:translateY(8px);letter-spacing:7px}100%{opacity:1;transform:translateY(0);letter-spacing:4.5px}}" +
        "#holoSplashOnly{position:fixed;inset:0;z-index:2147483640;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(circle at 50% 44%,#ffffff 0%,#f8fafc 72%,#f1f5f9 100%);color:#0f172a;transition:opacity .38s cubic-bezier(.22,1,.36,1),transform .38s cubic-bezier(.22,1,.36,1);}" +
        "#holoSplashOnly.hs-exit{opacity:0;transform:scale(1.06);pointer-events:none;}" +
        "#holoSplashOnly .hs-wrap{position:relative;width:96px;height:96px;display:flex;align-items:center;justify-content:center;}" +
        "#holoSplashOnly .hs-ring{position:absolute;inset:8px;border-radius:50%;border:1.5px solid rgba(15,23,42,0.14);animation:hsHalo 1.15s .15s cubic-bezier(.22,1,.36,1) forwards;}" +
        "#holoSplashOnly .hs-svg{width:84px;height:84px;animation:hsPop .42s cubic-bezier(.22,1,.36,1) both;}" +
        "#holoSplashOnly .hs-eye{transform-box:fill-box;transform-origin:center;animation:hsBlink 1.1s .12s ease-in-out both;}" +
        "#holoSplashOnly .hs-arc{stroke-dasharray:104;stroke-dashoffset:104;animation:hsDraw .55s .14s cubic-bezier(.22,1,.36,1) forwards;}" +
        "#holoSplashOnly .hs-word{font-family:system-ui,-apple-system,sans-serif;font-size:13px;font-weight:900;color:#0f172a;text-transform:uppercase;opacity:0;animation:hsText .48s .26s cubic-bezier(.22,1,.36,1) forwards;}";
      (document.head || document.documentElement).appendChild(st);

      const sp = document.createElement("div");
      sp.id = "holoSplashOnly";
      sp.innerHTML =
        '<div class="hs-wrap">' +
          '<div class="hs-ring"></div>' +
          '<svg class="hs-svg" viewBox="0 0 100 100" aria-hidden="true">' +
            '<circle class="hs-eye" cx="35" cy="36" r="5.5" fill="currentColor"/>' +
            '<circle class="hs-eye" cx="65" cy="36" r="5.5" fill="currentColor"/>' +
            '<path class="hs-arc" d="M21 55 Q50 86 79 55" fill="none" stroke="currentColor" stroke-width="6.5" stroke-linecap="round"/>' +
          '</svg>' +
        '</div>' +
        '<div class="hs-word">HOLO TV</div>';

      function unlockOnSplashTap() { playSplashSound(); }
      sp.addEventListener("pointerdown", unlockOnSplashTap, { once: true });
      document.body.appendChild(sp);

      setTimeout(playSplashSound, 180);
      setTimeout(function() {
        sp.classList.add("hs-exit");
      }, 1250);
      setTimeout(function() {
        sp.removeEventListener("pointerdown", unlockOnSplashTap);
        if (sp.parentNode) sp.parentNode.removeChild(sp);
        if (st.parentNode) st.parentNode.removeChild(st);
      }, 1680);
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountSplash, { once: true });
    } else {
      mountSplash();
    }
  })();
  /* HOLO_SPLASH_ONLY_END */

  /* HOLO_UX_SFX_START */
  (function initHoloVoiceOnly() {
    if (window.__HOLO_VOICE_V43__) return;
    window.__HOLO_VOICE_V43__ = true;

    if (!document.getElementById("holoVoiceStyle")) {
      const st = document.createElement("style");
      st.id = "holoVoiceStyle";
      st.textContent =
        "@keyframes hvPulse{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,0.45)}70%{box-shadow:0 0 0 9px rgba(239,68,68,0)}}" +
        "#holoVoiceBtn{position:absolute;z-index:20;width:30px;height:30px;border:none;border-radius:50%;background:rgba(15,23,42,0.06);color:#0f172a;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;transition:background .18s ease,transform .15s ease;-webkit-tap-highlight-color:transparent;}" +
        "#holoVoiceBtn:active{transform:translateY(-50%) scale(0.9);}" +
        "#holoVoiceBtn.hv-on{background:#ef4444;color:#ffffff;animation:hvPulse 1.3s infinite;}" +
        "#holoVoiceToast{position:fixed;top:16px;left:50%;transform:translateX(-50%) translateY(-16px);z-index:99995;padding:8px 15px;border-radius:999px;background:rgba(15,23,42,0.92);color:#ffffff;font-family:system-ui,-apple-system,sans-serif;font-size:12px;font-weight:800;box-shadow:0 10px 24px rgba(0,0,0,0.25);opacity:0;pointer-events:none;transition:all .22s ease;white-space:nowrap;}#holoVoiceToast.show{opacity:1;transform:translateX(-50%) translateY(0);}";
      (document.head || document.documentElement).appendChild(st);
    }

    const MIC_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';

    function showVToast(msg) {
      let el = document.getElementById("holoVoiceToast");
      if (!el && document.body) {
        el = document.createElement("div");
        el.id = "holoVoiceToast";
        document.body.appendChild(el);
      }
      if (!el) return;
      el.textContent = msg;
      el.classList.add("show");
      clearTimeout(el._t);
      el._t = setTimeout(function() { el.classList.remove("show"); }, 2300);
    }

    function findSearchInput() {
      const sels = [
        'input[type="search"]',
        'input[placeholder*="earch" i]',
        'input[placeholder*="movie" i]',
        'input[id*="search" i]',
        'input[name*="search" i]',
        'input[type="text"]'
      ];
      for (let i = 0; i < sels.length; i++) {
        const el = document.querySelector(sels[i]);
        if (el && el.offsetWidth > 90 && el.offsetHeight > 22) return el;
      }
      return null;
    }

    let activeRec = null;
    function positionMic(inp, btn) {
      if (!inp || !btn || !inp.offsetWidth) return;
      btn.style.top = (inp.offsetTop + inp.offsetHeight / 2) + "px";
      btn.style.left = (inp.offsetLeft + inp.offsetWidth - 36) + "px";
      btn.style.transform = "translateY(-50%)";
    }

    function triggerSearch(inp, text) {
      const clean = (text || "").trim().replace(/[.?!]+$/, "");
      if (!clean) return;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      if (setter) setter.call(inp, clean);
      else inp.value = clean;
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.dispatchEvent(new Event("change", { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
      const form = inp.closest("form");
      if (form) {
        const sub = form.querySelector('button[type="submit"], input[type="submit"]');
        if (sub) sub.click();
      }
    }

    window.__holoOnVoiceResult = function(spoken) {
      const curInp = findSearchInput();
      if (curInp && spoken) {
        triggerSearch(curInp, spoken);
        showVToast("◡̈ Searching: " + spoken.slice(0, 24));
      }
    };
    function mountVoiceBtn() {
      const inp = findSearchInput();
      if (!inp || !inp.parentElement) return;
      const parent = inp.parentElement;
      if (getComputedStyle(parent).position === "static") parent.style.position = "relative";
      if (!inp.dataset.holoPad) {
        inp.dataset.holoPad = "1";
        inp.style.paddingRight = "42px";
      }
      let btn = document.getElementById("holoVoiceBtn");
      if (!btn) {
        btn = document.createElement("button");
        btn.id = "holoVoiceBtn";
        btn.type = "button";
        btn.setAttribute("aria-label", "Voice search");
        btn.innerHTML = MIC_SVG;
        parent.appendChild(btn);

        btn.onclick = function(ev) {
          ev.preventDefault();
          ev.stopPropagation();
          const curInp = findSearchInput() || inp;
          if (window.AndroidBridge && typeof window.AndroidBridge.startVoiceSearch === "function") {
            window.AndroidBridge.startVoiceSearch();
            return;
          }
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SR) {
            curInp.focus();
            showVToast("🎙️ Keyboard mic use karo (WebView mic off)");
            return;
          }
          if (activeRec) {
            try { activeRec.stop(); } catch (_) {}
            activeRec = null;
            btn.classList.remove("hv-on");
            return;
          }
          try {
            const rec = new SR();
            activeRec = rec;
            rec.lang = "en-IN";
            rec.interimResults = true;
            rec.maxAlternatives = 1;
            btn.classList.add("hv-on");
            showVToast("🎙️ Listening... Movie ka naam bolo");
            rec.onresult = function(resEv) {
              const transcript = Array.prototype.map.call(resEv.results, function(r) { return r[0].transcript; }).join("");
              const isFinal = resEv.results[resEv.results.length - 1].isFinal;
              if (transcript) {
                curInp.value = transcript;
                curInp.dispatchEvent(new Event("input", { bubbles: true }));
              }
              if (isFinal && transcript) {
                triggerSearch(curInp, transcript);
                showVToast("◡̈ Searching: " + transcript.slice(0, 24));
              }
            };
            rec.onerror = function(errEv) {
              btn.classList.remove("hv-on");
              activeRec = null;
              if (errEv && (errEv.error === "not-allowed" || errEv.error === "service-not-allowed")) {
                curInp.focus();
                showVToast("🎙️ Mic blocked — keyboard mic use karo");
              } else {
                showVToast("🎙️ Awaaz clear nahi aayi, fir try karo");
              }
            };
            rec.onend = function() {
              btn.classList.remove("hv-on");
              activeRec = null;
            };
            rec.start();
          } catch (_) {
            btn.classList.remove("hv-on");
            activeRec = null;
            curInp.focus();
            showVToast("🎙️ Keyboard mic use karo");
          }
        };
      } else if (btn.parentElement !== parent) {
        parent.appendChild(btn);
      }
      positionMic(inp, btn);
    }

    function safeMount() {
      mountVoiceBtn();
      setTimeout(mountVoiceBtn, 450);
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", safeMount, { once: true });
    } else {
      safeMount();
    }
    window.addEventListener("resize", mountVoiceBtn, { passive: true });
    document.addEventListener("focusin", function(e) {
      if (e.target && e.target.tagName === "INPUT") mountVoiceBtn();
    }, { passive: true });
  })();
  /* HOLO_UX_SFX_END */

  /* HOLO_HERO_COLLAGE_START */
  (function initHoloHeroV46() {
    if (window.__HOLO_HERO_V46__) return;
    window.__HOLO_HERO_V46__ = true;

    if (!document.getElementById("holoHeroStyle")) {
      const st = document.createElement("style");
      st.id = "holoHeroStyle";
      st.textContent =
        "@keyframes hhPopIn{0%{opacity:0;transform:translate(-50%,34px) scale(0.42) rotate(0deg)}70%{opacity:1;transform:translate(-50%,-4px) scale(1.04) rotate(var(--rot))}100%{opacity:1;transform:translate(-50%,0px) scale(1) rotate(var(--rot))}}" +
        "@keyframes hhFloatA{0%,100%{transform:translate(-50%,0px) rotate(var(--rot))}50%{transform:translate(-50%,-7px) rotate(var(--rot2))}}" +
        "@keyframes hhFloatB{0%,100%{transform:translate(-50%,0px) rotate(var(--rot))}50%{transform:translate(-50%,6px) rotate(var(--rot2))}}" +
        "@keyframes hhBadgeIn{0%{opacity:0;transform:translateY(10px)}100%{opacity:1;transform:translateY(0)}}" +

        "#holoHeroStage{position:relative;overflow:hidden;margin:10px 12px 12px;padding:12px 10px 14px;border-radius:26px;background:radial-gradient(circle at 50% 34%,#ffffff 0%,#f8fbff 62%,#e8f2ff 100%);border:1px solid rgba(15,23,42,0.07);box-shadow:0 14px 34px -14px rgba(15,23,42,0.14);text-align:center;user-select:none;-webkit-user-select:none;}" +
        "#holoHeroStage .hh-canvas{position:relative;width:100%;height:208px;margin:0 auto;max-width:390px;}" +
        "#holoHeroStage .hh-card{position:absolute;border-radius:16px;overflow:hidden;background:#e2e8f0;border:2.5px solid #ffffff;box-shadow:0 14px 28px -8px rgba(15,23,42,0.28);cursor:pointer;opacity:0;will-change:transform,opacity;-webkit-tap-highlight-color:transparent;transition:box-shadow .2s ease;}" +
        "#holoHeroStage .hh-card img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none;}" +
        "#holoHeroStage .hh-card:active{box-shadow:0 6px 14px rgba(15,23,42,0.24);filter:brightness(0.95);}" +
        "#holoHeroStage.hh-play .hh-c0{animation:hhPopIn .68s .04s cubic-bezier(.22,1.25,.36,1) forwards, hhFloatA 4.8s .85s ease-in-out infinite;}" +
        "#holoHeroStage.hh-play .hh-c1{animation:hhPopIn .68s .12s cubic-bezier(.22,1.25,.36,1) forwards, hhFloatB 5.4s .95s ease-in-out infinite;}" +
        "#holoHeroStage.hh-play .hh-c2{animation:hhPopIn .68s .20s cubic-bezier(.22,1.25,.36,1) forwards, hhFloatA 5.1s 1.05s ease-in-out infinite;}" +
        "#holoHeroStage.hh-play .hh-c3{animation:hhPopIn .68s .28s cubic-bezier(.22,1.25,.36,1) forwards, hhFloatB 5.7s 1.15s ease-in-out infinite;}" +
        "#holoHeroStage.hh-play .hh-c4{animation:hhPopIn .68s .36s cubic-bezier(.22,1.25,.36,1) forwards, hhFloatA 5.3s 1.25s ease-in-out infinite;}" +

        "#holoHeroStage .hh-c0{width:96px;height:134px;left:50%;top:12px;z-index:5;--rot:-2.5deg;--rot2:1deg;}" +
        "#holoHeroStage .hh-c1{width:80px;height:112px;left:17%;top:22px;z-index:3;--rot:-13deg;--rot2:-9.5deg;}" +
        "#holoHeroStage .hh-c2{width:80px;height:112px;left:83%;top:20px;z-index:3;--rot:12deg;--rot2:8.5deg;}" +
        "#holoHeroStage .hh-c3{width:74px;height:102px;left:29%;top:94px;z-index:4;--rot:8deg;--rot2:11deg;}" +
        "#holoHeroStage .hh-c4{width:74px;height:102px;left:71%;top:92px;z-index:4;--rot:-9deg;--rot2:-6deg;}" +

        "#holoHeroStage .hh-meta{margin-top:4px;opacity:0;}" +
        "#holoHeroStage.hh-play .hh-meta{animation:hhBadgeIn .45s .35s ease forwards;}" +
        "#holoHeroStage .hh-title{font-family:system-ui,-apple-system,sans-serif;font-size:17px;font-weight:900;letter-spacing:-0.4px;color:#0f172a;line-height:1.2;}" +
        "#holoHeroStage .hh-sub{font-family:system-ui,-apple-system,sans-serif;font-size:11.5px;font-weight:600;color:#64748b;margin-top:3px;}" +

        /* Hide the ENTIRE grid cell card (poster + title + box) cleanly */
        "[data-holo-dedup='1']{display:none !important;}" +

        /* Clean Inline Search Bar right below the floating collage */
        ".holo-inline-search{margin:0 12px 14px !important;padding:5px 6px 5px 10px !important;border-radius:999px !important;background:#ffffff !important;border:1.5px solid rgba(15,23,42,0.12) !important;box-shadow:0 8px 22px -10px rgba(15,23,42,0.18) !important;display:flex !important;align-items:center !important;gap:7px !important;}" +
        ".holo-inline-search input{border:none !important;outline:none !important;box-shadow:none !important;background:transparent !important;border-radius:999px !important;height:38px !important;font-size:13px !important;padding-right:38px !important;}" +
        ".holo-inline-search button:not(#holoVoiceBtn){border-radius:999px !important;height:38px !important;padding:0 18px !important;flex-shrink:0 !important;}";
      (document.head || document.documentElement).appendChild(st);
    }

    let activeSearchRow = null;
    let cachedHero = [];
    let lastPosterSig = "";
    let splashPoll = null;
    let syncTimer = null;

    function findSearchInput() {
      const sels = [
        'input[type="search"]',
        'input[placeholder*="earch" i]',
        'input[placeholder*="movie" i]',
        'input[id*="search" i]',
        'input[name*="search" i]',
        'input[type="text"]'
      ];
      for (let i = 0; i < sels.length; i++) {
        const el = document.querySelector(sels[i]);
        if (el && el.offsetWidth > 80 && el.offsetHeight > 20) return el;
      }
      return null;
    }

    function findSearchRow(inp) {
      if (!inp) return null;
      let cur = inp.parentElement;
      for (let d = 0; d < 3 && cur && cur !== document.body; d++) {
        const hasSearchBtn = Array.prototype.some.call(cur.querySelectorAll("button"), function(b) {
          return b.id !== "holoVoiceBtn" && (b.textContent || "").toLowerCase().indexOf("search") !== -1;
        });
        if (hasSearchBtn && cur.offsetHeight < 110) return cur;
        cur = cur.parentElement;
      }
      return inp.parentElement;
    }

    // Climb to the true outer grid card (direct child of the multi-card movie grid container)
    function findGridCard(im) {
      let cur = im;
      while (cur && cur.parentElement && cur.parentElement !== document.body) {
        const parent = cur.parentElement;
        const kids = parent.children;
        if (kids.length >= 3) {
          let imgKids = 0;
          for (let k = 0; k < kids.length; k++) {
            const child = kids[k];
            if (child.id === "holoHeroStage" || child.id === "holoTgPill") continue;
            if (child.querySelector && child.querySelector("img")) imgKids++;
          }
          if (imgKids >= 3) return cur;
        }
        cur = parent;
      }
      return im.closest("a, article, .card, .movie-card, .item") || im.parentElement || im;
    }

    function isHomeView() {
      if (document.getElementById("holoStreamModal")) return false;
      if (document.getElementById("streamSlot")) return false;
      const inp = findSearchInput();
      if (!inp) return false;
      const btns = document.querySelectorAll("header button, nav button, button");
      for (let i = 0; i < btns.length && i < 12; i++) {
        const tx = (btns[i].textContent || "").trim().toLowerCase();
        if (tx.indexOf("back") !== -1 && btns[i].offsetWidth > 0 && btns[i].getBoundingClientRect().top < 95) {
          return false;
        }
      }
      return true;
    }

    function isPageOne() {
      const txt = (document.body && document.body.innerText) ? document.body.innerText : "";
      const m = txt.match(/\bPAGE\s+(\d+)\b/i);
      return !m || m[1] === "1";
    }

    function collectGridCards() {
      const imgs = document.querySelectorAll("img");
      const out = [];
      const seenCard = new Set();
      for (let i = 0; i < imgs.length; i++) {
        const im = imgs[i];
        if (!im.src) continue;
        if (im.closest("#holoHeroStage, #holoTgPill, #holoTgDetailCard, #holoSplashOnly, header, nav")) continue;
        const card = findGridCard(im);
        if (!card || seenCard.has(card)) continue;
        const alreadyHidden = card.getAttribute("data-holo-dedup") === "1";
        if (!alreadyHidden) {
          const r = im.getBoundingClientRect();
          if (r.width < 55 || r.height < 75) continue;
        }
        seenCard.add(card);
        const titleEl = card.querySelector("h1, h2, h3, h4, p, span");
        const title = (im.alt || (titleEl && titleEl.textContent) || "Movie").trim();
        out.push({ src: im.src, alt: title, card: card });
      }
      return out;
    }

    function restoreAllDedup() {
      document.querySelectorAll("[data-holo-dedup='1']").forEach(function(el) {
        el.removeAttribute("data-holo-dedup");
      });
    }

    function triggerHeroAnimation(stage) {
      if (!stage) return;
      if (splashPoll) { clearInterval(splashPoll); splashPoll = null; }
      const splash = document.getElementById("holoSplashOnly");
      if (splash && !splash.classList.contains("hs-exit")) {
        let tries = 0;
        splashPoll = setInterval(function() {
          tries++;
          const sp = document.getElementById("holoSplashOnly");
          if (!sp || sp.classList.contains("hs-exit") || tries > 26) {
            clearInterval(splashPoll);
            splashPoll = null;
            stage.classList.remove("hh-play");
            void stage.offsetWidth;
            stage.classList.add("hh-play");
          }
        }, 100);
      } else {
        stage.classList.remove("hh-play");
        void stage.offsetWidth;
        stage.classList.add("hh-play");
      }
    }

    function cleanupHomeMode() {
      restoreAllDedup();
      if (activeSearchRow) {
        activeSearchRow.classList.remove("holo-inline-search");
        activeSearchRow = null;
      }
      const stage = document.getElementById("holoHeroStage");
      if (stage) stage.style.display = "none";
    }

    function syncHomeHero() {
      if (!document.body) return;
      if (!isHomeView()) {
        cleanupHomeMode();
        return;
      }

      const inp = findSearchInput();
      const sRow = findSearchRow(inp);

      if (sRow && sRow !== activeSearchRow) {
        if (activeSearchRow) activeSearchRow.classList.remove("holo-inline-search");
        activeSearchRow = sRow;
      }
      if (activeSearchRow && !activeSearchRow.classList.contains("holo-inline-search")) {
        activeSearchRow.classList.add("holo-inline-search");
        setTimeout(function() { window.dispatchEvent(new Event("resize")); }, 60);
      }

      const isSearching = inp && (inp.value || "").trim().length > 0;
      let stage = document.getElementById("holoHeroStage");

      if (isSearching) {
        if (stage) stage.style.display = "none";
        restoreAllDedup();
        return;
      }

      const gridCards = collectGridCards();
      if (isPageOne() && gridCards.length >= 5) {
        cachedHero = gridCards.slice(0, 5);
      } else if (!cachedHero.length && gridCards.length >= 3) {
        cachedHero = gridCards.slice(0, 5);
      }
      if (cachedHero.length < 3) return;

      if (!stage) {
        stage = document.createElement("section");
        stage.id = "holoHeroStage";
        stage.innerHTML =
          '<div class="hh-canvas"></div>' +
          '<div class="hh-meta">' +
            '<div class="hh-title">Latest on HOLO TV ◡̈</div>' +
            '<div class="hh-sub">Tap any floating poster to watch in HD</div>' +
          '</div>';
      }
      if (activeSearchRow && activeSearchRow.parentElement) {
        if (stage.nextSibling !== activeSearchRow) {
          activeSearchRow.parentElement.insertBefore(stage, activeSearchRow);
          setTimeout(function() { window.dispatchEvent(new Event("resize")); }, 60);
        }
      }

      stage.style.display = "block";

      // Clear any stale dedup flags on inner wrappers, then hide ONLY the true outer grid card
      restoreAllDedup();
      const heroSrcSet = new Set(cachedHero.map(function(p) { return p.src; }));
      gridCards.forEach(function(item) {
        if (heroSrcSet.has(item.src)) {
          item.card.setAttribute("data-holo-dedup", "1");
        }
      });

      const sig = cachedHero.map(function(p) { return p.src; }).join("|");
      if (sig !== lastPosterSig) {
        lastPosterSig = sig;
        const canvas = stage.querySelector(".hh-canvas");
        if (canvas) {
          canvas.innerHTML = "";
          cachedHero.forEach(function(p, idx) {
            const tile = document.createElement("div");
            tile.className = "hh-card hh-c" + idx;
            tile.innerHTML = '<img src="' + p.src + '" alt="' + (p.alt || "").replace(/"/g, "") + '">';
            tile.onclick = function() {
              const allImgs = document.querySelectorAll('img[src="' + p.src + '"]');
              for (let j = 0; j < allImgs.length; j++) {
                if (!allImgs[j].closest("#holoHeroStage")) {
                  const targetCard = findGridCard(allImgs[j]);
                  const clickable = targetCard.matches("a, [onclick]") ? targetCard : (targetCard.querySelector("a, [onclick]") || targetCard);
                  clickable.click();
                  return;
                }
              }
              if (p.card && document.body.contains(p.card)) {
                const clickable = p.card.matches("a, [onclick]") ? p.card : (p.card.querySelector("a, [onclick]") || p.card);
                clickable.click();
              }
            };
            canvas.appendChild(tile);
          });
        }
        triggerHeroAnimation(stage);
      } else if (!stage.classList.contains("hh-play")) {
        triggerHeroAnimation(stage);
      }
    }

    function scheduleSync(delay) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(syncHomeHero, delay || 160);
    }

    const heroObs = new MutationObserver(function() { scheduleSync(180); });
    if (document.body) {
      heroObs.observe(document.body, { childList: true, subtree: true });
    } else {
      document.addEventListener("DOMContentLoaded", function() {
        heroObs.observe(document.body, { childList: true, subtree: true });
        scheduleSync(120);
      }, { once: true });
    }

    document.addEventListener("input", function(e) {
      if (e.target && e.target.tagName === "INPUT") scheduleSync(120);
    }, { passive: true });
    document.addEventListener("click", function() { scheduleSync(180); }, { passive: true });
    window.addEventListener("popstate", function() { scheduleSync(150); });
    scheduleSync(220);
    setTimeout(syncHomeHero, 850);
  })();
  /* HOLO_HERO_COLLAGE_END */

  /* HOLO_WEB_FUNNEL_START */
  (function initHoloWebFunnelV49() {
    // STRICT APP GUARD: HOLO TV APK ke andar yeh block 100% OFF rahega
    if (window.AndroidBridge && !window.AndroidBridge.__isWebShim) return;
    if (window.__HOLO_WEB_FUNNEL_V49__) return;
    window.__HOLO_WEB_FUNNEL_V49__ = true;

    const APK_URL = "https://holotv.pages.dev/download/HOLO_TV_Official.apk";

    if (!document.getElementById("holoWebFunnelStyle")) {
      const st = document.createElement("style");
      st.id = "holoWebFunnelStyle";
      st.textContent =
        "@keyframes hwfShine{0%{transform:translateX(-140%) skewX(-20deg)}38%,100%{transform:translateX(260%) skewX(-20deg)}}" +
        "@keyframes hwfUp{0%{opacity:0;transform:translateY(22px) scale(.97)}100%{opacity:1;transform:translateY(0) scale(1)}}" +
        "#holoWebAppCta{position:relative;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;gap:8px;margin:11px auto 2px;padding:10px 18px;border-radius:999px;background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);color:#ffffff !important;text-decoration:none !important;font-family:system-ui,-apple-system,sans-serif;font-size:12.5px;font-weight:800;letter-spacing:-0.1px;box-shadow:0 10px 24px -6px rgba(15,23,42,0.42);border:1px solid rgba(255,255,255,0.14);cursor:pointer;transition:transform .16s ease;-webkit-tap-highlight-color:transparent;}" +
        "#holoWebAppCta::after{content:'';position:absolute;top:0;left:0;width:36%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,0.22),transparent);animation:hwfShine 4.2s ease-in-out infinite;pointer-events:none;}" +
        "#holoWebAppCta:active{transform:scale(0.95);}" +
        "#holoWebAppCta .hwf-badge{background:#10b981;color:#ffffff;font-size:9px;font-weight:900;letter-spacing:0.5px;padding:3px 7px;border-radius:999px;text-transform:uppercase;}" +
        "#holoWebAdSlotTop{display:none;margin:0 12px 12px;border-radius:14px;overflow:hidden;text-align:center;}" +

        "#holoTrustOverlay{position:fixed;inset:0;z-index:2147483630;background:rgba(15,23,42,0.58);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);display:none;align-items:flex-end;justify-content:center;padding:14px;font-family:system-ui,-apple-system,sans-serif;}" +
        "#holoTrustOverlay.open{display:flex;}" +
        "#holoTrustCard{width:100%;max-width:390px;background:#ffffff;color:#0f172a;border-radius:26px;padding:20px 18px 18px;box-shadow:0 24px 60px rgba(15,23,42,0.34);animation:hwfUp .24s cubic-bezier(.22,1,.36,1) both;text-align:left;position:relative;}" +
        "#holoTrustClose{position:absolute;top:14px;right:14px;width:30px;height:30px;border-radius:50%;border:none;background:#f1f5f9;color:#475569;font-size:16px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;}" +
        ".ht-head{display:flex;align-items:center;gap:12px;margin-bottom:14px;}" +
        ".ht-logo{width:50px;height:50px;border-radius:16px;background:linear-gradient(145deg,#ffffff,#f1f5f9);border:1.5px solid rgba(15,23,42,0.1);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 18px -6px rgba(15,23,42,0.18);flex-shrink:0;}" +
        ".ht-title{font-size:17px;font-weight:900;letter-spacing:-0.3px;color:#0f172a;line-height:1.2;}" +
        ".ht-sub{font-size:11.5px;font-weight:700;color:#059669;margin-top:3px;}" +
        ".ht-pills{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;}" +
        ".ht-pill{font-size:11px;font-weight:700;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;padding:5px 10px;border-radius:999px;}" +
        ".ht-steps{background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;padding:11px 13px;margin-bottom:15px;font-size:12px;line-height:1.55;color:#334155;}" +
        ".ht-steps b{color:#0f172a;}" +
        "#holoTrustGo{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;padding:13px 16px;border-radius:16px;background:#0f172a;color:#ffffff !important;text-decoration:none !important;font-size:14px;font-weight:900;box-shadow:0 12px 24px -8px rgba(15,23,42,0.45);}" +
        "#holoTrustGo:active{transform:scale(0.98);}" +
        ".ht-note{text-align:center;font-size:10.5px;color:#64748b;margin-top:9px;font-weight:600;}";
      (document.head || document.documentElement).appendChild(st);
    }

    function openTrustModal() {
      let ov = document.getElementById("holoTrustOverlay");
      if (!ov) {
        ov = document.createElement("div");
        ov.id = "holoTrustOverlay";
        ov.innerHTML =
          '<div id="holoTrustCard" role="dialog" aria-modal="true">' +
            '<button id="holoTrustClose" type="button" aria-label="Close">✕</button>' +
            '<div class="ht-head">' +
              '<div class="ht-logo">' +
                '<svg viewBox="0 0 100 100" width="32" height="32" aria-hidden="true">' +
                  '<circle cx="35" cy="36" r="6" fill="#0f172a"/>' +
                  '<circle cx="65" cy="36" r="6" fill="#0f172a"/>' +
                  '<path d="M22 56 Q50 85 78 56" fill="none" stroke="#0f172a" stroke-width="7.5" stroke-linecap="round"/>' +
                '</svg>' +
              '</div>' +
              '<div>' +
                '<div class="ht-title">HOLO TV Official App</div>' +
                '<div class="ht-sub">✓ Signed Official APK • 100% Ad-Free</div>' +
              '</div>' +
            '</div>' +
            '<div class="ht-pills">' +
              '<span class="ht-pill">⚡ Ultra-Light (~38 KB)</span>' +
              '<span class="ht-pill">🚫 Zero Ads Inside</span>' +
              '<span class="ht-pill">🎙️ Voice Search</span>' +
            '</div>' +
            '<div class="ht-steps">' +
              '<b>Quick Install Guide:</b><br>' +
              '1. Neeche <b>Download Official APK</b> par tap karein.<br>' +
              '2. Chrome ka normal APK alert aaye toh <b>Download anyway</b> dabayein.<br>' +
              '3. File par tap karke <b>Install</b> karein — asli ◡̈ HOLO TV icon aa jayega.' +
            '</div>' +
            '<a id="holoTrustGo" href="' + APK_URL + '" download="HOLO_TV_Official.apk">⬇ Download Official APK Now</a>' +
            '<div class="ht-note">Direct from holotv.pages.dev • No Play Protect tricks, pure lightweight WebApp</div>' +
          '</div>';
        ov.addEventListener("click", function(e) {
          if (e.target === ov) ov.classList.remove("open");
        });
        document.body.appendChild(ov);
        document.getElementById("holoTrustClose").onclick = function() {
          ov.classList.remove("open");
        };
        document.getElementById("holoTrustGo").onclick = function() {
          const b = this;
          b.textContent = "✅ Downloading HOLO_TV_Official.apk...";
          setTimeout(function() {
            ov.classList.remove("open");
            b.textContent = "⬇ Download Official APK Now";
          }, 1600);
        };
      }
      ov.classList.add("open");
    }

    function mountWebCta() {
      const stage = document.getElementById("holoHeroStage");
      if (!stage) return false;
      if (document.getElementById("holoWebAppCta")) return true;

      const meta = stage.querySelector(".hh-meta") || stage;
      const btn = document.createElement("button");
      btn.id = "holoWebAppCta";
      btn.type = "button";
      btn.innerHTML =
        '<span>⬇ Download HOLO TV App ◡̈</span>' +
        '<span class="hwf-badge">Ad-Free</span>';
      btn.onclick = openTrustModal;
      meta.appendChild(btn);

      if (!document.getElementById("holoWebAdSlotTop") && stage.parentElement) {
        const slot = document.createElement("div");
        slot.id = "holoWebAdSlotTop";
        stage.parentElement.insertBefore(slot, stage.nextSibling);
      }
      return true;
    }

    let tries = 0;
    const iv = setInterval(function() {
      tries++;
      if (mountWebCta() || tries > 30) clearInterval(iv);
    }, 300);
  })();
  /* HOLO_WEB_FUNNEL_END */

  /* HOLO_WEB_ADS_START */
  (function initHoloWebAdsV50() {
    // DOUBLE SAFETY LOCK: App ke andar ya kisi aur domain par ads 100% OFF
    if (window.AndroidBridge && !window.AndroidBridge.__isWebShim) return;
    if ((location.hostname || "").toLowerCase() !== "holotv.pages.dev") return;
    if (window.__HOLO_ADSTERRA_V50__) return;
    window.__HOLO_ADSTERRA_V50__ = true;

    const AD_SCRIPTS = [
      "https://aarems.org/1/1a5d7aaf90d2639a5dac134ce35d3228",
      "https://bancadeltempoidea.org/14/2a761a17a86501dfc589356af08c21d4"
    ];

    function injectAdsterra() {
      if (window.AndroidBridge && !window.AndroidBridge.__isWebShim) return;
      const target = document.body || document.head || document.documentElement;
      if (!target) return;
      AD_SCRIPTS.forEach(function(src) {
        if (document.querySelector('script[src="' + src + '"]')) return;
        const s = document.createElement("script");
        s.setAttribute("data-cfasync", "false");
        s.async = true;
        s.src = src;
        target.appendChild(s);
      });
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function() {
        setTimeout(injectAdsterra, 700);
      }, { once: true });
    } else {
      setTimeout(injectAdsterra, 700);
    }
  })();
  /* HOLO_WEB_ADS_END */

  /* HOLO_SAFE_CLICK_START */
  (function initHoloSafeClickV52() {
    if (window.__HOLO_SAFE_CLICK_V52__) return;
    window.__HOLO_SAFE_CLICK_V52__ = true;

    const byUrl = Object.create(null);
    const byPoster = Object.create(null);
    const allItems = [];
    let lastOpenTs = 0;

    function normUrl(u) {
      return String(u || "").trim().replace(/^https?:/i, "");
    }
    function normTxt(s) {
      return String(s || "").toLowerCase().replace(/\.+$/g, "").replace(/[^a-z0-9]+/g, "");
    }

    function indexItems(data) {
      if (!data) return;
      const arr = Array.isArray(data)
        ? data
        : (data.items || data.movies || data.results || data.data || data.posts || []);
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        if (!it || typeof it !== "object") continue;
        const url = String(it.url || it.link || "").trim();
        if (!url) continue;
        const rec = {
          url: url,
          title: String(it.title || it.name || "").trim(),
          poster: String(it.poster || it.img || it.image || "").trim()
        };
        byUrl[url] = rec;
        if (rec.poster) byPoster[normUrl(rec.poster)] = rec;
        const nt = normTxt(rec.title);
        if (nt) {
          rec._nt = nt;
          if (!allItems.some(function(x) { return x.url === url; })) {
            allItems.push(rec);
            if (allItems.length > 600) allItems.shift();
          }
        }
      }
      setTimeout(scanAllCards, 40);
      setTimeout(scanAllCards, 250);
    }

    // Passively capture /api/latest & /api/search JSON without disturbing app fetch logic
    if (typeof window.fetch === "function" && !window.fetch.__holoSafeWrap) {
      const prevFetch = window.fetch;
      const wrapped = async function(input, init) {
        const res = await prevFetch.apply(this, arguments);
        try {
          const u = typeof input === "string" ? input : ((input && input.url) || "");
          if (u.indexOf("/api/latest") !== -1 || u.indexOf("/api/search") !== -1) {
            if (res && typeof res.clone === "function") {
              res.clone().json().then(indexItems).catch(function() {});
            } else if (res && typeof res.json === "function" && !res.json.__holoTapped) {
              const origJson = res.json.bind(res);
              const tapped = async function() {
                const d = await origJson();
                try { indexItems(d); } catch (_) {}
                return d;
              };
              tapped.__holoTapped = true;
              res.json = tapped;
            }
          }
        } catch (_) {}
        return res;
      };
      wrapped.__holoSafeWrap = true;
      window.fetch = wrapped;
    }

    function extractCardItem(el) {
      if (!el || el.nodeType !== 1) return null;
      const raw = el.getAttribute("onclick") || "";
      let url = "";
      if (raw) {
        const m1 = raw.match(/openMovie\s*\(\s*['"](https?:\/\/[^'"]+)['"]/i);
        const m2 = !m1 ? raw.match(/openMovie\s*\(\s*['"]([^'"]+)['"]/i) : null;
        url = (m1 && m1[1]) || (m2 && m2[1]) || "";
      }
      if (!url) url = el.getAttribute("data-url") || el.getAttribute("data-href") || "";

      const img = el.querySelector("img");
      const domPoster = img ? (img.getAttribute("src") || img.currentSrc || "") : "";
      const tEl = el.querySelector(".title, .t, .name, .card-title, .m-title, .mt, h3, h4");
      const domTitle = (tEl ? tEl.textContent : (el.innerText || "")).trim().split("\n")[0].trim();

      if (url && byUrl[url]) return byUrl[url];
      if (domPoster && byPoster[normUrl(domPoster)]) return byPoster[normUrl(domPoster)];

      const nt = normTxt(domTitle);
      if (nt.length >= 6) {
        for (let i = allItems.length - 1; i >= 0; i--) {
          const it = allItems[i];
          if (it._nt && (it._nt.indexOf(nt) === 0 || nt.indexOf(it._nt) === 0)) {
            return it;
          }
        }
      }

      if (url) {
        return { url: url, title: domTitle || "Movie", poster: domPoster || "" };
      }
      return null;
    }

    function triggerOpen(item) {
      if (!item || !item.url) return;
      const now = Date.now();
      if (now - lastOpenTs < 300) return;
      lastOpenTs = now;
      if (typeof window.openMovie === "function") {
        window.openMovie(item.url, item.title || "", item.poster || "");
      }
    }

    function repairCard(el) {
      if (!el || el.nodeType !== 1) return false;
      const item = extractCardItem(el);
      if (!item || !item.url) return false;
      el.__holoSafeItem = item;
      if (el.hasAttribute("onclick")) el.removeAttribute("onclick");
      el.style.cursor = "pointer";
      el.style.pointerEvents = "auto";
      if (!el.__holoSafeBound) {
        el.__holoSafeBound = true;
        el.setAttribute("data-holo-safe", "1");
        el.addEventListener("click", function(ev) {
          const cur = el.__holoSafeItem;
          if (!cur || !cur.url) return;
          ev.preventDefault();
          ev.stopPropagation();
          triggerOpen(cur);
        });
      }
      return true;
    }

    function scanAllCards() {
      try {
        const nodes = document.querySelectorAll('[onclick*="openMovie"], .card, .movie-card, .m-card, .mc');
        for (let i = 0; i < nodes.length; i++) {
          if (!nodes[i].__holoSafeBound || nodes[i].hasAttribute("onclick")) {
            repairCard(nodes[i]);
          }
        }
      } catch (_) {}
    }

    // Capture-phase safety net: intercepts clicks even before MutationObserver fires
    document.addEventListener("click", function(ev) {
      const t = ev.target;
      if (!t || !t.closest) return;
      const card = t.closest('[onclick*="openMovie"], [data-holo-safe="1"], .card, .movie-card, .m-card, .mc');
      if (!card) return;
      if (!card.__holoSafeItem || card.hasAttribute("onclick")) {
        repairCard(card);
      }
      if (card.__holoSafeItem && card.__holoSafeItem.url) {
        ev.preventDefault();
        ev.stopPropagation();
        triggerOpen(card.__holoSafeItem);
      }
    }, true);

    const obs = new MutationObserver(function() { scanAllCards(); });
    function startObs() {
      scanAllCards();
      if (document.body) obs.observe(document.body, { childList: true, subtree: true });
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startObs, { once: true });
    } else {
      startObs();
    }
  })();
  /* HOLO_SAFE_CLICK_END */















})();
