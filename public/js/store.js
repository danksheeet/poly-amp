// Настройки и рекорды в localStorage.
const PREFIX = 'lad.';

// В программе снимок всех настроек уходит ещё и в файл settings.json: если хранилище WebView2 когда-нибудь
// окажется пустым, при запуске программа вернёт из него всё, включая избранное. В браузере копии нет.
const bridge = globalThis.chrome?.webview;
let pending = 0;

function backup() {
  clearTimeout(pending);
  pending = 0;
  const items = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(PREFIX)) items[k] = localStorage.getItem(k);
    }
  } catch {
    return;
  }
  bridge.postMessage({ t: 'settingsBackup', items });
}

// ползунки пишут настройки десятки раз в секунду — снимок не чаще раза в полторы секунды; он берёт всё,
// что успели записать к этому моменту, а запись после него назначает следующий
function scheduleBackup() {
  if (bridge && !pending) pending = setTimeout(backup, 1500);
}

if (bridge) {
  addEventListener('pagehide', () => pending && backup());
  scheduleBackup(); // первый снимок — сразу после запуска, даже если в этот раз ничего не поменяют
}

export const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {}
    scheduleBackup();
  },
};

export const fmtSec = (s) => s.toFixed(1) + ' s';
