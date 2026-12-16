// One column per played measure, including repeats. Pointer selection snaps to whole bars.
export function createRoadMap(host, { seek, loop, clear }) {
  host.innerHTML = `<span class="road-mode"></span>
    <div class="road-strip" role="slider" tabindex="0" aria-label="Song bars" aria-valuemin="1">
      <svg preserveAspectRatio="none" aria-hidden="true"><path/></svg>
      <i class="road-range" hidden></i><i class="road-cursor"></i>
    </div>
    <button class="road-loop" type="button" title="Repeat the current bar, or drag across the strip to repeat several bars"></button>`;
  const strip = host.querySelector('.road-strip');
  const cursor = host.querySelector('.road-cursor');
  const span = host.querySelector('.road-range');
  const button = host.querySelector('button');
  const svg = host.querySelector('svg');
  let bars = [];
  let current = 0;
  let drag = null;
  let selection = null;

  function barAt(tick) {
    let lo = 0, hi = bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tick < bars[mid].end) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
  function displayRange(range) {
    span.hidden = !range;
    if (range) {
      span.style.left = 100 * range.a / bars.length + '%';
      span.style.width = 100 * (range.b - range.a + 1) / bars.length + '%';
    }
    button.textContent = range ? `Clear  ${range.a + 1}–${range.b + 1}  ×` : 'Loop bar';
    button.title = range ? 'Clear the range and disable looping' : 'Repeat this bar or drag over several bars';
  }
  function choose(a, b) {
    if (!bars.length) return;
    loop(bars[a].start, bars[b].end);
  }
  button.onclick = () => selection ? clear() : choose(current, current);
  function indexAt(e) {
    const r = strip.getBoundingClientRect();
    return Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - r.left) * bars.length / r.width)));
  }
  strip.onpointerdown = (e) => {
    if (!bars.length || !e.isPrimary || e.button !== 0) return;
    strip.setPointerCapture(e.pointerId);
    drag = indexAt(e);
  };
  strip.onpointermove = (e) => {
    if (!bars.length || !e.isPrimary) return;
    const i = indexAt(e);
    strip.title = `Bar ${i + 1} of ${bars.length} · Click to jump · Drag to loop`;
    if (drag != null) displayRange({ a: Math.min(i, drag), b: Math.max(i, drag) });
  };
  strip.onpointerup = (e) => {
    if (drag == null || !e.isPrimary) return;
    const a = drag, b = indexAt(e);
    drag = null;
    displayRange(selection);
    if (a === b && !e.shiftKey) seek(bars[b].start);
    else choose(Math.min(a, b), Math.max(a, b));
  };
  strip.onpointercancel = strip.onlostpointercapture = () => {
    drag = null;
    displayRange(selection);
  };
  strip.onkeydown = (e) => {
    if (!bars.length) return;
    const to = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: bars.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    seek(bars[Math.max(0, Math.min(bars.length - 1, to))].start);
  };
  function position(tick) {
    if (!bars.length) return;
    const i = barAt(tick);
    if (i !== current) {
      current = i;
      strip.setAttribute('aria-valuenow', i + 1);
    }
    const { start, end } = bars[i];
    const fraction = Math.max(0, Math.min(1, (tick - start) / Math.max(1, end - start)));
    cursor.style.left = 100 * (i + fraction) / bars.length + '%';
  }
  return {
    position,
    setSong(measures, items) {
      drag = selection = null;
      bars = measures;
      current = -1;
      if (!bars.length) return;
      strip.setAttribute('aria-valuemax', bars.length);
      const counts = new Uint32Array(bars.length);
      let peak = 1;
      for (const it of items) peak = Math.max(peak, ++counts[barAt(it.tick)]);
      svg.setAttribute('viewBox', `0 0 ${bars.length * 10} 24`);
      const columns = Array.from(counts, (count, i) =>
        `M${i * 10} 24v-${3 + Math.round(20 * count / peak)}h9.6V24Z`);
      svg.firstElementChild.setAttribute('d', columns.join(''));
      position(0);
      displayRange(null);
    },
    sync(nextMode, range) {
      host.firstElementChild.textContent = { listen: 'Listen', along: 'Play along', wait: 'Wait for me' }[nextMode];
      selection = range && bars.length ? { a: barAt(range.startTick), b: barAt(range.endTick) } : null;
      if (drag == null) displayRange(selection);
    },
  };
}
