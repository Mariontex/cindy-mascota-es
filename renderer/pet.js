'use strict';
const $ = (s) => document.querySelector(s);
const sprite = $('#sprite'), ghost = $('#ghost'), bubble = $('#bubble'), chat = $('#chat'), logEl = $('#log'), fx = $('#fx');
const WIN_W = 440, BASE_H = 360;
let WIN_H = 800;                                  // 实际窗口高度由主进程按屏幕决定（矮屏幕上小于 800）
function setWinH(h) { if (!h || h === WIN_H) return; WIN_H = h; $('#stage').style.height = h + 'px'; render(); }

let cfg = null;
let readyResolve; const whenReady = new Promise((r) => { readyResolve = r; });   // 素材加载完成前，外部事件（说话/工作状态/动作…）先排队
const onEvt = (ch, cb) => window.pet.on(ch, async (...a) => { await whenReady; try { cb(...a); } catch (e) { console.error(ch, e); } });
const sets = {};      // 服装 -> { 姿势名 -> { url, w, h, mask, bbox:{t,b,h} } }
let imgs = {};        // 当前服装的素材
let outfit = 'default';
const POSE_FILES = ['idle', 'happy', 'talk', 'comfort', 'sleep', 'shy'];
const WORK_FILES = ['work_type', 'work_read', 'work_think', 'work_wait', 'work_error', 'work_sleep'];
const ACTION_FILES = ['sit', 'stretch', 'hug', 'lie', 'cheer', 'drink'];
const MEDIA_FILES = ['listen_music', 'watch_video'];      // 听音乐 / 看视频（缺素材时不报错，只是没有这个动作）
const WALK_FILES = ['walk1', 'walk2', 'walk3', 'walk4'];
const WALK8_OUTFITS = ['hiperrealista'];                  // 这些服装有 8 帧走路循环
const walkNames = (o) => WALK8_OUTFITS.includes(o) ? ['walk1', 'walk2', 'walk3', 'walk4', 'walk5', 'walk6', 'walk7', 'walk8'] : WALK_FILES;
const PEEK_FILES = ['peek_b_idle', 'peek_b_sleep', 'peek_b_happy', 'peek_s_idle', 'peek_s_sleep', 'peek_s_happy', 'peek_t_idle', 'peek_t_sleep', 'peek_t_happy'];
const BLINK_FILES = ['idle', 'talk', 'happy', 'shy', 'comfort', 'sit', 'work_type', 'work_read', 'work_think', 'work_wait'].map(n => n + '_blink');   // 可选：闭眼帧，有就用来眨眼
const PEEK_K = 0.92;
// 走路节奏：写实比例腿长、步子大，要配合更快的移动和更慢的换帧，否则脚会在地上滑；bob = 跟步子同步的上下起伏（占身高比例）
const WALK_TUNE = { realista: { speed: 0.24, frameMs: 250, bob: 0.012, idleScale: true }, hiperrealista: { speed: 0.25, frameMs: 130, bob: 0.012, idleScale: true } };
const WALK_DEFAULT = { speed: 0.12, frameMs: 150, bob: 0, idleScale: false };
const walkTune = () => WALK_TUNE[outfit] || WALK_DEFAULT;     // 趴边图相对站立图的大小系数
const OUTFIT_NAMES = { hiperrealista: 'el vestido gótico, versión hiperrealista', realista: 'el vestido gótico, versión semirrealista', default: 'el suéter de siempre', hoodie: 'el buzo con orejitas de gato', gothic: 'el vestido de lolita gótica', pajama: 'el pijama de estrellas' };
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const now = () => performance.now();

// ---------- 台词 ----------
const LINES = {
  poke: ['…¿Qué querés?', '¿Para qué me pinchás?', '¿Mm? ¿Pasa algo?', 'No me pinches, me hacés cosquillas.', 'El gato dice: miau.', 'Acá estoy.'],
  rua: ['Mm… otra caricia no estaría mal.', 'Me vas a despeinar… pero me gusta.', 'Grr… no es que esté tan contenta.', 'Jeje… (bajito)', 'Qué lindo… podés seguir.', 'Con tus mimos, hoy ya no me siento tan cansada.'],
  drag: ['¡Ay! Bajame…', '¿Me están secuestrando?', '¡Más despacito!', 'Qué miedo la altura…'],
  wake: ['Mm… no me había dormido.', 'Ah, volviste.', '¿Mm? ¿Ya es de día…?'],
  fall: ['Aterrizaje.', 'Paradita y firme.', 'Uf, qué susto.'],
  chatOpen: ['¿De qué querés charlar?', 'Te escucho.', 'Dale, contame, no me voy a reír.'],
  noKey: ['(Todavía no sé decir mucho: hacé clic derecho → «Configuración» y cargá una API de IA para que podamos charlar de verdad.)'],
  tired: ['Parece que estás cansado/a… sentate un rato y tomá un poco de agua.', 'Buen trabajo. Hoy ya te esforzaste un montón.', 'Si estás cansado/a, descansá; el mundo no se va a detener por eso.'],
  sad: ['Vení, acá estoy. Si querés hablar, hablá; si no, me quedo calladita al lado tuyo.', 'Cuando estás mal, no hace falta hacerse el fuerte. Acá estoy.', 'Un abrazo. …El gato también se te arrima.'],
  praise: ['Lo estás haciendo muy bien, en serio.', 'Siempre te estoy mirando: sos un genio.', 'Te cuento un secreto: estoy orgullosa de vos.'],
  sleepy: ['Ya es tardísimo… andá a dormir, yo también tengo sueño.', 'Trasnochar no está bueno; el vos de mañana le va a agradecer al vos de hoy por irse a dormir.'],
  fallback: ['Mm, te escucho.', 'Ah, mirá… ¿y después?', 'Acá estoy con vos.', 'Ajá, seguí contando.']
};
const CARE = {
  water: ['Hora de tomar un poco de agua.', 'Hace mucho que estás sentado/a, tomá un poco de agua.'],
  stretch: ['Parate y movete un poco, tus hombros te lo van a agradecer.', 'Mirá a lo lejos y dejá descansar los ojos un ratito～'],
  night: ['Ya es muy tarde, hora de dormir.', 'No te quedes hasta muy tarde, que me preocupo.'],
  meal: ['¿Comiste bien?', 'Si tenés hambre, andá a comer algo, no aguantes.']
};
function timeGreeting() {
  const h = new Date().getHours();
  if (h < 5) return '¿Todavía despierto/a a esta hora…? Te acompaño un rato, pero no te quedes hasta tan tarde.';
  if (h < 11) return 'Buen día. Hoy también le metemos onda juntos.';
  if (h < 14) return 'Ya es mediodía, acordate de comer.';
  if (h < 18) return 'Buenas tardes. ¿Querés tomar un poco de agua?';
  if (h < 23) return 'Buenas noches. Hoy laburaste un montón.';
  return 'Ya es re tarde, andá a descansar.';
}

// ---------- 素材 ----------
async function loadImage(o, name, store) {
  const bytes = window.pet.asset(o + '/' + name + '.png');
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const mask = new Uint8Array(c.width * c.height);
  let top = c.height, bot = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (d[(y * c.width + x) * 4 + 3] > 40) { mask[y * c.width + x] = 1; if (y < top) top = y; if (y > bot) bot = y; }
  }
  store[name] = { url, w: c.width, h: c.height, mask, bbox: { t: top, b: bot, h: bot - top + 1 } };
}
async function loadOutfit(o) {
  if (sets[o]) return sets[o];
  const store = {};
  const names = [...POSE_FILES, ...walkNames(o), ...ACTION_FILES, ...WORK_FILES, 'held1', 'held2'];
  await Promise.all(names.map(n => loadImage(o, n, store)));
  await Promise.all(PEEK_FILES.map(async n => { try { await loadImage(o, n, store); } catch { await loadImage('default', n, store); } }));
  await Promise.all(MEDIA_FILES.map(async n => { try { await loadImage(o, n, store); } catch {} }));
  await Promise.all(BLINK_FILES.map(async n => { try { await loadImage(o, n, store); } catch {} }));
  store.walkNames = walkNames(o);
  store.walkRef = Math.max(...store.walkNames.map(n => store[n].bbox.h));     // 四帧共用一个缩放基准，避免每帧各自缩放造成忽大忽小
  sets[o] = store; return store;
}
async function setOutfit(o, announce) {
  if (!OUTFIT_NAMES[o]) o = 'hiperrealista';
  imgs = await loadOutfit(o); outfit = o; render();
  if (announce) { setPose(imgs.cheer ? 'cheer' : 'talk', 2500); hearts(2); say('Listo, me puse ' + OUTFIT_NAMES[o] + '. ¿Qué tal me queda?', 5000); }
}

