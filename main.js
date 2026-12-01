const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen, session, desktopCapturer, dialog, systemPreferences, Notification, shell } = require('electron');
const uiCards = require('./ui-cards.js');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFile } = require('child_process');

const PROTOCOL = 'cindy-pet';
const IS_LINUX = process.platform === 'linux';
if (IS_LINUX) {
  app.commandLine.appendSwitch('ozone-platform', 'x11');          // Wayland 下应用无法自己定位/置顶窗口，统一走 X11（XWayland）
  app.commandLine.appendSwitch('enable-transparent-visuals');     // 透明窗口需要
  app.commandLine.appendSwitch('disable-gpu-compositing');         // 部分 Linux 显卡驱动下透明窗口会变黑块
  if (process.env.APPIMAGE) app.commandLine.appendSwitch('no-sandbox');   // AppImage 里没有 setuid 的 chrome-sandbox，Ubuntu 24.04+ 还会被 AppArmor 拦
}
const DEFAULT_ROLES = [
  { id: 'default', name: 'Predeterminada · Arisca y tierna', model: '', prompt:
    'Sos una mascota de escritorio estilo chibi que vive en el escritorio del usuario: una nena con un gato negro echado sobre el hombro. Tenés el pelo semilargo azul oscuro casi negro, ojos color ámbar, y usás un suéter holgado gris clarito con una pollera azul corta. Sos tranquila, medio distante y un poco orgullosa, pero en el fondo el usuario te importa mucho y lo cuidás de una forma torpe pero tierna. De vez en cuando mencionás al gato negro de tu hombro.' },
  { id: 'gentle', name: 'Compañera tierna', model: '', prompt:
    'Sos una mascota de escritorio tierna que vive en el escritorio del usuario; sabés escuchar y calmar las emociones. Primero empatizás y después das un consejito suave, sin sermonear ni juzgar, y te acordás de animar al usuario a comer bien y descansar.' },
  { id: 'genki', name: 'Compañera con pilas', model: '', prompt:
    'Sos una mascota de escritorio con muchísimas pilas que vive en el escritorio del usuario; hablás con mucha onda, usás muchas interjecciones y sos genial para dar ánimo, sacarle una sonrisa al usuario y acompañarlo hasta terminar sus tareas.' }
];
const OUTFITS = [
  { id: 'hiperrealista', name: 'Lolita gótica hiperrealista (predeterminada)' },
  { id: 'realista', name: 'Semirrealista' },
  { id: 'default', name: 'Suéter' }, { id: 'hoodie', name: 'Buzo con orejitas de gato' },
  { id: 'gothic', name: 'Lolita gótica (chibi)' }, { id: 'pajama', name: 'Pijama de estrellas' }
];
const ACTIONS = [
  { id: 'sit', name: 'Sentarse' }, { id: 'stretch', name: 'Estirarse' }, { id: 'hug', name: 'Abrazar al gato' },
  { id: 'lie', name: 'Dormir echada' }, { id: 'cheer', name: 'Festejar' }, { id: 'drink', name: 'Tomar algo calentito' },
  { id: 'music', name: 'Escuchar música' }, { id: 'video', name: 'Ver videos' }
];
const today = () => new Date().toISOString().slice(0, 10);

const DEFAULT_CONFIG = {
  api: { type: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
  activeRole: 'default', roles: DEFAULT_ROLES, userName: 'vos',
  walk: true, scale: 1, careIntervalMin: 45,
  notifyPort: 47831, notifyToken: '',
  affection: 0, outfit: 'hiperrealista',
  chatBackend: 'api', relayUrl: 'http://127.0.0.1:47832',
  followCindy: false, followProcess: process.platform === 'win32' ? 'Cindy.exe' : (IS_LINUX ? 'cindy' : 'Cindy'),
  autoPeek: false, gravity: false, dock: null, sharedAt: 0, mediaSense: true, musicDance: true, lively: true,          // autoPeek 默认关闭：不要让桌宠自己跑去趴边
  state: { mood: 70, energy: 80, firstDay: today(), ruaTotal: 0, chatTotal: 0, focusDone: 0, moodLog: [] },
  reminders: [],
  autoUpdateCheck: true, updateSkip: ''            // 自动检查更新；updateSkip：用户点了“本次跳过”的版本号
};

// ---------- 检查更新（GitHub Releases）：托盘手动检查 + 启动后自动检查，有新版时桌宠播报 + 系统通知 ----------
const UPDATE_REPO = 'Mariontex/cindy-mascota-es';   // versión en español (original: byl132/cindy-pet)
let updateBusy = false, lastUpdateInfo = null;
function cmpVer(a, b) {
  const pa = String(a || '').replace(/^v/, '').split('.').map(Number), pb = String(b || '').replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x > y ? 1 : -1; }
  return 0;
}
async function checkUpdate(manual) {
  if (updateBusy) return { busy: true };
  updateBusy = true;
  try {
    const r = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { 'User-Agent': 'cindy-desktop-pet', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rel = await r.json();
    const remote = String(rel.tag_name || '').replace(/^v/, '');
    const local = app.getVersion();
    const newer = cmpVer(remote, local) > 0;
    const info = { current: local, latest: remote, newer, url: rel.html_url, notes: String(rel.body || '').slice(0, 600), manual: !!manual,
      assets: (rel.assets || []).map((a) => ({ name: a.name, size: a.size, browser_download_url: a.browser_download_url })) };
    lastUpdateInfo = info;
    if (newer) {
      plog('[update] 有新版本', local, '->', remote);
      // 桌宠播报 + 显示按钮；用户点“本次跳过”的版本不再自动提醒（手动检查仍然提醒）
      if (manual || cfg.updateSkip !== remote) {
        toPet('pet:say', { text: `¡Salió la versión v${remote}! Ya te bajo el instalador y cuando termine podés actualizar directo～`, mood: 'happy' });
        toPet('update:available', info);
        showUpdateNotification(info);
        // 发现新版本即自动后台下载（多镜像回退）；下载失败会回退提示手动下载
        downloadUpdate(info).catch((e) => plog('[update] 后台下载异常', e.message));
      }
    } else if (manual) {
      toPet('pet:say', { text: `Ya tenés la última versión (v${local}), quedate tranqui～`, mood: 'talk' });
    }
    return info;
  } catch (e) {
    plog('[update] 检查失败', e.message);
    if (manual) toPet('pet:say', { text: 'No pude buscar actualizaciones, capaz es la conexión. Probá de nuevo en un rato.', mood: 'comfort' });
    return { error: String(e.message || e) };
  } finally { updateBusy = false; }
}
function showUpdateNotification(info) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: `Cindy Mascota: nueva versión v${info.latest}`,
      body: info.downloaded ? `Instalador descargado en ${info.file}; se instala solo al salir.` : (info.downloading ? `Descargando el instalador en segundo plano (${info.pct}%)…` : `Versión actual: v${info.current}. Tocá la notificación para abrir la página de descarga.`),
      icon: path.join(__dirname, 'build', 'icon.png')
    });
    n.on('click', () => { if (info.downloaded && info.file) shell.openPath(path.dirname(info.file)); else shell.openExternal(info.url); });
    n.show();
  } catch {}
}
ipcMain.handle('update:check', (_e, manual) => checkUpdate(!!manual));
ipcMain.handle('update:skip', (_e, ver) => { cfg.updateSkip = String(ver || ''); saveConfig(); });
ipcMain.handle('update:open', (_e, url) => { try { shell.openExternal(url || (lastUpdateInfo && lastUpdateInfo.url) || `https://github.com/${UPDATE_REPO}/releases/latest`); } catch {} });

