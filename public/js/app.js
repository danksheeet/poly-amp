// Оболочка приложения: разделы Play и Tabs, тюнер, подключение звука, индикаторы, метроном.
import { engine, isNative } from './engine.js';
import { store } from './store.js';
import { describeBlock } from './rig/info.js';
import { smoothMeter } from './meter.js';
import { createChain } from './chain.js';
import { START_CHAIN } from './blocks.js';
import { createSettings } from './settings.js';
import { createTone3000 } from './tone3000.js';
import { createRig } from './modes/rig.js';
import { createTuner } from './modes/tuner.js';
import { createTabs } from './modes/tabs.js';

const $ = (id) => document.getElementById(id);
document.documentElement.classList.toggle('is-native', isNative);

// ошибки интерфейса — в журнал программы crash.log (не больше 20 за запуск), чтобы к отчёту об ошибке было что приложить
if (isNative) {
  let logged = 0;
  const logError = (text) => {
    if (/ResizeObserver loop/.test(text) || logged++ >= 20) return; // безобидное предупреждение браузера
    engine.logError(text);
  };
  window.addEventListener('error', (e) =>
    logError(`${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}${e.error?.stack ? '\n' + e.error.stack : ''}`));
  window.addEventListener('unhandledrejection', (e) =>
    logError('unhandled rejection: ' + ((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
}

// цепочка блоков; при первом запуске — стартовая цепочка из встроенных блоков (звучит сразу)
const chain = createChain(engine, store, START_CHAIN);
const deps = { engine, store, chain };
deps.t3k = createTone3000($('t3k'), deps);

// ---------- разделы: Play (цепочка звука) и Tabs ----------
const views = {
  play: createRig($('view-play'), deps),
  tabs: createTabs($('view-tabs'), deps),
};
const areaButtons = [...document.querySelectorAll('[data-area]')]; // один ряд разделов: Play · Tabs
let current = null;

function closeHeaderPanels() {
  if (!mPop.hidden) setMetroPop(false);
  if (!mixPop.hidden) setMix(false);
  if (loadPop.matches(':popover-open')) loadPop.hidePopover();
}

function show(id) {
  closeHeaderPanels();
  if (!views[id]) id = isNative ? 'play' : 'tabs';
  current = id;
  document.documentElement.dataset.view = id; // по нему «Play» и табы растягиваются на всё окно
  // у табов свой клик метронома, нижней панели там нет — общий метроном не должен тикать невидимым
  if (id === 'tabs') {
    if (engine.metro.running) $('mToggle').click();
  }
  // сначала выключаем остальные экраны, потом включаем нужный: общие ресурсы (спектр для аккордов) не выключатся соседом
  for (const k in views) {
    $('view-' + k).hidden = k !== id;
    if (k !== id) views[k].setActive(false);
  }
  views[id].setActive(true);
  for (const b of areaButtons) b.setAttribute('aria-pressed', b.dataset.area === id);
  store.set('view', id);
}
for (const b of areaButtons) b.addEventListener('click', () => show(b.dataset.area));

// ---------- тюнер: открывается поверх любой области ----------
const tuner = createTuner($('tunerBody'), deps);
const tunerModal = $('tunerModal');
function setTuner(open) {
  if (open) closeHeaderPanels();
  tunerModal.hidden = !open;
  tuner.setActive(open);
  $('tunerBtn').setAttribute('aria-pressed', open);
}
$('tunerBtn').addEventListener('click', () => setTuner(tunerModal.hidden));
$('tunerClose').addEventListener('click', () => setTuner(false));
tunerModal.addEventListener('pointerdown', (e) => e.target === tunerModal && setTuner(false));
document.addEventListener('keydown', (e) => e.key === 'Escape' && !tunerModal.hidden && setTuner(false));

// ---------- поддержать автора: звезда на GitHub, криптоадреса с копированием ----------
const supportModal = $('supportModal');
function setSupport(open) {
  if (open) closeHeaderPanels();
  supportModal.hidden = !open;
  $('supportBtn').setAttribute('aria-pressed', open);
}
$('supportBtn').addEventListener('click', () => setSupport(supportModal.hidden));
$('supportClose').addEventListener('click', () => setSupport(false));
supportModal.addEventListener('pointerdown', (e) => e.target === supportModal && setSupport(false));
document.addEventListener('keydown', (e) => e.key === 'Escape' && !supportModal.hidden && setSupport(false));
// журнал ошибок копирует сама программа: текст может быть длинным, а буфер обмена браузера просит разрешения
if (isNative) {
  const logBtn = $('copyLog');
  logBtn.addEventListener('click', () => engine.copyCrashLog());
  engine.on('crashLogCopied', (ok) => {
    logBtn.textContent = ok ? 'Copied' : 'No errors logged';
    clearTimeout(logBtn.resetTimer);
    logBtn.resetTimer = setTimeout(() => (logBtn.textContent = 'Copy the error log'), 2400);
  });
}
supportModal.addEventListener('click', async (e) => {
  const link = e.target.closest('[data-link]');
  if (link) {
    e.preventDefault();
    // в приложении ссылку открывает системный браузер (адреса разрешены в MainForm.IsHelpUrl)
    if (isNative) engine.openUrl(link.dataset.link);
    else window.open(link.dataset.link, '_blank', 'noopener');
    return;
  }
  const btn = e.target.closest('.sp-copy');
  if (!btn) return;
  const code = btn.parentElement.querySelector('code');
  const text = code.textContent.trim();
  // сначала синхронно, прямо внутри клика: так работает без запросов разрешений; потом — через буфер обмена браузера
  let ok = copyNow(text);
  // Буфер обмена браузера — только после настоящего клика: без него WebView2 спрашивает
  // «Сайт lad.example хочет просматривать буфер обмена» (так бывает, когда кнопку нажимает скрипт).
  if (!ok && navigator.clipboard && navigator.userActivation?.isActive !== false) {
    try {
      await Promise.race([navigator.clipboard.writeText(text), new Promise((_, fail) => setTimeout(fail, 1200))]);
      ok = true;
    } catch {}
  }
  if (!ok) {
    // скопировать не дали — выделяем адрес, чтобы скопировать его самому
    const range = document.createRange();
    range.selectNodeContents(code);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  btn.textContent = ok ? 'Copied' : 'Press Ctrl+C';
  btn.classList.toggle('is-done', ok);
  clearTimeout(btn.resetTimer);
  btn.resetTimer = setTimeout(() => {
    btn.textContent = 'Copy';
    btn.classList.remove('is-done');
  }, ok ? 1600 : 4000);
});
function copyNow(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {}
  area.remove();
  return ok;
}

// ---------- мастер-громкость и микшер: в шапке, видны на всех экранах ----------
const master = $('master');
const msVol = $('msVol');
const msMute = $('msMute');
const msOpen = $('msOpen');
const mixPop = $('mixPop');
const dbText = (v) => {
  const a = Math.abs(v);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + (a % 1 ? a.toFixed(1) : a) + ' dB';
};
// ползунки в dB идут шагом 0.1 (плавно), а около 0 dB ручка прилипает к нулю
const snapDb = (v) => (Math.abs(v) <= 0.4 ? 0 : Math.round(v * 10) / 10);
// громкость табов живёт у табов (сохраняется в их настройках), остальное — общие уровни движка
const MIX = [
  { name: 'Master', hint: 'everything', level: 'master.level', mute: 'master.mute' },
  { name: 'Guitar', hint: 'the sound chain', level: 'out.level', mute: 'out.mute', native: true },
  { name: 'Metronome', hint: 'and reference notes', level: 'synth.level', scale: 100, native: true },
  { name: 'Tabs', hint: 'the tab player', tabs: true },
];
const mixRows = [];
for (const r of MIX) {
  if (r.native && !isNative) continue;
  const row = document.createElement('div');
  row.className = 'mix-row';
  const label = document.createElement('div');
  label.className = 'mix-name';
  label.innerHTML = `<b>${r.name}</b><small>${r.hint}</small>`;
  const mute = document.createElement('button');
  mute.className = 'mix-mute';
  if (r.mute) {
    mute.innerHTML = msMute.innerHTML;
    mute.setAttribute('aria-label', 'Mute: ' + r.name);
    mute.title = 'Mute: ' + r.name;
    mute.addEventListener('click', () => chain.setGlobal(r.mute, chain.global(r.mute) > 0.5 ? 0 : 1, 'mix'));
  } else {
    // кнопки нет, но место в сетке остаётся — ползунки всех строк стоят ровно
    mute.style.visibility = 'hidden';
    mute.tabIndex = -1;
    mute.setAttribute('aria-hidden', 'true');
  }
  const input = document.createElement('input');
  input.type = 'range';
  input.className = 'range-fill';
  const pct = !!(r.tabs || r.scale);
  Object.assign(input, pct ? { min: 0, max: 100, step: 1 } : { min: -40, max: 6, step: 0.1 });
  input.setAttribute('aria-label', r.name + ' volume');
  const home = pct ? (r.tabs ? 100 : 80) : 0; // двойной клик возвращает сюда
  input.title = `Double-click: ${pct ? home + '%' : '0 dB'}`;
  const setRow = (v) => {
    if (r.tabs) views.tabs.setVolume(v);
    else chain.setGlobal(r.level, r.scale ? v / r.scale : v, 'mix');
    syncMix();
  };
  input.addEventListener('input', () => setRow(pct ? +input.value : snapDb(+input.value)));
  input.addEventListener('dblclick', () => setRow(home));
  const out = document.createElement('output');
  row.append(label, mute, input, out);
  $('mixRows').append(row);
  mixRows.push({ r, row, mute, input, out });
}
// у ползунков громкости дорожка слева от ручки залита цветом (--v в style.css)
function fillRange(i) { i.style.setProperty('--v', ((i.value - i.min) / (i.max - i.min)) * 100 + '%'); }
function syncMix() {
  for (const { r, row, mute, input, out } of mixRows) {
    const v = r.tabs ? views.tabs.volume : chain.global(r.level) * (r.scale || 1);
    const muted = !!r.mute && chain.global(r.mute) > 0.5;
    input.value = v;
    fillRange(input);
    out.textContent = muted ? 'Muted' : r.tabs || r.scale ? Math.round(v) + '%' : dbText(v);
    row.classList.toggle('is-muted', muted);
    mute.setAttribute('aria-pressed', muted);
  }
  const muted = chain.global('master.mute') > 0.5;
  msVol.value = chain.global('master.level');
  fillRange(msVol);
  $('msVal').textContent = muted ? 'Muted' : dbText(chain.global('master.level'));
  master.classList.toggle('is-muted', muted);
  msMute.setAttribute('aria-pressed', muted);
  msMute.title = (muted ? 'Turn the sound back on' : 'Mute all sound') + ' (0)';
}
function setMaster(v) {
  chain.setGlobal('master.level', v, 'master');
  if (chain.global('master.mute') > 0.5) chain.setGlobal('master.mute', 0, 'master'); // повёл ползунок — значит, хочет слышать
  syncMix(); // ручка встаёт на итоговое значение (прилипла к 0 dB — тоже)
}
msVol.addEventListener('input', () => setMaster(snapDb(+msVol.value)));
msVol.addEventListener('dblclick', () => setMaster(0));
msVol.title = 'Master volume: everything the app plays (double-click: 0 dB)';
msMute.addEventListener('click', toggleMasterMute);
function toggleMasterMute() {
  chain.setGlobal('master.mute', chain.global('master.mute') > 0.5 ? 0 : 1, 'master');
}
chain.on((what) => what === 'global' && syncMix());
function setMix(open) {
  if (open) closeHeaderPanels();
  mixPop.hidden = !open;
  msOpen.setAttribute('aria-expanded', open);
  if (open) syncMix(); // громкость табов могли поменять на их экране
}
msOpen.addEventListener('click', () => setMix(mixPop.hidden));
document.addEventListener('pointerdown', (e) => !mixPop.hidden && !master.contains(e.target) && setMix(false));
document.addEventListener('keydown', (e) => e.key === 'Escape' && !mixPop.hidden && setMix(false));
let clipUntil = 0;
syncMix();

// ---------- горячие клавиши ----------
const keysModal = $('keysModal');
function setKeys(open) {
  if (open) closeHeaderPanels();
  keysModal.hidden = !open;
  $('keysBtn').setAttribute('aria-pressed', open);
}
$('keysBtn').addEventListener('click', () => setKeys(keysModal.hidden));
$('keysClose').addEventListener('click', () => setKeys(false));
keysModal.addEventListener('pointerdown', (e) => e.target === keysModal && setKeys(false));
document.addEventListener('keydown', (e) => e.key === 'Escape' && !keysModal.hidden && setKeys(false));

// Клавишу узнаём по физической кнопке (e.code), а не по букве: на русской раскладке L — это «д».
const CODES = { Space: 'space', ArrowLeft: 'left', ArrowRight: 'right', Home: 'home', F1: 'f1', Minus: '-', NumpadSubtract: '-', Equal: '+', NumpadAdd: '+', Comma: ',', Slash: '/' };
const KEYS = { ' ': 'space', ArrowLeft: 'left', ArrowRight: 'right', Home: 'home', F1: 'f1', '-': '-', '+': '+', '=': '+', ',': ',', '/': '/' };
function combo(e) {
  if (e.altKey || e.metaKey) return null;
  let k;
  if (e.key === '?') k = '?'; // где бы «?» ни был на раскладке (на русской — Shift+7)
  else if (e.code) k = CODES[e.code] || (/^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : /^(Digit|Numpad)\d$/.test(e.code) ? e.code.slice(-1) : null);
  else k = KEYS[e.key] || (/^[a-z0-9]$/i.test(e.key) ? e.key.toLowerCase() : null); // без кода клавиши (экранная клавиатура) — по символу
  if (k === '/') k = e.shiftKey ? '?' : null;
  if (!k) return null;
  return (e.ctrlKey ? 'ctrl+' : '') + k;
}
// Пришёл на кнопку клавишей Tab — пробел нажимает её. Кликнул мышью — пробел снова «Играть», а не повторный клик.
let keyboardFocus = false;
window.addEventListener('pointerdown', () => (keyboardFocus = false), true);
const CONTROL = 'button, a[href], input, [role="slider"], [role="button"], [tabindex]:not([tabindex="-1"])';

window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Tab') keyboardFocus = true;
    if (e.isComposing) return;
    const k = combo(e);
    if (!k) return;
    const t = e.target instanceof Element ? e.target : document.body;
    if (k==='ctrl+f' && !document.querySelector('.modal-backdrop:not([hidden])')) {
      if (current==='play') views.play.search();
      else views.tabs.search();
      e.preventDefault();
      return;
    }
    // в полях ввода клавиши — для текста
    if (t.closest('textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (t.matches('input') && !/^(range|checkbox|radio|button)$/.test(t.type)) return;
    if (k === 'left' || k === 'right' || k === 'home') {
      // ручки забирают стрелки всегда (иначе после поворота ручки стрелка перелистнёт такт в табах);
      // обычный ползунок — только если на него пришли с клавиатуры: подвинул мастер мышью — стрелки снова листают такты
      if (t.closest('[role="slider"]')) return;
      if (t.matches('input[type="range"]') && keyboardFocus) return;
    }
    if (k === 'space' && keyboardFocus && t !== document.body && t.closest(CONTROL)) return;
    const modal = document.querySelector('.modal-backdrop:not([hidden])');
    if (modal) {
      // поверх открытого окна — только закрыть его той же клавишей
      if (modal === tunerModal && k === 't') setTuner(false);
      else if (modal === keysModal && (k === '?' || k === 'f1')) setKeys(false);
      else return;
    } else if (!globalKey(k, e) && !views[current].onKey?.(k, e)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation(); // обработчики на самих кнопках и плитках этот пробел уже не получат
  },
  true
);

function globalKey(k, e) {
  switch (k) {
    case '?':
    case 'f1':
      setKeys(true);
      return true;
    case 't':
      if (!e.repeat) setTuner(true);
      return true;
    case '0':
      if (!e.repeat) toggleMasterMute();
      return true;
    case 'ctrl+1':
      show('play');
      return true;
    case 'ctrl+2':
      show('tabs');
      return true;
    case 'ctrl+,':
      if (!settings) return false;
      closeHeaderPanels();
      settings.open();
      return true;
    case 'g':
      if (!isNative) return false;
      if (!e.repeat) chain.setGlobal('out.mute', chain.global('out.mute') > 0.5 ? 0 : 1, 'key');
      return true;
  }
  if (current === 'tabs') return false; // у табов свой клик метронома и своя скорость
  switch (k) {
    case 'm':
      if (!e.repeat) mToggle.click();
      return true;
    case '-':
      setBpm(metro.bpm - 5);
      return true;
    case '+':
      setBpm(metro.bpm + 5);
      return true;
  }
  return false;
}

// ---------- индикаторы входа ----------
const meterFill = $('meterFill');
// полоска уровня входа: сразу на пик, вниз плавно, не чаще 30 раз в секунду (иначе дрожит)
const showLevel = smoothMeter((v) => (meterFill.style.transform = `scaleX(${v})`), { fall: 0.5 });

const cpuValue = $('audioCpu').querySelector('b');
const loadPop = $('loadPop');
let profile;
// Худшие буферы за последние 3 с (замер приходит 4 раза в секунду): треск дают одиночные долгие буферы,
// а их среднее почти не видно.
const peaks = [];
function renderLoad() {
  const a = engine.audio;
  if (!a.open || !loadPop.matches(':popover-open')) return;
  $('loadDevice').textContent = a.driver;
  $('loadDevice').title = a.driver;
  const list = $('loadRows');
  if (!profile) {
    $('loadTime').textContent = 'Measuring audio processing time...';
    $('loadTotal').textContent = '';
    list.replaceChildren();
    return;
  }
  const { cpu, costs } = profile;
  const budget = 1000 * a.bufferSize / a.sampleRate;
  $('loadTotal').textContent = Math.round(cpu * 100) + '%';
  $('loadTotal').classList.toggle('over', cpu >= 1);
  $('loadTime').textContent = (cpu * budget).toFixed(2) + ' ms of ' + budget.toFixed(2) + ' ms per buffer';
  const peak = Math.max(cpu, ...peaks);
  $('loadPeak').textContent = 'Slowest buffer in 3 s: ' + (peak * budget).toFixed(2) + ' ms' +
    (peak >= 1 ? ' · over budget, the sound may crackle' : '');
  $('loadPeak').classList.toggle('over', peak >= 1);
  const rows = chain.blocks().map((b, i) => ({
    order: i,
    index: String(i + 1).padStart(2, '0'),
    name: describeBlock(b, engine).title,
    cost: costs.get(b.id) || 0,
    off: !b.on || views.play.bypass
  }));
  const other = Math.max(0, cpu - rows.reduce((sum, r) => sum + r.cost, 0));
  rows.push({ order: rows.length, index: '', name: 'Mix & audio I/O', cost: other });
  // по показанной доле (0.1%), при равенстве — в порядке цепочки, чтобы строки не прыгали при каждом обновлении
  const shown = (r) => Math.round(r.cost * 1000);
  rows.sort((a, b) => shown(b) - shown(a) || a.order - b.order);
  const fragment = document.createDocumentFragment();
  for (const { index, name, cost, off } of rows) {
    const row = document.createElement('div');
    row.innerHTML = '<small></small><span></span><i></i><b></b>';
    row.children[0].textContent = index;
    row.children[1].textContent = name;
    row.title = name + ' - ' + (cost * budget).toFixed(3) + ' ms';
    row.style.setProperty('--share', Math.min(100, cost * 100) + '%');
    row.lastChild.textContent = off ? 'Off' : (cost * 100).toFixed(1) + '%';
    fragment.append(row);
  }
  list.replaceChildren(fragment);
}
engine.on('frame', (frame) => {
  showLevel(frame.level);
  // выход у самого верха (работает ограничитель) — мастер подсвечивается красным
  const m = engine.meters;
  if (isNative && m) {
    if (m.profile) {
      profile = { cpu: m.cpu, costs: new Map(m.profile) };
      peaks.push(m.cpuPeak);
      if (peaks.length > 12) peaks.shift();
      cpuValue.textContent = Math.round(m.cpu * 100);
      renderLoad();
    }
    if (m.outPk > 0.97) clipUntil = performance.now() + 1200;
    master.classList.toggle('is-hot', performance.now() < clipUntil);
  }
});

const notice = $('notice');
const errorBox = $('error');
let settings = null; // окно настроек звука — только в приложении

if (isNative) setupNative();
else setupWeb();

// ---------- приложение: звук через ASIO ----------
function setupNative() {
  settings = createSettings($('settings'), deps);
  const chip = $('audioChip');
  const format = $('audioFormat');
  const latency = $('audioLatency');
  chip.hidden = false;
  chip.addEventListener('click', () => {
    setMix(false);
    setMetroPop(false);
    if (!engine.audio.open) settings.open();
  });
  loadPop.addEventListener('toggle', renderLoad);
  $('loadSettings').onclick = () => {
    loadPop.hidePopover();
    settings.open();
  };
  notice.querySelector('div').textContent = 'Check the driver in Audio settings (Ctrl+,).';
  notice.hidden = true;

  engine.on('state', () => {
    const a = engine.audio;
    if (a.open) {
      const lat = ((a.inputLatency + a.outputLatency) / a.sampleRate) * 1000;
      format.textContent = `${a.sampleRate / 1000} kHz · ${a.bufferSize} samples`;
      latency.textContent = a.driver === 'WASAPI Shared' ? 'Shared' : `${lat.toFixed(1)} ms`;
      chip.title = `${a.driver} - Audio CPU breakdown`;
      chip.setAttribute('popovertarget', 'loadPop');
      chain.sync();
    } else {
      profile = null;
      peaks.length = 0;
      cpuValue.textContent = '0';
      loadPop.hidePopover();
      chip.removeAttribute('popovertarget');
      format.textContent = '';
      latency.textContent = a.switching ? 'Switching…' : a.error ? 'Audio error' : 'Audio off';
      chip.title = 'Set up audio (Ctrl+,)';
    }
    $('audioCpu').hidden = !a.open;
    chip.querySelector('.dot').classList.toggle('off', !a.open);
    chip.classList.toggle('is-error', !!a.error);
    chip.setAttribute('aria-label', chip.title);
    notice.hidden = a.open || !a.error;
    errorBox.hidden = !a.error;
    errorBox.textContent = a.error || '';
  });

  // громкость клика и нот-подсказок — в окошке метронома; громкость и mute гитары — в микшере мастера
  const mVol = $('mVol');
  mVol.value = chain.global('synth.level') * 100;
  const showLevel = () => { $('mLevel').value = mVol.value + '%'; fillRange(mVol); };
  showLevel();
  mVol.addEventListener('input', () => {
    showLevel();
    chain.setGlobal('synth.level', mVol.value / 100, 'metro');
  });
  chain.on((what, d) => {
    if (what === 'global' && d.name === 'synth.level' && d.source !== 'metro') {
      mVol.value = d.value * 100;
      showLevel();
    }
  });

  engine.start();
}

// ---------- браузер: звук через Web Audio ----------
function setupWeb() {
  const connectBtn = $('connectBtn');
  const deviceSelect = $('deviceSelect');
  const channelSeg = $('channelSeg');
  const monitorGroup = $('monitorGroup');
  $('dock').hidden = false; // в браузере внизу остаётся мониторинг гитары
  const monOn = $('monOn');
  const monTone = $('monTone');
  const monVol = $('monVol');
  connectBtn.hidden = false;
  monitorGroup.hidden = false;
  engine.channelMode = store.get('channel', '1');

  const ERRORS = {
    NotAllowedError:
      'The browser denied access to the audio input. Allow the microphone for this site (the icon left of the address bar) and press “Connect guitar” again.',
    NotFoundError: 'No audio input found. Check that the interface is connected over USB and visible to the system.',
    NotReadableError:
      'The input is busy in another program. Close your DAW or any other app using the interface and try again.',
    NotSupportedError: 'This browser can’t use audio input. Open the app in Chrome or Edge at http://localhost.',
  };

  async function connect(deviceId) {
    errorBox.hidden = true;
    connectBtn.disabled = true;
    connectBtn.textContent = 'Connecting…';
    try {
      await engine.connectInput(deviceId ?? store.get('device', null));
      store.set('device', engine.deviceId);
    } catch (err) {
      errorBox.textContent = ERRORS[err.name] || `Couldn’t connect the input: ${err.message || err.name}`;
      errorBox.hidden = false;
    } finally {
      connectBtn.disabled = false;
      connectBtn.textContent = 'Connect guitar';
    }
    syncInput();
  }

  async function syncInput() {
    const on = engine.connected;
    connectBtn.hidden = on;
    notice.hidden = on;
    deviceSelect.hidden = !on;
    channelSeg.hidden = !(on && engine.inputChannels >= 2);
    for (const b of channelSeg.children) b.setAttribute('aria-pressed', b.dataset.v === engine.channelMode);
    monitorGroup.classList.toggle('is-disabled', !on);
    monOn.disabled = !on;
    if (!on && monOn.checked) {
      monOn.checked = false;
      engine.setMonitor({ on: false });
    }
    if (!on) return;
    const inputs = await engine.listInputs();
    deviceSelect.replaceChildren(
      ...inputs.map((d, i) => {
        const o = document.createElement('option');
        o.value = d.deviceId;
        o.textContent = d.label || `Input ${i + 1}`;
        return o;
      })
    );
    if (inputs.some((d) => d.deviceId === engine.deviceId)) deviceSelect.value = engine.deviceId;
  }

  connectBtn.addEventListener('click', () => connect());
  deviceSelect.addEventListener('change', () => connect(deviceSelect.value));
  channelSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    engine.setChannelMode(b.dataset.v);
    store.set('channel', b.dataset.v);
    syncInput();
  });
  engine.on('state', syncInput);
  navigator.mediaDevices?.addEventListener?.('devicechange', () => engine.connected && syncInput());

  // мониторинг (простой; настоящий усилитель — в приложении)
  const syncTone = () => {
    for (const b of monTone.children) b.setAttribute('aria-pressed', b.dataset.v === engine.monitor.tone);
  };
  monOn.addEventListener('change', () => {
    engine.ensure();
    engine.setMonitor({ on: monOn.checked });
  });
  monTone.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    engine.monitor.tone = b.dataset.v;
    store.set('tone', b.dataset.v);
    if (engine.ctx) engine.applyMonitor();
    syncTone();
  });
  monVol.addEventListener('input', () => {
    engine.monitor.volume = monVol.value / 100;
    if (engine.ctx) engine.applyMonitor();
  });
  engine.monitor.tone = store.get('tone', 'clean');
  syncTone();
  syncInput();
}

// ---------- метроном ----------
const metro = engine.metro;
const mToggle = $('mToggle');
const mBeats = $('mBeats');
const mBpm = $('mBpm');
const mRange = $('mRange');
const mSig = $('mSig');
const tempoField = $('mBpmBig');

function setBpm(v) {
  metro.bpm = Math.max(40, Math.min(220, Math.round(v)));
  mBpm.textContent = metro.bpm;
  tempoField.value = metro.bpm;
  mRange.value = metro.bpm;
  fillRange(mRange);
  mRange.setAttribute('aria-valuetext', metro.bpm + ' BPM');
  store.set('bpm', metro.bpm);
  if (metro.running) metro.apply();
}
function setBeats(n) {
  metro.beats = n;
  for (const button of mSig.children) button.setAttribute('aria-pressed', +button.dataset.beats === n);
  $('mSigLabel').textContent = n === 6 ? '6/8' : n + '/4';
  mBeats.replaceChildren(...Array.from({ length: n }, () => document.createElement('i')));
  store.set('beats', n);
  if (metro.running) metro.apply();
}
metro.onBeat = (b) => {
  const dot = mBeats.children[b];
  if (!dot) return;
  for (const beat of mBeats.children) beat.classList.toggle('on', beat === dot);
  dot.classList.toggle('first', b === 0);
};
mToggle.addEventListener('click', () => {
  if (metro.running) metro.stop();
  else metro.start();
  $('mRun').textContent = metro.running ? 'Stop' : 'Start';
  mToggle.setAttribute('aria-pressed', metro.running);
  mToggle.title = (metro.running ? 'Stop' : 'Start') + ' the metronome (M)';
  if (!metro.running) for (const beat of mBeats.children) beat.classList.remove('on');
  mToggle.setAttribute('aria-label', metro.running ? 'Stop the metronome' : 'Start the metronome');
  $('metroTop').classList.toggle('is-on', metro.running);
});
// окошко с темпом, размером и Tap — под кнопкой метронома в шапке
const mPop = $('mPop');
function setMetroPop(open) {
  if (open) closeHeaderPanels();
  if (!open && document.activeElement === tempoField) tempoField.blur();
  mPop.hidden = !open;
  $('mOpen').setAttribute('aria-expanded', open);
}
$('mOpen').addEventListener('click', () => setMetroPop(mPop.hidden));
document.addEventListener('pointerdown', (e) => !mPop.hidden && !$('metroTop').contains(e.target) && setMetroPop(false));
function closeMetro() {
  setMetroPop(false);
  $('mOpen').focus();
}
$('mClose').onclick = closeMetro;
$('mRun').onclick = () => mToggle.click();
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !mPop.hidden) closeMetro();
});
function applyTempo() {
  const v = tempoField.value.trim();
  if (/^[0-9]+$/.test(v) && +v !== metro.bpm) setBpm(+v);
  else tempoField.value = metro.bpm;
}
tempoField.onfocus = () => tempoField.select();
tempoField.onblur = applyTempo;
tempoField.onkeydown = e => {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    applyTempo();
    setBpm(metro.bpm + (e.key === 'ArrowUp' ? 1 : -1));
    tempoField.select();
    return;
  }
  if (e.key === 'Enter' || e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') tempoField.value = metro.bpm;
    else applyTempo();
    mRange.focus();
  }
};
$('mMinus').addEventListener('click', () => setBpm(metro.bpm - 5));
$('mPlus').addEventListener('click', () => setBpm(metro.bpm + 5));
mRange.addEventListener('input', () => setBpm(+mRange.value));
mSig.addEventListener('click', e => {
  const button = e.target.closest('[data-beats]');
  if (button) setBeats(+button.dataset.beats);
});
$('mTap').addEventListener('click', () => {
  const bpm = metro.tap();
  if (bpm) setBpm(bpm);
});
setBpm(store.get('bpm', 90));
setBeats(store.get('beats', 4));