// ---------- 状态 ----------
let pose = 'idle';           // 当前显示的姿势名（POSE_FILES 之一）或 'walk'
let walkFrame = 0, facing = 1; // 1=向右
let busyUntil = 0;           // 临时姿势持续到
let tempPose = null;
let lastInteract = now();
let sleeping = false;
let chatOpen = false;
let dragging = false;
let walking = null;          // { targetX }
let winX = 0, winY = 0, work = { x: 0, y: 0, width: 1920, height: 1080 };
let nextDecision = now() + 5000;
let lastCare = now();
const history = [];

let freeX = null, freeY = null;                      // 趴边之前的位置
let dock = null, dockUntil = 0, dockAuto = false;   // dock: null | 'bottom' | 'left' | 'right'
function peekVariant() {
  if (pose === 'sleep' || pose === 'lie' || pose === 'work_sleep') return 'sleep';
  if (['happy', 'talk', 'cheer', 'shy', 'work_wait'].includes(pose)) return 'happy';
  return 'idle';
}
function curImg() {
  if (dock) return imgs[(dock === 'bottom' ? 'peek_b_' : dock === 'top' ? 'peek_t_' : 'peek_s_') + peekVariant()];
  if (pose === 'walk') return imgs[imgs.walkNames[walkFrame % imgs.walkNames.length]];
  if (blinking && imgs[pose + '_blink']) return imgs[pose + '_blink'];
  return imgs[pose] || imgs.idle;
}
let dragDir = 1;           // 拖动时的水平方向：1 向右，-1 向左（被拎起的姿势按方向镜像）
const isHeld = () => pose === 'held1' || pose === 'held2';
const isFlipped = () => (dock ? dock === 'right' : isHeld() ? dragDir < 0 : pose === 'walk' && facing < 0);
function render() {
  const im = curImg(); if (!im) return;
  // 行走图单独按自身身高归一；其余姿势统一按 idle 的身高归一，保持各动作相对大小
  const ref = pose === 'walk' && !dock && !walkTune().idleScale ? imgs.walkRef : imgs.idle.bbox.h;
  const s = (BASE_H * (cfg?.scale || 1)) / ref * (dock ? PEEK_K : 1);
  if (sprite.src !== im.url) crossfade(im.url);
  sprite.src = im.url;
  sprite.style.width = im.w * s + 'px'; sprite.style.height = im.h * s + 'px';
  sprite.classList.toggle('flip', !dock && ((pose === 'walk' && facing < 0) || (isHeld() && dragDir < 0)));
  sprite.classList.toggle('bob', !dock && pose === 'walk' && !walkTune().bob);
  sprite.classList.toggle('breath', !dock && pose === 'idle' && !livelyOn());     // 开了「活泼动画」时由 lifeStep 负责呼吸
  sprite.classList.toggle('dock-b', dock === 'bottom');
  sprite.classList.toggle('dock-t', dock === 'top');
  sprite.classList.toggle('dock-l', dock === 'left');
  sprite.classList.toggle('dock-r', dock === 'right');
  placeBubble(); if (chatOpen) placeChat(); if (typeof placeAsk === 'function') placeAsk(); if (typeof updCardPos === 'function') updCardPos();
}
function setPose(p, ms = 0) {
  tempPose = ms ? p : null;
  busyUntil = ms ? now() + ms : 0;
  pose = p; render();
}
function spriteTop() { const im = curImg(); if (!im) return WIN_H; const r = sprite.getBoundingClientRect(); const s = r.height / im.h; return r.top + im.bbox.t * s; }
function placeBubble() {
  const top = spriteTop();
  if (dock === 'top') {                               // 趴在上边缘：气泡显示在下方，箭头朝上
    const r = sprite.getBoundingClientRect();
    bubble.classList.add('below'); bubble.style.bottom = 'auto'; bubble.style.top = (r.bottom + 16) + 'px'; bubble.style.left = '50%';
    return;
  }
  bubble.classList.remove('below'); bubble.style.top = '';
  let bottom = WIN_H - top + 14;
  // 桌宠被拖到屏幕下方/贴底时，头顶会超出窗口顶部范围，气泡会被窗口裁掉：改贴窗口顶部显示，不再消失
  if (bottom + 60 > WIN_H || top < 80) bottom = WIN_H - 60;
  bubble.style.bottom = Math.max(8, bottom) + 'px';
  if (dock === 'left' || dock === 'right') {        // 贴边时气泡跟着露出来的身体走，别超出窗口
    const r = sprite.getBoundingClientRect(); const half = 150;
    bubble.style.left = Math.max(half, Math.min(WIN_W - half, r.left + r.width / 2)) + 'px';
  } else bubble.style.left = '50%';
}

// ---------- 气泡 / 聊天 ----------
let bubbleTimer = 0;
function say(text, ms) {
  if (chatOpen) { addMsg('bot', text); return; }
  bubble.textContent = text; bubble.classList.remove('hidden'); placeBubble();
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.add('hidden'), ms || Math.min(9000, 2800 + text.length * 120));
}
bubble.addEventListener('click', () => bubble.classList.add('hidden'));
function addMsg(who, text) {
  const d = document.createElement('div'); d.className = 'msg ' + who; d.textContent = text;
  logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
  while (logEl.children.length > 60) logEl.firstChild.remove();
}
function activeRole() { return cfg.roles.find(r => r.id === cfg.activeRole) || cfg.roles[0]; }
// 聊天框：默认停在桌宠头顶上方（趴在上边缘时放在下方），不挡住桌宠；也可以按住标题栏拖动，双击标题栏复位
let chatManual = false, chatDrag = null;
function placeChat() {
  if (chatManual || !imgs.idle) return;
  const sIdle = (BASE_H * (cfg?.scale || 1)) / imgs.idle.bbox.h;                 // 用站立姿势估算头顶位置，避免聊天框随姿势跳动
  const headTop = dock === 'top' ? 0 : WIN_H - imgs.idle.h * sIdle + imgs.idle.bbox.t * sIdle;
  let h, top;
  if (dock === 'top') { const r = sprite.getBoundingClientRect(); top = r.bottom + 12; h = Math.max(130, Math.min(260, WIN_H - top - 10)); }
  else { h = Math.max(130, Math.min(260, headTop - 22)); top = Math.max(6, headTop - h - 10); }
  chat.style.top = top + 'px'; chat.style.height = h + 'px'; chat.style.left = '10px';
}
$('#chat-head').addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target.closest('button')) return;
  const r = chat.getBoundingClientRect(); chatDrag = { dx: e.clientX - r.left, dy: e.clientY - r.top }; chatManual = true; e.preventDefault();
});
window.addEventListener('mousemove', (e) => {
  if (!chatDrag) return;
  const w = chat.offsetWidth, h = chat.offsetHeight;
  chat.style.left = Math.max(0, Math.min(WIN_W - w, e.clientX - chatDrag.dx)) + 'px';
  chat.style.top = Math.max(0, Math.min(WIN_H - 40, e.clientY - chatDrag.dy)) + 'px';
});
window.addEventListener('mouseup', () => { chatDrag = null; });
$('#chat-head').addEventListener('dblclick', (e) => { if (e.target.closest('button')) return; chatManual = false; placeChat(); });
function openChat() {
  chatOpen = true; walking = null; chat.classList.remove('hidden'); bubble.classList.add('hidden'); placeChat();
  $('#chat-role').textContent = 'Charlando con «' + activeRole().name + '»';
  window.pet.focus(); setTimeout(() => $('#chat-input').focus(), 50);
  if (!logEl.children.length) addMsg('bot', pick(LINES.chatOpen));
  setPose('talk', 2500);
}
function closeChat() { chatOpen = false; chat.classList.add('hidden'); }
$('#chat-close').onclick = closeChat;

const MOOD_POSE = { happy: 'talk', talk: 'talk', shy: 'shy', comfort: 'comfort', idle: 'idle', sleep: 'sleep' };
function reactMood(mood, ms = 4500) { if (ACTION_INFO[mood] && imgs[mood]) return doAction(mood, true); setPose(MOOD_POSE[mood] || 'talk', ms); }

function localReply(text) {
  if (/累|困|疲|熬|加班|忙|cansad|agotad|fundid|reventad|sueño|laburo|ocupad/i.test(text)) return { mood: 'comfort', text: pick(LINES.tired) };
  if (/难过|伤心|烦|焦虑|崩溃|哭|孤独|失眠|压力|不开心|委屈|triste|angusti|ansiedad|ansios|llor|sol[oa]\b|insomnio|estr[eé]s|bajonead|deprimid|harto|harta/i.test(text)) return { mood: 'comfort', text: pick(LINES.sad) };
  if (/完成|做完|成功|搞定|通过|升职|开心|高兴|termin[eé]|logr[eé]|aprob[eé]|ascend|feliz|contento|contenta|lo hice|sali[oó] bien/i.test(text)) return { mood: 'happy', text: pick(LINES.praise) };
  if (/晚安|睡|buenas noches|a dormir|me voy a dormir|a la cama/i.test(text)) return { mood: 'shy', text: pick(LINES.sleepy) };
  return { mood: 'talk', text: pick(LINES.fallback) };
}
function parseReply(t) {
  const m = /^\s*\[mood:(\w+)\]\s*/i.exec(t);
  return { mood: m ? m[1].toLowerCase() : 'talk', text: t.replace(/^\s*\[mood:\w+\]\s*/i, '').trim() };
}