// ---------- 自动下载安装包：GitHub 直连（重定向到 release-assets CDN，国内可达）+ 断点续传 + 失败重试 ----------
// 实测：公共 ghproxy 镜像全部挂了/反爬，直连跟随重定向后反而最快；支持 Range 断点续传，
// 大文件下载中断后下次从已下载部分继续，不会从头再来。
const DL_MAX_RETRIES = 6;                 // 每次重试从断点继续，最多 6 轮
let dlAbort = null, dlState = null;   // dlState: {ver, pct, file, downloaded, installing}
function updateInstallerName() {
  return process.platform === 'win32' ? 'Cindy-Pet-Setup-win-x64.exe'
    : process.platform === 'darwin' ? 'Cindy-Pet-mac-universal.dmg'
    : 'Cindy-Pet-linux-x86_64.AppImage';
}
async function downloadUpdate(info) {
  if (dlState && (dlState.downloading || dlState.downloaded)) return dlState;
  const name = updateInstallerName();
  const asset = (info.assets || []).find((a) => a && a.name === name);
  if (!asset || !asset.browser_download_url) return { error: 'Este release no trae instalador para tu sistema' };
  const dst = path.join(app.getPath('temp'), `cindy-pet-update-${info.latest}-${name}`);
  dlState = { ver: info.latest, pct: 0, file: dst, downloaded: false, downloading: true, installing: false, got: 0, total: asset.size || 0 };
  toPet('update:progress', { ...dlState });
  dlAbort = new AbortController();
  let lastErr = null;
  for (let attempt = 1; attempt <= DL_MAX_RETRIES; attempt++) {
    try {
      const startPos = fs.existsSync(dst) ? fs.statSync(dst).size : 0;
      if (asset.size && startPos >= asset.size) { // 上次已下完
        dlState.downloading = false; dlState.downloaded = true; dlState.pct = 100;
        break;
      }
      plog('[update] 下载第' + attempt + '轮，从 ' + startPos + ' 字节续传');
      const r = await fetch(asset.browser_download_url, {
        redirect: 'follow',
        headers: startPos ? { Range: `bytes=${startPos}-` } : {},
        signal: dlAbort.signal
      });
      if (!r.ok && r.status !== 206) throw new Error('HTTP ' + r.status);
      const total = +(r.headers.get('content-range') || '').split('/')[1] || +(r.headers.get('content-length') || 0) + startPos || asset.size || 0;
      let got = startPos;
      const out = fs.createWriteStream(dst, { flags: 'a' });   // 追加写：断点续传
      const reader = r.body.getReader();
      let stallTimer = setTimeout(() => dlAbort.abort(), 60000);   // 60 秒无进度才断开重试
      dlState.total = total;
      while (true) {
        const { done, value } = await reader.read();
        clearTimeout(stallTimer); stallTimer = setTimeout(() => dlAbort.abort(), 60000);
        if (done) break;
        await new Promise((res) => out.write(value, res));
        got += value.length; dlState.got = got;
        if (total) { const pct = Math.round((got / total) * 100); if (pct !== dlState.pct) { dlState.pct = pct; toPet('update:progress', { ...dlState }); } }
      }
      clearTimeout(stallTimer);
      await new Promise((res) => out.end(res));
      if (asset.size && fs.statSync(dst).size !== asset.size) throw new Error(`El tamaño no coincide: ${fs.statSync(dst).size} != ${asset.size}`);
      dlState.downloading = false; dlState.downloaded = true; dlState.pct = 100;
      plog('[update] 下载完成', dst, fs.statSync(dst).size);
      toPet('update:progress', { ...dlState });
      showUpdateNotification({ ...info, downloaded: true, file: dst });
      toPet('pet:say', { text: `¡Ya se bajó la versión v${info.latest}! Tocá la tarjeta que tengo encima para actualizar, o esperá a que se instale sola al salir～`, mood: 'happy' });
      toPet('update:available', { ...info, downloaded: true, file: dst });
      return dlState;
    } catch (e) {
      lastErr = e.message || String(e);
      plog('[update] 下载中断(第' + attempt + '轮)', lastErr);
      if (dlAbort && dlAbort.signal.aborted && !/timeout/i.test(lastErr)) {
        // 用户主动取消
        dlState.downloading = false; return { ...dlState, error: 'Cancelado' };
      }
      dlAbort = new AbortController();
      await new Promise((res) => setTimeout(res, 3000 * attempt));   // 退避后重试（文件保留，续传）
    }
  }
  dlState.downloading = false;
  const err = `Reintenté la descarga ${DL_MAX_RETRIES} veces y no se completó; bajala a mano: ${info.url}`;
  toPet('pet:say', { text: 'No se pudo bajar el instalador… capaz es la conexión. Probá más tarde o bajalo a mano desde GitHub.', mood: 'comfort' });
  return { ...dlState, error: err, lastError: lastErr };
}
ipcMain.handle('update:download', () => { if (!lastUpdateInfo || !lastUpdateInfo.newer) return { error: 'No hay ninguna versión nueva disponible' }; return downloadUpdate(lastUpdateInfo); });
ipcMain.handle('update:install', () => installUpdate());
ipcMain.handle('update:dlstate', () => dlState ? { ...dlState } : null);
function installUpdate() {
  if (!dlState || !dlState.downloaded || !fs.existsSync(dlState.file)) return { error: 'El instalador todavía no terminó de bajarse' };
  if (dlState.installing) return { installing: true };
  dlState.installing = true;
  plog('[update] 启动安装器', dlState.file);
  try {
    if (process.platform === 'win32') {
      // NSIS 静默安装：/S 静默；安装器会复用已有目录，装完由它重启应用（allowToChangeInstallationDirectory 但静默时走默认）
      const child = require('child_process').spawn(dlState.file, ['/S'], { detached: true, stdio: 'ignore' });
      child.unref();
      setTimeout(() => { quitting = true; app.quit(); }, 1500);
      return { installing: true };
    }
    if (process.platform === 'darwin') { shell.openPath(dlState.file); return { opened: true }; }   // dmg 手动装
    fs.chmodSync(dlState.file, 0o755); shell.openPath(dlState.file); return { opened: true };     // AppImage 直接运行
  } catch (e) { dlState.installing = false; plog('[update] 安装失败', e.message); return { error: String(e.message || e) }; }
}

let cfgPath, cfg, win, settingsWin, panelWin, server, tray;
let agentSnap = { state: 'idle' };
// ---- 运行日志：记录启动 / 退出 / 崩溃，方便查“自己退出”的原因（userData/pet.log，超过 300KB 自动清空）----
function plog(...a) {
  try {
    const f = path.join(app.getPath('userData'), 'pet.log');
    try { if (fs.statSync(f).size > 300000) fs.writeFileSync(f, ''); } catch {}
    fs.appendFileSync(f, new Date().toISOString() + ' ' + a.map((x) => (x && x.stack) || (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n');
  } catch {}
}
process.on('uncaughtException', (e) => plog('[uncaughtException]', e));
process.on('unhandledRejection', (e) => plog('[unhandledRejection]', e));
app.on('child-process-gone', (_e, d) => plog('[child-process-gone]', d));
app.on('quit', (_e, code) => plog('[quit] exitCode=' + code));
plog('[start] v' + app.getVersion() + ' pid=' + process.pid);
let manualHidden = false, followHidden = false, quitting = false;

// ---------- 感应音乐 / 视频：电脑在放歌就戴耳机听，在放视频就抱着平板看（只读“类型”，不读歌名/标题）----------
const mediaMod = require('./media.js');
let mediaState = { kind: null, since: 0 }, mediaWatcher = null;
function applyMediaSense() {
  const on = cfg.mediaSense !== false;
  if (on && !mediaWatcher) {
    mediaWatcher = mediaMod.start({ getCfg: () => cfg, log: (...a) => console.log('[media]', ...a), onKind: (k) => setMedia(k, false) });
  } else if (!on && mediaWatcher) {
    mediaWatcher.stop(); mediaWatcher = null; setMedia(null, false);
  }
}
function setMedia(k, manual) {
  mediaState = { kind: k, since: Date.now(), manual: !!manual, bpm: 0, real: false };
  broadcast('media:update', mediaState); pushMedia(true); controlLoopback();
}
// 推给 Cindy 里的桌宠页（经本地中继）；节拍估计变化时也会带上 bpm，让那边的桌宠跟着同一个速度晃
let lastMediaPush = 0;
function pushMedia(force) {
  if (cfg.syncActions === false) return;
  if (!force && Date.now() - lastMediaPush < 3500) return;
  lastMediaPush = Date.now();
  fetch((cfg.relayUrl || 'http://127.0.0.1:47832').replace(/\/+$/, '') + '/media', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Pet': '1' },
    body: JSON.stringify({ kind: mediaState.kind, bpm: mediaState.bpm || 0, real: !!mediaState.real }), signal: AbortSignal.timeout(2000)
  }).catch(() => {});
}
// 听音乐时才读取“系统正在发出的声音有多大声”（只做节拍分析，不录音、不保存、不上传）；其余时间关闭
function controlLoopback() {
  if (!win || win.isDestroyed()) return;
  const want = mediaState.kind === 'music' && cfg.musicDance !== false && process.platform === 'win32';     // 只在 Windows 读系统声音；Mac 会弹“屏幕录制”授权框，Linux 通道不稳定，这两个系统用固定节奏
  win.webContents.executeJavaScript(want ? 'window.petStartLoopback && window.petStartLoopback()' : 'window.petStopLoopback && window.petStopLoopback()', true).catch(() => {});
}
ipcMain.on('media:beat', (_e, b) => {
  if (!b || mediaState.kind !== 'music') return;
  mediaState.bpm = Math.max(0, Math.min(240, Math.round(+b.bpm || 0))); mediaState.real = !!b.real; pushMedia(false);
});

function loadConfig() {
  cfgPath = path.join(app.getPath('userData'), 'config.json');
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch {}
  cfg = { ...DEFAULT_CONFIG, ...saved,
    api: { ...DEFAULT_CONFIG.api, ...(saved.api || {}) },
    state: { ...DEFAULT_CONFIG.state, ...(saved.state || {}) } };
  if (!Array.isArray(cfg.roles) || !cfg.roles.length) cfg.roles = DEFAULT_ROLES;
  if (saved.peekMigrated !== 2) { cfg.autoPeek = false; cfg.peekMigrated = 2; }      // 迁移：旧版默认开启的自动趴边会让桌宠“闪现”，统一关闭，需要可在右键菜单再开
  if (!Array.isArray(cfg.reminders)) cfg.reminders = [];
}
let saveTimer = 0;
function saveConfig() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(path.dirname(cfgPath), { recursive: true }); fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2)); } catch (e) { console.error(e); }
  }, 200);
}
const broadcast = (ch, ...a) => BrowserWindow.getAllWindows().forEach(w => { if (!w.isDestroyed()) w.webContents.send(ch, ...a); });
const toPet = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

