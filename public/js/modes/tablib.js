// Библиотека табов: файлы Guitar Pro из выбранной папки (со всеми подпапками).
// По папкам и по исполнителям это дерево: папка → альбом → песни. Оно свёрнуто, пока ветку не откроют; остальные
// порядки (по названию, недавно добавленные, недавно открытые) и поиск — плоские списки.
// Одна песня в разных форматах (.gp, .gpx, .gp5 и PDF — рядом или в соседних папках «GP», «GPX», «PDF») — одна строка.
// Название и исполнитель — из имени файла («Artist - Title», у Songsterr «Artist-Title-MM-DD-YYYY») и из папок
// («CHON-Grow Sheet Happens»); номера дорожек и служебные хвосты вроде «GP», «Guitar Tabs» в название не попадают.
// Сверху — «Избранное» (звёздочка у песни) и «Недавние». Песню можно удалить: её файлы уходят в Корзину.
import { icon } from '../icons.js';

const PRIORITY = ['gp', 'gpx', 'gp5', 'gp4', 'gp3', 'musicxml', 'mxl'];
const LABEL = { gp: 'GP', gpx: 'GPX', gp5: 'GP5', gp4: 'GP4', gp3: 'GP3', musicxml: 'XML', mxl: 'MXL', pdf: 'PDF' };
// служебные папки: «GPX», «PDF», «2. GuitarPro Files», «Guitar Pro 7 Files», «… Tabs GP GPX PDF», «Chimera Guitar Tabs»
const NOISE = /^(\d+[.)]?\s*)?(tabs?|.*\bguitar tabs?|.*\btabs? gp gpx pdf)$/i;
// из них папки одного формата: рядом с «GP» лежит «GPX» с теми же песнями
const FORMAT_DIR = /^(\d+[.)]?\s*)?(pdfs?( files?)?|pdf tab books?|gpx?|gp\d|guitar ?pro( \d+)?( files)?)$/i;
const isNoise = (dir) => FORMAT_DIR.test(dir.trim()) || NOISE.test(dir.trim());
const SORTS = [
  ['folder', 'Folders'],
  ['title', 'Title'],
  ['artist', 'Artist'],
  ['added', 'Recently added'],
  ['opened', 'Recently opened'],
];
const SORT_LABEL = Object.fromEntries(SORTS);
const STRINGS = /\s+(\d+)[ -]?strings?\b/i;
const RECENT_N = 5; // строк в «Недавних»
const OPENED_MAX = 300; // сколько времён открытия помнить
const DAY = 86400000;
const RECENT_KEY = ':recent'; // ключ свёрнутости «Недавних» (в имени папки двоеточия не бывает)
const FAV_KEY = ':fav'; // то же для «Избранного»

// Songsterr называет файлы «Alice in Chains-Nutshell-10-19-2026»
const SS_NAME = /^(.+?)-(.+)[-\s]\d{2}[-\s]\d{2}[-\s]\d{4}$/;
const TRACK_DOT = /^\[\d+\]\s*|^\d{1,3}[.)]\s*/; // «[10] Chimera», «2. Resurrect», «03.Polyphia - Inspire»
const TRACK_PAD = /^\d{1,3}\s+(?=\S)/; // «01 Drift», «10 Dead End» — только в папке, где номера с нулём впереди

const norm = (s) => s.toLowerCase().replace(/ё/g, 'е');
const FOLDER_NUM = /^\[(\d+)\]\s*|^(\d+)[.)]\s*/; // «[10] Chimera», «4. New Levels»; «6 STRING» — не номер
const stripNum = (s) => s.replace(FOLDER_NUM, '');
const cmp = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const isSongsterr = (name) => norm(name) === 'songsterr';

/** Имя файла → название, исполнитель (если он в имени) и номер дорожки. */
export function parseName(base, numbered = false) {
  let s = base.trim();
  let artist = '';
  let track = null;
  const ss = s.match(SS_NAME);
  if (ss) {
    artist = ss[1].trim();
    s = ss[2].trim();
  }
  s = s.replace(/\s+guitar\s+tabs?(?=\s|$)/i, '').replace(/\s+gpx?(\s+pack)?$/i, '').trim();
  const t = s.match(TRACK_DOT) || (numbered ? s.match(TRACK_PAD) : null);
  if (t && t[0].length < s.length) {
    track = parseInt(t[0].match(/\d+/)[0], 10);
    s = s.slice(t[0].length);
  }
  if (!artist) {
    const d = s.match(/^(.+?)\s+[-–—]\s+(.+)$/); // «CHON - Breathe»
    if (d) {
      artist = d[1].trim();
      s = d[2].trim();
    }
  }
  if (!/\s/.test(s) && /[-_]/.test(s)) s = s.replace(/[-_]+/g, ' '); // Chapter-1-Song-1-Lavender → Chapter 1 Song 1 Lavender
  s = s.replace(/(\w)_(?=(?:s|t|re|ll|ve|d|m)\b)/gi, "$1'").trim(); // «Can_t Wait» → «Can't Wait»
  return { title: s || base, artist, track };
}

/** «CHON-CHON Self Titled Sheet Happens» → «CHON Self Titled», «CHON-Homey» → «CHON · Homey». */
function cleanSeg(seg) {
  let s = stripNum(seg).replace(/_+$/, '').replace(/\bsheet happens\b/gi, '').replace(/\s*\(tabs?\)\s*$/i, '').trim();
  s = s.replace(/^([^\s-]+)-\1\b/i, '$1');
  s = s.replace(/^([^\s-]+)-(?=\S)/, '$1 · ');
  return s.trim() || seg;
}