$('#chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#chat-input'); const text = input.value.trim(); if (!text) return;
  input.value = ''; lastInteract = now(); wake(true); bump(2, 0, { chatTotal: (cfg.state.chatTotal || 0) + 1 });
  addMsg('user', text); history.push({ role: 'user', content: text });
  const thinking = document.createElement('div'); thinking.className = 'msg sys'; thinking.textContent = '……'; logEl.appendChild(thinking); logEl.scrollTop = logEl.scrollHeight;
  setPose('talk', 20000);
  const r = await window.pet.chat(history.slice(-16));
  thinking.remove();
  let out;
  if (r.ok) out = parseReply(r.text);
  else if (r.error === 'no-key') { out = localReply(text); addMsg('sys', pick(LINES.noKey)); }
  else { addMsg('sys', '(Error de la API: ' + r.error + ')'); out = localReply(text); }
  history.push({ role: 'assistant', content: out.text });
  addMsg('bot', out.text); reactMood(out.mood);
  if (out.mood === 'happy' || out.mood === 'shy') window.pet.addAffection(1);
});

// ---------- 特效 ----------
function hearts(n = 1) {
  const r = sprite.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const h = document.createElement('div'); h.className = 'heart'; h.textContent = pick(['💗', '💖', '✨', '💕']);
    h.style.left = (r.left + r.width * rand(.25, .75)) + 'px'; h.style.top = (spriteTop() + 20) + 'px';
    fx.appendChild(h); setTimeout(() => h.remove(), 1500);
  }
}

