// Табы: файлы Guitar Pro (GP3–GP8, GPX) и MusicXML читает, рисует и проигрывает alphaTab.
// У каждой дорожки — своя громкость, «заглушить» и «соло»; внизу можно открыть гриф с текущими нотами.
import { icon } from '../icons.js';
import { Fretboard } from '../fretboard.js';
import { createTabLibrary, parseName } from './tablib.js';
import { setTabReverb } from './tabreverb.js';

const VENDOR = 'vendor/alphatab/';
const ACCEPT = '.gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.mxl,.xml';
const MAX_RECENT = 12;
const UNLOAD_MS = 3 * 60 * 1000;
const SPEEDS = [25, 50, 60, 75, 90, 100, 110, 125];
const ZOOMS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];
const FRETS = 24;

// Пример-упражнение (своё, в формате alphaTex): пентатоника, аккорды, арпеджио — гитара и бас
const DEMO = `\\title "Poly Amp warm-up"
\\subtitle "pentatonic · chords · arpeggios"
\\tempo 84
.
\\track "Guitar"
\\instrument 27
\\staff {tabs}
\\tuning e4 b3 g3 d3 a2 e2
:8 5.6 8.6 5.5 7.5 5.4 7.4 5.3 7.3 | 5.2 8.2 5.1 8.1 5.1 8.2 5.2 7.3 |
:4 (0.5 2.4 2.3 1.2 0.1) (0.5 2.4 2.3 1.2 0.1) (3.5 2.4 0.3 1.2 0.1) (3.5 2.4 0.3 1.2 0.1) |
(3.6 2.5 0.4 0.3 0.2 3.1) (3.6 2.5 0.4 0.3 0.2 3.1) (0.6 2.5 2.4 0.3 0.2 0.1) (0.6 2.5 2.4 0.3 0.2 0.1) |
:8 0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 | 3.5 2.4 0.3 1.2 0.1 1.2 0.3 2.4 |
:8 7.3 5.3 7.4 5.4 :4 7.5 5.5 | :2 (0.5 2.4 2.3 1.2 0.1) :2 r |
\\track "Bass"
\\instrument 33
\\staff {tabs}
\\tuning g2 d2 a1 e1
:4 5.4 5.4 5.4 5.4 | 5.4 5.4 3.4 3.4 |
5.4 5.4 3.3 3.3 | 3.4 3.4 0.4 0.4 |
5.4 5.4 5.4 5.4 | 3.3 3.3 3.3 3.3 |
5.4 5.4 3.4 3.4 | :2 5.4 :2 r |`;

let loading = null;
/** alphaTab грузим только при первом открытии вкладки — это 1,2 МБ скрипта. */
function loadAlphaTab() {
  if (window.alphaTab) return Promise.resolve(window.alphaTab);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = VENDOR + 'alphaTab.js';
    s.onload = () => (window.alphaTab ? resolve(window.alphaTab) : reject(new Error('alphaTab failed to load')));
    s.onerror = () => reject(new Error('alphaTab file not found'));
    document.head.append(s);
  });
  return loading;
}