/** «CHON · Grow» → «Grow», «Polyphia - Be Not Afraid» → «Be Not Afraid»: исполнителя пишем отдельно. */
function withoutArtist(name, artist) {
  const rest = artist && norm(name).startsWith(norm(artist)) ? name.slice(artist.length).match(/^\s*[·–—-]\s*(.+)$/) : null;
  return rest ? rest[1] : name;
}

/** Исполнитель из папки вида «CHON-Grow Sheet Happens» (папка верхнего уровня не в счёт: «Neo-Soul» — не исполнитель). */
function folderArtist(segments) {
  for (const seg of segments) {
    if (isNoise(seg)) continue;
    const m = stripNum(seg.trim()).match(/^([^\s-]+)-(?=\S)/);
    if (m) return m[1];
  }
  return '';
}

/** Название и папка — об одном и том же: «Look But Don't Touch» в папке «3. Look But Don't Touch». */
const sameName = (a, b) => norm(a).includes(norm(b)) || norm(b).includes(norm(a));

/** Список файлов → песни (одна песня в нескольких форматах — одна запись). */
export function buildEntries(items) {
  // папки с нумерацией дорожек: хотя бы один файл начинается с «01 », «02.» и т. п.
  const numbered = new Set();
  for (const it of items) {
    const [, dir, file] = it.rel.match(/^(?:(.*)[\\/])?([^\\/]+)$/);
    if (/^0\d[\s.)]/.test(file)) numbered.add(norm((dir || '').replace(/\\/g, '/')));
  }
  const map = new Map(); // песня без учёта формата → записи; вторая появляется, только если формат уже занят другим файлом
  const entries = [];
  for (const it of items) {
    const parts = it.rel.split(/[\\/]/);
    const base = parts.pop().replace(/\.[^.]+$/, '');
    const home = parts.filter((p, i) => !i || !FORMAT_DIR.test(p.trim()));
    const song = norm(home.join('/') + '/' + base.replace(/\s+gpx?(\s+pack)?$/i, ''));
    if (!map.has(song)) map.set(song, []);
    let e = map.get(song).find((x) => !x.files[it.ext]);
    if (!e) {
      e = { files: {}, parts, base, home: home.join('/'), mtime: 0 };
      map.get(song).push(e);
      entries.push(e);
    }
    e.files[it.ext] = it.rel;
    e.mtime = Math.max(e.mtime, it.mtime || 0);
  }
  for (const e of entries) e.name = parseName(e.base, numbered.has(norm(e.parts.join('/'))));
  // та же песня под чуть другим именем: «CAN YOU FEEL IT Guitar Tab.gpx» и «Polyphia - CAN YOU FEEL IT Guitar Tab.gp»
  const byTitle = new Map();
  const agree = (a, b) => a == null || a === '' || b == null || b === '' || norm(String(a)) === norm(String(b));
  const songs = entries.filter((e) => {
    const k = norm(e.home + '/' + e.name.title);
    if (!byTitle.has(k)) byTitle.set(k, []);
    const same = byTitle.get(k).find((x) => agree(x.name.artist, e.name.artist) && agree(x.name.track, e.name.track) && !Object.keys(e.files).some((f) => x.files[f]));
    if (!same) return byTitle.get(k).push(e);
    Object.assign(same.files, e.files);
    same.mtime = Math.max(same.mtime, e.mtime);
    same.name.artist ||= e.name.artist;
    same.name.track ??= e.name.track;
    return false;
  });
  for (const e of songs) {
    const { pdf = null, ...tabs } = e.files;
    e.pdf = pdf;
    e.files = tabs;
    e.formats = PRIORITY.filter((x) => tabs[x]);
    e.rels = [...e.formats.map((x) => tabs[x]), ...(pdf ? [pdf] : [])];
    // у каждого файла был свой ключ (папка и имя без расширения): избранное могло запомнить любой из них
    e.keys = [...new Set(e.rels.map((rel) => norm(rel.replace(/\\/g, '/').replace(/\.[^./]+$/, ''))))];
    e.key = e.keys[0];

    const n = e.name;
    const segs = e.parts.slice(1);
    e.collection = e.parts[0] || 'No folder';
    e.title = n.title;
    e.nameArtist = !!n.artist;
    e.artist = n.artist || folderArtist(segs);
    // альбом — первая неслужебная папка внутри коллекции; то, что глубже, — папка песни или части
    const at = segs.findIndex((s) => !isNoise(s));
    const inner = at < 0 ? [] : segs.slice(at + 1);
    e.albumDir = at < 0 ? '' : e.parts.slice(0, at + 2).join('/');
    e.albumFull = at < 0 ? '' : cleanSeg(segs[at].trim());
    e.album = withoutArtist(withoutArtist(e.albumFull, e.artist), e.collection);
    e.part = inner.filter((s) => !isNoise(s)).map(cleanSeg).filter((s) => !sameName(s, e.title)).pop() || '';
    const num = inner.map((s) => !FORMAT_DIR.test(s.trim()) && s.trim().match(FOLDER_NUM)).find(Boolean); // «[10] Chimera/…», «1) LET THERE BE LIGHT/…»
    e.track = n.track ?? (num && e.formats.length ? parseInt(num[1] || num[2], 10) : null);
    e.group = e.artist || e.collection; // для порядка по исполнителю: без исполнителя — по своей папке
    e.hay = norm([e.title, e.artist, e.album, e.collection, ...e.rels].join(' '));
    // строки с одинаковым названием рядом различаем по файлу: «GPX\Saucy.gp»
    const twins = byTitle.get(norm(e.home + '/' + e.title));
    e.twin = twins.length > 1 && twins.every((x) => agree(x.name.artist, n.artist)) ? e.rels[0].split(/[\\/]/).slice(-2).join('\\') : '';
  }
  return songs.sort(
    (a, b) =>
      cmp(a.collection, b.collection) || !a.albumDir - !b.albumDir || cmp(a.albumDir, b.albumDir) || cmp(a.home, b.home) || !a.formats.length - !b.formats.length || (a.track ?? 1e9) - (b.track ?? 1e9) || cmp(a.title, b.title)
  );
}

