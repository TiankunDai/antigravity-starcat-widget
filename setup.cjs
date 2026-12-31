#!/usr/bin/env node
'use strict';

/**
 * Antigravity StarCat Widget 一键安装 / 卸载 / 自检脚本 (v1.1.2)
 * - 安装和卸载均先通过 /health 校验插件身份与 PID 再安全停止 Sidecar（修复 P1-17）
 * - 同卷原子替换 app.asar 并自动保留干净备份（修复 P2-1）
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFileSync, spawn } = require('node:child_process');
const { readAsarLayout, patchAsarArchive, validateAsarCandidate } = require('./src/asar_patcher');

const REPO_ROOT = __dirname;
const PLUGIN_ID = 'antigravity-starcat-widget';
const GEMINI_CONFIG_DIR = process.env.ANTIGRAVITY_CONFIG_DIR
  ? path.resolve(process.env.ANTIGRAVITY_CONFIG_DIR)
  : path.join(os.homedir(), '.gemini', 'config');
const PLUGIN_DEST_DIR = path.join(GEMINI_CONFIG_DIR, 'plugins', PLUGIN_ID);

const HUD_BEGIN = '// ===== STARCAT_WIDGET_HUD_BEGIN =====';
const HUD_END = '// ===== STARCAT_WIDGET_HUD_END =====';

function resolveAntigravityResourcesDir(explicitDir) {
  if (explicitDir && fs.existsSync(path.join(explicitDir, 'app.asar'))) return explicitDir;
  const candidates = [];
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(
      path.join(localApp, 'Programs', 'Antigravity', 'resources'),
      path.join(localApp, 'Programs', 'antigravity', 'resources')
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Antigravity.app/Contents/Resources');
  } else {
    candidates.push(
      '/opt/Antigravity/resources',
      '/usr/share/antigravity/resources',
      path.join(os.homedir(), '.local', 'share', 'antigravity', 'resources')
    );
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'app.asar'))) return dir;
  }
  return '';
}

function stripStarcatMarkers(text) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\n?${esc(HUD_BEGIN)}[\\s\\S]*?${esc(HUD_END)}\\n?`, 'g');
  return String(text || '').replace(re, '').trimEnd();
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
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

function verifySidecarHealth(port, expectedPid) {
  return new Promise((resolve) => {
    if (!port) return resolve(false);
    const req = http.get({ hostname: '127.0.0.1', port, path: '/health', timeout: 1000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(false);
        try {
          const j = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(Boolean(j && j.ok === true && j.plugin === PLUGIN_ID && Number(j.pid) === Number(expectedPid)));
        } catch {
          resolve(false);
        }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

// P1-17: Verify /health identity before terminating PID, wait for exit, then clean pointer
async function stopRunningSidecar(pluginDir = PLUGIN_DEST_DIR) {
  const ptrPath = path.join(pluginDir, 'runtime_server.json');
  try {
    if (!fs.existsSync(ptrPath)) return false;
    const info = JSON.parse(fs.readFileSync(ptrPath, 'utf8'));
    const pid = Number(info && info.pid);
    const port = Number(info && info.port);
    if (pid > 0 && pid !== process.pid && port > 0) {
      const verified = await verifySidecarHealth(port, pid);
      if (verified) {
        try { process.kill(pid, 'SIGTERM'); } catch {}
        for (let i = 0; i < 20; i++) {
          if (!isPidAlive(pid)) break;
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    }
    try { fs.rmSync(ptrPath, { force: true }); } catch {}
    return true;
  } catch {
    return false;
  }
}

async function installPluginFiles() {
  await stopRunningSidecar();
  fs.mkdirSync(PLUGIN_DEST_DIR, { recursive: true });
  for (const f of ['plugin.json', 'icon.png', 'README.md', 'LICENSE']) {
    const src = path.join(REPO_ROOT, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(PLUGIN_DEST_DIR, f));
  }
  for (const d of ['assets', 'sidecars', 'src', 'lib', 'skills', 'hud']) {
    const src = path.join(REPO_ROOT, d);
    if (fs.existsSync(src)) copyDirRecursive(src, path.join(PLUGIN_DEST_DIR, d));
  }

  const sidecarJsonPath = path.join(PLUGIN_DEST_DIR, 'sidecars', 'starcat-widget', 'sidecar.json');
  if (fs.existsSync(sidecarJsonPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(sidecarJsonPath, 'utf8'));
      const nodeBin = /^node(\.exe)?$/i.test(path.basename(process.execPath)) ? process.execPath.replace(/\\/g, '/') : 'node';
      m.command = nodeBin;
      fs.writeFileSync(sidecarJsonPath, JSON.stringify(m, null, 2) + '\n', 'utf8');
    } catch {}
  }

  return PLUGIN_DEST_DIR;
}

function buildPatchedAsar(resourcesDir, stripOnly = false) {
  const asarPath = path.join(resourcesDir, 'app.asar');
  const stagedPath = path.join(resourcesDir, 'app.asar.starcat-staged');
  const starcatBak = path.join(resourcesDir, 'app.asar.starcat.bak');
  const nekoBak = path.join(resourcesDir, 'app.asar.neko.bak');
  const genericBak = path.join(resourcesDir, 'app.asar.bak');

  if (!fs.existsSync(asarPath)) {
    return { ok: false, error: `未找到 app.asar: ${asarPath}` };
  }

  const mainBridge = fs.readFileSync(path.join(REPO_ROOT, 'hud', 'main_bridge.js'), 'utf8').trim();
  const preloadHud = fs.readFileSync(path.join(REPO_ROOT, 'hud', 'preload_hud.js'), 'utf8').trim();

  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-asar-'));
  try {
    const sourceCopy = path.join(buildDir, 'source.asar');
    fs.copyFileSync(asarPath, sourceCopy);

    if (!fs.existsSync(starcatBak) && !fs.existsSync(nekoBak) && !fs.existsSync(genericBak)) {
      fs.copyFileSync(asarPath, starcatBak);
    }

    const candidatePath = path.join(buildDir, 'candidate.asar');
    const modifierMap = new Map([
      [
        'dist/main.js',
        (orig) => {
          const cleaned = stripStarcatMarkers(orig);
          return stripOnly ? cleaned + '\n' : cleaned + '\n\n' + mainBridge + '\n';
        }
      ],
      [
        'dist/preload.js',
        (orig) => {
          const cleaned = stripStarcatMarkers(orig);
          return stripOnly ? cleaned + '\n' : cleaned + '\n\n' + preloadHud + '\n';
        }
      ]
    ]);

    const modified = patchAsarArchive(sourceCopy, candidatePath, modifierMap);
    if (!modified.has('dist/main.js') || !modified.has('dist/preload.js')) {
      throw new Error('app.asar 缺少 dist/main.js 或 dist/preload.js');
    }

    const requiredMarkers = stripOnly
      ? []
      : [
          { file: 'dist/main.js', marker: HUD_BEGIN },
          { file: 'dist/preload.js', marker: HUD_BEGIN }
        ];
    validateAsarCandidate(sourceCopy, candidatePath, ['dist/main.js', 'dist/preload.js'], requiredMarkers);

    for (const [relPath, buf] of modified.entries()) {
      const checkPath = path.join(buildDir, path.basename(relPath));
      fs.writeFileSync(checkPath, buf);
      execFileSync(process.execPath, ['--check', checkPath], { stdio: 'pipe' });
    }

    fs.copyFileSync(candidatePath, stagedPath);
    return { ok: true, asarPath, stagedPath };
  } finally {
    try { fs.rmSync(buildDir, { recursive: true, force: true }); } catch {}
  }
}

function isAntigravityRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', "(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue).Count"],
      { encoding: 'utf8', timeout: 4000 }
    ).trim();
    return parseInt(out, 10) > 0;
  } catch {
    return false;
  }
}

// P2-1: Atomic same-volume replacement with rollback protection
function swapStagedAsar(asarPath, stagedPath, allowKill) {
  if (!fs.existsSync(stagedPath)) return { applied: false, reason: '缺少 staged asar' };
  const running = isAntigravityRunning();
  if (running && allowKill && process.platform === 'win32') {
    try { execFileSync('taskkill.exe', ['/f', '/im', 'Antigravity.exe', '/t'], { stdio: 'ignore', timeout: 6000 }); } catch {}
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1200);
  }
  const tmpNext = `${asarPath}.next.${process.pid}.${Date.now()}`;
  const tmpPrev = `${asarPath}.prev.${process.pid}.${Date.now()}`;
  try {
    const fd = fs.openSync(asarPath, 'r+');
    fs.closeSync(fd);
    fs.copyFileSync(stagedPath, tmpNext);
    fs.renameSync(asarPath, tmpPrev);
    try {
      fs.renameSync(tmpNext, asarPath);
    } catch (swapErr) {
      try { fs.renameSync(tmpPrev, asarPath); } catch {}
      throw swapErr;
    }
    try { fs.rmSync(tmpPrev, { force: true }); } catch {}
    try { fs.rmSync(stagedPath, { force: true }); } catch {}
    return { applied: true, relaunch: Boolean(running && allowKill) };
  } catch (err) {
    try { fs.rmSync(tmpNext, { force: true }); } catch {}
    return { applied: false, locked: true, reason: err.message, stagedPath };
  }
}

function checkDoctor(resourcesDir) {
  const report = {
    pluginId: PLUGIN_ID,
    pluginDir: PLUGIN_DEST_DIR,
    pluginInstalled: fs.existsSync(path.join(PLUGIN_DEST_DIR, 'plugin.json')),
    sidecarInstalled: fs.existsSync(path.join(PLUGIN_DEST_DIR, 'sidecars', 'starcat-widget', 'server.cjs')),
    resourcesDir: resourcesDir || '',
    asarExists: false,
    mainPatched: false,
    preloadPatched: false,
    stagedPending: false,
    backups: []
  };
  if (resourcesDir) {
    const asarPath = path.join(resourcesDir, 'app.asar');
    report.asarExists = fs.existsSync(asarPath);
    report.stagedPending = fs.existsSync(path.join(resourcesDir, 'app.asar.starcat-staged'));
    for (const b of ['app.asar.starcat.bak', 'app.asar.neko.bak', 'app.asar.bak']) {
      if (fs.existsSync(path.join(resourcesDir, b))) report.backups.push(b);
    }
    if (report.asarExists) {
      try {
        const layout = readAsarLayout(asarPath);
        const m = layout.files.get('dist/main.js');
        const p = layout.files.get('dist/preload.js');
        report.mainPatched = Boolean(m && m.body && m.body.toString('utf8').includes(HUD_BEGIN));
        report.preloadPatched = Boolean(p && p.body && p.body.toString('utf8').includes(HUD_BEGIN));
      } catch (e) {
        report.asarError = e.message;
      }
    }
  }
  return report;
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = (args.find((a) => !a.startsWith('-')) || 'install').toLowerCase();
  const stageOnly = args.includes('--stage-only') || args.includes('--no-kill');
  const resIdx = args.indexOf('--resources');
  const explicitRes = resIdx >= 0 ? args[resIdx + 1] : '';
  const resourcesDir = resolveAntigravityResourcesDir(explicitRes);

  if (cmd === 'doctor') {
    console.log(JSON.stringify(checkDoctor(resourcesDir), null, 2));
    return;
  }

  if (cmd === 'install') {
    const dest = await installPluginFiles();
    console.log(`[starcat] 插件文件已同步至: ${dest}`);
    if (!resourcesDir) {
      console.error('[starcat] 未找到 Antigravity resources 目录，请通过 --resources 指定。');
      process.exit(1);
    }
    const built = buildPatchedAsar(resourcesDir, false);
    if (!built.ok) {
      console.error('[starcat] 构建补丁失败:', built.error);
      process.exit(1);
    }
    console.log('[starcat] 补丁 app.asar 构建并语法校验通过！');
    if (stageOnly) {
      console.log(`[starcat] --stage-only 模式：补丁已暂存至 ${built.stagedPath}，关闭 Antigravity 后运行 "双击安装星辉猫娘挂件.bat" 即可完成替换。`);
      return;
    }
    const swapped = swapStagedAsar(built.asarPath, built.stagedPath, true);
    if (swapped.applied) {
      console.log('[starcat] app.asar 替换成功！');
      if (swapped.relaunch) {
        const exe = path.join(path.dirname(resourcesDir), 'Antigravity.exe');
        if (fs.existsSync(exe)) {
          const child = spawn(exe, [], { detached: true, stdio: 'ignore' });
          child.unref();
          console.log('[starcat] 正在重新启动 Antigravity…');
        }
      }
    } else {
      console.warn(`[starcat] app.asar 当前被占用，补丁已暂存至 ${built.stagedPath}。请先退出 Antigravity 后重试。`);
    }
    return;
  }

  if (cmd === 'uninstall') {
    await stopRunningSidecar();
    if (resourcesDir) {
      const built = buildPatchedAsar(resourcesDir, true);
      if (built.ok) {
        const swapped = stageOnly
          ? { applied: false, stagedPath: built.stagedPath }
          : swapStagedAsar(built.asarPath, built.stagedPath, true);
        if (swapped.applied) console.log('[starcat] 已安全停止 Sidecar 并从 app.asar 移除星辉猫娘补丁！');
        else console.log(`[starcat] 卸载用干净 app.asar 已暂存至 ${built.stagedPath}，请关闭 Antigravity 后替换。`);
      }
    }
    console.log(`[starcat] 如需同时删除插件数据，可手动移除目录：${PLUGIN_DEST_DIR}`);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[starcat] error:', err);
    process.exit(1);
  });
}

module.exports = {
  HUD_BEGIN,
  HUD_END,
  stripStarcatMarkers,
  resolveAntigravityResourcesDir,
  buildPatchedAsar,
  stopRunningSidecar,
  checkDoctor
};
