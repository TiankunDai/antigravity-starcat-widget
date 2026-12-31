// ===== STARCAT_WIDGET_HUD_BEGIN =====
(function () {
  try {
    const electron = require('electron');
    const ipcMain = electron && electron.ipcMain;
    if (!ipcMain || globalThis.__STARCAT_WIDGET_MAIN_BRIDGE__) return;
    globalThis.__STARCAT_WIDGET_MAIN_BRIDGE__ = true;

    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const http = require('http');
    const { spawn } = require('child_process');

    const PLUGIN_ID = 'antigravity-starcat-widget';
    const PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', PLUGIN_ID);
    const RUNTIME_PTR_PATH = path.join(PLUGIN_DIR, 'runtime_server.json');
    const SIDECAR_SCRIPT = path.join(PLUGIN_DIR, 'sidecars', 'starcat-widget', 'server.cjs');

    let spawnedChild = null;
    let bootPromise = null;

    function readJsonSafe(fp) {
      try {
        if (!fs.existsSync(fp)) return null;
        return JSON.parse(fs.readFileSync(fp, 'utf8'));
      } catch {
        return null;
      }
    }

    function isPidAlive(pid) {
      const n = Number(pid);
      if (!Number.isInteger(n) || n <= 0) return false;
      try {
        process.kill(n, 0);
        return true;
      } catch (err) {
        return Boolean(err && err.code === 'EPERM');
      }
    }

    // P2-6: Verify /health JSON identity (plugin === PLUGIN_ID), not just HTTP 200
    function probeHealth(port, expectedPid = 0, timeoutMs = 1000) {
      return new Promise((resolve) => {
        if (!port) return resolve(false);
        const req = http.get({ hostname: '127.0.0.1', port, path: '/health', timeout: timeoutMs }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            if (res.statusCode !== 200) return resolve(false);
            try {
              const j = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              if (!j || j.ok !== true || j.plugin !== PLUGIN_ID) return resolve(false);
              if (expectedPid && Number(j.pid) !== Number(expectedPid)) return resolve(false);
              resolve(true);
            } catch {
              resolve(false);
            }
          });
        });
        req.on('timeout', () => { req.destroy(); resolve(false); });
        req.on('error', () => resolve(false));
      });
    }

    async function ensureSidecarRunning() {
      const ptr = readJsonSafe(RUNTIME_PTR_PATH);
      if (ptr && ptr.port && isPidAlive(ptr.pid) && await probeHealth(ptr.port, ptr.pid, 900)) {
        return { ok: true, port: ptr.port, url: `http://127.0.0.1:${ptr.port}`, pluginDir: PLUGIN_DIR };
      }

      if (bootPromise) return bootPromise;
      bootPromise = (async () => {
        try {
          if (!fs.existsSync(SIDECAR_SCRIPT)) {
            return { ok: false, error: `Sidecar script missing: ${SIDECAR_SCRIPT}`, pluginDir: PLUGIN_DIR };
          }
          if (!spawnedChild || spawnedChild.exitCode !== null) {
            const nodeBin = process.platform === 'win32' ? 'node.exe' : 'node';
            spawnedChild = spawn(nodeBin, [SIDECAR_SCRIPT], {
              cwd: path.dirname(SIDECAR_SCRIPT),
              detached: true,
              stdio: 'ignore',
              windowsHide: true,
              env: { ...process.env, STARCAT_PLUGIN_DIR: PLUGIN_DIR }
            });
            spawnedChild.unref();
          }
          for (let i = 0; i < 25; i++) {
            await new Promise((r) => setTimeout(r, 200));
            const nextPtr = readJsonSafe(RUNTIME_PTR_PATH);
            if (nextPtr && nextPtr.port && await probeHealth(nextPtr.port, nextPtr.pid, 600)) {
              return { ok: true, port: nextPtr.port, url: `http://127.0.0.1:${nextPtr.port}`, pluginDir: PLUGIN_DIR };
            }
          }
          return { ok: false, error: 'Sidecar startup timed out', pluginDir: PLUGIN_DIR };
        } finally {
          bootPromise = null;
        }
      })();
      return bootPromise;
    }

    let _cachedWcvMods = null;
    function tryRequireDistMod(name) {
      try { return require('./' + name); } catch {}
      const distDirs = [];
      try {
        if (electron && electron.app && typeof electron.app.getAppPath === 'function') {
          const ap = electron.app.getAppPath();
          if (ap) distDirs.push(path.join(ap, 'dist'));
        }
      } catch {}
      try {
        if (require.main && require.main.filename) distDirs.push(path.dirname(require.main.filename));
      } catch {}
      for (const dir of distDirs) {
        try { return require(path.join(dir, name)); } catch {}
      }
      return null;
    }

    function getWcvModules() {
      if (_cachedWcvMods) return _cachedWcvMods;
      const utilsMod = tryRequireDistMod('utils');
      const registryMod = tryRequireDistMod('wcvBrowserRegistry');
      const zOrderMod = tryRequireDistMod('wcvZOrderController');
      const res = { utils: utilsMod, wcvBrowserRegistry: registryMod, wcvZOrderController: zOrderMod };
      if (utilsMod || registryMod || zOrderMod) _cachedWcvMods = res;
      return res;
    }

    function resolveSenderWindow(event) {
      const mods = getWcvModules();
      const utilsMod = mods && mods.utils;
      const BrowserWindow = electron && electron.BrowserWindow;
      const BaseWindow = electron && electron.BaseWindow;
      let win = null;
      try {
        if (utilsMod && typeof utilsMod.resolveHubWindowFromWebContents === 'function' && event && event.sender) {
          win = utilsMod.resolveHubWindowFromWebContents(event.sender) || null;
        }
        if (!win && BrowserWindow && typeof BrowserWindow.fromWebContents === 'function' && event && event.sender) {
          win = BrowserWindow.fromWebContents(event.sender) || null;
        }
        if (!win && BaseWindow && typeof BaseWindow.getFocusedWindow === 'function') {
          win = BaseWindow.getFocusedWindow() || null;
        }
        if (!win && BrowserWindow && typeof BrowserWindow.getFocusedWindow === 'function') {
          win = BrowserWindow.getFocusedWindow() || null;
        }
        if (win && typeof win.isDestroyed === 'function' && win.isDestroyed()) win = null;
      } catch {
        win = null;
      }
      return win;
    }

    ipcMain.handle('starcat:get-boot', async () => {
      return await ensureSidecarRunning();
    });

    ipcMain.handle('starcat:http', async (_event, reqSpec) => {
      const boot = await ensureSidecarRunning();
      if (!boot.ok) return { ok: false, status: 503, error: boot.error };
      const method = String((reqSpec && reqSpec.method) || 'GET').toUpperCase();
      let reqPath = String((reqSpec && reqSpec.path) || '/health');
      if (!reqPath.startsWith('/')) reqPath = '/' + reqPath;
      const headers = { ...(reqSpec && reqSpec.headers ? reqSpec.headers : {}) };
      const bodyBuf = reqSpec && reqSpec.bodyBase64 ? Buffer.from(reqSpec.bodyBase64, 'base64') : null;
      if (bodyBuf && !headers['Content-Length']) headers['Content-Length'] = bodyBuf.length;

      return new Promise((resolve) => {
        const req = http.request(
          { hostname: '127.0.0.1', port: boot.port, path: reqPath, method, headers, timeout: 10000 },
          (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
              const buf = Buffer.concat(chunks);
              resolve({
                ok: res.statusCode >= 200 && res.statusCode < 300,
                status: res.statusCode || 200,
                contentType: String(res.headers['content-type'] || 'application/octet-stream'),
                bodyBase64: buf.toString('base64')
              });
            });
          }
        );
        req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 504, error: 'timeout' }); });
        req.on('error', (err) => resolve({ ok: false, status: 502, error: err.message }));
        if (bodyBuf) req.write(bodyBuf);
        req.end();
      });
    });

    ipcMain.handle('starcat:get-side-pane-bounds', async (event) => {
      const empty = { active: false, left: 0, rightInset: 0 };
      const win = resolveSenderWindow(event);
      if (!win) return empty;
      const mods = getWcvModules();
      const utilsMod = mods && mods.utils;
      const registry = mods && mods.wcvBrowserRegistry && mods.wcvBrowserRegistry.wcvBrowserRegistry;

      let cw = 0;
      let ch = 0;
      try {
        if (typeof win.getContentSize === 'function') {
          const sz = win.getContentSize();
          cw = Number(sz[0]) || 0;
          ch = Number(sz[1]) || 0;
        }
      } catch {}
      if (!cw || !ch) return empty;

      let zoom = 1;
      try {
        const z = event && event.sender && typeof event.sender.getZoomFactor === 'function' ? Number(event.sender.getZoomFactor()) : 1;
        if (Number.isFinite(z) && z > 0) zoom = Math.max(0.25, Math.min(4, z));
      } catch {}

      const cssVw = cw / zoom;
      const cssVh = ch / zoom;
      const dipRects = [];
      try {
        const clipView = utilsMod && typeof utilsMod.getHubClipView === 'function' ? utilsMod.getHubClipView(win) : null;
        if (registry) {
          if (clipView && typeof clipView.getVisible === 'function' && clipView.getVisible() === false) {
            return { active: false, left: Math.round(cssVw), rightInset: 0 };
          }
          if (typeof registry.getVisibleEntryForWindow === 'function') {
            const active = registry.getVisibleEntryForWindow(win);
            if (active && !active.htmlFullscreen && active.shownInVisibleClip !== false && active.boundsDip) {
              dipRects.push(active.boundsDip);
            }
          } else if (typeof registry.getEntriesForWindow === 'function') {
            for (const e of (registry.getEntriesForWindow(win) || [])) {
              if (e && e.visible && !e.htmlFullscreen && e.shownInVisibleClip !== false && (e.boundsDip || e.appliedBoundsDip)) {
                dipRects.push(e.boundsDip || e.appliedBoundsDip);
              }
            }
          }
        }
      } catch {}

      const minHeight = Math.max(180, cssVh * 0.35);
      const valid = [];
      for (const b of dipRects) {
        const left = Number(b.x) / zoom;
        const width = Number(b.width) / zoom;
        const height = Number(b.height) / zoom;
        const right = left + width;
        if (width >= 160 && height >= minHeight && left >= 180 && right >= cssVw - 64 && width <= cssVw - 180) {
          valid.push(left);
        }
      }
      if (!valid.length) return { active: false, left: Math.round(cssVw), rightInset: 0 };
      const minLeft = Math.min(...valid);
      return { active: true, left: Math.round(minLeft), rightInset: Math.max(0, Math.round(cssVw - minLeft)) };
    });

    const overlayState = new WeakMap();
    ipcMain.handle('starcat:set-overlay-active', async (event, active) => {
      const win = resolveSenderWindow(event);
      if (!win) return { ok: false };
      const mods = getWcvModules();
      const ctrl = mods && mods.wcvZOrderController && mods.wcvZOrderController.wcvZOrderController;
      if (!ctrl || typeof ctrl.setPortalOverlayOpen !== 'function') return { ok: false };
      const next = Boolean(active);
      if (Boolean(overlayState.get(win)) === next) return { ok: true };
      try {
        ctrl.setPortalOverlayOpen(win, next);
        // P2-6: Commit cache only AFTER setPortalOverlayOpen succeeds
        overlayState.set(win, next);
        return { ok: true };
      } catch {
        return { ok: false };
      }
    });
  } catch (err) {
    try { console.error('[antigravity-starcat-widget] main_bridge error:', err); } catch {}
  }
})();
// ===== STARCAT_WIDGET_HUD_END =====