// ---------- 命中检测 & 穿透 ----------
let ignoring = false;
function hitSprite(cx, cy) {
  const r = sprite.getBoundingClientRect(); const im = curImg();
  if (!im || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
  let lx = (cx - r.left) / r.width; const ly = (cy - r.top) / r.height;
  if (isFlipped()) lx = 1 - lx;
  const px = Math.min(im.w - 1, Math.floor(lx * im.w)), py = Math.min(im.h - 1, Math.floor(ly * im.h));
  if (!im.mask[py * im.w + px]) return null;
  const rel = (py - im.bbox.t) / im.bbox.h;
  const headFrac = outfit === 'realista' || outfit === 'hiperrealista' ? (dock ? 0.7 : 0.2) : 0.4;   // 写实比例的头只占身高的约 1/5；趴边特写大部分是头
  return { head: rel < headFrac };
}
function isUi(cx, cy) { const el = document.elementFromPoint(cx, cy); return !!(el && el.closest('.ui')); }
function updateIgnore(cx, cy) {
  const hit = dragging || !!chatDrag || !!hitSprite(cx, cy) || isUi(cx, cy);
  if (hit === ignoring) { ignoring = !hit; window.pet.ignore(ignoring); }
}

// ---------- 鼠标交互：rua / 戳 / 拖拽 ----------
let lastScreenY = 0;
let strokes = []; let ruaUntil = 0; let ruaTimer = 0; let ruaCount = 0;
let down = null; let lastMouse = null;
window.addEventListener('mousemove', (e) => {
  updateIgnore(e.clientX, e.clientY); lastScreenY = e.screenY;
  const hit = hitSprite(e.clientX, e.clientY);
  if (down) {
    const dx = e.screenX - down.sx, dy = e.screenY - down.sy;
    if (!down.moved && Math.hypot(dx, dy) > 6) { down.moved = true; dragging = true; walking = null; sleeping = false; if (dock) { dock = null; dockAuto = false; window.pet.setDock(null); } setPose(imgs.held1 ? 'held1' : 'shy', 60000); if (Math.random() < .5) say(pick(LINES.drag));
      const r0 = sprite.getBoundingClientRect(); window.pet.dragStart({ ox: WIN_W / 2, oy: r0.top + r0.height * 0.14 });   // 由主进程直接跟随光标，把桌宠“挂”在光标正下方
    }
    if (down.moved) {
      tiltTarget = Math.max(-12, Math.min(12, e.movementX * 1.1));
      if (Math.abs(e.movementX) > 1.5 && (e.movementX > 0 ? 1 : -1) !== dragDir) { dragDir = e.movementX > 0 ? 1 : -1; render(); }
    }
  } else if (hit && lastMouse) {
    // 在头部来回移动 = rua
    if (hit.head) {
      const d = Math.hypot(e.clientX - lastMouse.x, e.clientY - lastMouse.y);
      const t = now(); strokes.push({ t, d }); strokes = strokes.filter(s => t - s.t < 1200);
      if (strokes.reduce((a, s) => a + s.d, 0) > 260) startRua();
    }
  }
  lastMouse = { x: e.clientX, y: e.clientY };
});
function startRua() {
  lastInteract = now(); wake(true);
  walking = null; ruaUntil = now() + 1600;
  if (pose !== 'happy') {
    setPose('happy', 60000); hearts(3);
    say(pick(LINES.rua)); ruaCount++; syncAct('rua'); bump(3, 0, { ruaTotal: (cfg.state.ruaTotal || 0) + 1 });
    if (ruaCount % 3 === 0) window.pet.addAffection(1);
    clearInterval(ruaTimer);
    ruaTimer = setInterval(() => {
      if (now() > ruaUntil) { clearInterval(ruaTimer); setPose(restPose()); nextDecision = now() + 4000; }
      else hearts(1);
    }, 450);
  }
}
window.addEventListener('mousedown', async (e) => {
  if (e.button === 2) { if (hitSprite(e.clientX, e.clientY)) window.pet.menu(); return; }
  if (e.button !== 0 || !hitSprite(e.clientX, e.clientY)) return;
  const info = await window.pet.info();
  winX = info.bounds.x; winY = info.bounds.y; work = info.work;
  down = { sx: e.screenX, sy: e.screenY, wx: winX, wy: winY, moved: false, head: hitSprite(e.clientX, e.clientY).head };
  if (glide) { glide = null; setPose('idle'); }            // 正在走路时被抓住：立刻停下
  lastInteract = now(); wake(true);
});
window.addEventListener('mouseup', async () => {
  if (!down) return;
  const d = down; down = null;
  if (d.moved) {
    try { const info = await window.pet.dragEnd(); winX = info.bounds.x; winY = info.bounds.y; work = info.work; } catch {}   // 停止跟随光标，取回最终位置（也可能拖到了另一块屏幕）
    dragging = false; setPose(cfg.gravity && imgs.held2 && winY < groundY() - 2 ? 'held2' : 'idle');
    const cxm = winX + WIN_W / 2;                       // 拖到屏幕左右边缘附近 = 趴上去
    if (lastScreenY < work.y + 90) dockTo('top', false);
    else if (cxm < work.x + 150) dockTo('left', false); else if (cxm > work.x + work.width - 150) dockTo('right', false); else if (cfg.gravity) startFall();
  }
  else if (!chatOpen) { setPose(d.head ? 'talk' : 'shy', 1800); say(pick(LINES.poke)); bump(0.5, 0); }
});
window.addEventListener('dblclick', (e) => { if (hitSprite(e.clientX, e.clientY)) openChat(); });
window.addEventListener('contextmenu', (e) => { e.preventDefault(); });

// ---------- 动作 ----------
const ACTION_INFO = {
  sit:     { ms: 9000, lines: ['Me siento un ratito.', 'Me cansé un poco las piernas…'] },
  stretch: { ms: 3500, lines: ['Mmmm… (se estira)', 'Aaah… qué sueño.'] },
  hug:     { ms: 6500, lines: ['Gato, no te escapes, dejame abrazarte.', 'Miau: … (abrazado a la fuerza)'] },
  lie:     { ms: 12000, lines: ['Me echo un ratito, nomás uno.', 'zzz…'] },
  cheer:   { ms: 2600, lines: ['¡Yey!', '¡Bieeen!'] },
  drink:   { ms: 6500, lines: ['De a sorbitos… qué calentito.', 'Vos también tomá un poco de agua, eh.'] },
  listen_music: { ms: 20000, lines: ['Auriculares puestos, a seguir el ritmo.', 'Este tema… no está nada mal.'] },
  watch_video:  { ms: 20000, lines: ['Pochoclos listos.', 'Shh… que está en lo mejor.'] }
};
const ACTION_ALIAS = { music: 'listen_music', video: 'watch_video' };
function doAction(name, quiet) {
  name = ACTION_ALIAS[name] || name;
  const info = ACTION_INFO[name]; if (!info || !imgs[name]) { if (!imgs[name]) say('Con esta ropa todavía no tengo esa acción; probá volviendo al suéter de siempre～'); return; }
  walking = null; wake(true);
  if (dock || glide) { if (!glide) undock(true, () => doAction(name, quiet)); return; }   // 趴着时先走回桌面再做动作，不再瞬移
  setPose(name, info.ms);
  if (name === 'cheer') { hearts(3); bump(1.5, 0); }
  if (name === 'drink') bump(1, 8);
  if (name === 'stretch') bump(0, 5);
  if (name === 'hug') bump(2, 0);
  if (!quiet && Math.random() < .7) say(pick(info.lines), Math.min(info.ms, 4500));
}

// ---------- 大小 ----------
async function setScale(v) {
  v = Math.max(0.5, Math.min(1.4, Math.round(v * 100) / 100));
  cfg = await window.pet.setConfig({ scale: v }); render();
}
window.addEventListener('wheel', (e) => {            // 在桌宠身上滚轮 = 调大小
  if (!hitSprite(e.clientX, e.clientY)) return;
  e.preventDefault(); setScale((cfg.scale || 1) + (e.deltaY < 0 ? 0.05 : -0.05));
}, { passive: false });

// ---------- 趴在屏幕边上 ----------
// 不再瞬移：走到边缘再趴下，回桌面时也是走回去。窗口平滑移动，期间用行走姿势。
let glide = null;
function glideTo(tx, ty, done) {
  const dist = Math.hypot(tx - winX, ty - winY);
  if (dist < 4) { winX = tx; winY = ty; window.pet.setPos(winX, winY); if (done) done(); return; }
  walking = null; facing = tx >= winX ? 1 : -1;
  glide = { sx: winX, sy: winY, tx, ty, t0: now(), ms: Math.max(450, Math.min(3200, dist / 0.45)), done };
  pose = 'walk'; render();
}
function stepGlide(t, dt) {
  const g = glide; if (!g) return;
  const p = Math.min(1, (t - g.t0) / g.ms), e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  winX = g.sx + (g.tx - g.sx) * e; winY = g.sy + (g.ty - g.sy) * e; window.pet.setPos(winX, winY);
  walkAnimT += dt; if (walkAnimT > 150) { walkAnimT = 0; walkFrame++; }
  pose = 'walk'; render();
  if (p >= 1) { glide = null; if (g.done) g.done(); }
}
const EDGE_INSET = 30;       // 站立的小人走到边缘时，身体中心距边缘的距离
function edgeWinX(side) { return side === 'left' ? work.x + EDGE_INSET - WIN_W / 2 : work.x + work.width - EDGE_INSET - WIN_W / 2; }
function dockTo(side, auto) {
  if (!side) { return undock(false); }
  if (glide) return;                                            // 正在走路，忽略重复请求
  const startDock = dock;
  if (!dock) { freeX = winX; freeY = winY; if (side === 'left' || side === 'right') freeX = Math.round(work.x + work.width / 2 - WIN_W / 2); }
  walking = null; dock = null;                                  // 先站起来，走到位再趴下
  let tx, ty, endX, endY;
  if (side === 'bottom') { tx = endX = Math.max(work.x - 40, Math.min(work.x + work.width - WIN_W + 40, winX)); ty = endY = groundY(); }
  else if (side === 'top') { tx = endX = Math.max(work.x - 40, Math.min(work.x + work.width - WIN_W + 40, winX)); ty = work.y - 220; endY = work.y; }
  else {
    tx = edgeWinX(side); endX = side === 'left' ? work.x : work.x + work.width - WIN_W;
    ty = endY = Math.max(work.y, Math.min(groundY(), winY < groundY() - 30 ? winY : groundY() - Math.round(work.height * 0.22)));
  }
  setPose('idle');
  glideTo(tx, ty, () => {
    dock = side; dockAuto = !!auto; dockUntil = auto ? now() + rand(50000, 130000) : 0;
    winX = endX; winY = endY; window.pet.setPos(winX, winY); window.pet.setDock(auto ? null : side);
    setPose('idle'); say(pick(['Me asomo un ratito～', 'Qué buena vista hay desde acá.', 'Te estoy espiando.']), 3000);
  });
}
function undock(silent, then) {
  if (!dock || glide) { if (!dock && then) then(); return; }
  const side = dock; dock = null; dockAuto = false; window.pet.setDock(null);
  // 把窗口挪到“站立小人正好在边缘”的位置（视觉上人不动），再走回去
  if (side === 'left' || side === 'right') winX = edgeWinX(side); else if (side === 'top') winY = work.y - 220;
  window.pet.setPos(winX, winY);
  const tx = freeX != null ? freeX : Math.max(work.x, Math.min(work.x + work.width - WIN_W, winX)), ty = freeY != null ? freeY : groundY();
  setPose('idle');
  glideTo(tx, ty, () => { setPose('idle'); nextDecision = now() + 4000; if (!silent) say('¡Ya salí!', 2500); if (then) then(); });
}

// ---------- 心情 / 精力 ----------
const clamp = (v) => Math.max(0, Math.min(100, v));
let stDirty = false, lastStatePush = now(), lastLonely = now(), lastTired = now();
function bump(dm, de, extra) {
  const st = cfg.state; st.mood = clamp(st.mood + dm); st.energy = clamp(st.energy + de);
  if (extra) Object.assign(st, extra); stDirty = true;
}
function tickState(dtMin) {
  const st = cfg.state; const asleep = sleeping || pose === 'sleep' || (dock && peekVariant() === 'sleep');
  st.energy = clamp(st.energy + (asleep ? 2.2 : -0.22) * dtMin);
  const idleMin = (now() - lastInteract) / 60000;
  if (idleMin > 20) st.mood = clamp(st.mood - 0.22 * dtMin); else st.mood = clamp(st.mood + (60 - st.mood) * 0.012 * dtMin);
  stDirty = true;
  const t = now();
  if (st.mood < 28 && t - lastLonely > 25 * 60000 && !chatOpen && !sleeping) {
    lastLonely = t; setPose('comfort', 6000); say(pick(['Me siento medio solita… ¿charlamos un rato?', 'Hace mucho que nadie me hace mimos.', '¿Estás ocupado/a? No te molesto, me quedo acá nomás.']), 8000);
  }
  if (st.energy < 15 && t - lastTired > 20 * 60000 && !sleeping && !chatOpen) {
    lastTired = t; say(pick(['Tengo un poco de sueño…', 'Me estoy quedando sin energía, quiero dormir un rato.']), 6000); if (!dock) sleepNow();
  }
  if (sleeping && st.energy > 85 && now() - lastInteract > 60000) wake(false);
}
setInterval(() => {
  if (!cfg) return; tickState(0.5);
  if (stDirty && now() - lastStatePush > 25000) {
    lastStatePush = now(); stDirty = false;
    window.pet.patchState({ mood: cfg.state.mood, energy: cfg.state.energy, ruaTotal: cfg.state.ruaTotal, chatTotal: cfg.state.chatTotal });
  }
}, 30000);

// ---------- 与 Cindy 页面同步动作（手动动作 / rua / 睡觉；远端触发的不再回传）----------
function syncAct(kind, name) { if (cfg && cfg.syncActions !== false) window.pet.sendAct({ kind, name }); }
onEvt('act:remote', (a) => {
  if (!a || agentPose || dock || glide) return; lastInteract = now();
  if (a.kind === 'action' && ACTION_INFO[ACTION_ALIAS[a.name] || a.name]) doAction(a.name, true);
  else if (a.kind === 'rua') { wake(true); walking = null; setPose('happy', 1800); hearts(3); }
  else if (a.kind === 'sleep') sleepNow(); else if (a.kind === 'wake') wake(true);
});

// ---------- 睡觉 ----------
let agentPose = null;                                  // Cindy / 其他 AI 正在干活时桌宠保持的工作姿势
const restPose = () => agentPose || mediaPose || (sleeping ? 'sleep' : 'idle');

// ---------- 感应音乐 / 视频（主进程检测系统里正在播放的内容，只告诉我们“音乐”还是“视频”）----------
const MEDIA_POSE = { music: 'listen_music', video: 'watch_video' };
const MEDIA_LINES = { music: ['Está sonando música… yo también escucho un poquito.', 'Auriculares puestos, a seguir el ritmo.'], video: ['¿Estás viendo un video? Me traigo un banquito.', 'Pochoclos listos, ¡miremos juntos～!'] };
let mediaKind = null, mediaPose = null, lastMediaSay = 0;
const mediaBusy = () => !!(agentPose || dock || glide || dragging || down || chatOpen || sleeping);
function syncMediaPose() {                                       // 让当前姿势和感应结果一致；忙的时候不打断，空下来由主循环补上
  if (mediaBusy() || walking || tempPose) return;
  if (mediaPose && pose !== mediaPose) setPose(mediaPose);
  else if (!mediaPose && (pose === 'listen_music' || pose === 'watch_video')) setPose(restPose());
}
function applyMedia(kind, announce) {
  mediaKind = kind || null;
  const want = mediaKind && cfg && cfg.mediaSense !== false && imgs[MEDIA_POSE[mediaKind]] ? MEDIA_POSE[mediaKind] : null;
  if (want === mediaPose) return;
  mediaPose = want;
  if (want) {
    if (want === 'listen_music') loadNotes();
    bump(1, 0);
    if (announce && now() - lastMediaSay > 60000 && !mediaBusy()) { lastMediaSay = now(); say(pick(MEDIA_LINES[mediaKind]), 4000); }
    if (!mediaBusy()) walking = null;
  }
  syncMediaPose();
}
onEvt('media:update', (m) => applyMedia(m && m.kind, true));

// ---------- 听歌时跟着节拍动：身体弹跳 + 左右摇摆 + 音符一个个飘起来 ----------
// 节拍来自系统正在播放的声音（只分析低频音量，不录音、不保存）。拿不到系统声音时，用固定节奏代替。
const NOTE_FILES = ['n_y1', 'n_y2', 'n_b1', 'n_b2'];
const noteUrls = [];
function loadNotes() {
  if (noteUrls.length) return;
  for (const n of NOTE_FILES) { try { noteUrls.push(URL.createObjectURL(new Blob([window.pet.asset('notes/' + n + '.png')], { type: 'image/png' }))); } catch {} }
}
let audio = null, realBeat = false;
let beatEnv = 0, sway = 0, swayTarget = 0, bassAvg = 0, lastBeat = 0, beatDir = 1, beatTimes = [], quietMs = 0, fakeNext = 0, lastNoteAt = 0, lastReport = 0, danced = false, curBpm = 0;
window.petStartLoopback = async () => {
  if (audio || (cfg && cfg.musicDance === false)) return;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    stream.getVideoTracks().forEach((t) => { t.stop(); stream.removeTrack(t); });            // 只要声音，画面轨道立刻丢掉
    if (!stream.getAudioTracks().length) { realBeat = false; return; }
    const ctx = new AudioContext(); await ctx.resume();
    const an = ctx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.15;
    ctx.createMediaStreamSource(stream).connect(an);                                       // 只接分析器，不接扬声器，不会出声
    audio = { stream, ctx, an, buf: new Uint8Array(an.frequencyBinCount) };
    stream.getAudioTracks()[0].onended = () => window.petStopLoopback();
    realBeat = true; bassAvg = 0;
  } catch (e) { realBeat = false; }                                                        // 没有系统声音通道（如 macOS）就用固定节奏
};
window.petStopLoopback = () => {
  if (audio) { try { audio.stream.getTracks().forEach((t) => t.stop()); audio.ctx.close(); } catch {} audio = null; }
  realBeat = false;
};
function spawnNote(strength) {
  if (!noteUrls.length || fx.querySelectorAll('.note').length > 14) return;
  const r = sprite.getBoundingClientRect(), im = curImg(); if (!im) return;
  const top = r.top + im.bbox.t * (r.height / im.h), side = Math.random() < .5 ? -1 : 1;
  const el = document.createElement('img'); el.className = 'note'; el.src = pick(noteUrls);
  const size = (24 + Math.random() * 14) * (cfg.scale || 1) * (0.9 + strength * 0.35);
  el.style.width = size + 'px';
  el.style.left = (r.left + r.width * (0.5 + side * rand(0.3, 0.46)) - size / 2) + 'px';
  el.style.top = (top + r.height * rand(0.1, 0.26)) + 'px';
  el.style.setProperty('--dx', (side * rand(14, 38)) + 'px'); el.style.setProperty('--r0', (side * rand(8, 24)) + 'deg');
  el.style.setProperty('--dur', (1.5 + Math.random() * 0.9).toFixed(2) + 's');
  fx.appendChild(el); setTimeout(() => el.remove(), 2600);
}
function onBeat(strength, t) {
  lastBeat = t; beatEnv = Math.max(beatEnv, 0.55 + 0.45 * strength);
  beatDir = -beatDir; swayTarget = beatDir * (1.6 + 1.8 * strength);
  if (t - lastNoteAt > 180) { lastNoteAt = t; spawnNote(strength); if (strength > 0.8 && Math.random() < .5) setTimeout(() => spawnNote(strength), 90); }
  beatTimes.push(t); if (beatTimes.length > 14) beatTimes.shift();
  if (beatTimes.length >= 5) {                                                             // 由最近几拍的间隔估计速度（BPM）
    const iv = []; for (let i = 1; i < beatTimes.length; i++) { const d = beatTimes[i] - beatTimes[i - 1]; if (d > 250 && d < 1100) iv.push(d); }
    if (iv.length >= 3) { iv.sort((a, b) => a - b); let b = 60000 / iv[Math.floor(iv.length / 2)]; while (b < 70) b *= 2; while (b > 170) b /= 2; curBpm = Math.round(b); }
  }
}
function danceStep(t, dt) {
  const on = cfg && cfg.musicDance !== false && !dock && !dragging && !glide && pose === 'listen_music';
  if (!on) { if (danced) { danced = false; sprite.style.transform = ''; sprite.style.transformOrigin = ''; } return; }
  if (audio) {
    audio.an.getByteFrequencyData(audio.buf);
    const b = audio.buf, binHz = audio.ctx.sampleRate / audio.an.fftSize;
    let bass = 0, nb = 0; for (let i = Math.max(1, Math.round(30 / binHz)); i <= Math.round(180 / binHz); i++) { bass += b[i]; nb++; }
    bass = nb ? bass / nb : 0;
    let all = 0; for (let i = 1; i < 64; i++) all += b[i]; all /= 63;
    quietMs = all < 6 ? quietMs + dt : 0;
    bassAvg += (bass - bassAvg) * Math.min(1, dt / 700);
    if (quietMs < 500 && bass > bassAvg * 1.12 + 10 && bass > 70 && t - lastBeat > 230) onBeat(Math.min(1, (bass - bassAvg) / 70 + 0.3), t);
    else if (quietMs < 500) beatEnv = Math.max(beatEnv, Math.min(0.3, all / 255 * 0.5));   // 没有明显鼓点时随整体音量轻轻起伏
  } else if (t > fakeNext) {                                                                // 没有系统声音：固定节奏（约 104 拍/分钟）
    fakeNext = t + 575; onBeat(0.2, t); curBpm = 104;
  }
  beatEnv *= Math.exp(-dt / 150);
  sway += (swayTarget - sway) * (1 - Math.exp(-dt / 110)); swayTarget *= Math.exp(-dt / 600);
  const sc = cfg.scale || 1;
  sprite.style.transformOrigin = '50% 96%';
  sprite.style.transform = `translateX(-50%) translateY(${(-beatEnv * (audio ? 7 : 3) * sc).toFixed(1)}px) rotate(${sway.toFixed(2)}deg) scale(${(1 - beatEnv * 0.015).toFixed(3)}, ${(1 + beatEnv * 0.03).toFixed(3)})`;
  danced = true;
  if (t - lastReport > 4000) { lastReport = t; window.pet.reportBeat({ bpm: curBpm, real: !!audio }); }        // 告诉 Cindy 里的桌宠页同一个速度
}
function sleepNow() { sleeping = true; walking = null; setPose('sleep'); }
function wake(silent) { if (!sleeping) return; sleeping = false; setPose(restPose()); if (!silent) say(pick(LINES.wake)); }