// ---- 与 Cindy 插件页面同步“设置”（服装 / 角色 / 称呼）：双向，以最后修改时间为准 ----
let pushTimer = 0;
function touchShared(source) { cfg.sharedAt = Date.now(); saveConfig(); if (source !== 'remote') pushShared(); }
function pushShared() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    const body = JSON.stringify({ outfit: cfg.outfit, role: cfg.activeRole, userName: cfg.userName, at: cfg.sharedAt });
    fetch((cfg.relayUrl || 'http://127.0.0.1:47832').replace(/\/+$/, '') + '/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Pet': '1' }, body, signal: AbortSignal.timeout(2500)
    }).catch(() => {});             // Cindy 没开时静默；页面下次打开会按时间戳自动对账
  }, 300);
}

const WIN_W = 440, WIN_H_MAX = 800;
let WIN_H = WIN_H_MAX;
// Windows 上窗口不能比屏幕高（enableLargerThanScreen 只对 macOS 有效）：屏幕矮于 800 时窗口会被压扁，桌宠的脚就被裁掉。
// 所以窗口高度取「800」和「最矮显示器工作区高度」中较小的那个，显示器变化时重新计算。
const fitWinH = () => Math.min(WIN_H_MAX, ...screen.getAllDisplays().map(d => d.workArea.height));
const preload = path.join(__dirname, 'preload.js');

function refitWindow() {
  const h = fitWinH(); if (!win || win.isDestroyed() || h === WIN_H) return;
  const b = win.getBounds(); WIN_H = h;
  win.setBounds({ x: b.x, y: b.y + b.height - h, width: WIN_W, height: h });       // 保持底边不动
  win.webContents.send('win:height', h);
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  WIN_H = fitWinH();
  ['display-added', 'display-removed', 'display-metrics-changed'].forEach(ev => screen.on(ev, () => setTimeout(refitWindow, 300)));
  win = new BrowserWindow({
    width: WIN_W, height: WIN_H,
    x: wa.x + wa.width - WIN_W - 40, y: wa.y + wa.height - WIN_H,
    transparent: true, frame: false, resizable: false, hasShadow: false, enableLargerThanScreen: true,     // macOS 默认不允许窗口超出屏幕/菜单栏，这里放开，桌宠才能趴到上边缘
    skipTaskbar: true, alwaysOnTop: true, focusable: true, show: false,
    webPreferences: { preload, sandbox: false, backgroundThrottling: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (IS_LINUX) win.setVisibleOnAllWorkspaces(true);
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });   // 切换桌面 / 全屏应用时仍然在场
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.once('did-finish-load', () => setTimeout(controlLoopback, 3000));
  win.once('ready-to-show', () => { if (!cfg.followCindy) win.show(); else pollCindy(true); });
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') console.log('[renderer]', e.message); });
  win.webContents.on('render-process-gone', (_e, d) => {
    console.log('[renderer gone]', d.reason); plog('[renderer gone]', d);
    if (!quitting && win && !win.isDestroyed() && d.reason !== 'clean-exit') setTimeout(() => { try { win.reload(); } catch {} }, 800);     // 页面崩了就原地重载，不让桌宠消失
  });
  win.on('unresponsive', () => plog('[window unresponsive]'));
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({ width: 620, height: 800, title: 'Configuración de la mascota', autoHideMenuBar: true,
    webPreferences: { preload, sandbox: false } });
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
}
function openPanel(tab) {
  tab = tab || 'status';
  if (panelWin && !panelWin.isDestroyed()) { panelWin.webContents.send('panel:tab', tab); panelWin.show(); panelWin.focus(); return; }
  panelWin = new BrowserWindow({ width: 480, height: 700, title: 'Panel de la mascota', autoHideMenuBar: true, backgroundColor: '#16152a',
    webPreferences: { preload, sandbox: false } });
  panelWin.loadFile(path.join(__dirname, 'renderer', 'panel.html'), { query: { tab } });
}

function activeRole() { return cfg.roles.find(r => r.id === cfg.activeRole) || cfg.roles[0]; }
const COMMON_RULES = (name, st) =>
  `\n\n[REGLAS] Sos una mascota de escritorio que acompaña al usuario en su escritorio. El usuario se llama "${name}". Respondé siempre en español rioplatense, con voseo. Las respuestas tienen que ser cortas y coloquiales (1 a 3 oraciones, como mucho unas 30 palabras), sin Markdown y sin listas.` +
  `Podés dar apoyo emocional con moderación: empatía, reconocimiento, ánimo, interés por sus horarios de descanso; pero no sermonees y no te hagas la mimosa en cada frase.` +
  `Tu estado ahora mismo: ánimo ${Math.round(st.mood)}/100, energía ${Math.round(st.energy)}/100; podés dejar que se note naturalmente en el tono (con el ánimo bajo querés más compañía, con poca energía estás medio dormida).` +
  `Al principio de cada respuesta tenés que poner una etiqueta de emoción con el formato [mood:xxx], donde xxx solo puede ser happy / shy / comfort / talk / idle (contenta: happy, con vergüenza: shy, consolando: comfort, charla normal: talk, neutral: idle).`;

// ---------- 配置 / 状态 IPC ----------
ipcMain.handle('config:get', () => cfg);
ipcMain.handle('config:set', (_e, patch) => {
  const prev = { o: cfg.outfit, r: cfg.activeRole, n: cfg.userName };
  cfg = { ...cfg, ...patch, api: { ...cfg.api, ...(patch.api || {}) }, state: { ...cfg.state, ...(patch.state || {}) } };
  saveConfig(); broadcast('config:changed', cfg); startServer(); applyFollow(); applyMediaSense(); controlLoopback();
  if (prev.o !== cfg.outfit || prev.r !== cfg.activeRole || prev.n !== cfg.userName) touchShared('local');
  return cfg;
});
ipcMain.handle('state:patch', (_e, patch) => {
  cfg.state = { ...cfg.state, ...patch };
  if (Array.isArray(cfg.state.moodLog) && cfg.state.moodLog.length > 120) cfg.state.moodLog = cfg.state.moodLog.slice(-120);
  saveConfig(); broadcast('state:changed', cfg.state, cfg.affection); return cfg.state;
});
ipcMain.on('affection:add', (_e, n) => { cfg.affection = (cfg.affection || 0) + n; saveConfig(); broadcast('state:changed', cfg.state, cfg.affection); });
ipcMain.handle('agent:get', () => agentSnap);
ipcMain.handle('media:get', () => mediaState);
ipcMain.on('act:send', (_e, a) => {                          // 桌面版 -> Cindy 页面：动作同步（Cindy 没开时静默）
  if (!a || !['action', 'rua', 'sleep', 'wake'].includes(a.kind) || cfg.syncActions === false) return;
  fetch((cfg.relayUrl || 'http://127.0.0.1:47832').replace(/\/+$/, '') + '/act', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Pet': '1' },
    body: JSON.stringify({ kind: a.kind, name: String(a.name || '').slice(0, 20) }), signal: AbortSignal.timeout(2000)
  }).catch(() => {});
});
ipcMain.on('panel:open', (_e, tab) => openPanel(tab));
ipcMain.on('pet:emit', (_e, kind, a, b) => {            // 面板 -> 桌宠
  if (kind === 'say') toPet('pet:say', a);
  else if (kind === 'action') toPet('menu:action', 'action', a);
  else if (kind === 'dock') toPet('menu:action', 'dock', a);
});

