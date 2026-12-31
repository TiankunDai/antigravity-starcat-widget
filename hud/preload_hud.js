// ===== STARCAT_WIDGET_HUD_BEGIN =====
(function () {
  try {
    if (typeof window === 'undefined' || globalThis.__STARCAT_WIDGET_PRELOAD__) return;
    globalThis.__STARCAT_WIDGET_PRELOAD__ = true;

    const electron = require('electron');
    const ipcRenderer = electron && electron.ipcRenderer;
    if (!ipcRenderer) return;

    function isMainAntigravityWindow() {
      try {
        if (window.top !== window) return false;
        const href = String(window.location && window.location.href || '');
        if (!href || href.startsWith('devtools://') || href === 'about:blank' || href.startsWith('chrome-error://')) return false;
        return true;
      } catch {
        return false;
      }
    }

    function createEventBus() {
      const listeners = Object.create(null);
      return {
        on(name, fn) {
          if (typeof name !== 'string' || typeof fn !== 'function') return () => {};
          const list = listeners[name] || (listeners[name] = []);
          list.push(fn);
          return () => {
            const i = list.indexOf(fn);
            if (i >= 0) list.splice(i, 1);
          };
        },
        emit(name, payload) {
          const list = (listeners[name] || []).slice();
          for (const fn of list) {
            try { fn(payload); } catch {}
          }
        },
        once(name, fn) {
          const off = this.on(name, (p) => { off(); fn(p); });
          return off;
        }
      };
    }

    async function ipcFetchText(reqPath, method = 'GET', bodyObj = null) {
      const spec = { method, path: reqPath, headers: {} };
      if (bodyObj !== null && bodyObj !== undefined) {
        spec.headers['Content-Type'] = 'application/json';
        spec.bodyBase64 = Buffer.from(JSON.stringify(bodyObj), 'utf8').toString('base64');
      }
      const res = await ipcRenderer.invoke('starcat:http', spec);
      if (!res || !res.bodyBase64) return { ok: false, status: (res && res.status) || 502, text: '' };
      return {
        ok: Boolean(res.ok),
        status: res.status || 200,
        contentType: res.contentType || 'application/octet-stream',
        text: Buffer.from(res.bodyBase64, 'base64').toString('utf8'),
        bytes: Buffer.from(res.bodyBase64, 'base64')
      };
    }

    function installIpcFetchShim(baseUrl) {
      const origFetch = window.fetch ? window.fetch.bind(window) : null;
      const prefix = baseUrl.replace(/\/+$/, '');
      window.fetch = async function (input, init) {
        try {
          const isReqObj = typeof Request !== 'undefined' && input instanceof Request;
          const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
          if (urlStr && (urlStr.startsWith(prefix + '/') || urlStr.startsWith('/dsh-whale/'))) {
            const relPath = urlStr.startsWith(prefix) ? urlStr.slice(prefix.length) : urlStr;
            const method = String((init && init.method) || (isReqObj && input.method) || 'GET').toUpperCase();
            const headers = {};
            const copyHeaders = (src) => {
              if (!src) return;
              if (typeof Headers !== 'undefined' && src instanceof Headers) src.forEach((v, k) => { headers[k] = v; });
              else if (Array.isArray(src)) src.forEach(([k, v]) => { headers[k] = v; });
              else Object.assign(headers, src);
            };
            if (isReqObj) copyHeaders(input.headers);
            if (init && init.headers) copyHeaders(init.headers);
            let bodyBase64 = '';
            const rawBody = init && init.body !== undefined ? init.body : null;
            if (rawBody !== null && rawBody !== undefined) {
              if (typeof rawBody === 'string') bodyBase64 = Buffer.from(rawBody, 'utf8').toString('base64');
              else if (rawBody instanceof ArrayBuffer) bodyBase64 = Buffer.from(new Uint8Array(rawBody)).toString('base64');
              else if (ArrayBuffer.isView(rawBody)) bodyBase64 = Buffer.from(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength).toString('base64');
              else if (typeof URLSearchParams !== 'undefined' && rawBody instanceof URLSearchParams) bodyBase64 = Buffer.from(rawBody.toString(), 'utf8').toString('base64');
              else bodyBase64 = Buffer.from(String(rawBody), 'utf8').toString('base64');
            } else if (isReqObj && method !== 'GET' && method !== 'HEAD') {
              try {
                const ab = await input.clone().arrayBuffer();
                if (ab && ab.byteLength) bodyBase64 = Buffer.from(new Uint8Array(ab)).toString('base64');
              } catch {}
            }
            const res = await ipcRenderer.invoke('starcat:http', { method, path: relPath, headers, bodyBase64 });
            const status = (res && res.status) || 502;
            const buf = res && res.bodyBase64 ? Buffer.from(res.bodyBase64, 'base64') : Buffer.alloc(0);
            const respBody = (status === 204 || status === 304) ? null : buf;
            return new Response(respBody, {
              status,
              headers: { 'Content-Type': (res && res.contentType) || 'application/octet-stream' }
            });
          }
        } catch {}
        return origFetch ? origFetch(input, init) : Promise.reject(new Error('fetch unavailable'));
      };
    }

    function detectDomSidePaneInset() {
      try {
        const vw = window.innerWidth || 0;
        const vh = window.innerHeight || 0;
        if (vw < 480 || vh < 320) return 0;
        const selectors = [
          '[data-browser-hole]',
          '.sidecar-iframe-slot',
          '[data-testid*="side-panel"]',
          '[data-testid*="artifact-panel"]'
        ];
        let maxInset = 0;
        for (const sel of selectors) {
          const nodes = document.querySelectorAll(sel);
          for (const el of nodes) {
            const st = window.getComputedStyle(el);
            if (!st || st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
            const r = el.getBoundingClientRect();
            if (r.width >= 180 && r.height >= vh * 0.35 && r.left >= 180 && r.right >= vw - 48 && r.width <= vw - 220) {
              maxInset = Math.max(maxInset, Math.round(vw - r.left));
            }
          }
        }
        return maxInset;
      } catch {
        return 0;
      }
    }

    function detectDomWaitingPrompt() {
      try {
        const selectors = [
          '[data-testid="inline-permission-card"]',
          '[data-testid="ask-question"]',
          '[data-testid="subagent-approve"]',
          '.inline-permission-card'
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (el && el.offsetParent !== null) {
            return { waiting: true, kind: sel.includes('question') ? 'question' : 'approval', label: '等待主人确认' };
          }
        }
      } catch {}
      return { waiting: false };
    }

    function detectDomThinking() {
      try {
        const cancelBtn = document.querySelector('button[aria-label*="Stop"], button[aria-label*="Cancel"], button[title*="Stop"]');
        return Boolean(cancelBtn && cancelBtn.offsetParent !== null);
      } catch {
        return false;
      }
    }

    // P1-4: Only count ACTUALLY VISIBLE Whale menus / modals / popovers
    function hasVisibleWhaleOverlay() {
      try {
        const sel = [
          '.dshwv-menu-open',
          '.dshwv-rolelist-open',
          '.dshwv-audiolist-open',
          '.dshwv-bubmask',
          '.dshwv-framemask',
          '.dshwv-resmask',
          '.dshwv-usage-mask',
          '.dshwv-qedit',
          '.dshwv-modmask',
          '.dshwv-audiomask',
          '.dshwv-cropmask',
          '.dshwv-confirmmask',
          '.dshwv-combomask'
        ].join(',');
        const nodes = document.querySelectorAll(sel);
        for (const el of nodes) {
          if (!el || el.style.display === 'none') continue;
          const cs = window.getComputedStyle(el);
          if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) return true;
        }
      } catch {}
      return false;
    }

    function showReviewAlertToast(projectName, label) {
      try {
        let el = document.getElementById('starcat-review-toast');
        if (!el) {
          el = document.createElement('div');
          el.id = 'starcat-review-toast';
          el.style.cssText = [
            'position:fixed',
            'right:20px',
            'bottom:150px',
            'z-index:2147483645',
            'pointer-events:none',
            'max-width:290px',
            'padding:10px 14px',
            'border-radius:14px',
            'background:linear-gradient(135deg,rgba(35,33,83,0.96),rgba(56,42,102,0.96))',
            'border:1.5px solid #fccf93',
            'box-shadow:0 10px 28px rgba(18,16,44,0.52), 0 0 18px rgba(252,207,147,0.28)',
            'color:#fff8ec',
            'font:600 12.5px/1.45 "Microsoft YaHei",system-ui,sans-serif',
            'transition:opacity .25s ease, transform .25s ease',
            'opacity:0',
            'transform:translateY(8px)'
          ].join(';');
          document.body.appendChild(el);
        }
        el.innerHTML = `<div style="color:#fccf93;font-size:12px;margin-bottom:2px">✦ 【${String(projectName || 'Antigravity').replace(/[<>&]/g, '')}】请求主人确认啦！</div><div style="color:#e9e6ff;font-weight:500">${String(label || '权限/命令待确认').replace(/[<>&]/g, '')}</div>`;
        requestAnimationFrame(() => {
          el.style.opacity = '1';
          el.style.transform = 'translateY(0)';
        });
        clearTimeout(el.__hideTimer);
        el.__hideTimer = setTimeout(() => {
          el.style.opacity = '0';
          el.style.transform = 'translateY(8px)';
        }, 4200);
      } catch {}
    }

    async function bootStarCatWidget() {
      if (!isMainAntigravityWindow()) return;

      for (let i = 0; i < 60 && !document.body; i++) {
        await new Promise((r) => setTimeout(r, 150));
      }
      if (!document.body) return;

      const boot = await ipcRenderer.invoke('starcat:get-boot');
      if (!boot || !boot.ok || !boot.url) return;

      // Always route Sidecar /dsh-whale/* & /health requests through Electron IPC to eliminate cross-origin CORS/CSP issues
      installIpcFetchShim(boot.url);

      window.__dshWhaleBase = boot.url + '/dsh-whale/';
      window.__dshWhaleEventBus = window.__dshWhaleEventBus || createEventBus();
      window.__starcatPlatform = 'antigravity';

      const modsRes = await ipcFetchText('/dsh-whale/mods.js');
      if (modsRes.ok && modsRes.text) {
        try { (0, eval)(modsRes.text); } catch (e) { console.error('[starcat] mods eval error:', e); }
      }
      const widgetRes = await ipcFetchText('/dsh-whale/widget.js');
      if (widgetRes.ok && widgetRes.text) {
        try { (0, eval)(widgetRes.text); } catch (e) { console.error('[starcat] widget eval error:', e); }
      }

      // Mount Whale-Widget kernel into zero-size static container (NO pointer-events:none)
      let host = document.getElementById('starcat-widget-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'starcat-widget-host';
        host.setAttribute('data-whale-host', '1');
        host.style.cssText = 'width:0;height:0;position:static;overflow:visible;';
        document.body.appendChild(host);
      }

      if (window.__dshWhaleKernel && typeof window.__dshWhaleKernel.mount === 'function') {
        window.__dshWhaleKernel.mount(host, {
          platform: 'antigravity',
          forceMount: true
        });
      }

      // P0-1: Instantiate & initialize Whale MOD runtime in the same preload context using IPC script loader
      if (typeof window.__DSHWhaleModsFactory === 'function') {
        try {
          const basePrefix = boot.url.replace(/\/+$/, '');
          const modsRuntime = window.__DSHWhaleModsFactory({
            base: window.__dshWhaleBase,
            platform: 'web',
            eventBus: window.__dshWhaleEventBus,
            loadScript: async (scriptUrl) => {
              let rel = String(scriptUrl || '');
              if (rel.startsWith(basePrefix)) rel = rel.slice(basePrefix.length);
              else if (/^https?:\/\//i.test(rel)) {
                try { const u = new URL(rel); rel = u.pathname + u.search; } catch {}
              } else if (!rel.startsWith('/')) {
                rel = '/dsh-whale/' + rel.replace(/^dsh-whale\//, '');
              }
              const res = await ipcFetchText(rel);
              if (!res.ok || !res.text) throw new Error('MOD script fetch failed: ' + rel);
              (0, eval)(res.text);
            }
          });
          window.__DSHWhaleMods = modsRuntime;
          if (modsRuntime && typeof modsRuntime.init === 'function') {
            modsRuntime.init().catch((e) => console.warn('[starcat] mods init warning:', e));
          }
        } catch (e) {
          console.error('[starcat] mods factory error:', e);
        }
      }

      // Live Side-Pane Avoidance + 6-Frame State Coordinator (single-flight loop: P1-3, P1-4, P1-5, P1-13)
      let lastSideInset = -1;
      let lastWaitSeq = 0;
      let lastTurnSeq = 0;
      let currentLiveExpr = 'idle';
      let avoidSidePaneEnabled = true;
      let reviewAlertOn = true;

      async function reloadSizeFlags() {
        try {
          const szRes = await ipcFetchText('/dsh-whale/size.json');
          if (szRes.ok) {
            const sz = JSON.parse(szRes.text);
            if (typeof sz.avoidSidePane === 'boolean') avoidSidePaneEnabled = sz.avoidSidePane;
            if (typeof sz.reviewAlertOn === 'boolean') reviewAlertOn = sz.reviewAlertOn;
          }
        } catch {}
      }

      // Listen on both kernel's 'settings' event and 'dshw:settings-changed' (P1-3)
      window.__dshWhaleEventBus.on('settings', () => { reloadSizeFlags(); });
      window.__dshWhaleEventBus.on('dshw:settings-changed', () => { reloadSizeFlags(); });
      await reloadSizeFlags();

      async function syncSidePaneAndState() {
        try {
          // 1. Right-side-pane avoidance on real .dshwv-root element (P1-3)
          let inset = 0;
          if (avoidSidePaneEnabled) {
            const wcv = await ipcRenderer.invoke('starcat:get-side-pane-bounds').catch(() => null);
            const wcvInset = wcv && wcv.active ? Number(wcv.rightInset || 0) : 0;
            const domInset = detectDomSidePaneInset();
            inset = Math.max(wcvInset, domInset);
          }
          if (inset !== lastSideInset) {
            lastSideInset = inset;
            document.documentElement.style.setProperty('--starcat-side-inset', inset + 'px');
            const rootEl = document.querySelector('.dshwv-root');
            if (rootEl) {
              rootEl.style.marginRight = inset > 0 ? (inset + 8) + 'px' : '';
            }
          }

          // 2. Live Antigravity state -> 6-frame expression sync
          const waitRes = await ipcFetchText('/dsh-whale/wait.json');
          const waitData = waitRes.ok ? JSON.parse(waitRes.text) : null;
          const domWait = detectDomWaitingPrompt();
          const isWaiting = Boolean((waitData && waitData.waiting) || domWait.waiting);
          const isThinking = Boolean((waitData && waitData.isThinking) || detectDomThinking());

          if (waitData && waitData.seq && waitData.seq !== lastWaitSeq) {
            lastWaitSeq = waitData.seq;
            if (waitData.waiting && reviewAlertOn) {
              showReviewAlertToast(waitData.projectName, waitData.label);
            }
          }
          if (waitData && waitData.turnSeq && waitData.turnSeq !== lastTurnSeq) {
            const hadPrev = lastTurnSeq > 0;
            lastTurnSeq = waitData.turnSeq;
            if (hadPrev && typeof window.__starcatSetLiveExpr === 'function') {
              window.__starcatSetLiveExpr('grin', 3200, false);
            }
          }

          const nextExpr = isWaiting ? 'wait' : (isThinking ? 'eat' : 'idle');
          if (nextExpr !== currentLiveExpr) {
            currentLiveExpr = nextExpr;
            if (typeof window.__starcatSetLiveExpr === 'function') {
              window.__starcatSetLiveExpr(nextExpr);
            }
          }

          // 3. Coordinate WCV Z-Order only for genuinely VISIBLE overlays (P1-4)
          const hasModal = hasVisibleWhaleOverlay();
          ipcRenderer.invoke('starcat:set-overlay-active', hasModal).catch(() => {});
        } catch {}
      }

      function syncDomExprFast() {
        try {
          const domWait = detectDomWaitingPrompt();
          const domThink = detectDomThinking();
          const next = domWait.waiting ? 'wait' : (domThink ? 'eat' : null);
          if (next && next !== currentLiveExpr) {
            currentLiveExpr = next;
            if (typeof window.__starcatSetLiveExpr === 'function') {
              window.__starcatSetLiveExpr(next);
            }
          }
        } catch {}
      }

      // Trailing debounce MutationObserver (P2-7)
      let domMutTimer = null;
      try {
        const mo = new MutationObserver(() => {
          if (domMutTimer) clearTimeout(domMutTimer);
          domMutTimer = setTimeout(() => {
            domMutTimer = null;
            syncDomExprFast();
          }, 140);
        });
        mo.observe(document.body, { childList: true, subtree: true });
      } catch {}

      // Single-flight sequential loop (P1-5: prevents overlapping RPCs & out-of-order overwrites)
      let stopped = false;
      window.addEventListener('beforeunload', () => { stopped = true; }, { once: true });
      async function pollLoop() {
        if (stopped) return;
        try {
          await syncSidePaneAndState();
        } finally {
          if (!stopped) setTimeout(pollLoop, 650);
        }
      }
      setTimeout(pollLoop, 250);
    }

    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', () => { setTimeout(bootStarCatWidget, 600); }, { once: true });
    } else {
      setTimeout(bootStarCatWidget, 600);
    }
  } catch (err) {
    try { console.error('[antigravity-starcat-widget] preload_hud error:', err); } catch {}
  }
})();
// ===== STARCAT_WIDGET_HUD_END =====