// ---------- 跟着任务活动工作（来自 Cindy 插件或其他 AI 的 /agent 推送）----------
const STATE_TEXT = { idle: 'Sin actividad', working: 'Trabajando', thinking: 'Pensando', 'waiting-approval': 'Esperando tu confirmación', 'waiting-input': 'Esperando tu respuesta', done: 'Recién terminó', error: 'Hubo un error' };
let AG = { state: 'idle' }, lastAgSay = 0, workAlt = 0, lastBudgetWarn = '', agStale = 0;
const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n || 0)));
function onAgent(a) {
  if (!a || !cfg) return;
  const prev = AG.state; AG = a; clearInterval(workAlt); clearTimeout(agStale);
  const say2 = (text, ms) => { if (now() - lastAgSay > 8000) { lastAgSay = now(); say(text, ms || 5000); } };
  const src = a.source && a.source !== 'cindy' ? a.source + ': ' : '';
  if (['working', 'thinking', 'waiting-approval', 'waiting-input', 'error'].includes(a.state)) {
    agStale = setTimeout(() => onAgent({ state: 'idle', source: a.source }), 10 * 60 * 1000);     // 10 分钟没有新消息就当它结束了
    wake(true); walking = null; lastInteract = now();
    const map = { working: 'work_type', thinking: 'work_think', 'waiting-approval': 'work_wait', 'waiting-input': 'work_wait', error: 'work_error' };
    agentPose = imgs[map[a.state]] ? map[a.state] : null;
    if (agentPose && !dock) setPose(agentPose);
    if (a.state === 'working') workAlt = setInterval(() => { if (dock || !agentPose) return; if (agentPose === 'work_type' && imgs.work_read) { agentPose = 'work_read'; setPose(agentPose); } else if (agentPose === 'work_read') { agentPose = 'work_type'; setPose(agentPose); } }, 22000);
    if (prev !== a.state) {
      if (a.state === 'working' && (prev === 'idle' || prev === 'done')) say2(src + pick(['¡A laburar! Te acompaño～', 'Arrancó a trabajar, yo también me pongo seria.']));
      else if (a.state === 'thinking') say2(src + 'Está pensando…', 2500);
      else if (a.state === 'waiting-approval') say2(src + 'Necesita que confirmes algo～', 8000);
      else if (a.state === 'waiting-input') say2(src + 'Está esperando tu respuesta.', 8000);
      else if (a.state === 'error') say2(src + 'Hubo un error… Tranqui, primero mirá los logs.', 7000);
    }
  } else {
    agentPose = null;
    if (a.state === 'done' && prev !== 'done') { bump(2, 0); if (!dock) doAction('cheer', true); say2(src + '¡Terminó esta ronda!' + (a.usage ? ' Hoy van ' + fmtN(a.usage.today.total) + ' tokens.' : ''), 6000); }
    else if (prev !== a.state && !dock) setPose(restPose());
  }
  const r = a.usage && a.usage.remaining && a.usage.remaining.daily;
  if (r && r.pct <= 10) {
    const k = new Date().toDateString() + ':' + (r.pct <= 0 ? 0 : 10);
    if (k !== lastBudgetWarn) { lastBudgetWarn = k; if (!dock) setPose(imgs.work_sleep ? 'work_sleep' : 'comfort', 6000); say(r.pct <= 0 ? 'Se terminó el presupuesto de hoy… quedé fundida.' : 'Queda poquito presupuesto para hoy, usalo con cuidado～', 8000); }
  }
}
onEvt('agent:update', onAgent);