// ---------- недавние файлы: хранятся в IndexedDB, чтобы открывать без поиска на диске ----------
function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('polyamp-tabs', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'name' });
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close();
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
  });
}
async function dbAll() {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      // Keep only metadata in JS, never all 12 Guitar Pro files at once.
      const req = db.transaction('files').objectStore('files').openCursor();
      db.close();
      const list = [];
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return resolve(list.sort((a, b) => b.opened - a.opened));
        const { name, opened } = cursor.value;
        list.push({ name, opened });
        cursor.continue();
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}
async function dbPut(name, data) {
  try {
    const db = await openDb();
    const all = await dbAll();
    const tx = db.transaction('files', 'readwrite');
    const st = tx.objectStore('files');
    db.close();
    st.put({ name, data, opened: Date.now() });
    for (const old of all.filter((x) => x.name !== name).slice(MAX_RECENT - 1)) st.delete(old.name);
    await new Promise((r) => (tx.oncomplete = tx.onerror = r));
  } catch {}
}
async function dbDelete(name) {
  try {
    const db = await openDb();
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(name);
    db.close();
    await new Promise((r) => (tx.oncomplete = tx.onerror = r));
  } catch {}
}
async function dbGet(name) {
  try {
    const db = await openDb();
    const req = db.transaction('files').objectStore('files').get(name);
    db.close();
    return await new Promise(resolve => {
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

/** Что за инструмент у дорожки: значок и подпись по номеру программы General MIDI. */
function instrument(t) {
  if (t.isPercussion) return { icon: 'drums', label: 'drums' };
  const p = t.playbackInfo?.program ?? 25;
  const guitars = ['acoustic, nylon', 'acoustic', 'electric, jazz', 'electric, clean', 'electric, muted', 'electric, overdrive', 'electric, distortion', 'harmonics'];
  if (p >= 24 && p <= 31) return { icon: 'guitar', label: 'guitar · ' + guitars[p - 24] };
  if (p >= 32 && p <= 39) return { icon: 'bass', label: 'bass' };
  if (p <= 23 || (p >= 80 && p <= 103)) return { icon: 'keys', label: p >= 80 ? 'synth' : 'keys' };
  if (p >= 52 && p <= 54) return { icon: 'voice', label: 'voice' };
  if (p >= 40 && p <= 55) return { icon: 'strings', label: 'strings' };
  return { icon: 'note', label: 'winds and other' };
}


export function createTabs(root, { engine, store, chain }) {

  root.innerHTML = `
    <div class="tb-shell">
    <aside class="tb-lib" data-ref="lib" aria-label="Tab library"></aside>
    <div class="tb">
      <div class="tb-head">
        <button class="ib tb-libbtn" data-ref="libBtn" aria-pressed="false" title="Show the library: tabs from your folder and recent files" aria-label="Show the library">${icon('library')}</button>
        <input type="file" accept="${ACCEPT}" data-ref="input" hidden>

        <div class="tb-transport" data-ref="transport" hidden>
          <button class="ib" data-ref="rewind" title="Back to start (Home)" aria-label="Back to start">${icon('rewind')}</button>
          <button class="ib ib-play" data-ref="start" aria-label="Play" title="Play (Space)">${icon('play')}</button>
          <button class="ib tb-fav" data-ref="fav" aria-pressed="false" hidden title="Add to Favorites" aria-label="Favorite">${icon('star')}</button>
          <button class="tb-chip tb-arm" data-ref="arm" aria-pressed="false">${icon('guitar')}<span>Start on input</span></button>
          <div class="tb-time">
            <span data-ref="time">0:00</span>
            <div class="tb-progress" data-ref="progress" title="Seek. ← / → — a bar back or forward"><i data-ref="bar"></i></div>
            <span data-ref="total">0:00</span>
          </div>
          <button class="tb-chip" data-ref="speedBtn" title="Speed (− / +)" aria-haspopup="true">${icon('speed')}<span data-ref="speedOut"></span></button>
          <button class="ib ib-lbl" data-ref="loop" aria-pressed="false" title="Loop: repeat over and over. Select bars with the mouse to loop only them (L)">${icon('loop')}<span>Loop</span></button>
          <button class="ib" data-ref="volBtn" title="Tab volume and reverb" aria-haspopup="true"></button>
          <button class="ib" data-ref="more" aria-expanded="false" aria-label="More controls" title="More controls">•••</button>
        </div>
      </div>
      <div hidden><div class="tb-options" data-ref="options">
        <button class="ib" data-ref="open" title="Open a Guitar Pro or MusicXML file (Ctrl+O)">${icon('folder')} Open file…<kbd>Ctrl+O</kbd></button>
        <hr>
        <button class="ib" data-ref="countIn" aria-pressed="false" title="Count-in bar before playback (C)">${icon('countIn')}<span>Count-in</span><kbd>C</kbd></button>
        <button class="ib" data-ref="metro" aria-pressed="false" title="Metronome click (M)">${icon('metronome')} Metronome<kbd>M</kbd></button>
        <button class="ib" data-ref="profile" aria-pressed="false" title="Show notation above the tab (N)" aria-label="Notation above the tab">${icon('staff')} Notation<kbd>N</kbd></button>
        <div>Zoom <button class="ib" data-ref="zoomOut" title="Smaller (Ctrl+−)" aria-label="Smaller">${icon('zoomOut')}</button>
        <button class="ib" data-ref="zoomIn" title="Larger (Ctrl++)" aria-label="Larger">${icon('zoomIn')}</button></div>
        <button class="ib" data-ref="fretBtn" aria-pressed="false" title="Fretboard with the notes that sound (F)" aria-label="Fretboard">${icon('fretboard')} Fretboard<kbd>F</kbd></button>
      </div></div>

      <div class="tb-tracks" data-ref="tracks" hidden>
        <div class="trk-list" data-ref="trkList" role="group" aria-label="Tracks"></div>
        <button class="ib ib-lbl trk-mix" data-ref="mixBtn" aria-haspopup="true" title="Mixer: volume, mute and solo for each track">${icon('sliders')}<span>Mixer</span></button>
      </div>

      <div class="notice notice-error" data-ref="error" hidden></div>

      <div class="tb-score" data-ref="scroll">
        <div class="tb-empty" data-ref="empty">
          <div class="tb-drop">
            <div class="tb-print" aria-hidden="true">
              <svg viewBox="0 0 220 180" fill="currentColor">
                <g stroke="currentColor" stroke-width="1.5">
                  ${Array.from({length:6},(_,i)=>`<path d="M36 ${20+i*28}H216"/>`).join('')}
                </g>
                <g font-family="Arial, sans-serif" font-size="36" font-weight="700" text-anchor="middle">
                  <text x="16" y="61">T</text><text x="16" y="103">A</text><text x="16" y="145">B</text>
                </g>
                <g font-family="Arial, sans-serif" font-size="23" font-weight="700" text-anchor="middle" fill="var(--ink)" stroke="var(--bg)" stroke-width="8" paint-order="stroke">
                  <text x="58" y="168">0</text><text x="95" y="140">2</text><text x="132" y="112">2</text>
                  <text x="169" y="84">0</text><text x="202" y="56">0</text>
                </g>
              </svg>
            </div>
            <div class="tb-intro">
              <small>Guitar Pro / MusicXML</small>
              <h3>Pick a song</h3>
              <p>Drag a tab here or choose one from your library.</p>
              <div class="tb-drop-actions">
                <button class="btn btn-primary btn-lg" data-ref="open2">${icon('folder')} Open file</button>
                <button class="btn btn-lg" data-ref="demo">${icon('play')} Example exercise</button>
                <button class="btn btn-lg tb-libopen" data-ref="libOpen" title="Show the library: tabs from your folder and recent files">${icon('library')} Library</button>
              </div>
            </div>
          </div>
        </div>
        <div class="tb-paper" data-ref="paper" hidden>
          <header class="tb-heading" data-ref="heading">
            <h2><span data-ref="scoreTitle"></span> <span data-ref="scoreArtist"></span></h2>
            <div data-ref="part"></div>
          </header>
          <div class="tb-at" data-ref="at"></div>
        </div>
        <div class="tb-loading" data-ref="loading" hidden>Loading…</div>
      </div>

      <div class="tb-fret" data-ref="fret" hidden></div>
      <div class="tb-pop" data-ref="pop" hidden></div>
      <div class="tb-toast" data-ref="toast" role="status" hidden></div>
    </div>
    </div>`;
  const ref = {};
  for (const n of root.querySelectorAll('[data-ref]')) ref[n.dataset.ref] = n;
  const tb = root.querySelector('.tb');
  const shell = root.querySelector('.tb-shell');
  // высота строки дорожек (у длинной песни кнопки переносятся на вторую строку): лист под ней короче на столько же
  new ResizeObserver(() => tb.style.setProperty('--trk-h', (ref.tracks.hidden ? 0 : ref.tracks.offsetHeight) + 'px')).observe(ref.tracks);

  const opts = Object.assign(
    { volume: 70, speed: 100, loop: false, metro: false, countIn: false, profile: 'tab', zoom: 1, fret: false, lib: engine.isNative, reverb: 40 },
    store.get('tabs.opts', {})
  );
  // настройки прошлых версий с 3D-режимом: его вид, уровень и спрятанная на время библиотека
  if (opts.libBack) opts.lib = true;
  for (const k of ['mode', 'view', 'level', 'libBack']) delete opts[k];
  const saveOpts = () => store.set('tabs.opts', opts);
  setTabReverb(opts.reverb / 100);

  let AT = null;
  let api = null;
  let score = null;
  let track = null;
  let fileName = null;
  let fileKey = null;
  let fileTitle = null; // название для заголовка, если в самом файле его нет // ключ настроек песни (дорожка, микшер): путь в библиотеке или имя файла
  let ready = false; // звук загружен, можно играть
  let playing = false;
  let active = false;
  let unloadTimer, suspended, restoring, source, pendingSource;
  let scrollTop = 0;
  // A restored viewport may be several systems away from the paused cursor.
  // Ignore automatic scrolling from late layout passes until the user interacts.
  let keepViewport = false;
  const releaseViewport = () => { keepViewport = false; };
  root.addEventListener('pointerdown', releaseViewport, true);
  document.addEventListener('keydown', releaseViewport, true);
  ref.scroll.addEventListener('scroll', () => {
    if (active && !restoring) scrollTop = ref.scroll.scrollTop;
  });
  let endTime = 0;
  let mix = { vol: {}, mute: {}, solo: {} }; // по номеру дорожки
  const unmutedForSolo = new Set(); // дорожки, с которых быстрое соло сняло mute (вернём, когда соло снимут)
  const songKey = () => fileKey || fileName || 'demo';

  // ---------- сообщения ----------
  function showError(text) {
    ref.error.hidden = !text;
    ref.error.textContent = text || '';
  }
  function setLoading(on, text = 'Loading…') {
    if (on) cancelArm();
    ref.loading.hidden = !on;
    ref.loading.textContent = text;
  }

  // ---------- всплывающие панели (недавние, дорожки, скорость, громкость) ----------
  let popFor = null;
  function openPop(anchor, build) {
    if (popFor === anchor) return closePop();
    closePop();
    popFor = anchor;
    ref.pop.replaceChildren();
    // окно одно на все кнопки: убираем ширину и место прошлого окна (раньше после «громкости» микшер сжимался до 280 px)
    ref.pop.className = 'tb-pop';
    ref.pop.style.left = '0px';
    build(ref.pop);
    ref.pop.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    placePop();
  }
  function placePop() {
    if (!popFor) return;
    const tr = tb.getBoundingClientRect();
    const ar = popFor.getBoundingClientRect();
    const w = ref.pop.offsetWidth;
    ref.pop.style.left = Math.max(0, Math.min(tr.width - w, ar.left - tr.left + ar.width / 2 - w / 2)) + 'px';
    const available = Math.min(innerHeight, tr.bottom) - ar.bottom - 16;
    ref.pop.style.maxHeight = Math.max(120, available) + 'px';
    const top = Math.min(ar.bottom + 8, innerHeight - ref.pop.offsetHeight - 8);
    ref.pop.style.top = top - tr.top + 'px';
  }
  new ResizeObserver(placePop).observe(tb);
  function closePop() {
    if (ref.pop.contains(document.activeElement)) popFor?.focus({preventScroll:true});
    popFor?.setAttribute('aria-expanded', 'false');
    popFor = null;
    ref.pop.hidden = true;
  }
  document.addEventListener('pointerdown', (e) => {
    if (popFor && !ref.pop.contains(e.target) && !popFor.contains(e.target)) closePop();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && popFor && closePop());

  // ---------- alphaTab ----------
  let apiPromise = null;
  function ensureApi() {
    // одна загрузка на всех: вызовы во время загрузки ждут ту же самую
    apiPromise ??= createApi().catch((e) => {
      apiPromise = null;
      throw e;
    });
    return apiPromise;
  }
  async function createApi() {
    if (api) return api;
    setLoading(true, 'Loading the tab module…');
    try {
      AT = await loadAlphaTab();
    } catch (e) {
      setLoading(false);
      showError('Couldn’t load the tab module: ' + e.message);
      throw e;
    }
    const base = new URL(VENDOR, location.href).href;
    // надписи листа (название, строй, темп, обозначения) alphaTab набирает Georgia с засечками — переводим их на шрифт
    // приложения. Цифры табулатуры (Arial) не трогаем: по их размерам ставятся отметки попаданий и промахов.
    const appFonts = (a) => {
      const res = a.settings.display.resources;
      const seen = new Set();
      const fix = (f) => {
        if (!f || typeof f !== 'object' || seen.has(f)) return;
        seen.add(f);
        if ((f.families || []).some((x) => /georgia/i.test(x))) f.families = ['Segoe UI Variable Text', 'Segoe UI', 'sans-serif'];
      };
      for (const f of res.elementFonts?.values?.() || []) fix(f);
      for (const k of ['copyrightFont', 'titleFont', 'subTitleFont', 'wordsFont', 'effectFont', 'fingeringFont', 'inlineFingeringFont', 'markerFont', 'directionsFont']) {
        try { fix(res[k]); } catch {}
      }
      // Заголовок с выбранной партией рисуем один раз над листом.
      for (const field of ['ScoreTitle','ScoreSubTitle','ScoreArtist']) {
        a.settings.notation.elements.set(AT.NotationElement[field],false);
      }
      a.updateSettings();
    };
    api = new AT.AlphaTabApi(ref.at, {
      core: { fontDirectory: base + 'font/', scriptFile: base + 'alphaTab.js', includeNoteBounds: false },
      display: {
        staveProfile: profileValue(),
        scale: opts.zoom,
        layoutMode: AT.LayoutMode.Page,
        // Zürich: мягкий контраст нот и линеек
        resources: {
          mainGlyphColor: '#e3e7e8',
          secondaryGlyphColor: '#97a39f',
          scoreInfoColor: '#e3e7e8',
          staffLineColor: '#515c5c',
          barSeparatorColor: '#73807d',
          barNumberColor: '#94daf8',
        },
      },
      player: {
        enablePlayer: true,
        playerMode: AT.PlayerMode.EnabledSynthesizer,
        soundFont: base + 'soundfont/poly-amp.sf2',
        scrollElement: ref.scroll,
        scrollOffsetY: -40,
        enableCursor: true,
        enableAnimatedBeatCursor: true,
        enableElementHighlighting: true,
        enableUserInteraction: true,
        enablePlaybackRangeSelection: true,
      },
    });
    appFonts(api);
    // На первой строке нот лист прокручиваем в самый верх: заголовок песни остаётся целиком в кадре.
    // alphaTab сам прибавляет к прокрутке высоту всего, что над нотами (заголовок тоже), поэтому
    // вычитать её из scrollOffsetY нельзя — так заголовок уезжал наполовину или целиком.
    const ui = api.uiFacade;
    const session = api;
    const scrollToY = ui.scrollToY.bind(ui);
    ui.scrollToY = (el, y, speed) => {
      if (session !== api || keepViewport) return;
      const first = api.boundsLookup?.staffSystems?.[0];
      if (first && el?.element === ref.scroll) {
        const top = ui.getOffset(el, api.container).y + first.realBounds.y + api.settings.player.scrollOffsetY;
        if (y <= top + 1) y = 0;
      }
      scrollToY(el, y, speed);
    };
    setLoading(false);
    api.scoreLoaded.on(onScore);
    let rendered = false;
    function restorePosition() {
      if (!restoring || !rendered || !ready || !score || api !== session) return;
      const { range, time, top } = restoring;
      restoring = null;
      keepViewport = true;
      ui.stopScrolling(ui.getScrollContainer());
      if (range) api.playbackRange = range;
      // Avoid accumulating rounding errors from tick -> time -> tick on every restore.
      api.timePosition = time;
      ref.scroll.scrollTop = scrollTop = top;
    }
    api.postRenderFinished.on(() => {
      if (api !== session) return;
      rendered = true;
      setLoading(false);
      restorePosition();
    });
    api.playerReady.on(() => {
      if (api !== session) return;
      ready = true;
      applyPlayer();
      applyMix();
      restorePosition();
      syncTransport();
    });
    api.playerStateChanged.on((e) => {
      if (api !== session) return;
      playing = e.state === 1;
      if (playing) {
        releaseViewport();
        cancelArm();
      } else fretAtCursor();
      syncTransport();
    });
    // позиция приходит десятки раз в секунду — страницу трогаем, только когда цифра или полоса правда изменились
    let shown = { time: '', total: '', bar: '' };
    api.playerPositionChanged.on((e) => {
      if (api !== session) return;
      endTime = e.endTime;
      const time = clock(e.currentTime);
      const total = clock(e.endTime);
      const bar = (e.endTime ? Math.min(1, e.currentTime / e.endTime) : 0).toFixed(3);
      if (time !== shown.time) ref.time.textContent = shown.time = time;
      if (total !== shown.total) ref.total.textContent = shown.total = total;
      if (bar !== shown.bar) ref.bar.style.transform = `scaleX(${(shown.bar = bar)})`;
      if (!playing) fretAtCursor(e.currentTick);
    });
    api.playedBeatChanged.on(onPlayedBeat);
    // какие дорожки сейчас звучат: alphaTab сообщает о каждой сыгранной ноте, синхронно со звуком
    api.midiEventsPlayedFilter = [AT.midi.MidiEventType.NoteOn];
    api.midiEventsPlayed.on(onNotesPlayed);
    // звук готов один раз на всё время, а разметка долей по времени — заново для каждой песни
    api.midiLoaded.on(() => {
      applyMix();
    });
    api.error.on((e) => {
      if (api !== session) return;
      if (!score) ref.empty.hidden = false;
      restoring = pendingSource = null;
      setLoading(false);
      showError(friendlyError(e?.message || String(e)));
    });
    return api;
  }

  /** Есть ли у дорожки табулатура: у клавишных и ударных её нет — их показываем нотами. */
  const hasTab = (tr) => !!tr && tr.staves.some((s) => s.showTablature && !s.isPercussion);
  const profileValue = () =>
    track && !hasTab(track) ? AT.StaveProfile.Default : opts.profile === 'both' ? AT.StaveProfile.ScoreTab : AT.StaveProfile.Tab;

  /** Ошибки разбора — по-человечески: что случилось и что можно сделать. */
  function friendlyError(msg) {
    if (/safety threshold|end of data|unexpected end|unsupported format|no reader/i.test(msg))
      return 'Couldn’t parse the file: it seems to be damaged or saved in a format variant the tab module doesn’t understand. ' +
        'If the song has another version (.gp or .gpx), open that one, or re-save the file in Guitar Pro.';
    return 'Couldn’t show the tab: ' + msg;
  }

  // мастер-громкость из шапки действует и на табы (они звучат через Windows, а не через ASIO)
  const masterGain = () =>
    !chain ? 1 : chain.global('master.mute') > 0.5 ? 0 : Math.min(2, Math.pow(10, chain.global('master.level') / 20));
  chain?.on((what, d) => what === 'global' && d.name.startsWith('master.') && applyPlayer());
  function setVolume(v) {
    opts.volume = Math.max(0, Math.min(100, Math.round(v)));
    saveOpts();
    applyPlayer();
    syncTransport();
  }

  function applyPlayer() {
    if (!api) return;
    // скорость — только если изменилась: alphaTab при каждой записи скорости перематывает на то же место,
    // и звучащие ноты обрываются (громкость, петля и клик во время игры давали заикание)
    if (Math.abs(api.playbackSpeed - opts.speed / 100) > 1e-6) api.playbackSpeed = opts.speed / 100;
    api.masterVolume = (opts.volume / 100) * masterGain();
    api.isLooping = opts.loop;
    api.metronomeVolume = opts.metro ? 1 : 0;
    api.countInVolume = opts.countIn ? 1 : 0;
  }

  // ---------- микшер дорожек ----------
  function loadMix() {
    const m = store.get('tabs.mix.' + songKey(), null);
    mix = { vol: { ...(m?.vol || {}) }, mute: { ...(m?.mute || {}) }, solo: { ...(m?.solo || {}) } };
    unmutedForSolo.clear();
    for (const i of m?.restoreMute || []) if (mix.solo[i] && !mix.mute[i]) unmutedForSolo.add(i);
  }
  const saveMix = () => store.set('tabs.mix.' + songKey(), {...mix,restoreMute:[...unmutedForSolo]});
  // ---------- индикаторы: какие дорожки сейчас играют ----------
  // На каждую ноту дорожки — вспышка по её громкости, дальше плавно гаснет (половина за 320 мс):
  // в быстром риффе полоска держится, а не мигает на каждой ноте.
  // Заглушённые и выключенные соло дорожки вспыхивают серым: играют, но не слышны.
  // Animate the actual bars on the compositor. The cursor keeps the display's
  // native refresh rate without polling every chip on every animation frame.
  const levels = new Map();
  const audible = (i) => !mix.mute[i] && (!Object.values(mix.solo).some(Boolean) || !!mix.solo[i]);
  const currentLevel = (i, now) => {
    const hit = levels.get(i);
    return hit ? hit.level * 2 ** ((hit.time - now) / 320) : 0;
  };
  function pulse(node, level, previous = 0) {
    if (!node || level < .02) return;
    const bar = node.querySelector('.trk-lvl i, .mx-meter i');
    bar.getAnimations().forEach(a => a.cancel());
    const frames = [previous, level, level / 2, level / 4, level / 8, level / 16, 0];
    bar.animate(frames.map((v, i) => ({
      transform: 'scaleY(' + v + ')',
      offset: i ? (50 + (i - 1) * 320) / 1650 : 0,
    })), 1650);
    node.style.setProperty('--lvl', level.toFixed(2));
    clearTimeout(node.fade);
    node.fade = setTimeout(() => node.style.removeProperty('--lvl'), 320);
  }
  function onNotesPlayed(e) {
    if (!active) return;
    const hits = new Map();
    for (const ev of e.events) {
      if (ev.type !== 128) continue;
      const strength = .35 + .65 * ((ev.noteVelocity || 0) / 127);
      hits.set(ev.track, Math.max(hits.get(ev.track) || 0, strength));
    }
    const now = performance.now();
    for (const [i, strength] of hits) {
      const previous = currentLevel(i, now);
      const level = Math.max(previous, strength);
      levels.set(i, { level, time: now });
      pulse(ref.trkList.children[i], level, previous);
      if (popFor === ref.mixBtn) pulse(ref.pop.querySelector('[data-meter="' + i + '"]'), level, previous);
    }
  }

  function applyMix() {
    if (!api || !score) return;
    score.tracks.forEach((t, i) => {
      api.changeTrackVolume([t], mix.vol[i] ?? 1);
      api.changeTrackMute([t], !!mix.mute[i]);
      api.changeTrackSolo([t], !!mix.solo[i]);
    });
  }
  let saveMixTimer = 0;
  function setMix(kind, i, value) {
    mix[kind][i] = value;
    if (kind === 'vol') {
      // ползунок шлёт значение на каждый пиксель: меняем громкость одной дорожки, а сохраняем, когда рука остановится
      if (api && score?.tracks[i]) api.changeTrackVolume([score.tracks[i]], value);
      clearTimeout(saveMixTimer);
      saveMixTimer = setTimeout(saveMix, 300);
      return;
    }
    if (kind === 'mute') {
      unmutedForSolo.delete(i);
      if (value) mix.solo[i] = false;
    } // mute поставили руками — больше не трогаем
    saveMix();
    applyMix();
    renderTrackStrip();
  }
  /**
   * Быстрое соло с плитки над табом: клик — слышна только эта дорожка (прочие соло снимаются),
   * Ctrl+клик — добавить к уже включённым, повторный клик — снова все дорожки.
   * Заглушённую дорожку соло на время включает: иначе соло дало бы тишину.
   */
  function soloTrack(i, add = false) {
    const on = !mix.solo[i];
    if (on && !add) for (const k of Object.keys(mix.solo)) mix.solo[k] = false;
    mix.solo[i] = on;
    if (on && mix.mute[i]) {
      mix.mute[i] = false;
      unmutedForSolo.add(i);
    }
    restoreSoloMutes();
    saveMix();
    applyMix();
    renderTrackStrip();
  }
  /** Соло снято — возвращаем mute дорожкам, с которых его снимали ради соло. */
  function restoreSoloMutes() {
    for (const k of [...unmutedForSolo]) {
      if (mix.solo[k]) continue;
      mix.mute[k] = true;
      unmutedForSolo.delete(k);
    }
  }

  // ---------- строка дорожек над табом: переключение одним кликом ----------
  // В файлах Songsterr имя дорожки — «Музыкант | Инструмент | Партия» («Kirk Hammett | Fender … | Lead Guitar»),
  // в Guitar Pro часто «Музыкант (Партия)» («Keith Scott (Lead Guitar)»): на кнопку берём партию, полное имя — в подсказку.
  const ROLE = /guitar|gtr|bass|drum|perc|vocal|voice|vox|choir|key|piano|organ|synth|string|violin|cello|brass|horn|trumpet|sax|flute|lead|rhythm|clean|acoustic|solo|effect|fx|delay|reverb|noise|pad|harmon/i;
  // «Guitar 1 (Lead)» — уже инструмент, а не музыкант: такое имя не делим (слова целиком, иначе «Mickey» = «key»)
  const INSTRUMENT = /\b(guitars?|gtrs?|bass|drums?|perc\w*|vocals?|voice|keys|keyboards?|piano|organ|synth\w*|strings?)\b/i;
  function nameParts(name) {
    const n = (name || '').trim();
    if (n.includes('|')) return n.split('|').map((s) => s.trim()).filter(Boolean);
    const m = /^(.+?)\s*\(([^()]+)\)$/.exec(n);
    if (m && ROLE.test(m[2]) && !INSTRUMENT.test(m[1])) return [m[1].trim(), m[2].trim()];
    return n ? [n] : [];
  }
  function shortNames(tracks) {
    const parts = tracks.map((t) => nameParts(t.name));
    const names = tracks.map((t, i) => {
      const p = parts[i];
      if (!p.length) return `Track ${i + 1}`;
      if (p.length < 2) return p[0];
      const roles = p.slice(1).filter((s) => ROLE.test(s));
      return roles.length ? roles[roles.length - 1] : p[p.length - 1];
    });
    // одинаковые партии различаем по музыканту, иначе по номеру
    const count = (n) => names.filter((x) => x === n).length;
    const base = [...names];
    return base.map((n, i) => {
      if (count(n) < 2) return n;
      const who = parts[i].length > 1 ? parts[i][0].split(/\s+/)[0] : '';
      const named = who ? `${n} · ${who}` : '';
      return named && base.filter((x, j) => x === n && (parts[j][0] || '').split(/\s+/)[0] === who).length < 2 ? named : `${n} ${i + 1}`;
    });
  }

  function renderTrackStrip() {
    if (!score || !track) return;
    const short = shortNames(score.tracks);
    const soloOn = Object.values(mix.solo).some(Boolean);
    const chips = score.tracks.map((t, i) => {
      const inst = instrument(t);
      // плитка из двух кнопок: слева — показать дорожку, справа — быстрое соло
      const chip = el('div', 'trk' + (t === track ? ' is-active' : ''));
      chip.dataset.meter = i;
      chip.classList.toggle('is-muted', !!mix.mute[i]);
      chip.classList.toggle('is-silent', !audible(i));
      chip.classList.toggle('is-solo', !!mix.solo[i]);
      const b = el('button', 'trk-main');
      b.setAttribute('aria-pressed', t === track);
      b.innerHTML = `<span class="trk-lvl"><i></i></span>${icon(inst.icon, 'trk-ic')}`;
      b.append(el('span', 'trk-name', short[i]));
      const state = mix.mute[i] ? ' · muted' : soloOn && !mix.solo[i] ? ' · silent: another track is soloed' : '';
      b.title = `${t.name || `Track ${i + 1}`}\n${inst.label}${state}${t === track ? '\nOn screen now' : '\nClick to show and play this track'}`;
      b.addEventListener('click', () => {
        if (t !== track) selectTrack(i, true);
      });
      const s = el('button', 'trk-btn trk-s', 'S');
      s.setAttribute('aria-pressed', !!mix.solo[i]);
      s.setAttribute('aria-label', 'Solo: ' + short[i]);
      s.title = mix.solo[i] ? 'Solo is on: click to hear all tracks again' : 'Solo: hear only this track\nCtrl+click: add it to the tracks already soloed';
      s.addEventListener('click', (e) => soloTrack(i, e.ctrlKey || e.metaKey || e.shiftKey));
      const m = el('button', 'trk-btn trk-m', 'M');
      m.setAttribute('aria-pressed', !!mix.mute[i]);
      m.setAttribute('aria-label', 'Mute: ' + short[i]);
      m.title = mix.mute[i] ? 'Muted: click to hear the track again' : 'Mute the track';
      m.addEventListener('click', () => setMix('mute', i, !mix.mute[i]));
      // у единственной дорожки соло ничего не меняет — остаётся только M
      if (score.tracks.length > 1) chip.append(b, s, m);
      else chip.append(b, m);
      return chip;
    });
    const focused = document.activeElement;
    const index = focused.closest('.trk')?.dataset.meter;
    ref.trkList.replaceChildren(...chips);
    chips.forEach((chip,i) => pulse(chip, currentLevel(i, performance.now())));
    // у одной дорожки микшер повторял бы Tab volume и кнопку M на плитке
    ref.mixBtn.hidden = score.tracks.length < 2;
    if (index != null) chips[index]?.querySelector(focused.matches('.trk-btn') ? '.' + focused.classList[1] : '.trk-main')?.focus({preventScroll:true});
    const selected = chips[index ?? track.index];
    const list = ref.trkList;
    if (selected && (list.scrollHeight > list.clientHeight || list.scrollWidth > list.clientWidth))
      selected.scrollIntoView({block:'nearest',inline:'nearest'});
    syncStripEdges();
  }
  // В низком окне плитки идут одной строкой с прокруткой вбок: колесо листает её,
  // а края гаснут, пока за ними есть дорожки
  function syncStripEdges() {
    const l = ref.trkList;
    const over = l.scrollWidth > l.clientWidth + 1;
    l.classList.toggle('is-clipped', over && l.scrollLeft + l.clientWidth < l.scrollWidth - 1);
    l.classList.toggle('is-scrolled', over && l.scrollLeft > 1);
  }
  ref.trkList.addEventListener('scroll', syncStripEdges, { passive: true });
  new ResizeObserver(syncStripEdges).observe(ref.trkList);
  ref.trkList.addEventListener('wheel', (e) => {
    const l = ref.trkList;
    if (l.scrollWidth <= l.clientWidth + 1 || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    e.preventDefault();
    l.scrollLeft += e.deltaY;
  }, { passive: false });

  function buildMixer(box) {
    box.classList.add('tb-mixer');
    const status = el('p','tb-pop-note','Solo is on. Other tracks are silent.');
    const syncRows = [];
    function syncMixer() {
      status.hidden = !Object.values(mix.solo).some(Boolean);
      for (const sync of syncRows) sync();
    }
    const head = el('div', 'tb-pop-head');
    head.append(el('b', '', 'Mixer'), el('small', '', 'Volume, mute and solo for each track. Click a name to show and play it.'));
    box.append(head);
    const short = shortNames(score.tracks);
    score.tracks.forEach((t, i) => {
      const inst = instrument(t);
      const row = el('div', 'mx-row' + (t === track ? ' is-active' : ''));
      row.dataset.meter = i;
      const lvl = el('span', 'mx-meter');
      lvl.append(el('i'));
      lvl.title = 'Lights up while this track plays (grey — playing but muted)';
      const pick = el('button', 'mx-pick');
      pick.innerHTML = icon(inst.icon);
      const txt = el('span', 'mx-txt');
      // как на кнопках над табом: партия крупно, музыкант и инструмент мелко, полное имя — в подсказке
      const parts = nameParts(t.name);
      const who = parts.length > 1 ? parts[0] : '';
      txt.append(el('b', '', short[i]), el('small', '', who ? `${who} · ${inst.label}` : inst.label));
      pick.append(txt);
      pick.title = (t.name ? t.name + '\n' : '') + (t === track ? 'This track is on screen' : 'Show and play this track');
      pick.addEventListener('click', () => {
        closePop();
        if (t !== track) selectTrack(i, true);
      });
      // S и M — буквами, как на плитках над табом
      const mute = el('button', 'ib ib-sm mx-mute', 'M');
      mute.setAttribute('aria-label', 'Mute: ' + short[i]);
      const syncMute = () => {
        mute.setAttribute('aria-pressed', !!mix.mute[i]);
        mute.title = mix.mute[i] ? 'Unmute the track' : 'Mute the track';
      };
      mute.addEventListener('click', () => {
        setMix('mute', i, !mix.mute[i]);
        syncMixer();
      });
      const solo = el('button', 'ib ib-sm mx-solo', 'S');
      solo.setAttribute('aria-label', 'Solo: ' + short[i]);
      const syncSolo = () => {
        solo.setAttribute('aria-pressed', !!mix.solo[i]);
        solo.title = mix.solo[i] ? 'Unsolo' : 'Solo: hear only this track (and other soloed ones)';
      };
      solo.addEventListener('click', () => {
        soloTrack(i,true);
        syncMixer();
      });
      // шаг 1 (раньше 5 — ручка прыгала по 6 пикселей); около 100 % ручка прилипает к 100, двойной клик — сразу 100
      const vol = el('input', 'mx-vol range-fill');
      vol.type = 'range';
      vol.min = 0;
      vol.max = 150;
      vol.step = 1;
      vol.value = Math.round((mix.vol[i] ?? 1) * 100);
      vol.setAttribute('aria-label', 'Volume: ' + (t.name || `track ${i + 1}`));
      vol.title = 'Volume (double-click: 100)';
      const val = el('span', 'mx-val', vol.value + '%');
      const setVol = (v) => {
        vol.value = v;
        vol.style.setProperty('--v', (v / 150) * 100 + '%');
        val.textContent = v + '%';
        setMix('vol', i, v / 100);
      };
      vol.style.setProperty('--v', (vol.value / 150) * 100 + '%');
      vol.addEventListener('input', () => setVol(Math.abs(+vol.value - 100) <= 3 ? 100 : +vol.value));
      vol.addEventListener('change', () => saveMix());
      vol.addEventListener('dblclick', () => {
        setVol(100);
        saveMix();
      });
      syncRows.push(()=>{
        syncMute();
        syncSolo();
        row.classList.toggle('is-muted', !!mix.mute[i]);
        row.classList.toggle('is-silent', !audible(i));
      });
      row.append(lvl, pick, solo, mute, vol, val);
      box.append(row);
      pulse(row, currentLevel(i, performance.now()));
    });
    box.append(status);
    syncMixer();
  }

  // ---------- открытие ----------
  // Only the most recent selection may finish an asynchronous read.
  let openRequest = 0;
  async function openBytes(request, name, data, key = null, title = null, resume = null) {
    if (request !== openRequest) return;
    showError(null);
    await ensureApi();
    if (request !== openRequest) return;
    setLoading(true, 'Opening “' + name + '”…');
    fileName = name;
    fileKey = key;
    fileTitle = title || name.replace(/\.[^.]+$/, '');
    library.setCurrent(key?.startsWith('lib:') ? key.slice(4) : null);
    restoring = resume;
    pendingSource = resume?.source || { name, key, title, bytes: new Blob([data]) };
    const ok = api.load(new Uint8Array(data));
    if (!ok) {
      pendingSource = restoring = null;
      setLoading(false);
      showError(friendlyError('unsupported format')); // в том числе .gp5, который модуль табов не смог прочитать
      return;
    }
    if (!resume && !key?.startsWith('lib:')) dbPut(name, data).then(refreshRecent);
  }

  /** Таб из библиотеки: файл читает приложение (только внутри выбранной папки). */
  async function openFromLibrary(rel, title) {
    showError(null);
    setLoading(true, 'Opening “' + title + '”…');
    const request = ++openRequest;
    const r = await engine.tabsRead(rel);
    if (request !== openRequest) return;
    if (!r.ok) {
      setLoading(false);
      showError(r.error || 'Couldn’t open the file.');
      return;
    }
    await openBytes(request, r.name, r.data, 'lib:' + rel, title);
  }

  const library = createTabLibrary(ref.lib, {
    engine,
    store,
    onOpen: (rel, title) => openFromLibrary(rel, title).catch(() => {}),
    onOpenOutside: async (name) => {
      const request = ++openRequest;
      const f = await dbGet(name);
      if (request !== openRequest) return;
      if (f) await openBytes(request, f.name, f.data).catch(e=>{ if (request===openRequest) { setLoading(false); showError(friendlyError(e.message)); } });
      else {
        setLoading(false);
        showError('This recent file is unavailable. Open the original file again.');
        refreshRecent();
      }
    },
    onForgetOutside: (name) => dbDelete(name),
    onDeleted: ({ ok, recycled, title, error }) => toast(ok ? (recycled ? 'Moved to the Recycle Bin: ' : 'Deleted: ') + title : error || 'Couldn’t delete the file.'),
    onFavChange: () => syncFav(),
  });

  // ---------- избранное: звёздочка справа от Play (только для песен из библиотеки) ----------
  const libRel = () => (fileKey?.startsWith('lib:') ? fileKey.slice(4) : null);
  function syncFav() {
    const on = score && libRel() ? library.isFav(libRel()) : null;
    ref.fav.hidden = on == null;
    ref.fav.setAttribute('aria-pressed', !!on);
    ref.fav.classList.toggle('is-on', !!on);
    ref.fav.title = on ? 'Remove from Favorites' : 'Add to Favorites';
  }
  ref.fav.addEventListener('click', () => {
    if (libRel()) library.toggleFav(libRel());
    syncFav();
  });
  if (engine.isNative) engine.on('tabsLib', () => syncFav()); // список пришёл позже песни
  /** Недавние файлы (открытые кнопкой Open или перетаскиванием) — в раздел «Recent» библиотеки. */
  function refreshRecent() {
    return dbAll().then(list => library.setRecent(list));
  }
  let recentRequested = false;

  function setLibOpen(on) {
    opts.lib = on;
    saveOpts();
    shell.classList.toggle('lib-open', on);
    ref.libBtn.setAttribute('aria-pressed', on);
    if (on) library.load();
    // ширина листа поменялась — перерисовываем таб под неё
    if (api && score) requestAnimationFrame(() => api.render());
  }
  ref.libBtn.addEventListener('click', () => { setLibOpen(true); libHide.focus(); });
  ref.libOpen.addEventListener('click', () => { setLibOpen(true); libHide.focus(); });
  // открытая библиотека прячется кнопкой в своём заголовке, закрытая открывается кнопкой слева в плеере
  const libHide = el('button', 'ib ib-sm lb-hide');
  libHide.innerHTML = icon('panelClose');
  libHide.title = 'Hide the library';
  libHide.setAttribute('aria-label', 'Hide the library');
  libHide.addEventListener('click', () => { setLibOpen(false); ref.libBtn.focus(); });
  ref.lib.querySelector('.lb-head').append(libHide);

  async function openFile(file) {
    if (!file) return;
    const request = ++openRequest;
    try {
      await openBytes(request, file.name, await file.arrayBuffer());
    } catch (e) {
      if (request !== openRequest) return;
      setLoading(false);
      showError('Couldn’t read the file: ' + e.message);
    }
  }

  async function openDemo(resume = null) {
    const request = ++openRequest;
    showError(null);
    await ensureApi();
    if (request !== openRequest) return;
    setLoading(true, 'Opening the example…');
    fileName = null;
    fileKey = null;
    library.setCurrent(null);
    restoring = resume;
    pendingSource = { demo: true };
    api.tex(DEMO);
  }

  function onScore(s) {
    releaseViewport();
    source = pendingSource;
    pendingSource = null;
    // Синтезатор хранит соло и mute по MIDI-каналам и при смене песни их не сбрасывает. Соло прошлой песни
    // на канале, которого в новой нет, глушило бы всю новую песню — у табов из одной дорожки звука не было совсем.
    // api.changeTrackSolo тут не годится: дорожки он ищет по номеру в уже новой песне.
    if (score && score !== s && api.player) {
      for (const t of score.tracks) {
        for (const ch of [t.playbackInfo.primaryChannel, t.playbackInfo.secondaryChannel]) {
          api.player.setChannelSolo(ch, false);
          api.player.setChannelMute(ch, false);
        }
      }
    }
    score = s;
    levels.clear();
    closePop();
    ref.empty.hidden = true;
    ref.paper.hidden = false;
    ref.transport.hidden = false;
    ref.tracks.hidden = false;
    ref.scoreTitle.textContent = s.title || (fileName ? fileTitle : '') || 'Untitled';
    ref.scoreArtist.textContent = s.artist || '';
    ref.scroll.scrollTop = scrollTop = 0;
    syncFav();
    ref.time.textContent = '0:00';
    ref.bar.style.transform = 'scaleX(0)';
    if (!restoring) loadMix();
    // дорожка, которую ты сам выбрал для этой песни, иначе — первая гитара
    const saved = restoring?.index ?? store.get('tabs.pick.' + songKey(), null);
    selectTrack(saved != null && s.tracks[saved] ? saved : defaultTrack(s));
  }

  /** Дорожка по умолчанию — основная гитара. В файлах Songsterr у вокала тоже есть табулатура и шесть «струн»,
      поэтому гитару узнаём по инструменту (General MIDI 24–31) и названию, а не по строю. Из нескольких гитар
      берём ту, где больше всего нот: это основная партия, а не дорожка с парой нот фидбэка или эффекта. */
  const VOCAL = /vocal|voice|vox|sing|choir|вокал|голос/i;
  function defaultTrack(s) {
    const own = s.tracks.filter((t) => !t.isPercussion);
    const strings = (t) => t.staves[0]?.tuning?.length || 0;
    const guitarSound = (t) => t.playbackInfo.program >= 24 && t.playbackInfo.program <= 31;
    const counts = new Map();
    const notes = (t) => {
      if (!counts.has(t)) {
        let n = 0;
        for (const st of t.staves) for (const bar of st.bars) for (const v of bar.voices) for (const b of v.beats) n += b.notes.length;
        counts.set(t, n);
      }
      return counts.get(t);
    };
    const most = (list) => list.reduce((best, t) => (!best || notes(t) > notes(best) ? t : best), null);
    const pick =
      most(own.filter((t) => guitarSound(t) && hasTab(t) && !VOCAL.test(t.name))) ||
      most(own.filter((t) => hasTab(t) && strings(t) >= 6 && !VOCAL.test(t.name))) ||
      own.find((t) => strings(t));
    return pick ? pick.index : 0;
  }

  /** user — выбор из меню дорожек: его запоминаем для песни. Автоматический выбор не сохраняем,
      иначе он выглядел бы как твой и не исправлялся бы. */
  function selectTrack(i, user = false) {
    track = score.tracks[i];
    const label = instrument(track).label;
    const sound = label.charAt(0).toUpperCase() + label.slice(1);
    const name = track.name?.trim();
    const generic = sound.split(' · ')[0];
    ref.part.textContent = name && ![sound, generic].some(s => s.toLowerCase() === name.toLowerCase())
      ? sound + ' · ' + name : sound;
    if (user) store.set('tabs.pick.' + songKey(), i);
    renderTrackStrip();
    setLoading(true, 'Rendering the tab…');
    // у дорожки без табулатуры (клавишные, ударные) режим «только таб» нечего показывать — берём ноты
    const want = profileValue();
    if (api.settings.display.staveProfile !== want) {
      api.settings.display.staveProfile = want;
      api.updateSettings();
    }
    showError(null);
    api.renderTracks([track]);
    applyPlayer();
    applyMix();
    syncTransport(); // например, значок «ноты над табом» неактивен у дорожки без таба
    setupFretboard();
  }

  // ---------- гриф ----------
  let fb = null;
  let fretBeat = null; // доля, чьи ноты сейчас на грифе

  function setupFretboard() {
    const show = opts.fret && !!track;
    tb.classList.toggle('has-fret', show);
    ref.fret.hidden = !show;
    ref.fretBtn.setAttribute('aria-pressed', !!opts.fret);
    if (!show) return;
    const staff = track.staves[0];
    const tuning = Array.from(staff?.tuning || []).reverse();
    if (staff?.isPercussion || tuning.length < 4 || tuning.length > 8) {
      ref.fret.replaceChildren(el('p', 'tb-pop-note', 'Choose a guitar or bass part with 4–8 strings to see the fretboard.'));
      fb = null;
      return;
    }
    if (!fb || fb.tuning.join() !== tuning.join()) {
      ref.fret.replaceChildren();
      fb = new Fretboard(ref.fret, { frets: FRETS, tuning, onPick(s,f) {
        engine.playNote(tuning[s] + f + (track.staves[0]?.capo || 0));
        fb.flash(s,f);
      }});
      fb.svg.setAttribute('aria-label', tuning.length+'-string fretboard. Click to hear a note.');
    } else {
      fb.setMarkers([]);
    }
    fretBeat = null;
    if (!playing) fretAtCursor();
  }
  function showOnFret(notes, kind) {
    if (!fb || ref.fret.hidden) return;
    fb.setMarkers(
      notes
        .filter((n) => n.string >= 1 && n.string <= fb.tuning.length && n.fret <= FRETS && !n.isDead)
        .map((n) => ({ s: n.string - 1, f: n.fret, kind: n.fret === 0 && kind === 'chord' ? 'open' : kind, label: n.fret ? String(n.fret) : undefined }))
    );
  }

  function onPlayedBeat(beat) {
    if (beat?.voice?.bar?.staff?.track !== track) return;
    fretBeat = beat;
    showOnFret(beat.notes, 'chord');
  }
  // alphaTab сообщает о доле только во время игры: после стопа, перемотки или выделения тактов
  // гриф сам берёт ноты доли под курсором, иначе на нём оставался прошлый аккорд
  function fretAtCursor(tick = api?.tickPosition) {
    if (!fb || ref.fret.hidden || !track || !api?.tickCache) return;
    const beat = api.tickCache.findBeat(new Set([track.index]), tick)?.beat;
    if (beat && beat !== fretBeat) onPlayedBeat(beat);
  }

  // Однократный запуск по переходу от тишины к сигналу, без распознавания высоты.
  let offInput = null;
  const hasInput = () => engine.connected && !engine.audio?.error &&
    !(engine.audio?.driver === 'WASAPI Shared' && engine.audio.inCh === 0);

  function cancelArm() {
    if (!offInput) return;
    offInput();
    offInput = null;
    syncTransport();
  }

  engine.on('state', () => {
    if (!hasInput()) cancelArm();
  });
  ref.arm.addEventListener('click', () => {
    if (offInput) return cancelArm();
    if (!hasInput()) return toast(engine.isNative ? 'Choose an input in Audio settings first.' : 'Connect your microphone first.');
    // В нативном анализаторе к входу подмешан синтезатор. Проверяем и чистый вход.
    const signal = frame => frame.active && (!engine.isNative || engine.meters.inPk > frame.gate);
    let quiet = !signal(engine.frame);
    offInput = engine.on('frame', frame => {
      if (!signal(frame)) {
        quiet = true;
        return;
      }
      if (!quiet) return;
      cancelArm();
      if (active && ready && !playing && hasInput()) api.play();
    });
    syncTransport();
  });


  // ---------- управление ----------
  function syncTransport() {
    ref.start.disabled = !ready;
    ref.arm.disabled = !ready || playing;
    ref.arm.setAttribute('aria-pressed', !!offInput);
    ref.arm.querySelector('span').textContent = offInput ? 'Waiting…' : 'Start on input';
    ref.arm.title = offInput ? 'Waiting for input. Click to cancel.' : 'Start playback on the next input signal';
    ref.arm.setAttribute('aria-label', ref.arm.title);
    ref.start.innerHTML = icon(playing ? 'pause' : 'play');
    ref.start.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    ref.start.title = (playing ? 'Pause' : 'Play') + ' (Space)';
    ref.speedOut.textContent = opts.speed + '%';
    ref.volBtn.innerHTML = icon(opts.volume === 0 ? 'volumeOff' : opts.volume < 45 ? 'volumeLow' : 'volume');
    ref.volBtn.setAttribute('aria-label', `Tab volume: ${opts.volume}%`);
    for (const k of ['loop', 'metro', 'countIn']) ref[k].setAttribute('aria-pressed', !!opts[k]);
    ref.fretBtn.setAttribute('aria-pressed', !!opts.fret);
    ref.profile.setAttribute('aria-pressed', opts.profile === 'both');
    ref.profile.disabled = !!track && !hasTab(track);
    ref.profile.title = ref.profile.disabled ? 'This track has no tablature — it’s shown as notation' : 'Show notation above the tab (N)';
  }

  function setZoom(dir) {
    const i = ZOOMS.findIndex((z) => z >= opts.zoom - 1e-6);
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 3 : i) + dir))];
    if (next === opts.zoom) return;
    opts.zoom = next;
    saveOpts();
    if (api) {
      api.settings.display.scale = next;
      api.updateSettings();
      if (score) {
        setLoading(true, 'Rendering the tab…');
        api.render();
      }
    }
    ref.zoomOut.disabled = next === ZOOMS[0];
    ref.zoomIn.disabled = next === ZOOMS[ZOOMS.length - 1];
  }

  // ---------- события интерфейса ----------
  ref.open.addEventListener('click', () => {
    closePop();
    ref.input.click();
  });
  ref.open2.addEventListener('click', () => ref.input.click());
  ref.demo.addEventListener('click', () => openDemo().catch(() => {}));
  ref.input.addEventListener('change', () => {
    openFile(ref.input.files[0]).catch(() => {});
    ref.input.value = '';
  });

  ref.mixBtn.addEventListener('click', () => score && openPop(ref.mixBtn, buildMixer));

  ref.profile.addEventListener('click', () => {
    opts.profile = opts.profile === 'both' ? 'tab' : 'both';
    saveOpts();
    syncTransport();
    if (api) {
      api.settings.display.staveProfile = profileValue();
      api.updateSettings();
      if (score) {
        setLoading(true, 'Rendering the tab…');
        api.render();
      }
    }
  });

  ref.start.addEventListener('click', () => {
    if (!ready) return;
    cancelArm();
    api.playPause();
  });
  ref.rewind.addEventListener('click', () => {
    if (!api) return;
    cancelArm();
    api.stop();
    // остановленный плеер лист не прокручивает; без выделенных тактов «в начало» — это верх листа с заголовком
    if (!api.playbackRange) ref.scroll.scrollTo({ top: 0 });
  });
  ref.progress.addEventListener('click', (e) => {
    if (!ready || !endTime) return;
    const r = ref.progress.getBoundingClientRect();
    api.timePosition = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * endTime;
  });

  // ползунок с залитой дорожкой слева от ручки — как в микшере и в окне Mix
  const fillRange = (i) => i.style.setProperty('--v', ((i.value - i.min) / (i.max - i.min)) * 100 + '%');
  function setSpeed(v) {
    opts.speed = Math.max(25, Math.min(125, v));
    saveOpts();
    applyPlayer();
    syncTransport();
    if (popFor !== ref.speedBtn) return;
    const slider = ref.pop.querySelector('input[type="range"]');
    if (slider) {
      slider.value = opts.speed;
      fillRange(slider);
    }
    for (const c of ref.pop.querySelectorAll('.chip')) c.setAttribute('aria-pressed', +c.dataset.v === opts.speed);
  }
  function stepSpeed(dir) {
    const next = dir > 0 ? SPEEDS.find((s) => s > opts.speed) : SPEEDS.findLast((s) => s < opts.speed);
    if (next != null) setSpeed(next);
  }

  // на такт назад или вперёд; «назад» в начале такта — на предыдущий такт, дальше — в начало текущего
  function stepBar(dir) {
    const bars = api?.tickCache?.masterBars;
    if (!ready || !bars?.length) return;
    const tick = api.tickPosition;
    let i = bars.findIndex((b) => tick < b.end);
    if (i < 0) i = bars.length - 1;
    const b = bars[i];
    let to;
    if (dir > 0) {
      if (i + 1 >= bars.length) return;
      to = bars[i + 1].start;
    } else {
      to = tick - b.start > (b.end - b.start) / 4 ? b.start : bars[Math.max(0, i - 1)].start;
    }
    api.tickPosition = to;
  }

  ref.speedBtn.addEventListener('click', () =>
    openPop(ref.speedBtn, (box) => {
      box.classList.add('tb-speed-pop');
      box.append(el('div', 'tb-pop-head', 'Speed'));
      const chips = el('div', 'chips');
      const slider = el('input', 'range-fill');
      for (const v of SPEEDS) {
        const c = el('button', 'chip', v + '%');
        c.dataset.v = v;
        c.addEventListener('click', () => setSpeed(v));
        chips.append(c);
      }
      slider.type = 'range';
      slider.min = 25;
      slider.max = 125;
      slider.step = 5;
      slider.setAttribute('aria-label', 'Speed');
      slider.addEventListener('input', () => setSpeed(+slider.value));
      box.append(chips, slider);
      setSpeed(opts.speed);
    })
  );

  ref.volBtn.addEventListener('click', () =>
    openPop(ref.volBtn, (box) => {
      box.classList.add('tb-vol-pop');
      const head = el('div', 'tb-pop-head', 'Tab volume');
      const val = el('span', 'mx-val');
      const slider = el('input', 'range-fill');
      slider.type = 'range';
      slider.min = 0;
      slider.max = 100;
      slider.step = 5;
      slider.value = opts.volume;
      slider.setAttribute('aria-label', 'Tab volume');
      val.textContent = opts.volume + '%';
      fillRange(slider);
      slider.addEventListener('input', () => {
        fillRange(slider);
        opts.volume = +slider.value;
        val.textContent = opts.volume + '%';
        saveOpts();
        applyPlayer();
        syncTransport();
      });
      const row = el('div', 'tb-vol-row');
      row.append(slider, val);
      box.append(head, row, el('p', 'tb-pop-note', 'Single-track volumes are in Mixer, beside the track tiles.'));
      // реверберация: синтезатор табов звучит сухо, немного «комнаты» делает его живее
      const rvHead = el('div', 'tb-pop-head', 'Reverb');
      const rvVal = el('span', 'mx-val', opts.reverb + '%');
      const rv = el('input', 'range-fill');
      rv.type = 'range';
      rv.min = 0;
      rv.max = 100;
      rv.step = 5;
      rv.value = opts.reverb;
      rv.setAttribute('aria-label', 'Reverb');
      fillRange(rv);
      rv.addEventListener('input', () => {
        fillRange(rv);
        opts.reverb = +rv.value;
        rvVal.textContent = opts.reverb + '%';
        saveOpts();
        setTabReverb(opts.reverb / 100);
      });
      const rvRow = el('div', 'tb-vol-row');
      rvRow.append(rv, rvVal);
      const rvBox = el('div', 'tb-rv');
      rvBox.append(rvHead, rvRow);
      box.append(rvBox);
    })
  );

  for (const k of ['loop', 'metro', 'countIn']) {
    ref[k].addEventListener('click', () => {
      opts[k] = !opts[k];
      saveOpts();
      applyPlayer();
      syncTransport();
    });
  }
  ref.zoomOut.addEventListener('click', () => setZoom(-1));
  ref.zoomIn.addEventListener('click', () => setZoom(1));
  ref.fretBtn.addEventListener('click', () => {
    opts.fret = !opts.fret;
    saveOpts();
    setupFretboard();
    syncTransport();
  });
  ref.more.addEventListener('click', () => openPop(ref.more, box => box.append(ref.options)));
  // файл скачан и уже лежит в библиотеке: показываем библиотеку и открываем песню
  if (engine.isNative) {
    engine.on('songsterrSaved', (m) => {
      if (!opts.lib) setLibOpen(true);
      library.markNew(m.rel);
      const n = parseName(m.name); // «Metallica-Master of Puppets-11-13-2026» → «Master of Puppets», «Metallica»
      toast('Added to your library: ' + (n.artist ? n.title + ' — ' + n.artist : n.title));
      openFromLibrary(m.rel, n.title).catch(() => {});
    });
  }
  function unloadScore() {
    if (active || !api || playing || restoring || pendingSource) return;
    const range = api.playbackRange;
    if (score && source) {
      suspended = { source, index: track.index, time: api.timePosition, top: scrollTop,
        range: range && { startTick: range.startTick, endTick: range.endTick } };
    }
    const old = api;
    api = apiPromise = score = track = source = fb = null;
    ready = false;
    releaseViewport();
    old.destroy();
    levels.clear();
    ref.trkList.replaceChildren();
    ref.pop.replaceChildren();
    ref.fret.replaceChildren();
    ref.tracks.hidden = ref.transport.hidden = ref.paper.hidden = ref.fret.hidden = true;
    tb.classList.remove('has-fret');
    syncTransport();
  }

  async function resumeScore(state) {
    if (state.source.demo) return openDemo(state);
    const request = ++openRequest;
    const { bytes, name, key, title } = state.source;
    const data = await bytes.arrayBuffer();
    if (request === openRequest) await openBytes(request, name, data, key, title, state);
  }

  let toastTimer = null;
  function toast(text) {
    ref.toast.textContent = text;
    ref.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (ref.toast.hidden = true), 5000);
  }

  // перетаскивание файла на вкладку
  root.addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) {
      e.preventDefault();
      tb.classList.add('is-drop');
    }
  });
  root.addEventListener('dragleave', (e) => !root.contains(e.relatedTarget) && tb.classList.remove('is-drop'));
  root.addEventListener('drop', (e) => {
    tb.classList.remove('is-drop');
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    openFile(f).catch(() => {});
  });

  shell.classList.toggle('lib-open', !!opts.lib);
  ref.libBtn.setAttribute('aria-pressed', !!opts.lib);
  ref.zoomOut.disabled = opts.zoom <= ZOOMS[0];
  ref.zoomIn.disabled = opts.zoom >= ZOOMS[ZOOMS.length - 1];
  syncTransport();

  return {
    setActive(on) {
      active = on;
      clearTimeout(unloadTimer);
      if (!on) {
        api?.pause();
        unloadTimer = setTimeout(unloadScore, UNLOAD_MS);
        closePop();
        cancelArm();
        return;
      }
      // Load alphaTab and the sound bank only when a score is opened.
      if (!recentRequested) {
        recentRequested = true;
        refreshRecent();
      }
      if (opts.lib) library.load();
      if (suspended) {
        const state = suspended;
        suspended = null;
        setLoading(true, 'Restoring tab…');
        resumeScore(state).catch(e => {
          setLoading(false);
          ref.empty.hidden = false;
          showError(friendlyError(e.message));
        });
      }
    },
    /** Горячие клавиши экрана (k — из app.js: 'space', 'left', 'ctrl+o'…). true — клавиша обработана. */
    onKey(k, e) {
      if (k === 'ctrl+o') {
        ref.input.click();
        return true;
      }
      if (k === 'ctrl+-' || k === 'ctrl++') {
        if (!e.repeat) setZoom(k === 'ctrl++' ? 1 : -1); // каждый шаг заново рисует таб — повтор не нужен
        return true;
      }
      if (!score) return false;
      switch (k) {
        case 'space':
          if (!e.repeat) ref.start.click();
          return true;
        case 'home':
          ref.rewind.click();
          return true;
        case 'left':
        case 'right':
          stepBar(k === 'left' ? -1 : 1);
          return true;
        case '-':
        case '+':
          stepSpeed(k === '+' ? 1 : -1);
          return true;
        case 'l':
        case 'm':
        case 'c':
          if (!e.repeat) ref[{ l: 'loop', m: 'metro', c: 'countIn' }[k]].click();
          return true;
        case 'f':
          if (!e.repeat) ref.fretBtn.click();
          return true;
        case 'n':
          if (!e.repeat) ref.profile.click(); // у дорожки без табулатуры кнопка выключена — click() ничего не сделает
          return true;
      }
      return false;
    },
    get api() {
      return api;
    },
    search() {
      if (!engine.isNative) return (ref.transport.hidden ? ref.open2 : ref.more).focus();
      if (!opts.lib) setLibOpen(true);
      const input = ref.lib.querySelector('.lb-search input');
      input.focus();
      input.select();
    },
    get mix() {
      return mix;
    },
    /** Громкость табов, 0–100 % (для микшера в шапке). */
    get volume() {
      return opts.volume;
    },
    setVolume,
    openBytes,
    openDemo,
    openFromLibrary,
  };
}