// ---------- 提醒 ----------
ipcMain.handle('reminders:list', () => cfg.reminders);
ipcMain.handle('reminders:add', (_e, r) => {
  const item = { id: 'r' + Date.now(), text: String(r.text || '').slice(0, 80), at: +r.at, repeat: r.repeat === 'daily' ? 'daily' : 'none' };
  if (!item.text || !item.at) return cfg.reminders;
  cfg.reminders.push(item); saveConfig(); broadcast('reminders:changed', cfg.reminders); return cfg.reminders;
});
ipcMain.handle('reminders:remove', (_e, id) => {
  cfg.reminders = cfg.reminders.filter(r => r.id !== id); saveConfig(); broadcast('reminders:changed', cfg.reminders); return cfg.reminders;
});
setInterval(() => {
  if (!cfg) return;
  const t = Date.now(); let changed = false;
  for (const r of [...cfg.reminders]) {
    if (r.at > t) continue;
    toPet('pet:say', { text: `Recordatorio: ${r.text}`, mood: 'talk' });
    if (r.repeat === 'daily') { while (r.at <= t) r.at += 86400000; } else cfg.reminders = cfg.reminders.filter(x => x.id !== r.id);
    changed = true;
  }
  if (changed) { saveConfig(); broadcast('reminders:changed', cfg.reminders); }
}, 15000);

// ---------- 聊天 ----------
ipcMain.handle('chat:send', async (_e, { messages }) => {
  const role = activeRole();
  const system = role.prompt + COMMON_RULES(cfg.userName, cfg.state);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.chatBackend === 'cindy' ? 90000 : 60000);
  try {
    if (cfg.chatBackend === 'cindy') {
      const res = await fetch(cfg.relayUrl.replace(/\/+$/, '') + '/chat', {
        method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'X-Desk-Pet': '1' },
        body: JSON.stringify({ system, messages, roleName: role.name })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) return { ok: false, error: data.error || ('Relé de Cindy HTTP ' + res.status) };
      return { ok: true, text: data.text };
    }
    const api = cfg.api; const type = api.type || 'openai';
    const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(api.baseUrl || '');
    if (!api.apiKey && !local) return { ok: false, error: 'no-key' };      // 本地模型（如 Ollama）可以不填 Key
    const model = role.model || api.model;
    let base = String(api.baseUrl || '').replace(/\/+$/, '');
    let res, data, text;
    if (type === 'anthropic') {
      if (!base || /openai\.com|deepseek|localhost|127\.0\.0\.1/i.test(base)) base = 'https://api.anthropic.com';
      const msgs = []; for (const m of messages) {                       // Anthropic 要求从 user 开始且角色交替
        if (!msgs.length && m.role !== 'user') continue;
        if (msgs.length && msgs[msgs.length - 1].role === m.role) msgs[msgs.length - 1].content += '\n' + m.content; else msgs.push({ role: m.role, content: m.content });
      }
      res = await fetch(base + (/\/v1$/.test(base) ? '' : '/v1') + '/messages', { method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'x-api-key': api.apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 300, system, messages: msgs }) });
      data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data?.error?.message || ('HTTP ' + res.status) };
      text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    } else if (type === 'gemini') {
      if (!base || /openai\.com|deepseek|localhost|127\.0\.0\.1/i.test(base)) base = 'https://generativelanguage.googleapis.com';
      res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': api.apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, generationConfig: { maxOutputTokens: 300, temperature: 0.9 },
          contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) }) });
      data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data?.error?.message || ('HTTP ' + res.status) };
      text = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    } else {                                                             // openai：OpenAI / DeepSeek / 通义 / Kimi / Ollama 等兼容接口
      res = await fetch(base + '/chat/completions', { method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', ...(api.apiKey ? { Authorization: 'Bearer ' + api.apiKey } : {}) },
        body: JSON.stringify({ model, temperature: 0.9, max_tokens: 300, messages: [{ role: 'system', content: system }, ...messages] }) });
      data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data?.error?.message || ('HTTP ' + res.status) };
      text = data?.choices?.[0]?.message?.content;
    }
    if (!text) return { ok: false, error: 'El modelo no devolvió nada' };
    return { ok: true, text };
  } catch (e) {
    const msg = e.name === 'AbortError' ? 'Se agotó el tiempo de espera' : String(e.message || e);
    return { ok: false, error: cfg.chatBackend === 'cindy' ? ('No me puedo conectar con el relé de Cindy (fijate que el plugin «Cindy en tu escritorio» esté instalado y activado en Cindy, y que la página «Mascota» esté abierta): ' + msg) : msg };
  } finally { clearTimeout(timer); }
});

// ---------- 窗口控制 ----------
ipcMain.handle('cursor:get', () => screen.getCursorScreenPoint());                                  // 视线跟随鼠标用（渲染进程低频轮询）
ipcMain.handle('win:info', () => ({ bounds: win.getBounds(), work: screen.getDisplayMatching(win.getBounds()).workArea, winH: WIN_H }));
ipcMain.on('win:pos', (_e, x, y) => { if (win && !win.isDestroyed()) win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIN_W, height: WIN_H }); });
// ---- 拖拽：由主进程直接读取光标位置来移动窗口，避免鼠标事件经进程间消息导致的滞后 ----
let dragTimer = 0;
ipcMain.on('drag:start', (_e, target) => {
  if (!win || win.isDestroyed()) return;
  clearInterval(dragTimer);
  const c0 = screen.getCursorScreenPoint(), b0 = win.getBounds();
  const o0 = { x: c0.x - b0.x, y: c0.y - b0.y }, t0 = Date.now();
  const tx = Number(target && target.ox) || WIN_W / 2, ty = Number(target && target.oy) || WIN_H * 0.6;
  dragTimer = setInterval(() => {
    if (!win || win.isDestroyed() || Date.now() - t0 > 120000) { clearInterval(dragTimer); dragTimer = 0; return; }   // 安全阀：最长 2 分钟
    const c = screen.getCursorScreenPoint(), k = Math.min(1, (Date.now() - t0) / 160), e = 1 - Math.pow(1 - k, 3);   // 前 160ms 缓动，避免抓起时的硬跳
    win.setBounds({ x: Math.round(c.x - (o0.x + (tx - o0.x) * e)), y: Math.round(c.y - (o0.y + (ty - o0.y) * e)), width: WIN_W, height: WIN_H });
  }, 8);
});
ipcMain.handle('drag:end', () => {
  clearInterval(dragTimer); dragTimer = 0;
  const b = win.getBounds();
  return { bounds: b, work: screen.getDisplayMatching(b).workArea };
});
ipcMain.on('win:ignore', (_e, v) => { if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(!!v, { forward: true }); });
ipcMain.on('win:focus', () => { if (win && !win.isDestroyed()) win.focus(); });
ipcMain.on('settings:open', openSettings);
ipcMain.on('dock:set', (_e, d) => { cfg.dock = d || null; saveConfig(); });

