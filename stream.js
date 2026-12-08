/* HOLO_STREAM_V=3.0 */
(function(){
  if (window.__HOLO_STREAM_V3__) return;
  window.__HOLO_STREAM_V3__ = true;

  const ST_API = "https://holo-stream.holost-rawatabhay631-deb.workers.dev";
  const HP_BASE = "https://hdplay4u.tv";
  const SEAL_KEY = "pa4u-stream-seal-v1";
  let hlsInst = null;
  let activeStreamMeta = null;

  const stPending = {};
  let stSeq = 0;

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
      .replace(/\([^)]*(?:season|s0?\d+|19\d{2}|20\d{2}|hindi|dub|web|bluray)[^)]*\)/gi, " ")
      .replace(/\(?\b(?:19|20)\d{2}\b\)?/g, " ")
      .replace(/\b(?:season\s*\d+|s0?\d+|hindi|english|dual\s*audio|web-?dl|bluray|ds4k|4k|1080p|720p|480p|full\s*movie|all\s*episodes|hevc|x264|x265|10bit|tvseries|nf\s*series|primevideo).*$/i, "")
      .replace(/[:|()]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Exact byte-for-byte port of hdplay_engine.py unseal(val, key="pa4u-stream-seal-v1")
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
      }, ms || 7500);
      stPending[id] = function(res) {
        clearTimeout(timer);
        resolve(res);
      };
      window.AndroidBridge.fetchAsync(id, url, ref || "");
    });
  }

  function stCacheGet(k) {
    try {
      const v = JSON.parse(localStorage.getItem("holo_st3_" + k) || "null");
      if (v && (Date.now() - v.t) < 1200000) return v.d;
    } catch (_) {}
    return null;
  }

  function stCacheSet(k, d) {
    try { localStorage.setItem("holo_st3_" + k, JSON.stringify({ t: Date.now(), d: d })); } catch (_) {}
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

  async function findImdbId(title, isSeries) {
    const q = cleanTitleForSearch(title);
    if (q.length < 2) return "";
    const types = isSeries ? ["series", "movie"] : ["movie", "series"];
    for (const mt of types) {
      const u = "https://v3-cinemeta.strem.io/catalog/" + mt + "/top/search=" + encodeURIComponent(q) + ".json";
      const r = await phoneGet(u, "", 5500);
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
    return "";
  }

  function isPlayableUrl(u) {
    if (!u || !/^https?:\/\//i.test(u)) return false;
    if (/\.m3u8|master\.txt|playlist\.m3u8|index\.m3u8|chunklist|\/hls\/|\.mp4(?:\?|$)/i.test(u)) return true;
    return false;
  }

  async function extractStreamFromDoc(html, pageUrl, depth) {
    if (!html || depth > 2) return null;

    // 1. Scan & unseal ALL "pa!~..." sealed tokens from hdplay4u.tv HTML/JSON/scripts
    const sealed = html.match(/pa!~[A-Za-z0-9_=-]{8,}/g) || [];
    const nextHops = [];
    const seenHop = new Set();

    for (const tok of sealed) {
      const dec = unsealPa4u(tok, SEAL_KEY);
      if (!dec || !/^https?:\/\//i.test(dec)) continue;
      if (isPlayableUrl(dec)) {
        return { url: dec, ref: pageUrl };
      }
      if (!seenHop.has(dec) && dec !== pageUrl && !/\.(?:jpg|jpeg|png|webp|css|js|svg|ico)(?:\?|$)/i.test(dec)) {
        seenHop.add(dec);
        nextHops.push(dec);
      }
    }

    // 2. Direct unsealed m3u8 / master.txt URLs in HTML
    const m1 = html.match(/https?:\/\/[^\s"'<>\\]+?(?:\.m3u8|master\.txt|playlist\.m3u8|index\.m3u8)[^\s"'<>\\]*/i);
    if (m1) {
      return { url: m1[0].replace(/\\\//g, "/").replace(/&amp;/g, "&"), ref: pageUrl };
    }

    // 3. Embedded iframe or player API endpoints
    const ifrs = html.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi) || [];
    for (const tag of ifrs) {
      const sm = tag.match(/src=["'](https?:\/\/[^"']+)["']/i);
      if (sm && !/youtube|google|facebook|twitter|ads|disqus/i.test(sm[1]) && !seenHop.has(sm[1])) {
        seenHop.add(sm[1]);
        nextHops.push(sm[1]);
      }
    }

    // 4. Plain JSON sources/file/stream URLs
    const jm = html.match(/["'](?:m3u8_url|video_url|file|source|hls|stream|embed_url)["']\s*:\s*["'](https?:\\?\/\\?\/[^"']+)["']/i);
    if (jm) {
      const ju = jm[1].replace(/\\\//g, "/").replace(/&amp;/g, "&");
      if (isPlayableUrl(ju)) return { url: ju, ref: pageUrl };
      if (!seenHop.has(ju) && ju !== pageUrl) { seenHop.add(ju); nextHops.push(ju); }
    }

    // Follow up to 3 unsealed player/embed/API hops
    if (depth < 2 && nextHops.length) {
      for (const hopUrl of nextHops.slice(0, 3)) {
        const r2 = await phoneGet(hopUrl, pageUrl, 6000);
        if (!r2.ok || !r2.text) continue;
        if (r2.text.indexOf("#EXTM3U") !== -1) {
          return { url: r2.finalUrl || hopUrl, ref: pageUrl };
        }
        const deep = await extractStreamFromDoc(r2.text, r2.finalUrl || hopUrl, depth + 1);
        if (deep) return deep;
      }
    }
    return null;
  }

  function parseSeriesEpisodesFromHtml(html, season) {
    const eps = [];
    const seen = new Set();
    const rx = new RegExp("(?:s-0?" + season + "\\/ep-0?(\\d{1,3})|ep-0?(\\d{1,3})|episode\\s*0?(\\d{1,3}))", "gi");
    let m;
    while ((m = rx.exec(html)) !== null) {
      const n = parseInt(m[1] || m[2] || m[3], 10);
      if (n > 0 && n <= 50 && !seen.has(n)) {
        seen.add(n);
        eps.push(n);
      }
    }
    eps.sort(function(a, b) { return a - b; });
    return eps;
  }

  async function resolveStream(imdb, title, season, episode) {
    const isSeries = Boolean(season > 0 || /\b(?:season\s*\d+|s0?\d+|tvseries|nf\s*series|all\s*episodes)\b/i.test(title));
    const s = season > 0 ? season : (parseInt((title.match(/\b(?:season|s)\s*0?(\d{1,2})\b/i) || [])[1] || "1", 10) || 1);
    const e = episode > 0 ? episode : 1;

    let imdbId = (imdb || "").trim();
    if (!/^tt\d{6,9}$/i.test(imdbId)) {
      imdbId = await findImdbId(title, isSeries);
    }
    if (!imdbId) return { found: false };

    const cacheKey = imdbId + (isSeries ? ("_s" + s + "_e" + e) : "_mv");
    const localHit = stCacheGet(cacheKey);
    if (localHit && localHit.found && localHit.m3u8) return localHit;

    const kvHit = await stKvGet(cacheKey);
    if (kvHit && kvHit.found && kvHit.m3u8) {
      stCacheSet(cacheKey, kvHit);
      return kvHit;
    }

    const si = String(s).padStart(2, "0");
    const ei = String(e).padStart(2, "0");
    const cands = isSeries ? [
      HP_BASE + "/series/" + imdbId + "/s-" + si + "/ep-" + ei,
      HP_BASE + "/series/" + imdbId + "/s-" + s + "/ep-" + e,
      HP_BASE + "/watch/" + imdbId + "/s-" + si + "/ep-" + ei,
      HP_BASE + "/watch/" + imdbId + "?s=" + s + "&e=" + e
    ] : [
      HP_BASE + "/watch/" + imdbId,
      HP_BASE + "/movie/" + imdbId
    ];

    let epsList = [];
    for (const u of cands) {
      const res = await phoneGet(u, HP_BASE + "/", 6500);
      if (!res.ok || !res.text) continue;
      if (isSeries && !epsList.length) {
        epsList = parseSeriesEpisodesFromHtml(res.text, s);
      }
      const found = await extractStreamFromDoc(res.text, res.finalUrl || u, 0);
      if (found && found.url) {
        const out = {
          found: true,
          isDirectFile: !/\.m3u8|master\.txt|playlist|chunklist|\/hls\//i.test(found.url),
          imdb: imdbId,
          isSeries: isSeries,
          season: s,
          episode: e,
          episodes: epsList.length ? epsList : (isSeries ? [1,2,3,4,5,6,7,8] : []),
          m3u8: found.url,
          ref: found.ref || u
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

  function closeStreamPlayer() {
    try {
      if (document.fullscreenElement) document.exitFullscreen().catch(function(){});
      if (hlsInst) { hlsInst.destroy(); hlsInst = null; }
      const v = document.getElementById("holoStreamVid");
      if (v) { v.pause(); v.removeAttribute("src"); v.load(); }
      const m = document.getElementById("holoStreamModal");
      if (m) m.remove();
    } catch (_) {}
  }

  // ---- MX-STYLE CUSTOM IN-APP PLAYER (Volume Swipe, Brightness Swipe, Double-Tap Seek, Speed, Audio/Quality, Lock, Landscape) ----
  async function openStreamPlayer(meta, title) {
    closeStreamPlayer();
    const proxyBase = (window.AndroidBridge && window.AndroidBridge.getProxyBase) ? window.AndroidBridge.getProxyBase() : "";
    const isHls = !meta.isDirectFile && (/\.m3u8|master\.txt|playlist|chunklist|\/hls\//i.test(meta.m3u8));
    const playUrl = (isHls && proxyBase)
      ? (proxyBase + "/hls?u=" + encodeURIComponent(meta.m3u8) + "&ref=" + encodeURIComponent(meta.ref || (HP_BASE + "/")))
      : meta.m3u8;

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

        // Center Loading Spinner / Error Box
        '<div id="holoCenterMsg" style="position:absolute;z-index:6;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;text-align:center;">' +
          '<div style="width:34px;height:34px;border:3px solid rgba(255,255,255,0.25);border-top-color:#fff;border-radius:50%;animation:sp 0.7s linear infinite;"></div>' +
          '<div style="color:#fff;font-size:12px;font-weight:700;text-shadow:0 1px 4px #000;">Loading HD Stream...</div>' +
        '</div>' +

        // Brightness / Volume / Seek OSD Pill
        '<div id="holoOsd" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:7;pointer-events:none;background:rgba(15,23,42,0.85);color:#fff;padding:10px 16px;border-radius:12px;font-weight:800;font-size:14px;display:none;min-width:140px;text-align:center;backdrop-filter:blur(6px);">' +
          '<div id="holoOsdTxt">🔊 100%</div>' +
          '<div id="holoOsdBarWrap" style="margin-top:6px;height:5px;background:rgba(255,255,255,0.25);border-radius:99px;overflow:hidden;"><div id="holoOsdBar" style="height:100%;width:100%;background:#22c55e;"></div></div>' +
        '</div>' +

        // Floating Unlock Button (shown only when locked)
        '<button id="holoUnlockBtn" style="position:absolute;top:16px;left:16px;z-index:9;display:none;background:rgba(15,23,42,0.8);color:#fff;border:1px solid rgba(255,255,255,0.35);border-radius:10px;padding:8px 13px;font-weight:800;font-size:12px;">🔓 Unlock</button>' +

        // Top Bar
        '<div id="holoTopBar" style="position:absolute;top:0;left:0;right:0;z-index:8;padding:10px 12px;background:linear-gradient(180deg,rgba(0,0,0,0.82),transparent);display:flex;align-items:center;justify-content:space-between;gap:8px;transition:opacity 0.2s;">' +
          '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
            '<button id="holoStClose" style="background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:6px 11px;font-weight:800;font-size:13px;">←</button>' +
            '<div style="color:#fff;font-weight:800;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + sEsc(fullTitle) + '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
            '<button id="holoQualBtn" style="display:none;background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:5px 9px;font-weight:800;font-size:11px;">Auto</button>' +
            '<button id="holoAudBtn" style="display:none;background:rgba(255,255,255,0.16);color:#fff;border:none;border-radius:8px;padding:5px 9px;font-weight:800;font-size:11px;">Audio</button>' +
            '<button id="holoExtBtn" style="background:#16a34a;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-weight:800;font-size:11px;">MX/VLC</button>' +
          '</div>' +
        '</div>' +

        // Center Transport Buttons (Rewind / Play-Pause / Forward)
        '<div id="holoMidBar" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:8;display:flex;align-items:center;gap:26px;transition:opacity 0.2s;">' +
          '<button id="holoRwBtn" style="background:rgba(0,0,0,0.55);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:50%;width:46px;height:46px;font-weight:800;font-size:13px;">-10s</button>' +
          '<button id="holoPlayBtn" style="background:rgba(0,0,0,0.68);color:#fff;border:2px solid #fff;border-radius:50%;width:58px;height:58px;font-weight:800;font-size:22px;">❚❚</button>' +
          '<button id="holoFwBtn" style="background:rgba(0,0,0,0.55);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:50%;width:46px;height:46px;font-weight:800;font-size:13px;">+10s</button>' +
        '</div>' +

        // Bottom Controls Bar (Seekbar + Brightness/Vol hint + Speed + Aspect + Lock + Fullscreen)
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

    function showCodecFallback() {
      centerMsg.style.pointerEvents = "auto";
      centerMsg.style.display = "flex";
      centerMsg.innerHTML =
        '<div style="background:rgba(15,23,42,0.92);border:1px solid rgba(255,255,255,0.2);padding:16px 18px;border-radius:14px;max-width:290px;">' +
          '<div style="color:#fff;font-weight:800;font-size:14px;margin-bottom:6px;">In-App Codec Unsupported</div>' +
          '<div style="color:#cbd5e1;font-size:12px;margin-bottom:12px;line-height:1.4;">Ye video MKV / Dual-Audio format mein hai — MX Player ya VLC mein 100% smooth chalegi.</div>' +
          '<button id="holoErrMx" style="width:100%;background:#16a34a;color:#fff;border:none;border-radius:10px;padding:11px;font-weight:800;font-size:13px;">▶ Open in MX / VLC Player</button>' +
        '</div>';
      const eb = document.getElementById("holoErrMx");
      if (eb) eb.onclick = openExternalPlayer;
    }

    function openExternalPlayer() {
      try { vid.pause(); } catch (_) {}
      if (window.AndroidBridge && window.AndroidBridge.playDirectVideo) {
        window.AndroidBridge.playDirectVideo(playUrl, fullTitle);
      } else if (window.AndroidBridge) {
        window.AndroidBridge.openExternal(playUrl);
      }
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
    document.getElementById("holoLockBtn").onclick = function() {
      locked = true;
      setControls(false);
      unlockBtn.style.display = "block";
      showOsd("🔒 Controls Locked");
    };
    unlockBtn.onclick = function() {
      locked = false;
      unlockBtn.style.display = "none";
      setControls(true);
      showOsd("🔓 Unlocked");
    };
    document.getElementById("holoFsBtn").onclick = function() {
      try {
        if (document.fullscreenElement) {
          document.exitFullscreen();
        } else if (stage.requestFullscreen) {
          stage.requestFullscreen();
        } else if (stage.webkitRequestFullscreen) {
          stage.webkitRequestFullscreen();
        } else if (vid.webkitRequestFullscreen) {
          vid.webkitRequestFullscreen();
        }
      } catch (_) {}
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
      if (vid.duration) {
        vid.currentTime = (parseInt(this.value, 10) / 1000) * vid.duration;
      }
      seeking = false;
      setControls(true);
    };

    // Touch Gestures: Left Vertical Swipe = Brightness | Right Vertical Swipe = Volume | Double Tap = ±10s
    let tStartX = 0, tStartY = 0, tStartVal = 0, tMode = "", lastTapTime = 0, singleTapTimer = null;
    touchLayer.addEventListener("touchstart", function(e) {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      tStartX = t.clientX;
      tStartY = t.clientY;
      tMode = "";
      if (locked) return;
      const rect = stage.getBoundingClientRect();
      tStartVal = (tStartX - rect.left < rect.width / 2) ? brightness : (vid.muted ? 0 : vid.volume);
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
        brightness = Math.max(0.2, Math.min(1.0, tStartVal + delta));
        dimmer.style.opacity = String((1 - brightness).toFixed(2));
        const pct = Math.round(((brightness - 0.2) / 0.8) * 100);
        showOsd("☀️ Brightness " + pct + "%", pct);
      } else if (tMode === "vol") {
        const nv = Math.max(0, Math.min(1, tStartVal + delta));
        vid.muted = (nv === 0);
        vid.volume = nv;
        const pct = Math.round(nv * 100);
        showOsd((pct === 0 ? "🔇" : "🔊") + " Volume " + pct + "%", pct);
      }
    }, { passive: true });

    touchLayer.addEventListener("touchend", function(e) {
      if (tMode) { tMode = ""; return; }
      if (locked) {
        unlockBtn.style.display = "block";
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
      showCodecFallback();
    });

    // Attach HLS or Direct stream
    if (isHls) {
      const hasHls = await loadHlsScript();
      if (hasHls && window.Hls && window.Hls.isSupported()) {
        hlsInst = new window.Hls({ maxBufferLength: 30, enableWorker: true });
        hlsInst.loadSource(playUrl);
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
          if (err && err.fatal) showCodecFallback();
        });
        return;
      }
    }

    vid.src = playUrl;
    vid.play().catch(function(){});
  }

  // Only pick playable SINGLE video files (NEVER pick .zip / Google Zip Direct / Season Pack archives!)
  function findPlayableDirectFallback() {
    const cards = Array.from(document.querySelectorAll("#dlSection .q-card"));
    const cands = [];
    for (const card of cards) {
      const cardTxt = (card.textContent || "").toLowerCase();
      if (/\b(?:zip|pack|batch|complete)\b/.test(cardTxt)) continue;
      const isX264 = /x264/.test(cardTxt);
      const is480or720 = /\b(?:480p|720p|ep\s*1)\b/.test(cardTxt);
      const btns = Array.from(card.querySelectorAll(".dl-btn"));
      for (const b of btns) {
        const bTxt = (b.textContent || "").toLowerCase();
        if (/zip/.test(bTxt)) continue;
        const oc = b.getAttribute("onclick") || "";
        const m = oc.match(/openExternal\(['"](https?:\/\/[^'"]+)['"]\)/);
        if (!m) continue;
        const u = m[1];
        if (/\.zip(?:\?|$)|storage\.googleapis\.com/i.test(u)) continue;
        const score = (isX264 ? 0 : 10) + (is480or720 ? 0 : 5) + (/pixeldrain/i.test(u) ? 0 : 2);
        cands.push({ url: u, score: score });
      }
    }
    cands.sort(function(a, b) { return a.score - b.score; });
    return cands.length ? cands[0].url : "";
  }

  function renderStreamCard(slot, meta, title) {
    activeStreamMeta = meta;
    if (!meta || !meta.found) {
      const fallbackDirect = findPlayableDirectFallback();
      if (fallbackDirect) {
        const fbMeta = { found: true, isDirectFile: true, isSeries: false, m3u8: fallbackDirect, ref: "" };
        activeStreamMeta = fbMeta;
        slot.innerHTML =
          '<div style="margin-bottom:14px;padding:12px;border-radius:14px;background:#ffffff;border:1.5px solid #0f172a;box-shadow:0 2px 6px rgba(15,23,42,0.05);">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
              '<span style="font-weight:800;font-size:13px;color:#0f172a;">🎬 Direct HD Stream Ready</span>' +
              '<span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:99px;background:#ecfdf5;color:#047857;">MX PLAYER UI</span>' +
            '</div>' +
            '<button id="holoWatchNowBtn" style="width:100%;border:none;border-radius:10px;padding:11px;background:#0f172a;color:#fff;font-weight:800;font-size:13px;cursor:pointer;">▶ Watch Direct HD Stream</button>' +
          '</div>';
        document.getElementById("holoWatchNowBtn").onclick = function() {
          openStreamPlayer(activeStreamMeta, title);
        };
        return;
      }

      slot.innerHTML =
        '<div style="margin-bottom:14px;padding:10px 12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#64748b;font-weight:700;">' +
          '<span>🎬 Online Stream</span><span id="holoStFallbackTxt">Checking direct stream...</span>' +
        '</div>';
      setTimeout(function() {
        const lateDirect = findPlayableDirectFallback();
        if (lateDirect && document.body.contains(slot)) {
          renderStreamCard(slot, { found: true, isDirectFile: true, isSeries: false, m3u8: lateDirect, ref: "" }, title);
        } else {
          const ft = document.getElementById("holoStFallbackTxt");
          if (ft) ft.textContent = "Direct Download Only";
        }
      }, 2800);
      return;
    }

    let epBar = "";
    if (meta.isSeries && Array.isArray(meta.episodes) && meta.episodes.length) {
      epBar = '<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;margin-bottom:8px;">' +
        meta.episodes.slice(0, 20).map(function(ep) {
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
        const nextMeta = await resolveStream(meta.imdb, title, meta.season, epNum);
        renderStreamCard(slot, nextMeta, title);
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
    const meta = await resolveStream(imdb, title, 0, 0);
    if (!document.body.contains(slot)) return;
    renderStreamCard(slot, meta, title);
  }

  const obs = new MutationObserver(function() {
    const slot = document.getElementById("streamSlot");
    if (slot && slot.dataset.holoBound !== "1") initStreamSlot(slot);
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