// Keep keyboard navigation inside the visible dialog and return it to the opener.
const focusables = 'button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]';
const dialogControls = modal => [...modal.querySelectorAll(focusables)].filter(el=>el.getClientRects().length);
let previousControl = null;
function rememberControl(e) {
  if (!(e.target instanceof Element) || e.target.closest('.modal-backdrop')) return;
  const control = e.target.closest(focusables);
  if (control?.getClientRects().length) previousControl = control;
}
document.addEventListener('click',rememberControl,true);
document.addEventListener('focusin',rememberControl);
for (const modal of document.querySelectorAll('.modal-backdrop')) {
  new MutationObserver(()=>{
    if (!modal.hidden) {
      if (!modal.contains(document.activeElement)) {
        if (document.activeElement.matches(focusables)) previousControl = document.activeElement;
        dialogControls(modal)[0]?.focus({preventScroll:true});
      }
    } else if (!document.querySelector('.modal-backdrop:not([hidden])') &&
      (modal.contains(document.activeElement) || document.activeElement===document.body)) {
      previousControl?.focus({preventScroll:true});
    }
  }).observe(modal,{attributes:true,attributeFilter:['hidden']});
}
document.addEventListener('keydown',e=>{
  if (e.key !== 'Tab') return;
  const modal = document.querySelector('.modal-backdrop:not([hidden])');
  if (!modal) return;
  const controls = dialogControls(modal);
  if (!controls.length) return;
  const first = controls[0], last = controls.at(-1);
  if (!modal.contains(e.target) || e.target === (e.shiftKey ? first : last)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
},true);

// ---------- старт ----------
show(store.get('view', isNative ? 'play' : 'tabs'));

window.lad = { engine, metro, chain, t3k: deps.t3k, rig: views.play, tabs: views.tabs }; // для отладки и самопроверки