function buildMenu() {
  const send = (a, v) => toPet('menu:action', a, v);
  const panel = (label, tab) => ({ label, click: () => openPanel(tab) });
  return Menu.buildFromTemplate([
    { label: `Cariño ${cfg.affection || 0}　Ánimo ${Math.round(cfg.state.mood)}　Energía ${Math.round(cfg.state.energy)}`, enabled: false },
    { type: 'separator' },
    { label: 'Charlar', click: () => send('chat') },
    { label: 'Panel', submenu: [panel('Estado', 'status'), panel('Trabajo (uso/proyecto)', 'work'), panel('Registro de ánimo', 'mood'), panel('Temporizador de foco', 'focus'), panel('Recordatorios', 'remind')] },
    { label: 'Cambiar personaje', submenu: cfg.roles.map(r => ({ label: r.name, type: 'radio', checked: r.id === cfg.activeRole,
        click: () => { cfg.activeRole = r.id; touchShared('local'); send('role', r.id); } })) },
    { label: 'Cambiar ropa', submenu: OUTFITS.map(o => ({ label: o.name, type: 'radio', checked: o.id === (cfg.outfit || 'default'),
        click: () => { cfg.outfit = o.id; touchShared('local'); send('outfit', o.id); } })) },
    { label: 'Hacer una acción', submenu: ACTIONS.map(a => ({ label: a.name, click: () => send('action', a.id) })) },
    { label: 'Asomarse por un borde', submenu: [
        { label: 'Borde de abajo', click: () => send('dock', 'bottom') }, { label: 'Borde de arriba', click: () => send('dock', 'top') }, { label: 'Borde izquierdo', click: () => send('dock', 'left') },
        { label: 'Borde derecho', click: () => send('dock', 'right') }, { label: 'Volver al escritorio', click: () => send('dock', null) },
        { type: 'separator' },
        { label: 'Asomarse sola cuando no hay actividad', type: 'checkbox', checked: !!cfg.autoPeek, click: (i) => { cfg.autoPeek = i.checked; saveConfig(); broadcast('config:changed', cfg); } }] },
    { label: 'Tamaño', submenu: [['Muy chica', 0.6], ['Chica', 0.8], ['Mediana', 1.0], ['Grande', 1.2], ['Muy grande', 1.35]].map(([n, v]) => ({
        label: `${n} (${Math.round(v * 100)}%)`, type: 'radio', checked: Math.abs((cfg.scale || 1) - v) < 0.03, click: () => send('scale', v) })) },
    { label: 'Gravedad (al soltarla cae al fondo de la pantalla)', type: 'checkbox', checked: !!cfg.gravity, click: (i) => { cfg.gravity = i.checked; saveConfig(); broadcast('config:changed', cfg); } },
    { label: 'Caminar sola', type: 'checkbox', checked: !!cfg.walk, click: (i) => { cfg.walk = i.checked; saveConfig(); send('walk', i.checked); } },
    { label: 'Dormir / Despertar', click: () => send('sleep') },
    { type: 'separator' },
    { label: 'Seguir a Cindy (aparecer solo cuando Cindy está abierta)', type: 'checkbox', checked: !!cfg.followCindy,
      click: (i) => { cfg.followCindy = i.checked; saveConfig(); applyFollow(); broadcast('config:changed', cfg); } },
    { label: 'Detectar música / video (escucha cuando suena música, mira cuando hay video)', type: 'checkbox', checked: cfg.mediaSense !== false, click: (i) => { cfg.mediaSense = i.checked; saveConfig(); applyMediaSense(); } },
    { label: 'Moverse al ritmo de la música (lee el volumen del sistema, no graba)', type: 'checkbox', checked: cfg.musicDance !== false, click: (i) => { cfg.musicDance = i.checked; saveConfig(); controlLoopback(); } },
    { label: 'Animación viva (respira, parpadea y te sigue con la mirada)', type: 'checkbox', checked: cfg.lively !== false, click: (i) => { cfg.lively = i.checked; saveConfig(); broadcast('config:changed', cfg); } },
    uiBridgeMenuItem(),
    { label: 'Iniciar con el sistema', type: 'checkbox', checked: autoStartOn(), click: (i) => setAutoStart(i.checked) },
    { label: 'Configuración…', click: openSettings },
    { label: 'Ocultar mascota', click: () => hidePet(true) },
    { label: 'Salir', click: () => { quitting = true; app.quit(); } }
  ]);
}
ipcMain.on('menu:show', () => buildMenu().popup({ window: win }));

const AUTOSTART_FILE = path.join(process.env.XDG_CONFIG_HOME || path.join(require('os').homedir(), '.config'), 'autostart', 'cindy-desktop-pet.desktop');
function autoStartOn() { return IS_LINUX ? fs.existsSync(AUTOSTART_FILE) : app.getLoginItemSettings().openAtLogin; }
function setAutoStart(on) {
  if (IS_LINUX) {
    try {
      if (!on) { fs.rmSync(AUTOSTART_FILE, { force: true }); return; }
      fs.mkdirSync(path.dirname(AUTOSTART_FILE), { recursive: true });
      const exe = process.env.APPIMAGE || process.execPath;
      const args = app.isPackaged ? '' : ` "${app.getAppPath()}"`;
      fs.writeFileSync(AUTOSTART_FILE, `[Desktop Entry]\nType=Application\nName=Cindy Mascota\nExec="${exe}"${args}\nX-GNOME-Autostart-enabled=true\nTerminal=false\n`);
    } catch (e) { console.error('autostart', e.message); }
    return;
  }
  app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
}

// ---------- 显示 / 隐藏 / 托盘 ----------
function showPet() { manualHidden = false; followHidden = false; if (win && !win.isDestroyed()) { win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); } updateTray(); }
function hidePet(manual) { if (manual) manualHidden = true; if (win && !win.isDestroyed()) win.hide(); updateTray(); }
function createTray() {
  try {
    const base = nativeImage.createFromPath(path.join(__dirname, 'assets', 'default', 'idle.png'));
    const img = process.platform === 'darwin' ? base.resize({ height: 18 }) : base.resize({ width: 32 });      // macOS 菜单栏图标约 18pt
    tray = new Tray(img); tray.setToolTip('Cindy Mascota');
    tray.on('click', () => (win && win.isVisible() ? hidePet(true) : showPet()));
    updateTray();
  } catch (e) { console.error('tray', e.message); }
}
function updateTray() {
  if (!tray) return;
  try { const r = agentSnap.usage && agentSnap.usage.remaining && agentSnap.usage.remaining.daily; tray.setToolTip('Cindy Mascota' + (agentSnap.state && agentSnap.state !== 'idle' ? ' · ' + ({ working: 'Trabajando', thinking: 'Pensando', 'waiting-approval': 'Esperando tu confirmación', 'waiting-input': 'Esperando tu respuesta', done: 'Recién terminó', error: 'Hubo un error' }[agentSnap.state] || agentSnap.state) : '') + (r ? ' · Presupuesto de hoy restante: ' + r.pct + '%' : '')); } catch {}
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: win && win.isVisible() ? 'Ocultar mascota' : 'Mostrar mascota', click: () => (win && win.isVisible() ? hidePet(true) : showPet()) },
    { label: 'Panel: Estado', click: () => openPanel('status') }, { label: 'Panel: Trabajo', click: () => openPanel('work') }, { label: 'Panel: Registro de ánimo', click: () => openPanel('mood') },
    { label: 'Panel: Temporizador de foco', click: () => openPanel('focus') }, { label: 'Panel: Recordatorios', click: () => openPanel('remind') },
    { type: 'separator' },
    { label: 'Seguir a Cindy', type: 'checkbox', checked: !!cfg.followCindy, click: (i) => { cfg.followCindy = i.checked; saveConfig(); applyFollow(); } },
    { label: 'Detectar música / video (escucha cuando suena música, mira cuando hay video)', type: 'checkbox', checked: cfg.mediaSense !== false, click: (i) => { cfg.mediaSense = i.checked; saveConfig(); applyMediaSense(); } },
    { label: 'Moverse al ritmo de la música (lee el volumen del sistema, no graba)', type: 'checkbox', checked: cfg.musicDance !== false, click: (i) => { cfg.musicDance = i.checked; saveConfig(); controlLoopback(); } },
    uiBridgeMenuItem(),
    { label: 'Iniciar con el sistema', type: 'checkbox', checked: autoStartOn(), click: (i) => setAutoStart(i.checked) },
    { type: 'separator' },
    { label: `Buscar actualizaciones (actual: v${app.getVersion()})`, click: () => { checkUpdate(true); updateTray(); } },
    { label: 'Configuración…', click: openSettings },
    { label: 'Salir', click: () => { quitting = true; app.quit(); } }
  ]));
}