// ---------- 重力落地 ----------
let fallV = 0;
function groundY() { return work.y + work.height - WIN_H; }
function startFall() { fallV = 0; }

// ---------- 活泼动画：呼吸、眨眼、视线跟随、轻摆、姿势淡入淡出 ----------
const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
const livelyOn = () => !!cfg && cfg.lively !== false && !reduceMotion.matches;
const LOOK_POSES = ['idle', 'talk', 'happy', 'shy', 'comfort', 'work_wait', 'work_think'];
const CALM_POSES = ['sleep', 'lie', 'work_sleep', 'sit', 'hug', 'drink', 'watch_video', 'work_type', 'work_read', 'work_error'];
let blinking = false, blinkSwap = false, nextBlink = now() + rand(2500, 6000), blinkEnd = 0, blinkAgain = false;
let look = 0, lookTarget = 0, cursorBusy = false, lastCursorAt = 0, lastLifeAt = 0, lifeOn = false;
function crossfade(oldUrl) {
  // 换姿势时让旧图在上层淡出；走路帧、眨眼、关掉动画时直接切换
  if (!livelyOn() || !sprite.src || blinkSwap || dock || (pose === 'walk' && ghost.dataset.walk === '1')) { ghost.dataset.walk = pose === 'walk' ? '1' : ''; return; }
  ghost.dataset.walk = pose === 'walk' ? '1' : '';
  ghost.classList.remove('fading'); ghost.style.opacity = '1';
  ghost.className = sprite.className; ghost.style.cssText = sprite.style.cssText; ghost.style.opacity = '1';
  ghost.src = sprite.src;
  void ghost.offsetWidth;                                   // 先让浏览器落定起始状态，再开始过渡
  ghost.classList.add('fading'); ghost.style.opacity = '0';
  clearTimeout(crossfade.t); crossfade.t = setTimeout(() => { ghost.classList.remove('fading'); ghost.removeAttribute('src'); }, 260);
}
function setBlink(on) { if (blinking === on) return; blinking = on; blinkSwap = true; render(); blinkSwap = false; }
function pollCursor(t) {
  if (cursorBusy || t - lastCursorAt < 120) return;          // 约 8 次/秒，足够平滑又不占 CPU
  cursorBusy = true; lastCursorAt = t;
  window.pet.cursor().then((c) => {
    const r = sprite.getBoundingClientRect(); if (!r.width) return;
    const hx = winX + r.left + r.width / 2, hy = winY + spriteTop() + r.height * 0.12;    // 大约是头的位置
    const dx = c.x - hx, dy = c.y - hy, far = Math.hypot(dx, dy) > 1400;
    lookTarget = far ? 0 : Math.max(-1, Math.min(1, dx / 520));
  }).catch(() => {}).finally(() => { cursorBusy = false; });
}
function lifeStep(t, dt) {
  const active = livelyOn() && !document.hidden && !dragging && !dock && !danced && !glide && pose !== 'walk' && !isHeld();
  if (!active) {
    if (blinking) setBlink(false);
    if (lifeOn) { lifeOn = false; look = 0; if (!dragging && !danced) { sprite.style.transform = ''; sprite.style.transformOrigin = ''; } }
    return;
  }
  // 眨眼：随机间隔，偶尔连眨两下；只有当前姿势有闭眼帧时才会看得到
  if (!sleeping && imgs[pose + '_blink']) {
    if (!blinking && t > nextBlink) { setBlink(true); blinkEnd = t + rand(90, 140); }
    else if (blinking && t > blinkEnd) {
      setBlink(false);
      if (!blinkAgain && Math.random() < 0.2) { blinkAgain = true; nextBlink = t + 160; }
      else { blinkAgain = false; nextBlink = t + rand(2500, 6500); }
    }
  } else if (blinking) setBlink(false);
  // 视线 / 身体朝鼠标方向微微倾
  const canLook = LOOK_POSES.includes(pose) && !sleeping && !agentPose;
  if (canLook) pollCursor(t); else lookTarget = 0;
  look += (lookTarget - look) * (1 - Math.exp(-dt / 260));
  if (t - lastLifeAt < 33) return;                          // 变换约 30fps 更新一次
  lastLifeAt = t; lifeOn = true;
  const calm = sleeping || CALM_POSES.includes(pose);
  const period = sleeping || pose === 'sleep' || pose === 'lie' ? 5200 : 3600;
  const b = Math.sin(t / period * Math.PI * 2);
  const depth = sleeping ? 0.016 : 0.011;
  const sway = calm ? 0.25 * Math.sin(t / 8100 * Math.PI * 2) : 0.55 * Math.sin(t / 7300 * Math.PI * 2) + 0.2 * Math.sin(t / 2900 * Math.PI * 2);
  const sc = cfg.scale || 1;
  sprite.style.transformOrigin = '50% 100%';
  sprite.style.transform = `translateX(calc(-50% + ${(look * 2.5 * sc).toFixed(2)}px)) rotate(${(sway + look * 1.4).toFixed(3)}deg) scale(${(1 - b * depth * 0.35).toFixed(4)}, ${(1 + b * depth).toFixed(4)})`;
}

let walkBobOn = false;
function walkBobStep() {
  // 走路时身体随步子起伏：两脚着地的帧（1、3）最低，换脚经过的帧（2、4）最高，帧与帧之间连续过渡
  const wt = walkTune();
  if (walking && pose === 'walk' && !dragging && !dock && wt.bob && !reduceMotion.matches) {
    const f = walkFrame + walkAnimT / wt.frameMs;
    // 4 帧：着地帧(0,2)最低；8 帧：下沉帧(1,5)最低、高点帧(3,7)最高
    const wave = imgs.walkNames.length === 8 ? (1 - Math.cos(Math.PI * (f - 1) / 2)) / 2 : (1 - Math.cos(Math.PI * f)) / 2;
    const up = wt.bob * BASE_H * (cfg.scale || 1) * wave;
    sprite.style.transformOrigin = '50% 100%';
    sprite.style.transform = `translateX(-50%) translateY(${(-up).toFixed(2)}px) scaleX(${facing < 0 ? -1 : 1})`;
    walkBobOn = true;
  } else if (walkBobOn) {
    walkBobOn = false;
    if (!dragging && !danced && !lifeOn) { sprite.style.transform = ''; sprite.style.transformOrigin = ''; }
  }
}

