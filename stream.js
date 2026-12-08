/* HOLO_STREAM_V=2.0 */
(function(){
  if (window.__HOLO_STREAM_V2__) return;
  window.__HOLO_STREAM_V2__ = true;

  const ST_API = "https://holo-stream.holost-rawatabhay631-deb.workers.dev";
  const HP_BASE = "https://hdplay4u.tv";
  let hlsInst = null;
  let activeStreamMeta = null;

  // Dedicated callback map (never overwrites window.__mb3NativeCb per request!)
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
  setTimeout(installCallbackHook, 500);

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

  function safeAtobBytes(s) {
    try {
      const clean = String(s || "").replace(/[^A-Za-z0-9+/=_-]/g, "").replace(/-/g, "+").replace(/_/g, "/");
      const pad = clean.length % 4 ? clean + "=".repeat(4 - (clean.length % 4)) : clean;
      const bin = atob(pad);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    } catch (_) { return null; }
  }

  function safeAtobStr(s) {
    const b = safeAtobBytes(s);
    if (!b) return "";
    try { return new TextDecoder("utf-8").decode(b); } catch (_) { return ""; }
  }

  // Supports WebCrypto AES-GCM / AES-CBC + XOR + Base64 unseal formats
  async function unsealUniversal(cipherB64, secretKey) {
    try {
      const plain = safeAtobStr(cipherB64);
      if (/^https?:\/\//i.test(plain.trim())) return plain.trim();

      const keyStr = secretKey || "pa4u-stream-seal-v1";
      const raw = safeAtobBytes(cipherB64);
      if (!raw || raw.length < 16) return "";

      // 1. Try AES-GCM (12-byte IV + ciphertext + 16-byte tag) with SHA-256(keyStr)
      if (window.crypto && window.crypto.subtle && raw.length > 28) {
        try {
          const enc = new TextEncoder();
          const keyHash = await window.crypto.subtle.digest("SHA-256", enc.encode(keyStr));
          const aesKey = await window.crypto.subtle.importKey("raw", keyHash, { name: "AES-GCM" }, false, ["decrypt"]);
          const iv = raw.slice(0, 12);
          const data = raw.slice(12);
          const decBuf = await window.crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, aesKey, data);
          const out = new TextDecoder("utf-8").decode(decBuf).trim();
          if (/^https?:\/\//i.test(out)) return out;
        } catch (_) {}
      }

      // 2. Try XOR with keyStr
      let xorOut = "";
      for (let i = 0; i < raw.length; i++) {
        xorOut += String.fromCharCode(raw[i] ^ keyStr.charCodeAt(i % keyStr.length));
      }
      if (/^https?:\/\//i.test(xorOut.trim())) return xorOut.trim();
      const rev = xorOut.split("").reverse().join("").trim();
      if (/^https?:\/\//i.test(rev)) return rev;
    } catch (_) {}
    return "";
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
      }, ms || 7000);
      stPending[id] = function(res) {
        clearTimeout(timer);
        resolve(res);
      };
      window.AndroidBridge.fetchAsync(id, url, ref || "");
    });
  }

  function stCacheGet(k) {
    try {
      const v = JSON.parse(localStorage.getItem("holo_st2_" + k) || "null");
      if (v && (Date.now() - v.t) < 1200000) return v.d;
    } catch (_) {}
    return null;
  }

  function stCacheSet(k, d) {
    try { localStorage.setItem("holo_st2_" + k, JSON.stringify({ t: Date.now(), d: d })); } catch (_) {}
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

  async function extractPlayableFromHtml(html) {
    if (!html) return "";

    // 1. Direct m3u8 / master.txt / playlist URL
    const m1 = html.match(/https?:\/\/[^\s"'<>\\]+?(?:\.m3u8|master\.txt|playlist\.m3u8|index\.m3u8)[^\s"'<>\\]*/i);
    if (m1) return m1[0].replace(/\\\//g, "/").replace(/&amp;/g, "&");

    // 2. unseal("cipher", "key") two-arg or one-arg call
    const un2 = html.match(/unseal\s*\(\s*['"]([A-Za-z0-9+/=_-]{20,})['"]\s*(?:,\s*['"]([^'"]+)['"])?\s*\)/i);
    if (un2) {
      const u = await unsealUniversal(un2[1], un2[2] || "");
      if (u && /^https?:\/\//i.test(u)) return u;
    }

    // 3. Sealed stream variable assignment
    const sealMatches = html.match(/(?:video_url|m3u8_url|stream_url|sealed_url|hls_url|file)\s*[:=]\s*['"]([A-Za-z0-9+/=_-]{24,})['"]/gi) || [];
    for (const sm of sealMatches) {
      const tokM = sm.match(/['"]([A-Za-z0-9+/=_-]{24,})['"]/);
      if (tokM) {
        const u = await unsealUniversal(tokM[1], "");
        if (u && /^https?:\/\//i.test(u)) return u;
      }
    }

    // 4. Plain JSON sources/file field
    const m3 = html.match(/["'](?:m3u8_url|video_url|file|source|hls|stream)["']\s*:\s*["'](https?:\\?\/\\?\/[^"']+)["']/i);
    if (m3) {
      const u = m3[1].replace(/\\\//g, "/").replace(/&amp;/g, "&");
      if (!/hdplay4u\.tv\/(?:watch|movie|series)/i.test(u)) return u;
    }
    return "";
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
      let m3u8 = await extractPlayableFromHtml(res.text);
      if (!m3u8) {
        const ifr = res.text.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/i);
        if (ifr && !/youtube|google|facebook/i.test(ifr[1])) {
          const r2 = await phoneGet(ifr[1], u, 5500);
          if (r2.ok && r2.text) m3u8 = await extractPlayableFromHtml(r2.text);
        }
      }
      if (m3u8) {
        const out = {
          found: true,
          isDirectFile: !/\.m3u8|master\.txt/i.test(m3u8),
          imdb: imdbId,
          isSeries: isSeries,
          season: s,
          episode: e,
          episodes: epsList.length ? epsList : (isSeries ? [1,2,3,4,5,6,7,8] : []),
          m3u8: m3u8,
          ref: u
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

  function closeStreamPlayer() {
    try {
      if (hlsInst) { hlsInst.destroy(); hlsInst = null; }
      const v = document.getElementById("holoStreamVid");
      if (v) { v.pause(); v.removeAttribute("src"); v.load(); }
      const m = document.getElementById("holoStreamModal");
      if (m) m.remove();
    } catch (_) {}
  }

  async function openStreamPlayer(meta, title) {
    closeStreamPlayer();
    const proxyBase = (window.AndroidBridge && window.AndroidBridge.getProxyBase) ? window.AndroidBridge.getProxyBase() : "";
    const isHls = !meta.isDirectFile && /\.m3u8|master\.txt/i.test(meta.m3u8);
    const playUrl = (isHls && proxyBase)
      ? (proxyBase + "/hls?u=" + encodeURIComponent(meta.m3u8) + "&ref=" + encodeURIComponent(meta.ref || (HP_BASE + "/")))
      : meta.m3u8;

    const epTag = meta.isSeries ? (" • S" + meta.season + " EP " + meta.episode) : " • HD";
    const ov = document.createElement("div");
    ov.id = "holoStreamModal";
    ov.style.cssText = "position:fixed;inset:0;z-index:9999;background:#ffffff;display:flex;flex-direction:column;";
    ov.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;padding:11px 14px;border-bottom:1px solid #e2e8f0;background:#fff;">' +
        '<div style="font-weight:800;font-size:14px;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:75%;">' + sEsc(title + epTag) + '</div>' +
        '<button id="holoStClose" style="border:1px solid #cbd5e1;background:#fff;color:#0f172a;padding:6px 13px;border-radius:10px;font-weight:800;font-size:13px;">✕ Close</button>' +
      '</div>' +
      '<div style="flex:1;background:#000;display:flex;align-items:center;justify-content:center;position:relative;">' +
        '<video id="holoStreamVid" controls autoplay playsinline style="width:100%;max-height:100%;background:#000;"></video>' +
      '</div>' +
      '<div style="padding:12px 14px;background:#f8fafc;border-top:1px solid #e2e8f0;display:flex;flex-direction:column;gap:8px;">' +
        '<div style="font-size:11px;color:#64748b;text-align:center;font-weight:600;">Dual-Audio / MKV ke liye MX Player ya VLC best chalta hai:</div>' +
        '<div style="display:flex;gap:8px;">' +
          '<button id="holoStFs" style="flex:1;background:#0f172a;color:#fff;border:none;border-radius:11px;padding:11px;font-weight:800;font-size:13px;">⛶ Fullscreen</button>' +
          '<button id="holoStExt" style="flex:1;background:#16a34a;color:#fff;border:none;border-radius:11px;padding:11px;font-weight:800;font-size:13px;">▶ Play in MX / VLC</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    document.getElementById("holoStClose").onclick = closeStreamPlayer;
    const vid = document.getElementById("holoStreamVid");
    document.getElementById("holoStFs").onclick = function() {
      try { if (vid.requestFullscreen) vid.requestFullscreen(); else if (vid.webkitRequestFullscreen) vid.webkitRequestFullscreen(); } catch (_) {}
    };
    document.getElementById("holoStExt").onclick = function() {
      if (window.AndroidBridge && window.AndroidBridge.playDirectVideo) {
        window.AndroidBridge.playDirectVideo(playUrl, title + epTag);
      } else if (window.AndroidBridge) {
        window.AndroidBridge.openExternal(playUrl);
      }
    };

    if (isHls) {
      const hasHls = await loadHlsScript();
      if (hasHls && window.Hls && window.Hls.isSupported()) {
        hlsInst = new window.Hls({ maxBufferLength: 30, enableWorker: true });
        hlsInst.loadSource(playUrl);
        hlsInst.attachMedia(vid);
        hlsInst.on(window.Hls.Events.MANIFEST_PARSED, function() {
          vid.play().catch(function(){});
        });
        return;
      }
    }
    vid.src = playUrl;
    vid.play().catch(function(){});
  }

  function findVerifiedDirectLinkOnPage() {
    // Picks the already-verified Pixeldrain / FSLv2 direct video link from the Download cards as fallback
    const dlBtns = Array.from(document.querySelectorAll("#dlSection .dl-btn"));
    for (const b of dlBtns) {
      const oc = b.getAttribute("onclick") || "";
      const m = oc.match(/openExternal\(['"](https?:\/\/[^'"]+)['"]\)/);
      if (m && !/\.zip(?:\?|$)/i.test(m[1])) {
        return m[1];
      }
    }
    return "";
  }

  function renderStreamCard(slot, meta, title) {
    activeStreamMeta = meta;
    if (!meta || !meta.found) {
      // Wait briefly for Download cards to verify if needed, then offer Direct HD Stream fallback!
      const fallbackDirect = findVerifiedDirectLinkOnPage();
      if (fallbackDirect) {
        const fbMeta = { found: true, isDirectFile: true, isSeries: false, m3u8: fallbackDirect, ref: "" };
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

      slot.innerHTML =
        '<div style="margin-bottom:14px;padding:10px 12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#64748b;font-weight:700;">' +
          '<span>🎬 Online Stream</span><span id="holoStFallbackTxt">Checking direct stream...</span>' +
        '</div>';
      setTimeout(function() {
        const lateDirect = findVerifiedDirectLinkOnPage();
        if (lateDirect && document.body.contains(slot)) {
          renderStreamCard(slot, { found: true, isDirectFile: true, isSeries: false, m3u8: lateDirect, ref: "" }, title);
        } else {
          const ft = document.getElementById("holoStFallbackTxt");
          if (ft) ft.textContent = "Direct Download Only";
        }
      }, 2500);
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
