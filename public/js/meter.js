// Спокойные индикаторы уровня. Уровень приходит 60–100 раз в секунду; если рисовать каждый, полоска дрожит.
// Здесь полоска сразу поднимается до пика, а опускается плавно, с постоянной скоростью (как у индикаторов
// в микшерах), и перерисовывается не чаще 30 раз в секунду. Промежутки между кадрами сглаживает CSS (transition).

/**
 * @param {(v: number) => void} draw  рисует значение 0..1
 * @param {{ fall?: number, fps?: number }} [o]  fall — на сколько шкалы опускается за секунду
 * @returns {(v: number, now?: number) => void}
 */
export function smoothMeter(draw, { fall = 0.5, fps = 30 } = {}) {
  let shown = 0;
  let last = 0;
  let drawnAt = -Infinity;
  let drawn = -1;
  const every = 1000 / fps;
  return (v, now = performance.now()) => {
    const dt = last ? Math.min(0.25, (now - last) / 1000) : 0;
    last = now;
    shown = Math.max(v, shown - fall * dt, 0);
    if (now - drawnAt < every) return;
    drawnAt = now;
    const r = Math.round(shown * 500) / 500; // одинаковое значение не перерисовываем
    if (r === drawn) return;
    drawn = r;
    draw(r);
  };
}

/**
 * Среднее за окно: для чисел вроде загрузки процессора, которые прыгают от кадра к кадру.
 * @param {(avg: number) => void} show  вызывается не чаще раза в `every` мс со средним за это время
 */
export function averaged(show, every = 1000) {
  let sum = 0;
  let n = 0;
  let since = 0;
  return (v, now = performance.now()) => {
    if (!since) since = now;
    sum += v;
    n++;
    if (now - since < every) return;
    show(sum / n);
    sum = 0;
    n = 0;
    since = now;
  };
}