/** «Today», «This week», … или месяц: заголовки групп по дате. */
function period(t) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= today) return 'Today';
  if (t >= today - DAY) return 'Yesterday';
  if (t >= today - 6 * DAY) return 'This week';
  if (t >= today - 30 * DAY) return 'This month';
  return new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}
const shortDate = (t) => new Date(t).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/**
 * @param {HTMLElement} host
 * @param {{ engine, store,
 *   onOpen: (rel: string, title: string) => void,
 *   onOpenOutside?: (name: string) => void,
 *   onForgetOutside?: (name: string) => void,
 *   onDeleted?: (r: { ok: boolean, recycled: boolean, title: string, error?: string }) => void }} o
 */
export function createTabLibrary(host, { engine, store, onOpen, onOpenOutside, onForgetOutside, onDeleted, onFavChange }) {
  host.innerHTML = `
    <div class="lb-head">
      <b>Library</b><span class="lb-count" data-ref="count"></span>
      <a class="lb-add" href="https://www.songsterr.com/" data-ref="ssBtn" target="_blank" rel="noopener" title="Find a tab on Songsterr and save it to the library">Songsterr ${icon('external')}</a>
    </div>
    <label class="lb-search" data-ref="search">${icon('search')}<input data-ref="q" placeholder="Song, band, album" spellcheck="false" aria-label="Search the library"></label>
    <div class="lb-filters" data-ref="filters">
      <button class="chip lb-sortbtn" data-ref="sortBtn" aria-haspopup="menu" aria-expanded="false" title="Sort the library">${icon('sort')}<span data-ref="sortLabel"></span>${icon('chevron', 'lb-sortchev')}</button>
      <button class="chip" data-ref="pdfOnly" aria-pressed="false" title="Also show PDF books without a Guitar Pro file (they open in a viewer)">${icon('file')} PDF</button>
      <button class="ib ib-sm lb-fold" data-ref="fold" title="Collapse all folders" aria-label="Collapse all folders" hidden>${icon('collapse')}</button>
      <div class="lb-menu" data-ref="sortMenu" role="menu" aria-label="Sort" hidden></div>
    </div>
    <div class="lb-list" data-ref="list"></div>
    <div class="lb-foot" data-ref="foot" hidden>
      <button class="lb-dir" data-ref="pick" title="Change the tabs folder">${icon('folder')}<span data-ref="dir"></span></button>
      <button class="ib ib-sm" data-ref="refresh" title="Re-read the folder" aria-label="Refresh">${icon('refresh')}</button>
    </div>`;
  const ref = {};
  for (const n of host.querySelectorAll('[data-ref]')) ref[n.dataset.ref] = n;

  let entries = [];
  let dir = null;
  let error = null;
  let loaded = false;
  let current = null; // rel открытого файла
  const closed = new Set(store.get('tabs.libClosed', [])); // свёрнутые руками: «Избранное», «Недавние», буквы, даты
  const unfolded = new Set(store.get('tabs.libOpen', [])); // раскрытые руками ветки дерева: оно, наоборот, свёрнуто с самого начала
  let showPdf = store.get('tabs.libPdf', false);
  let sort = SORT_LABEL[store.get('tabs.libSort', 'folder')] ? store.get('tabs.libSort', 'folder') : 'folder';
  const opened = Object.assign({}, store.get('tabs.libOpened', {})); // rel → когда открывали
  // избранное — по ключу песни (папка и имя без расширения): так звёздочка остаётся, когда рядом появился другой формат
  const favs = new Set(store.get('tabs.libFav', []));
  let recentRaw = []; // файлы, открытые не из библиотеки (кнопкой Open, перетаскиванием): { name, opened }
  let outside = [];
  const fresh = new Set(); // rel файлов, скачанных с Songsterr за этот запуск
  // «Удалить?» спрашиваем в одной строке: песня бывает и в «Недавних», и в своей папке — важно, где нажали
  let confirming = null; // { key, gid }
  let deleting = null;
  let recycle = true; // у диска библиотеки есть Корзина (на флешке и сетевом диске её нет)
  let revealRel = null; // прокрутить к этой песне после отрисовки
  let resetScroll = false;

  const native = engine.isNative;
  const openedAt = (e) => Math.max(0, ...e.rels.map((r) => opened[r] || 0));

  function saveOpened() {
    const keep = Object.entries(opened).sort((a, b) => b[1] - a[1]);
    for (const [rel] of keep.slice(OPENED_MAX)) delete opened[rel];
    store.set('tabs.libOpened', opened);
  }

  /** Недавние из IndexedDB: файлы из библиотеки (по имени) идут в «время открытия», остальные — отдельными строками. */
  function splitRecent() {
    const byName = new Map();
    for (const e of entries) for (const rel of e.rels) byName.set(norm(rel.split(/[\\/]/).pop()), rel);
    let seeded = false;
    outside = [];
    for (const r of recentRaw) {
      const rel = byName.get(norm(r.name));
      if (rel) {
        if (!opened[rel]) {
          opened[rel] = r.opened;
          seeded = true;
        }
      } else outside.push(r);
    }
    if (seeded) saveOpened();
  }

  // ---------- дерево: папка (или исполнитель) → альбом ----------
  const TREE = {
    folder: {
      top: (e) => 'dir:' + e.collection,
      album: (e) => e.albumDir && { id: 'dir:' + e.albumDir, name: !e.artist || sameName(e.collection, e.artist) ? e.album : e.albumFull },
    },
    artist: {
      top: (e) => 'artist:' + norm(e.group),
      // песни вне альбомов — по папкам, где они лежат: «Draston's CHON tabs»
      album: (e) =>
        e.albumDir
          ? { id: `artist:${norm(e.group)}|${e.albumDir}`, name: e.album }
          : e.artist && { id: `artist:${norm(e.group)}|${e.collection}`, name: e.collection, weak: true },
    },
  };

  /** Песни одной ветки → альбомы и песни россыпью. «Альбом» из одной песни — просто песня. */
  function branch(items, albumOf) {
    const by = new Map();
    const loose = [];
    for (const e of items) {
      const a = albumOf(e);
      if (!a) {
        loose.push(e);
        continue;
      }
      if (!by.has(a.id)) by.set(a.id, { ...a, items: [] });
      by.get(a.id).items.push(e);
    }
    const albums = [...by.values()].filter((a) => a.items.length > 1).sort((a, b) => !!a.weak - !!b.weak);
    for (const a of by.values()) if (a.items.length === 1) loose.push(a.items[0]);
    if (albums.length === 1 && albums[0].weak) return { albums: [], loose: items };
    return { albums, loose };
  }

  function unfoldTo(e) {
    const t = TREE[sort];
    if (!t) return;
    unfolded.add(t.top(e));
    const a = t.album(e);
    if (a) unfolded.add(a.id);
    store.set('tabs.libOpen', [...unfolded]);
  }

  function openEntry(e, ext, gid) {
    if (!entries.includes(e)) return;
    // открыли из поиска — когда поиск очистят, песня будет видна на своём месте; из «Недавних» дерево не трогаем
    if (gid !== FAV_KEY && gid !== RECENT_KEY && e.formats.length && ext !== 'pdf') unfoldTo(e);
    if (ext === 'pdf' || (!e.formats.length && e.pdf)) return engine.tabsOpen(e.pdf);
    const fmt = ext || e.formats[0];
    if (fmt) onOpen(e.files[fmt], e.title);
  }

  /** Вторая строка: только то, чего не видно из заголовков над песней. */
  function subtitle(e, mode, lead) {
    if (e.twin) return e.twin;
    if (mode === 'album') return e.formats.length ? '' : e.part;
    const album = e.album && !sameName(e.album, e.title) ? e.album : '';
    if (mode === 'artist') return album || (e.artist && !sameName(e.collection, e.artist) ? e.collection : '');
    if (mode === 'folder') return [e.artist && norm(e.artist) !== lead ? e.artist : '', album].filter(Boolean).join(' · ');
    const first = e.artist || e.collection;
    const second = album || (e.artist ? e.collection : '');
    return norm(first) === norm(second) || !second ? first : `${first} · ${second}`;
  }

  /** Исполнитель, который и так ясен из папки: он в её названии или у большинства песен (одна-две песни — ещё не большинство). */
  function leadArtist(name, items) {
    const n = new Map();
    for (const e of items) if (e.artist) n.set(norm(e.artist), (n.get(norm(e.artist)) || 0) + 1);
    const [top, count] = [...n].sort((a, b) => b[1] - a[1])[0] || ['', 0];
    return top && ((items.length > 3 && count > items.length / 2) || norm(name).includes(top)) ? top : '';
  }

  const isFav = (e) => e.keys.some((k) => favs.has(k));
  const entryOf = (rel) => (rel ? entries.find((x) => x.rels.includes(rel)) : null);
  function setFav(e, on) {
    if (on === isFav(e)) return;
    if (on) favs.add(e.key);
    else for (const k of e.keys) favs.delete(k);
    store.set('tabs.libFav', [...favs]);
    render();
    if (current && e.rels.includes(current)) onFavChange?.(on);
  }

  const rowSel = (key, gid) => `.lb-group[data-gid="${CSS.escape(gid)}"] .lb-item[data-key="${CSS.escape(key)}"]`;
  const isConfirming = (e, gid) => confirming?.key === e.key && confirming.gid === gid;

  function askDelete(e, gid) {
    confirming = { key: e.key, gid };
    render();
    ref.list.querySelector(rowSel(e.key, gid) + ' .lb-yes')?.focus({ preventScroll: true });
  }

  async function doDelete(e) {
    if (!entries.includes(e)) return;
    deleting = e.key;
    render();
    const res = await engine.tabsDelete(e.rels);
    deleting = null;
    confirming = null;
    if (res.ok) {
      for (const rel of e.rels) {
        delete opened[rel];
        fresh.delete(rel);
      }
      saveOpened();
      entries = entries.filter((x) => x !== e); // свежий список придёт следом, а строка уходит сразу
    }
    render();
    if (res.ok || !res.canceled) onDeleted?.({ ok: !!res.ok, recycled: recycle, title: e.title, error: res.error });
  }

  function confirmRow(e, gid) {
    const r = el('div', 'lb-item is-confirm');
    r.dataset.key = e.key;
    const busy = deleting === e.key;
    const ic = el('span', 'lb-ic bad');
    ic.innerHTML = icon('trash');
    const txt = el('span', 'lb-txt');
    const files = [...e.formats, ...(e.pdf ? ['pdf'] : [])].map((f) => LABEL[f]).join(', ');
    const where = recycle ? 'goes to the Recycle Bin' : 'deleted for good: this drive has no Recycle Bin';
    txt.append(el('b', '', `Delete “${e.title}”?`), el('small', '', busy ? 'Deleting…' : `${files} · ${where}`));
    const acts = el('span', 'lb-confirm-actions');
    const no = el('button', 'btn', 'Cancel');
    const yes = el('button', 'btn btn-danger lb-yes', 'Delete');
    no.disabled = yes.disabled = busy;
    no.addEventListener('click', () => {
      confirming = null;
      render();
      ref.list.querySelector(rowSel(e.key, gid))?.focus({ preventScroll: true });
    });
    yes.addEventListener('click', () => doDelete(e));
    r.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !busy) {
        ev.stopPropagation();
        no.click();
      }
    });
    acts.append(no, yes);
    r.append(ic, txt, acts);
    return r;
  }

  function row(e, mode, gid, { lead = '', nums = false } = {}) {
    if (isConfirming(e, gid)) return confirmRow(e, gid);
    const r = el('div', 'lb-item');
    r.tabIndex = 0;
    r.setAttribute('role', 'button');
    r.dataset.key = e.key;
    r.classList.toggle('is-current', !!current && e.rels.includes(current));
    r.classList.toggle('is-pdf', !e.formats.length);
    if (nums) r.append(el('span', 'lb-num', e.track ?? ''));
    const txt = el('span', 'lb-txt');
    const line = el('span', 'lb-line');
    const strings = e.title.match(STRINGS); // «… 8 String»: длинное название обрежется, а число струн останется видно
    line.append(el('b', '', strings ? e.title.replace(STRINGS, '') : e.title));
    if (strings) line.append(el('span', 'lb-tag', strings[1] + '-string'));
    if (e.rels.some((rel) => fresh.has(rel))) line.append(el('span', 'lb-new', 'new'));
    txt.append(line);
    const sub = subtitle(e, mode, lead);
    if (sub) txt.append(el('small', '', sub));
    r.append(txt);
    const on = isFav(e);
    if (!e.formats.length) r.append(el('span', 'lb-mark', 'PDF'));
    else if (on && gid !== FAV_KEY) {
      const mark = el('span', 'lb-mark is-fav');
      mark.innerHTML = icon('star');
      r.append(mark);
    }

    // форматы, звёздочка и корзина — поверх конца строки и только при наведении: место у названия они не занимают
    const side = el('span', 'lb-side');
    if (e.formats.length) {
      const main = e.formats.find((f) => e.files[f] === current) || e.formats[0]; // его открывает сама строка
      for (const f of [...e.formats.filter((f) => f !== main), ...(e.pdf ? ['pdf'] : [])]) {
        const b = el('button', 'lb-badge' + (f === 'pdf' ? ' pdf' : ''), LABEL[f]);
        b.title = f === 'pdf' ? 'Open the PDF in a viewer' : `Open the ${LABEL[f]} file instead of ${LABEL[main]}`;
        b.tabIndex = -1;
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openEntry(e, f, gid);
        });
        side.append(b);
      }
    }
    if (e.formats.length) {
      const star = el('button', 'lb-act lb-fav' + (on ? ' is-on' : ''));
      star.innerHTML = icon('star');
      star.title = on ? 'Remove from Favorites' : 'Add to Favorites';
      star.setAttribute('aria-label', (on ? 'Remove from Favorites: ' : 'Add to Favorites: ') + e.title);
      star.setAttribute('aria-pressed', on);
      star.tabIndex = -1;
      star.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setFav(e, !on);
      });
      side.append(star);
    }
    if (native) {
      const del = el('button', 'lb-act lb-del');
      del.innerHTML = icon('trash');
      del.title = recycle ? 'Delete (Del): the files go to the Recycle Bin' : 'Delete (Del)';
      del.setAttribute('aria-label', 'Delete ' + e.title);
      del.tabIndex = -1;
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        askDelete(e, gid);
      });
      side.append(del);
    }
    r.append(side);
    r.title = e.formats.length ? [e.title, e.artist].filter(Boolean).join(' — ') + '\n' + e.rels[0] : 'The PDF opens in a viewer';
    r.addEventListener('click', () => openEntry(e, null, gid));
    r.addEventListener('keydown', (ev) => {
      if (ev.target !== r) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        openEntry(e, null, gid);
      } else if (ev.key === 'Delete' && native) {
        ev.preventDefault();
        askDelete(e, gid);
      }
    });
    return r;
  }

  /** Файл, открытый не из библиотеки: копия лежит в приложении, на диске его искать не нужно. */
  function outsideRow(o) {
    const r = el('div', 'lb-item is-outside');
    r.tabIndex = 0;
    r.setAttribute('role', 'button');
    const txt = el('span', 'lb-txt');
    const line = el('span', 'lb-line');
    line.append(el('b', '', o.name.replace(/\.(gpx?|gp\d|musicxml|mxl|xml)$/i, '')));
    txt.append(line, el('small', '', (native ? 'Not in the library · ' : 'Opened ') + shortDate(o.opened)));
    const side = el('span', 'lb-side');
    const x = el('button', 'lb-act');
    x.innerHTML = icon('close');
    x.title = 'Remove from Recent';
    x.setAttribute('aria-label', 'Remove from Recent');
    x.tabIndex = -1;
    x.addEventListener('click', (ev) => {
      ev.stopPropagation();
      recentRaw = recentRaw.filter((f) => f.name !== o.name);
      outside = outside.filter((f) => f.name !== o.name);
      onForgetOutside?.(o.name);
      render();
    });
    side.append(x);
    r.append(txt, side);
    r.title = o.name;
    r.addEventListener('click', () => onOpenOutside?.(o.name));
    r.addEventListener('keydown', (ev) => {
      if (ev.target === r && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        onOpenOutside?.(o.name);
      }
    });
    return r;
  }

  /** Недавние: песни из библиотеки и отдельные файлы вперемешку, новые сверху. */
  function recentItems(filter = () => true) {
    const lib = entries.filter((e) => openedAt(e) && filter(e)).map((e) => ({ e, t: openedAt(e) }));
    const own = outside.filter((o) => filter(null, o)).map((o) => ({ o, t: o.opened }));
    return [...lib, ...own].sort((a, b) => b.t - a.t);
  }

  function groupsFor(visible, tokens) {
    const searching = tokens.length > 0;
    const groups = [];
    const add = (id, name, items, extra = {}) => items.length && groups.push({ id, name, items, ...extra });
    const byTime = (list, time) => {
      const out = new Map();
      for (const it of list) {
        const p = period(time(it));
        if (!out.has(p)) out.set(p, []);
        out.get(p).push(it);
      }
      return out;
    };

    if (!searching) {
      const fav = visible.filter(isFav).sort((a, b) => cmp(a.title, b.title) || cmp(a.group, b.group));
      add(FAV_KEY, 'Favorites', fav, { fav: true });
    }
    if (!searching && sort !== 'opened') {
      const recent = recentItems().slice(0, RECENT_N);
      if (recent.some(x => x.o) || recent.length < visible.length) {
        add(RECENT_KEY, 'Recent', recent.map(x => x.e || { outside: x.o }), { recent: true });
      }
    }
    if (sort === 'folder') {
      const by = new Map();
      for (const e of visible) {
        if (!by.has(e.collection)) by.set(e.collection, []);
        by.get(e.collection).push(e);
      }
      // папка Songsterr — первой: туда ложатся новые песни
      const names = [...by.keys()].sort((a, b) => isSongsterr(b) - isSongsterr(a));
      for (const n of names) add('dir:' + n, n, by.get(n), { tree: true });
    } else if (sort === 'title') {
      const by = new Map();
      for (const e of [...visible].sort((a, b) => cmp(a.title, b.title) || cmp(a.group, b.group))) {
        const c = e.title.trim().charAt(0).toUpperCase();
        const letter = /\p{L}/u.test(c) ? c : '#';
        if (!by.has(letter)) by.set(letter, []);
        by.get(letter).push(e);
      }
      for (const [l, items] of [...by].sort((a, b) => (a[0] === '#') - (b[0] === '#') || cmp(a[0], b[0]))) add('title:' + l, l, items);
    } else if (sort === 'artist') {
      const by = new Map();
      for (const e of visible) {
        const k = norm(e.group);
        if (!by.has(k)) by.set(k, { name: e.group, items: [] });
        const g = by.get(k);
        if (e.nameArtist && !g.fromName) Object.assign(g, { name: e.group, fromName: true }); // написание из имён файлов
        g.items.push(e);
      }
      for (const g of [...by.values()].sort((a, b) => cmp(a.name, b.name))) {
        add('artist:' + norm(g.name), g.name, g.items, { tree: true });
      }
    } else if (sort === 'added') {
      const list = [...visible].sort((a, b) => b.mtime - a.mtime || cmp(a.title, b.title));
      for (const [p, items] of byTime(list, (e) => e.mtime)) add('added:' + p, p, items);
    } else {
      const shown = new Set(visible);
      const match = (e, o) => (e ? shown.has(e) : tokens.every((t) => norm(o.name).includes(t)));
      const rec = recentItems(match);
      for (const [p, items] of byTime(rec, (x) => x.t)) add('opened:' + p, p, items.map((x) => x.e || { outside: x.o }));
      const rest = visible.filter((e) => !openedAt(e)).sort((a, b) => cmp(a.title, b.title));
      add('opened:never', 'Not opened yet', rest);
    }
    // единственную папку сворачивать незачем: она открыта, пока её не закроют
    const trees = groups.filter((g) => g.tree);
    for (const g of trees) g.folds = trees.length > 1;
    return groups;
  }

  const holdsCurrent = (items) => !!current && items.some((e) => e.rels?.includes(current));

  function toggle(set, key, id, ev) {
    if (!set.delete(id)) set.add(id);
    store.set(key, [...set]);
    render();
    const head = ref.list.querySelector(`[data-nav="${CSS.escape(id)}"]`);
    // с клавиатуры фокус остаётся на заголовке; после мыши пробел снова запускает таб
    if (!ev.detail) head?.focus({ preventScroll: true });
    if (head?.getAttribute('aria-expanded') !== 'true') return;
    // раскрыли у нижнего края — подвинуть список так, чтобы содержимое было видно, а заголовок остался на экране
    const view = ref.list.getBoundingClientRect();
    const box = head.closest('.lb-album, .lb-group').getBoundingClientRect();
    const above = head.matches('.lb-album-btn') ? head.closest('.lb-group').querySelector('.lb-group-head').offsetHeight : 0;
    const by = Math.min(box.bottom - view.bottom, box.top - view.top - above);
    if (by > 0) ref.list.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function albumSection(a, mode, gid) {
    const open = unfolded.has(a.id);
    const box = el('div', 'lb-album' + (open ? '' : ' is-closed'));
    const tog = el('button', 'lb-album-btn');
    tog.dataset.nav = a.id;
    tog.title = a.name;
    tog.setAttribute('aria-expanded', open);
    tog.classList.toggle('has-current', !open && holdsCurrent(a.items));
    tog.innerHTML = icon('chevron', 'lb-chev');
    tog.append(el('b', '', a.name), el('span', 'lb-group-count', String(a.items.length)));
    tog.addEventListener('click', (ev) => toggle(unfolded, 'tabs.libOpen', a.id, ev));
    box.append(tog);
    if (open) {
      const nums = a.items.some((e) => e.track != null);
      const lead = leadArtist(a.name, a.items);
      for (const e of a.items) box.append(row(e, a.weak ? 'folder' : mode, gid, { nums, lead }));
    }
    return box;
  }

  function section(g, searching) {
    const open = searching || (g.folds ? unfolded.has(g.id) : !closed.has(g.id));
    const pinned = g.recent || g.fav; // «Избранное» и «Недавние» сверху: песни из них есть и в своих папках
    const sec = el('section', 'lb-group' + (open ? '' : ' is-closed') + (pinned ? ' is-pinned' : '') + (g.recent ? ' is-recent' : '') + (g.fav ? ' is-fav' : ''));
    sec.dataset.gid = g.id;
    const head = el('div', 'lb-group-head');
    const tog = el('button', 'lb-group-btn');
    tog.dataset.nav = g.id;
    tog.title = g.name;
    tog.setAttribute('aria-expanded', open);
    tog.classList.toggle('has-current', !open && !pinned && holdsCurrent(g.items));
    tog.innerHTML = icon(g.recent ? 'recent' : g.fav ? 'star' : 'chevron', 'lb-chev');
    tog.append(el('b', '', g.name));
    if (!g.recent) tog.append(el('span', 'lb-group-count', String(g.items.length)));
    tog.addEventListener('click', (ev) => {
      if (searching) return;
      if (g.folds) toggle(unfolded, 'tabs.libOpen', g.id, ev);
      else toggle(closed, 'tabs.libClosed', g.id, ev);
    });
    head.append(tog);
    sec.append(head);
    if (open) {
      const box = el('div', 'lb-items');
      const mode = g.tree ? sort : 'flat';
      const { albums, loose } = g.tree && !searching ? branch(g.items, TREE[sort].album) : { albums: [], loose: g.items };
      const lead = g.tree ? leadArtist(g.name, g.items) : '';
      for (const a of albums) box.append(albumSection(a, 'album', g.id));
      for (const it of loose) box.append(it.outside ? outsideRow(it.outside) : row(it, mode, g.id, { lead }));
      sec.append(box);
    }
    return sec;
  }

  function render() {
    ref.pdfOnly.setAttribute('aria-pressed', showPdf);
    ref.sortLabel.textContent = SORT_LABEL[sort];
    ref.foot.hidden = !native || !dir;
    ref.dir.textContent = dir || '';
    ref.pick.setAttribute('aria-label', 'Change the tabs folder: ' + (dir || ''));
    ref.pick.title = dir ? `${dir}\nClick to choose another folder` : 'Choose your tabs folder';
    const list = ref.list;
    const scroll = resetScroll ? 0 : list.scrollTop;
    resetScroll = false;
    list.replaceChildren();
    if (!native) {
      list.append(el('p', 'lb-note', 'The tabs folder library works in the Poly Amp app. Here you can drop a file onto the page or press Ctrl+O.'));
      if (outside.length) list.append(section({ id: RECENT_KEY, name: 'Recent', items: outside.map((o) => ({ outside: o })), recent: true }, false));
      ref.count.textContent = '';
      return;
    }
    if (!loaded) {
      list.append(el('p', 'lb-note', 'Reading the folder…'));
      return;
    }
    if (!dir) {
      const p = el('div', 'lb-empty');
      p.append(el('p', 'lb-note', 'Choose your tabs folder — all Guitar Pro files from it and its subfolders will show up here.'));
      const b = el('button', 'btn btn-primary', 'Choose folder…');
      b.addEventListener('click', () => engine.tabsLibPick());
      p.append(b);
      list.append(p);
      ref.count.textContent = '';
      return;
    }
    if (error) list.append(el('p', 'lb-note bad', error));

    const tokens = norm(ref.q.value.trim()).split(/\s+/).filter(Boolean);
    const searching = tokens.length > 0;
    const visible = entries.filter((e) => (e.formats.length || showPdf) && tokens.every((t) => e.hay.includes(t)));
    const songs = entries.filter((e) => e.formats.length).length;
    const total = showPdf ? entries.length : songs;
    ref.count.textContent = String(searching ? visible.length : total);
    ref.count.title = searching ? `Found ${visible.length} of ${total}` : '';

    const groups = groupsFor(visible, tokens);
    ref.fold.hidden = searching || !groups.some((g) => g.folds && unfolded.has(g.id));
    if (!groups.some(g => g.items.length)) {
      for (const g of groups) list.append(section(g, searching));
      list.append(el('p', 'lb-note', searching ? 'Nothing found.' : 'No Guitar Pro files in this folder.'));
      return;
    }
    for (const g of groups) list.append(section(g, searching));
    list.scrollTop = scroll;
    const e = entryOf(revealRel);
    if (e) {
      revealRel = null;
      const sel = `.lb-item[data-key="${CSS.escape(e.key)}"]`;
      const r = (list.querySelector(`.lb-group:not(.is-pinned) ${sel}`) || list.querySelector(sel));
      r?.scrollIntoView({ block: 'nearest' });
    }
  }

  if (native) ref.ssBtn.addEventListener('click', e => {
    e.preventDefault();
    if (dir) engine.songsterr(ref.ssBtn.href);
    else engine.openUrl(ref.ssBtn.href);
  });

  // ---------- сортировка ----------
  function sortMenu(on) {
    ref.sortMenu.hidden = !on;
    ref.sortBtn.setAttribute('aria-expanded', on);
    if (!on) return;
    ref.sortMenu.replaceChildren(
      ...SORTS.map(([id, label]) => {
        const b = el('button', 'lb-menu-item');
        b.setAttribute('role', 'menuitemradio');
        b.setAttribute('aria-checked', id === sort);
        b.dataset.sort = id;
        b.innerHTML = icon('check', 'lb-menu-check');
        b.append(el('span', '', label));
        b.addEventListener('click', () => {
          sortMenu(false);
          ref.sortBtn.focus();
          if (id === sort) return;
          sort = id;
          store.set('tabs.libSort', sort);
          resetScroll = true;
          render();
        });
        return b;
      })
    );
    ref.sortMenu.querySelector('[aria-checked="true"]')?.focus();
  }
  ref.sortBtn.addEventListener('click', () => sortMenu(ref.sortMenu.hidden));
  ref.sortMenu.addEventListener('keydown', (e) => {
    const items = [...ref.sortMenu.querySelectorAll('.lb-menu-item')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.stopPropagation();
      sortMenu(false);
      ref.sortBtn.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!ref.sortMenu.hidden && !ref.sortMenu.contains(e.target) && !ref.sortBtn.contains(e.target)) sortMenu(false);
  });

  ref.fold.addEventListener('click', () => {
    unfolded.clear();
    store.set('tabs.libOpen', []);
    resetScroll = true;
    render();
  });

  // ---------- поиск, фильтр, папка ----------
  let timer = null;
  ref.q.addEventListener('input', () => {
    clearTimeout(timer);
    resetScroll = true;
    if (!ref.q.value.trim()) revealRel = current; // поиск очистили — к открытой песне
    timer = setTimeout(render, 90);
  });
  ref.q.addEventListener('keydown', (e) => {
    if (e.isComposing || !['Escape','Enter','ArrowDown'].includes(e.key)) return;
    clearTimeout(timer);
    if (e.key === 'Escape') {
      if (!ref.q.value) return ref.q.blur();
      ref.q.value = '';
      resetScroll = true;
      revealRel = current;
      render();
      return;
    }
    e.preventDefault();
    if (e.repeat) return;
    render();
    if (e.key === 'ArrowDown') ref.list.querySelector(NAV)?.focus();
    else if (ref.q.value.trim()) ref.list.querySelector('.lb-item')?.click(); // Enter — открыть первое найденное
  });
  // стрелки ходят по видимым строкам и заголовкам; вправо — раскрыть, влево — свернуть или подняться к заголовку
  const NAV = '.lb-item[tabindex], .lb-group-btn, .lb-album-btn';
  ref.list.addEventListener('keydown', (e) => {
    if (!e.target.matches(NAV) || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const items = [...ref.list.querySelectorAll(NAV)];
    const i = items.indexOf(e.target);
    if (e.key === 'ArrowUp') return (i ? items[i - 1] : ref.q).focus();
    if (e.key === 'ArrowDown') return items[i + 1]?.focus();
    const open = e.target.getAttribute('aria-expanded');
    if (open === (e.key === 'ArrowRight' ? 'false' : 'true')) return e.target.click();
    if (e.key === 'ArrowRight') return open && items[i + 1]?.focus();
    const album = e.target.closest('.lb-album')?.querySelector('.lb-album-btn');
    (album && album !== e.target ? album : e.target.closest('.lb-group')?.querySelector('.lb-group-btn'))?.focus();
  });
  ref.pdfOnly.addEventListener('click', () => {
    resetScroll = true;
    showPdf = !showPdf;
    store.set('tabs.libPdf', showPdf);
    render();
  });
  ref.pick.addEventListener('click', () => engine.tabsLibPick());
  ref.refresh.addEventListener('click', () => {
    loaded = false;
    render();
    engine.tabsLib();
  });
  ref.search.hidden = ref.filters.hidden = !native;

  if (native) {
    engine.on('tabsLib', (m) => {
      loaded = true;
      if (dir !== m.dir) confirming = null;
      dir = m.dir || null;
      error = m.error || null;
      entries = buildEntries(m.items || []);
      recycle = m.recycle !== false;
      if (confirming && !entries.some((e) => e.key === confirming.key)) confirming = null;
      splitRecent();
      if (fresh.has(revealRel) && entryOf(revealRel)) unfoldTo(entryOf(revealRel)); // скачанная песня появилась в списке
      render();
    });
  }
  render();

  return {
    /** Попросить список (при первом показе вкладки). */
    load() {
      if (native && !loaded) engine.tabsLib();
    },
    /** Какой файл сейчас открыт — его строка подсвечивается, а время открытия запоминается. */
    setCurrent(rel) {
      current = rel;
      if (rel) {
        opened[rel] = Date.now();
        saveOpened();
      }
      render();
    },
    /** Недавние файлы из IndexedDB ({ name, opened }, новые первыми). */
    setRecent(list) {
      recentRaw = list;
      splitRecent();
      render();
    },
    /** Только что скачанная песня: метка «new» и прокрутка к ней. */
    markNew(rel) {
      fresh.add(rel);
      revealRel = rel;
      const e = entryOf(rel);
      if (e) unfoldTo(e);
      render();
    },
    /** В избранном ли песня (rel — любой её файл); null — файла нет в библиотеке. */
    isFav(rel) {
      const e = entryOf(rel);
      return e ? isFav(e) : null;
    },
    /** Звёздочка у песни; ответ — новое состояние или null, если файла нет в библиотеке. */
    toggleFav(rel) {
      const e = entryOf(rel);
      if (!e) return null;
      setFav(e, !isFav(e));
      return isFav(e);
    },
    focusSearch: () => ref.q.focus(),
  };
}