// ---------- 主循环 ----------
let lastT = now(), walkAnimT = 0;
let tilt = 0, tiltTarget = 0, tiltOn = false;
function loop() {
  const t = now(), dt = Math.min(50, t - lastT); lastT = t;
  if (!cfg) return;
  // 被拎起：姿势保持稳定，只随鼠标移动方向轻微倾斜
  if (dragging) {
    tiltTarget *= 0.9; tilt += (tiltTarget - tilt) * 0.25; tiltOn = true;
    sprite.style.transformOrigin = '50% 6%'; sprite.style.transform = `translateX(-50%) rotate(${tilt.toFixed(2)}deg) scaleX(${dragDir < 0 ? -1 : 1})`;
  } else if (tiltOn) { tiltOn = false; tilt = 0; tiltTarget = 0; sprite.style.transform = ''; sprite.style.transformOrigin = ''; }
  // 临时姿势到期
  if (glide) { stepGlide(t, dt); return; }                // 正在走到边缘 / 走回桌面：平滑移动，期间不做其他安排
  if (tempPose && busyUntil && t > busyUntil && !dragging && now() > ruaUntil) { tempPose = null; busyUntil = 0; setPose(restPose()); }
  // 落地
  if (cfg.gravity && !dock && !dragging && !down && winY < groundY() - 0.5) {
    fallV += 0.0016 * dt; winY = Math.min(groundY(), winY + fallV * dt); window.pet.setPos(winX, winY);
    if (winY >= groundY()) { setPose('idle'); bump(-1, 0); if (Math.random() < .5) say(pick(LINES.fall)); }
  }
  // 行走
  if (walking && !dragging) {
    const wt = walkTune(); const speed = wt.speed * (cfg.scale || 1) * dt; const dx = walking.targetX - winX;
    facing = dx >= 0 ? 1 : -1;
    if (Math.abs(dx) <= speed) { winX = walking.targetX; walking = null; setPose('idle'); nextDecision = t + rand(5000, 14000); }
    else { winX += Math.sign(dx) * speed; }
    window.pet.setPos(winX, winY);
    walkAnimT += dt; if (walkAnimT > wt.frameMs) { walkAnimT = Math.min(walkAnimT - wt.frameMs, wt.frameMs); walkFrame++; pose = 'walk'; render(); }
  }
  if (mediaPose || pose === 'listen_music' || pose === 'watch_video') syncMediaPose();
  danceStep(t, dt);
  lifeStep(t, dt);
  walkBobStep();
  // 自主行为
  if (dock && dockAuto && t > dockUntil && !chatOpen && !down) undock(false);
  const free = !agentPose && !dock && !dragging && !down && !chatOpen && !walking && !tempPose && !sleeping && pose === 'idle';
  if (free && t > nextDecision) {
    const r = Math.random(); const st = cfg.state;
    if (cfg.autoPeek && r < .1) dockTo(pick(['bottom', 'left', 'right', 'top']), true);
    else if (st.mood < 30 && imgs.hug && r < .6) { doAction(pick(['hug', 'sit']), false); nextDecision = t + rand(12000, 22000); }
    else if (st.mood > 85 && imgs.cheer && r < .3) { doAction('cheer', false); nextDecision = t + rand(10000, 18000); }
    else if (cfg.walk && r < .55) startWalk();
    else if (imgs.sit && r < .75) { doAction(pick(['sit', 'stretch', 'hug', 'drink']), false); nextDecision = t + rand(10000, 20000); }
    else { setPose(Math.random() < .3 ? 'talk' : 'idle', 1800); nextDecision = t + rand(6000, 14000); }
  }
  // 久不互动 -> 睡觉
  if (!agentPose && !mediaPose && !sleeping && !chatOpen && !walking && !dragging && t - lastInteract > (dock ? 2 : 5) * 60 * 1000) { sleepNow(); say('……zzz', 2500); }
  // 关怀
  if (t - lastCare > (cfg.careIntervalMin || 45) * 60 * 1000 && !chatOpen && !sleeping) { lastCare = t; careNow(); }
}
function startWalk() {
  const pad = (WIN_W - BASE_H * 0.55 * (cfg.scale || 1)) / 2;
  const minX = work.x - pad, maxX = work.x + work.width - WIN_W + pad;
  let tx = winX + rand(-700, 700); tx = Math.max(minX, Math.min(maxX, tx));
  if (Math.abs(tx - winX) < 120) tx = winX < (minX + maxX) / 2 ? Math.min(maxX, winX + 300) : Math.max(minX, winX - 300);
  walking = { targetX: tx }; pose = 'walk'; facing = tx >= winX ? 1 : -1; render();
}
function careNow() {
  const h = new Date().getHours();
  if (dock) { say(pick(['Te estoy mirando desde el borde.', '¿Querés tomar un poco de agua?']), 6000); return; }
  const line = (h >= 23 || h < 5) ? pick(CARE.night) : pick([...CARE.water, ...CARE.stretch, ...(h >= 11 && h < 14 ? CARE.meal : [])]);
  if (imgs.drink && /水|agua/i.test(line)) doAction('drink', true); else setPose('talk', 5000);
  say(line, 8000);
}