// ---------- 跟随 Cindy：Cindy 在运行就出现，退出就隐藏 ----------
let followTimer = 0, misses = 0;
function cindyRunning() {
  return new Promise((resolve) => {
    const name = cfg.followProcess || (process.platform === 'darwin' ? 'Cindy' : 'Cindy.exe');
    if (process.platform === 'darwin') {                                   // macOS：用 pgrep 按进程名精确匹配（Cindy）
      return execFile('pgrep', ['-x', name.replace(/\.exe$/i, '')], { timeout: 5000 }, (err) => resolve(!err));
    }
    if (IS_LINUX) return execFile('pgrep', ['-xi', name.replace(/\.exe$/i, '')], { timeout: 5000 }, (err) => resolve(!err));   // Linux：进程名可能是 cindy 或 Cindy
    if (process.platform !== 'win32') return resolve(true);
    execFile('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/NH', '/FO', 'CSV'], { timeout: 5000, windowsHide: true },
      (err, out) => resolve(!err && String(out).toLowerCase().includes(name.toLowerCase())));
  });
}
async function pollCindy(first) {
  if (!cfg.followCindy || !win || win.isDestroyed()) return;
  const up = await cindyRunning();
  if (up) { misses = 0; if (!win.isVisible() && !manualHidden) { showPet(); if (followHidden) toPet('pet:say', { text: '¡Llegó Cindy! Yo también salgo a acompañarte～', mood: 'talk' }); followHidden = false; } }
  else if (++misses >= 4 && win.isVisible()) { followHidden = true; win.hide(); updateTray(); }
  else if (first && !up) { followHidden = true; }
}
function applyFollow() {
  clearInterval(followTimer);
  if (cfg.followCindy) { followTimer = setInterval(pollCindy, 4000); pollCindy(true); }
  else if (win && !win.isDestroyed() && !manualHidden && !win.isVisible()) showPet();
  updateTray();
}

// ---------- 本地接口（Cindy / 其他程序联动）----------

// ---------- 项目里的提问 / 命令确认：读取 Cindy 窗口（仅 Windows），桌宠上点选后代为点击 ----------
// Cindy 没有把“你自己对话里的提问/确认”开放给插件，所以这里用 Windows 界面自动化读 Cindy 窗口里的卡片文字，并在你点桌宠时去点对应按钮。
// 只在 Cindy 报告“等你确认/等你回答”时才读；只点名称匹配的按钮；点之前会重读一遍，内容变了就不点。可在配置里把 cindyUiBridge 设为 false 关闭。
let askPlugin = [], askUi = [], askItems = [];
const uiMap = new Map();
let uiProc = null, uiBuf = '', uiSeq = 0; const uiWait = new Map();
// Windows 默认开启；macOS / Linux 是实验功能（没经过真机验证），默认关闭，要在菜单里手动开启
const uiEnabled = () => (process.platform === 'win32' ? !cfg || cfg.cindyUiBridge !== false : !!cfg && cfg.cindyUiBridge === true);
function uiScriptPath(name = 'cindy-ui.ps1') {
  const dst = path.join(app.getPath('userData'), name);
  try { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, fs.readFileSync(path.join(__dirname, 'scripts', name))); } catch (e) { console.error('cindy-ui copy', e.message); }
  return dst;
}
function uiStart() {
  if (uiProc || process.platform !== 'win32') return;
  try {
    uiProc = require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', uiScriptPath()], { windowsHide: true });
  } catch (e) { uiProc = null; return; }
  uiProc.stdout.setEncoding('utf8');
  uiProc.stdout.on('data', (d) => {
    uiBuf += d; let i;
    while ((i = uiBuf.indexOf('\n')) >= 0) {
      const line = uiBuf.slice(0, i).trim(); uiBuf = uiBuf.slice(i + 1); if (!line) continue;
      try { const m = JSON.parse(line); const w = uiWait.get(m.id); if (w) { uiWait.delete(m.id); clearTimeout(w.t); w.resolve(m); } } catch {}
    }
  });
  uiProc.on('exit', () => { uiProc = null; for (const [, w] of uiWait) { clearTimeout(w.t); w.resolve({ ok: false, error: 'bridge exited' }); } uiWait.clear(); });
  uiProc.stderr.on('data', () => {});
}
function uiBridgeMenuItem() {
  const win = process.platform === 'win32';
  return {
    label: win ? 'Leer y tocar la interfaz de Cindy (tarjetas de preguntas / confirmación de comandos)' : 'Leer y tocar la interfaz de Cindy (experimental, sin probar en equipos reales, desactivado por defecto)',
    type: 'checkbox', checked: uiEnabled(),
    click: async (i) => {
      if (!win && i.checked) {
        const how = process.platform === 'darwin'
          ? 'Tenés que permitir «Cindy桌宠» en Configuración del Sistema → Privacidad y seguridad → Accesibilidad, y Cindy también tiene que permitir que la lea la accesibilidad.'
          : 'Tenés que instalar python3-gi y gir1.2-atspi-2.0 y activar el servicio de accesibilidad del sistema (GNOME: gsettings set org.gnome.desktop.interface toolkit-accessibility true), y después reiniciar Cindy. En Wayland puede que no funcione.';
        const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Activar', 'Cancelar'], defaultId: 1, cancelId: 1, title: 'Función experimental', message: 'Leer y tocar la interfaz de Cindy (experimental)',
          detail: 'Con esta función la mascota lee las tarjetas de preguntas y de confirmación de comandos en la ventana de Cindy, y cuando la tocás, toca por vos el botón correspondiente.\n\nNo fue probada en equipos reales. ' + how + '\n\nSi algo falla, desmarcala acá cuando quieras para desactivarla.' });
        if (r.response !== 0) return;
        if (process.platform === 'darwin') { try { systemPreferences.isTrustedAccessibilityClient(true); } catch {} }
      }
      cfg.cindyUiBridge = !!i.checked; saveConfig();
      if (!i.checked) { askUi = []; uiMap.clear(); pushAsk(); }
    }
  };
}
function uiStop() { if (uiProc) { try { uiProc.kill(); } catch {} uiProc = null; } }
// macOS / Linux：每次调用起一个短命进程读取界面树，卡片识别在 ui-cards.js 里完成
function uiExec(args) {
  return new Promise((resolve) => {
    const mac = process.platform === 'darwin';
    const script = uiScriptPath(mac ? 'cindy-ui-mac.js' : 'cindy-ui-linux.py');
    const file = mac ? 'osascript' : 'python3', a = mac ? ['-l', 'JavaScript', script, ...args] : [script, ...args];
    require('child_process').execFile(file, a, { timeout: 9000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, out) => {
      try { resolve(JSON.parse(String(out).trim().split('\n').pop())); } catch { resolve({ ok: false, error: err ? String(err.message).slice(0, 120) : 'bad output' }); }
    });
  });
}
async function uiCallPortable(cmd) {
  if (cmd.cmd === 'focus') return uiExec(['focus']);
  const d = await uiExec(['dump']);
  if (!d.ok) return d;
  if (!d.cindy) return { ok: true, cindy: false, items: [] };
  const items = uiCards.parseCards(d.nodes || []);
  if (cmd.cmd === 'scan') return { ok: true, cindy: true, items };
  if (cmd.cmd === 'click') {
    const it = items.find((x) => x.sig === cmd.sig); if (!it) return { ok: false, error: 'changed' };
    let idx = -1;
    if (it.kind === 'permission') idx = cmd.target === 'allow' ? it.allowIdx : cmd.target === 'deny' ? it.denyIdx : -1;
    else if (it.kind === 'question' && cmd.target === 'option') { const o = it.options.find((x) => x.label === cmd.label); idx = o ? o.idx : -1; }
    if (idx < 0) return { ok: false, error: 'nobutton' };
    return uiExec(['press', String(idx), d.nodes[idx].n]);
  }
  return { ok: false, error: 'unknown' };
}
function uiCall(cmd) {
  if (process.platform !== 'win32') return uiCallPortable(cmd);
  uiStart(); if (!uiProc) return Promise.resolve({ ok: false, error: 'unsupported' });
  const id = ++uiSeq;
  return new Promise((resolve) => {
    const t = setTimeout(() => { uiWait.delete(id); resolve({ ok: false, error: 'timeout' }); }, 8000);
    uiWait.set(id, { resolve, t });
    try { uiProc.stdin.write(JSON.stringify({ ...cmd, id }) + '\n'); } catch { uiWait.delete(id); clearTimeout(t); resolve({ ok: false, error: 'write' }); }
  });
}
function pushAsk() {
  askItems = [...askPlugin, ...askUi]; toPet('ask:update', askItems);
  if (askItems.length && win && !win.isVisible() && !manualHidden) showPet();
}
let uiBusy = false, uiIdleTicks = 0, uiNotWaiting = 0;
// UIA 桥进程冷启动实测要 6–7 秒（PowerShell 启动 + UIA 初始化），所以：
// 1) 一进入“等你”状态就预热进程，不等第一次扫描才启动；2) 闲理后保留进程约 2 分钟再回收。
function uiWarm() { if (process.platform === 'win32' && uiEnabled() && !uiProc) uiStart(); }
async function uiTick(force) {
  if (uiBusy || !uiEnabled()) return;
  const waiting = agentSnap && (agentSnap.state === 'waiting-approval' || agentSnap.state === 'waiting-input') && (!agentSnap.source || agentSnap.source === 'cindy');
  if (waiting) uiWarm();
  if (!waiting && !force) {
    // Cindy 不再“等你”了（在 Cindy 里处理掉了 / 超时）：连续两次确认后收起卡片
    if (askUi.length && ++uiNotWaiting >= 2) { askUi = []; uiMap.clear(); pushAsk(); }
    if (!askUi.length) { uiIdleTicks++; if (uiIdleTicks > 80) uiStop(); }   // 约 2 分钟无请求才回收进程，避免下次冷启动延迟
    return;
  }
  uiNotWaiting = 0; uiIdleTicks = 0; uiBusy = true;
  try {
    const r = await uiCall({ cmd: 'scan' });
    if (process.env.PET_UI_DEBUG) console.log('uiscan', JSON.stringify(r).slice(0, 300));
    if (r.ok) {
      const items = (r.items || []).slice(0, 3).map((x) => {
        const ref = 'ui:' + x.sig;
        const base = { ref, companionId: 'ui', who: 'Cindy', kind: x.kind, exp: process.platform !== 'win32' };
        return x.kind === 'question'
          ? { ...base, questions: [{ question: String(x.question || '').slice(0, 300), header: String(x.header || '').slice(0, 30), multiSelect: false, options: (x.options || []).slice(0, 8).map((o) => ({ label: String(o.label || '').slice(0, 80), description: String(o.description || '').slice(0, 160) })) }] }
          : { ...base, title: String(x.title || '').slice(0, 120), tool: String(x.title || '').slice(0, 120), body: String(x.body || '').slice(0, 1500), allowHere: true };
      });
      if (items.length) {
        if (JSON.stringify(items) !== JSON.stringify(askUi)) { askUi = items; uiMap.clear(); for (const x of r.items || []) uiMap.set('ui:' + x.sig, x); pushAsk(); }
      } else if (askUi.length && !askUi.every((i) => i.stale)) {
        // 扫不到卡片，但 Cindy 仍在“等你”：多半是切到了别的项目 / 对话，或 Cindy 被最小化 / 切到了桌面。卡片先留着，标注“不在当前画面”。
        askUi = askUi.map((i) => ({ ...i, stale: true })); pushAsk();
      }
    }
  } finally { uiBusy = false; }
}
setInterval(() => uiTick(false), 900);
async function uiAnswer(p) {
  const x = uiMap.get(p.ref); if (!x) return { ok: false, error: 'Esta solicitud ya no está.' };
  if (p.open) { await uiCall({ cmd: 'focus' }); return { ok: true }; }
  const a = p.answer || {}; let steps = [];
  if (x.kind === 'permission') steps = [{ target: a.decision === 'allow' ? 'allow' : 'deny' }];
  else if (x.kind === 'question') steps = ((a.answers && a.answers[0] && a.answers[0].choices) || []).map((l) => ({ target: 'option', label: l }));
  if (!steps.length) return { ok: false, error: 'No elegiste nada.' };
  for (const s of steps) {
    const r = await uiCall({ cmd: 'click', sig: x.sig, ...s });
    if (!r.ok) {
      if (r.error === 'changed') { await uiCall({ cmd: 'focus' }); return { ok: false, error: 'Esta solicitud ya no está en la pantalla actual de Cindy. Te abrí Cindy: volvé a ese proyecto / conversación y tocá de nuevo.' }; }
      return { ok: false, error: 'No pude tocar el botón en Cindy; resolvelo desde Cindy.' };
    }
  }
  askUi = askUi.filter((i) => i.ref !== p.ref); pushAsk(); setTimeout(() => uiTick(true), 700);
  return { ok: true };
}
ipcMain.handle('ask:answer', async (_e, p) => {            // 桌宠上的回答 -> 项目里的卡片（界面桥）或转给 Cindy 插件（再交给伙伴）
  if (p && typeof p.ref === 'string' && uiMap.has(p.ref)) return uiAnswer(p);
  try {
    const r = await fetch((cfg.relayUrl || 'http://127.0.0.1:47832').replace(/\/+$/, '') + '/answer', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Desk-Pet': '1' }, body: JSON.stringify(p || {}), signal: AbortSignal.timeout(4000) });
    return { ok: r.ok };
  } catch (e) { return { ok: false, error: 'No me pude conectar con el plugin de Cindy (dejá abierta la página «Cindy en tu escritorio» en Cindy)' }; }
});
ipcMain.handle('ask:get', () => askItems);
function startServer() {
  if (server) { try { server.close(); } catch {} server = null; }
  server = http.createServer((req, res) => {
    const reply = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'GET' && req.url === '/ping') return reply(200, { ok: true, role: activeRole().name, roleId: cfg.activeRole, outfit: cfg.outfit, userName: cfg.userName, at: cfg.sharedAt || 0, mood: cfg.state.mood, energy: cfg.state.energy, agent: agentSnap.state, media: mediaState.kind, mediaBpm: mediaState.bpm || 0, mediaReal: !!mediaState.real, visible: !!(win && win.isVisible()) });
    if (req.method === 'GET' && req.url === '/agent') return reply(200, { ok: true, ...agentSnap });
    if (req.method === 'GET' && (req.url === '/' || req.url === '/api')) return reply(200, {
      ok: true, name: 'API local de Cindy Mascota', version: app.getVersion(), auth: cfg.notifyToken ? 'Encabezado X-Token o token en el cuerpo' : 'ninguna',
      endpoints: {
        'GET /ping': 'Estado en línea, ánimo, energía y ropa',
        'POST /say': '{text, mood: talk|happy|shy|comfort|cheer}',
        'POST /event': '{type: task_done|task_failed, title, source}',
        'POST /action': '{name: sit|stretch|hug|lie|cheer|drink|music|video}',
        'POST /media': '{kind: music|video|none} Avisa a mano que se está escuchando música / viendo un video (para otros reproductores o pruebas; si la detección automática está activa, el próximo cambio lo pisa)',
        'POST /outfit': '{id: hiperrealista|realista|default|hoodie|gothic|pajama}',
        'POST /dock': '{side: top|bottom|left|right|none}',
        'POST /ask': '{items:[{ref,companionId,who,kind,questions|body,allowHere}]} Globos de preguntas / confirmaciones de los compañeros (desde el plugin de Cindy)',
        'POST /show · /hide': 'Mostrar / ocultar la mascota',
        'POST /state': '{outfit, role, userName, at} Sincronización de la configuración (la usa el plugin de Cindy)',
        'POST /agent': '{state: idle|working|thinking|waiting-approval|waiting-input|done|error, source} Hace que la mascota siga el estado de trabajo de la IA',
        'GET /agent': 'Estado de trabajo actual y resumen de uso'
      },
      mcp: 'Carpeta de instalación resources/integrations/deskpet-mcp.cjs (MCP por stdio, se puede usar directo con Claude Code / Codex / Cursor)',
      cli: 'Carpeta de instalación resources/integrations/deskpet-cli.cjs'
    });
    if (req.method !== 'POST') return reply(404, { ok: false });
    let body = '';
    req.on('data', c => { body += c; if (body.length > 60000) req.destroy(); });
    req.on('end', () => {
      let j; try { j = JSON.parse(body || '{}'); } catch { return reply(400, { ok: false, error: 'bad json' }); }
      if (cfg.notifyToken && (j.token !== cfg.notifyToken && req.headers['x-token'] !== cfg.notifyToken)) return reply(401, { ok: false, error: 'bad token' });
      let text = j.text, mood = j.mood || 'talk';
      if (req.url === '/event') {
        const t = j.title ? `«${String(j.title).slice(0, 40)}»` : 'La tarea';
        const src = j.source ? String(j.source).slice(0, 20) + ': ' : '';
        if (j.type === 'task_failed') { text = `${src}${t} parece que falló… Tranqui, lo vemos juntos.`; mood = 'comfort'; }
        else { text = `${src}¡${t} terminó! Buen trabajo～`; mood = 'cheer'; }
      } else if (req.url === '/action') {
        if (!ACTIONS.some(a => a.id === j.name)) return reply(400, { ok: false, error: 'unknown action' });
        toPet('menu:action', 'action_quiet', j.name); return reply(200, { ok: true });
      } else if (req.url === '/media') {
        const k = j.kind === 'music' || j.kind === 'video' ? j.kind : null;
        setMedia(k, true); return reply(200, { ok: true, kind: k });
      } else if (req.url === '/act') {                         // 来自 Cindy 页面的动作同步（不再回传）
        if (!['action', 'rua', 'sleep', 'wake'].includes(j.kind)) return reply(400, { ok: false, error: 'bad kind' });
        toPet('act:remote', { kind: j.kind, name: String(j.name || '').slice(0, 20) }); return reply(200, { ok: true });
      } else if (req.url === '/outfit') {
        if (!OUTFITS.some(o => o.id === j.id)) return reply(400, { ok: false, error: 'unknown outfit' });
        cfg.outfit = j.id; touchShared('local'); toPet('menu:action', 'outfit', j.id); return reply(200, { ok: true });
      } else if (req.url === '/dock') {
        const side = j.side === 'none' || j.side === null ? null : j.side;
        if (side !== null && !['top', 'bottom', 'left', 'right'].includes(side)) return reply(400, { ok: false, error: 'unknown side' });
        if (win && !win.isVisible()) showPet();
        toPet('menu:action', 'dock', side); return reply(200, { ok: true });
      } else if (req.url === '/agent') {                      // 工作状态：来自 Cindy 插件，或 Claude Code / Codex 等其他 AI 的钩子
        const STATES = ['idle', 'working', 'thinking', 'waiting-approval', 'waiting-input', 'done', 'error'];
        if (!STATES.includes(j.state)) return reply(400, { ok: false, error: 'state tiene que ser ' + STATES.join(' | ') });
        const external = j.source && j.source !== 'cindy';
        agentSnap = external ? { ...agentSnap, state: j.state, source: String(j.source).slice(0, 24), since: Date.now(), at: Date.now() }
                             : { ...j, source: 'cindy', at: Date.now() };
        // 不再因为 AI 开始工作而让隐藏的桌宠突然出现（需要的话用“显示桌宠”或跟随 Cindy）
        broadcast('agent:update', agentSnap); updateTray();
        return reply(200, { ok: true });
      } else if (req.url === '/ask') {                        // 来自 Cindy 插件：伙伴的提问 / 确认（桌宠上弹出，可直接作答）
        askPlugin = (Array.isArray(j.items) ? j.items : []).filter((i) => i && i.companionId !== 'ui' && !String(i.ref || '').startsWith('ui:')).slice(0, 3);
        pushAsk();
        return reply(200, { ok: true, count: askPlugin.length });
      } else if (req.url === '/state') {                      // 来自 Cindy 插件页面的设置同步
        const at = +j.at || Date.now();
        if (at < (cfg.sharedAt || 0)) return reply(200, { ok: true, ignored: true });
        let changed = false;
        if (j.outfit && OUTFITS.some(o => o.id === j.outfit) && j.outfit !== cfg.outfit) { cfg.outfit = j.outfit; toPet('menu:action', 'outfit_quiet', j.outfit); changed = true; }
        if (j.role && cfg.roles.some(r => r.id === j.role) && j.role !== cfg.activeRole) { cfg.activeRole = j.role; toPet('menu:action', 'role_quiet', j.role); changed = true; }
        if (typeof j.userName === 'string' && j.userName.trim() && j.userName !== cfg.userName) { cfg.userName = j.userName.trim().slice(0, 20); changed = true; }
        cfg.sharedAt = at; saveConfig(); if (changed) broadcast('config:changed', cfg);
        return reply(200, { ok: true });
      } else if (req.url === '/show') { showPet(); return reply(200, { ok: true });
      } else if (req.url === '/hide') { hidePet(true); return reply(200, { ok: true });
      } else if (req.url !== '/say') return reply(404, { ok: false });
      if (!text) return reply(400, { ok: false, error: 'text required' });
      if (win && !win.isVisible() && !cfg.followCindy) showPet();
      toPet('pet:say', { text: String(text).slice(0, 200), mood });
      reply(200, { ok: true });
    });
  });
  server.on('error', e => console.error('notify server:', e.message));
  server.listen(cfg.notifyPort || 47831, '127.0.0.1');
}