// ---------- 伙伴的提问 / 确认：在桌宠上弹出，带内容和选项，可直接点选 ----------
const askEl = $('#ask'); let askItems = [], askSig = '', askSel = {};
// 桌宠站在屏幕边缘时，窗口有一部分在屏幕外，居中的选项卡会被切掉：弹出时把窗口临时挪进屏幕，收起后挪回去
let askShift = 0;
function keepAskOnScreen(show) {
  if (!work) return;
  if (!show) { if (askShift) { winX += askShift; askShift = 0; window.pet.setPos(winX, winY); } return; }
  if (askShift) return;
  const cardL = winX + (WIN_W - 360) / 2, cardR = cardL + 360, M = 8;
  let shift = 0;
  if (cardR > work.x + work.width - M) shift = cardR - (work.x + work.width - M);
  else if (cardL < work.x + M) shift = cardL - (work.x + M);
  if (Math.abs(shift) >= 1) { askShift = Math.round(shift); winX -= askShift; window.pet.setPos(winX, winY); }
}
function placeAsk() {
  if (askEl.classList.contains('hidden')) return;
  const top = spriteTop();
  if (dock === 'top') { const r = sprite.getBoundingClientRect(); askEl.style.bottom = 'auto'; askEl.style.top = (r.bottom + 16) + 'px'; }
  else { askEl.style.top = 'auto'; askEl.style.bottom = Math.max(8, WIN_H - top + 14) + 'px'; }
  askEl.style.maxHeight = Math.max(160, Math.min(470, (dock === 'top' ? WIN_H - sprite.getBoundingClientRect().bottom - 24 : top - 24))) + 'px';
}
function askSend(it, payload) {
  askEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  window.pet.askAnswer({ ref: it.ref, companionId: it.companionId, ...payload }).then((r) => {
    if (r && r.ok) { askItems = askItems.filter((x) => x !== it); askSig = ''; drawAsk(); setPose('happy', 1500); }
    else { say((r && r.error) || 'No se pudo enviar; respondé desde Cindy.', 5000); drawAsk(true); }
  });
}
function mk(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function drawAsk(force) {
  const sig = JSON.stringify(askItems);
  if (!force && sig === askSig) return; askSig = sig;
  askEl.textContent = '';
  if (!askItems.length) { askEl.classList.add('hidden'); askSel = {}; keepAskOnScreen(false); return; }
  const it = askItems[0];
  keepAskOnScreen(true);
  askEl.classList.remove('hidden'); bubble.classList.add('hidden');
  walking = null; if (sleeping) wake(true); lastInteract = now();
  const k = it.companionId + '|' + it.ref; if (!askSel[k]) askSel = { [k]: it.questions ? it.questions.map(() => []) : [] };
  askEl.appendChild(mk('div', 'a-who', '«' + it.who + '» ' + (it.kind === 'question' ? 'quiere preguntarte:' : it.kind === 'plan' ? 'te pide que revises el plan:' : it.kind === 'permission' ? 'te pide que confirmes:' : 'necesita que te encargues:')));
  const toCindy = () => { const b = mk('button', '', 'Resolver en Cindy'); b.onclick = () => askSend(it, { open: true }); return b; };
  if (it.kind === 'question' && it.questions && it.questions.length) {
    const sel = askSel[k]; const quick = it.questions.length === 1 && !it.questions[0].multiSelect;
    it.questions.forEach((q, qi) => {
      askEl.appendChild(mk('div', 'a-q', (q.header ? '【' + q.header + '】' : '') + q.question));
      const box = mk('div', 'a-opts');
      q.options.forEach((o) => {
        const b = mk('button', sel[qi].includes(o.label) ? 'on' : '', o.label); if (o.description) b.appendChild(mk('small', '', o.description));
        b.onclick = () => {
          if (quick) return askSend(it, { answer: { kind: 'question', answers: [{ choices: [o.label] }] } });
          const cur = sel[qi]; const i = cur.indexOf(o.label);
          if (i >= 0) cur.splice(i, 1); else if (q.multiSelect) cur.push(o.label); else { cur.length = 0; cur.push(o.label); }
          drawAsk(true);
        };
        box.appendChild(b);
      });
      askEl.appendChild(box);
    });
    const row = mk('div', 'a-row');
    if (!quick) { const go = mk('button', 'a-go', 'Enviar'); go.disabled = !sel.every((c) => c.length); go.onclick = () => askSend(it, { answer: { kind: 'question', answers: sel.map((c) => ({ choices: c.slice() })) } }); row.appendChild(go); }
    row.appendChild(toCindy()); askEl.appendChild(row);
  } else if (it.kind === 'permission' || it.kind === 'plan') {
    if (it.title || it.tool) askEl.appendChild(mk('div', 'a-q', it.tool || it.title));
    if (it.body) askEl.appendChild(mk('div', 'a-body', it.body));
    const row = mk('div', 'a-row');
    if (it.allowHere) { const ok = mk('button', 'a-go', it.companionId === 'ui' ? 'Permitir una vez' : 'Permitir'); ok.onclick = () => askSend(it, { answer: { kind: it.kind, decision: 'allow' } }); row.appendChild(ok); }
    const no = mk('button', '', 'Rechazar'); no.onclick = () => askSend(it, { answer: { kind: it.kind, decision: 'deny' } }); row.appendChild(no);
    row.appendChild(toCindy()); askEl.appendChild(row);
    askEl.appendChild(mk('div', 'a-n', it.companionId === 'ui' ? 'Al tocar un botón, se toca por vos el botón correspondiente en Cindy.' : it.allowHere ? 'Después de tocar «Permitir», Cindy te va a mostrar otra confirmación; recién ahí se aplica.' : 'Esta solicitud es muy larga o de un tipo especial; solo se puede permitir desde Cindy.'));
  } else {
    askEl.appendChild(mk('div', 'a-q', it.title || 'Tenés una solicitud pendiente'));
    const row = mk('div', 'a-row'); row.appendChild(toCindy()); askEl.appendChild(row);
  }
  if (it.exp) askEl.appendChild(mk('div', 'a-n', 'Función experimental: «Leer y tocar la interfaz de Cindy» no fue probada en equipos reales con este sistema; si no funciona, resolvelo desde Cindy.'));
  if (it.stale) askEl.appendChild(mk('div', 'a-n', 'Esta solicitud no está en la pantalla actual de Cindy (capaz cambiaste de proyecto / conversación o la minimizaste). Al tocar un botón primero te lleva de vuelta.'));
  if (askItems.length > 1) askEl.appendChild(mk('div', 'a-n', 'Tenés ' + (askItems.length - 1) + ' solicitud(es) más esperando'));
  placeAsk();
}
onEvt('ask:update', (items) => { askItems = Array.isArray(items) ? items : []; drawAsk(); });

// ---------- 事件来源：菜单 / 外部 ----------
onEvt('menu:action', async (a, v) => {
  if (a === 'chat') openChat();
  else if (a === 'sleep') { if (sleeping) { wake(); syncAct('wake'); } else { sleepNow(); syncAct('sleep'); } }
  else if (a === 'outfit') { await setOutfit(v, true); }
  else if (a === 'outfit_quiet') { await setOutfit(v, false); }
  else if (a === 'role_quiet') { cfg = await window.pet.getConfig(); history.length = 0; $('#chat-role').textContent = 'Charlando con «' + activeRole().name + '»'; }
  else if (a === 'action') { lastInteract = now(); doAction(v); syncAct('action', v); }
  else if (a === 'action_quiet') { lastInteract = now(); doAction(v); }
  else if (a === 'scale') { await setScale(v); }
  else if (a === 'dock') { lastInteract = now(); wake(true); dockTo(v, false); }
  else if (a === 'walk') { cfg.walk = v; if (!v) walking = null; }
  else if (a === 'role') { cfg = await window.pet.getConfig(); history.length = 0; logEl.innerHTML = ''; setPose('talk', 3000); say('Ahora soy «' + activeRole().name + '».'); }
});
onEvt('pet:say', ({ text, mood }) => { wake(true); lastInteract = now(); reactMood(mood || 'talk', 6000); say(text, 9000); });
onEvt('update:available', (info) => { try { drawUpdateCard(info); } catch (e) { console.error(e); } });
onEvt('update:progress', (st) => { try { updProgress(st); } catch (e) { console.error(e); } });

// ---------- 更新提醒卡片：自动下载，进度实时刷新；下完后一键更新 ----------
// 卡片跟桌宠位置走（在头顶上方），而不是钉死在屏幕右下角，避免挡住桌宠本体
function updCardPos() {
  const top = spriteTop();
  const card = document.getElementById('upd-card');
  if (!card) return;
  // 默认在桌宠头顶上方；如果桌宠贴在屏幕底/被拖到屏幕外导致头顶超出窗口，则改贴窗口顶部，保证卡片始终可见
  const bottom = WIN_H - top + 14;
  if (bottom + 150 > WIN_H || top < 160) { card.style.bottom = 'auto'; card.style.top = '8px'; }
  else { card.style.top = 'auto'; card.style.bottom = bottom + 'px'; }
}
function drawUpdateCard(info) {
  const old = document.getElementById('upd-card'); if (old) old.remove();
  const card = mk('div', ''); card.id = 'upd-card';
  card.style.cssText = 'position:absolute;z-index:9999;display:flex;flex-direction:column;gap:6px;padding:10px 14px;border-radius:12px;background:rgba(40,44,74,.92);color:#fff;font-size:13px;width:230px;box-shadow:0 4px 16px rgba(0,0,0,.35);left:50%;transform:translateX(-50%);';
  const t = mk('div', '', `Hay una versión nueva de la mascota: v${info.latest} (actual: v${info.current})`);
  t.style.cssText = 'font-weight:600;';
  card.appendChild(t);
  // 进度条
  const barWrap = mk('div', ''); barWrap.style.cssText = 'height:6px;border-radius:3px;background:rgba(255,255,255,.15);overflow:hidden;';
  const bar = mk('div', ''); bar.id = 'upd-bar'; bar.style.cssText = 'height:100%;width:0%;background:#4f7cff;transition:width .3s;';
  barWrap.appendChild(bar); card.appendChild(barWrap);
  const stTxt = mk('div', '', 'Descargando…'); stTxt.id = 'upd-st'; stTxt.style.cssText = 'font-size:11px;opacity:.85;';
  card.appendChild(stTxt);
  const row = mk('div', ''); row.style.cssText = 'display:flex;gap:8px;';
  const mkBtn = (label, bg, cb) => { const b = mk('button', '', label); b.style.cssText = `flex:1;padding:4px 8px;border:0;border-radius:8px;background:${bg};color:#fff;font-size:12px;cursor:pointer;`; b.onclick = cb; return b; };
  const goBtn = mkBtn('Descargar', '#4f7cff', () => { window.pet.updateOpen(info.url); card.remove(); });
  goBtn.id = 'upd-go';
  row.appendChild(goBtn);
  row.appendChild(mkBtn('Omitir', 'rgba(255,255,255,.18)', () => { window.pet.updateSkip(info.latest); card.remove(); }));
  card.appendChild(row);
  const close = mk('div', '✕'); close.style.cssText = 'position:absolute;top:2px;right:6px;cursor:pointer;opacity:.6;font-size:11px;'; close.onclick = () => card.remove(); card.appendChild(close);
  document.body.appendChild(card);
  updCardPos();
  setTimeout(() => { if (card.isConnected) card.remove(); }, 60000);
}
function updProgress(st) {
  const bar = document.getElementById('upd-bar'), stEl = document.getElementById('upd-st'), card = document.getElementById('upd-card');
  if (!card) return;
  updCardPos();
  if (bar && st.pct != null) bar.style.width = Math.min(100, st.pct) + '%';
  if (stEl) {
    if (st.downloaded) stEl.textContent = 'Descarga completa, ya podés actualizar';
    else if (st.error) stEl.textContent = 'Falló la descarga: ' + st.error;
    else if (st.downloading) stEl.textContent = `Descargando ${st.pct}% (${Math.round((st.got||0)/1048576)} / ${Math.round((st.total||0)/1048576)} MB)`;
  }
  if (st.downloaded) {
    const go = document.getElementById('upd-go');
    if (go) { go.textContent = 'Actualizar ahora'; go.style.background = '#38b03a'; }
    go.onclick = async () => { go.textContent = 'Instalando…'; await window.pet.updateInstall(); };
    // 重置自动收起计时：下载完多给 5 分钟
    setTimeout(() => { if (card.isConnected) card.remove(); }, 300000);
  }
}
window.pet.on('win:height', (h) => { setWinH(h); window.pet.info().then((i) => { winX = i.bounds.x; winY = i.bounds.y; work = i.work; }).catch(() => {}); });
onEvt('config:changed', (c) => { const keep = cfg ? cfg.state : null; cfg = c; if (keep) cfg.state = { ...c.state, mood: keep.mood, energy: keep.energy }; render(); });
onEvt('state:changed', (st) => { if (!cfg) return; cfg.state = { ...st, mood: cfg.state.mood, energy: cfg.state.energy }; });

// ---------- 启动 ----------
(async function init() {
  cfg = await window.pet.getConfig();
  await setOutfit(cfg.outfit || 'default', false);
  const info = await window.pet.info(); winX = info.bounds.x; winY = info.bounds.y; work = info.work;
  setWinH(info.winH);
  readyResolve();                                  // 素材与位置都就绪，放行排队中的事件
  window.pet.getAgent().then((a) => { if (a && a.state && a.state !== 'idle') onAgent(a); }).catch(() => {});
  window.pet.getMedia().then((m) => { if (m && m.kind) applyMedia(m.kind, false); }).catch(() => {});
  window.pet.ignore(true); ignoring = true;
  window.pet.getAsks().then((a) => { askItems = a || []; drawAsk(); }).catch(() => {});
  if (cfg.dock) dockTo(cfg.dock, false);
  setTimeout(() => { setPose('talk', 4500); say(timeGreeting(), 6000); }, 600);
  setInterval(loop, 16);
})();