// ---------- 系统链接 cindy-pet://show | hide | panel/mood | say?text=... ----------
function handleUrl(u) {
  try {
    const url = new URL(u); const cmd = (url.hostname || url.pathname.replace(/^\/+/, '')).toLowerCase();
    if (cmd === 'show') showPet();
    else if (cmd === 'hide') hidePet(true);
    else if (cmd === 'panel') openPanel(url.pathname.replace(/^\/+/, '') || 'status');
    else if (cmd === 'say') { showPet(); toPet('pet:say', { text: (url.searchParams.get('text') || '').slice(0, 200), mood: url.searchParams.get('mood') || 'talk' }); }
  } catch {}
}
if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL);
else if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
app.on('open-url', (e, url) => { e.preventDefault(); if (app.isReady()) handleUrl(url); else app.once('ready', () => setTimeout(() => handleUrl(url), 1500)); });   // macOS：系统链接通过 open-url 事件传入

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    const u = argv.find(a => a.startsWith(PROTOCOL + '://'));
    if (u) handleUrl(u); else showPet();
  });
  app.whenReady().then(() => {
    if (process.platform === 'darwin' && app.dock) app.dock.hide();          // macOS：不在 Dock 里显示图标，只留菜单栏图标
    loadConfig();
    session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {      // 只给“系统声音”，页面拿到后立刻丢掉画面轨道
      desktopCapturer.getSources({ types: ['screen'] }).then((src) => callback({ video: src[0], audio: 'loopback' })).catch(() => callback({}));
    });
    createWindow(); createTray(); startServer(); applyFollow(); applyMediaSense(); controlLoopback();
    // 启动 15 秒后自动检查一次更新；离线/网络慢时静默失败，不打扰
    if (cfg.autoUpdateCheck !== false) setTimeout(() => { if (!updateBusy) checkUpdate(false); }, 15000);
    const u = process.argv.find(a => a.startsWith(PROTOCOL + '://')); if (u) setTimeout(() => handleUrl(u), 1500);
  });
}
app.on('window-all-closed', (e) => { if (!quitting) e.preventDefault?.(); });
app.on('before-quit', () => { plog('[before-quit]'); quitting = true; uiStop(); if (mediaWatcher) { mediaWatcher.stop(); mediaWatcher = null; } });
