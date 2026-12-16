// Transport for the full-screen practice view. The score player remains the only song clock.
export function createSession(host, actions) {
  const panel = document.createElement('div');
  panel.className = 'session';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="ss-row">
      <button data-id="exit" title="Back to tabs (H)">‹ Tabs</button>
      <strong data-id="title"></strong>
      <span data-id="info"></span>
      <button data-id="settings" title="Timing and display">Display</button>
      <button data-id="restart" title="Restart selection (Home)">Restart</button>
      <button data-id="play" class="ss-primary"></button>
    </div>
    <div class="ss-row ss-setup" data-id="setup">
      <label>Part<select data-id="part"></select></label>
      <label>Play style<select data-id="mode"><option value="wait">Wait for me</option><option value="along">Play along</option><option value="listen">Listen</option></select></label>
      <label>Notes<select data-id="level"><option value="1">Easy</option><option value="2">Medium</option><option value="3">Hard</option><option value="4">Full</option><option value="5">Adaptive</option></select></label>
      <label data-id="tempo">Speed <output data-id="pct"></output><input type="range" min="25" max="125" step="5" data-id="speed"></label>
      <button data-id="practice">Repeat phrase</button>
      <label data-id="auto"><input type="checkbox" data-id="faster" checked> +5% at 90%</label>
    </div>
    <div class="ss-row ss-help">
      <span data-id="hint"></span>
      <label data-id="guideLabel"><input type="checkbox" data-id="guide"> Guide guitar</label>
      <label data-id="metroLabel"><input type="checkbox" data-id="metro"> Click</label>
      <button data-id="hear">Hear note</button>
      <button data-id="skip">Skip · S</button>
      <select data-id="parts" aria-label="Section scores" hidden></select>
      <button data-id="weak" hidden>Practise selection</button>
    </div>`;
  host.prepend(panel);
  const ui = Object.fromEntries([...panel.querySelectorAll('[data-id]')].map(e=>[e.dataset.id,e]));
  const {opts} = actions;
  let phase = 'off', count = null, timer, result = '', lap = '';
  const running = () => phase === 'run';
  function render() {
    if (panel.hidden) return;
    const wait = opts.mode === 'wait';
    const live = running() || !!count;
    ui.setup.hidden = live || phase === 'done';
    ui.play.textContent = live ? 'Pause' : phase === 'pause' ? 'Resume' : phase === 'done' ? 'Replay' : 'Start';
    ui.play.disabled = !actions.ready();
    ui.practice.disabled = !actions.ready();
    ui.mode.value = opts.mode;
    ui.level.value = opts.level;
    ui.speed.value = opts.speed;
    ui.pct.value = opts.speed+'%';
    ui.tempo.hidden = wait;
    ui.auto.hidden = !opts.loop || opts.mode !== 'along';
    ui.info.classList.toggle('ss-count',!!count);
    ui.info.textContent = count ? 'Start in '+Math.max(1,Math.ceil((count.until-performance.now())/count.beat)) :
      phase === 'done' ? 'Complete' : [ui.level.selectedOptions[0].text,wait?'Step by step':opts.speed+'%',lap].filter(Boolean).join('   /   ');
    ui.metroLabel.hidden = wait || phase === 'done';
    ui.metro.checked = opts.metro;
    ui.guideLabel.hidden = opts.mode !== 'along' || phase === 'done';
    ui.skip.hidden = ui.hear.hidden = !wait || !running();
    ui.parts.hidden = ui.weak.hidden = phase !== 'done' || !result.weak;
    ui.hint.textContent = phase === 'done' ? result.text :
      !actions.ready() ? 'Choose a guitar or bass part with notes.' :
      wait ? (running() ? 'Play the highlighted numbers together.' : 'Press Start to enable note detection.') + '   ·   0 = open   × = mute' :
      'Play when notes reach the strings.' +
      '   ·   Drag across bars to loop   ·   R repeat phrase   ·   Space pause';
  }
  function cancel() {
    clearInterval(timer);
    count = null;
  }
  function pause() {
    cancel();
    phase = 'pause';
    actions.pause();
    render();
  }
  function start() {
    if (!actions.ready()) return;
    if (running() || count) return pause();
    if (phase === 'done') actions.reset();
    if (opts.mode === 'wait') {
      phase = 'run';
      actions.wait();
      render();
      return;
    }
    const {ms,beat} = actions.timing();
    count = {ms,beat,until:performance.now()+3*beat};
    phase = 'count';
    let previous = 3;
    timer = setInterval(()=>{
      const remaining = Math.ceil((count.until-performance.now())/count.beat);
      if (previous === remaining && remaining>0) return;
      previous = remaining;
      if (performance.now() >= count.until) {
        cancel();
        phase = 'run';
        actions.play();
      }
      render();
    },32);
    render();
  }
  function prepare() {
    cancel();
    phase = 'ready';
    lap = '';
    actions.pause();
    render();
  }
  function practice(i) {
    prepare();
    actions.phrase(i);
    render();
  }
  ui.play.onclick = start;
  ui.exit.onclick = actions.exit;
  ui.restart.onclick = ()=>{ prepare(); actions.reset(); render(); };
  ui.practice.onclick = ()=>practice();
  ui.settings.onclick = ()=>actions.settings(ui.settings);
  ui.guide.onchange = ()=>actions.guide(ui.guide.checked);
  ui.metro.onchange = actions.metro;
  ui.hear.onclick = actions.hear;
  ui.skip.onclick = actions.skip;
  ui.mode.onchange = ()=>{ const m=ui.mode.value; prepare(); actions.mode(m); render(); };
  ui.level.onchange = ()=>{ const l=+ui.level.value; prepare(); actions.level(l); render(); };
  ui.part.onchange = ()=>{ prepare(); actions.part(+ui.part.value); render(); };
  ui.speed.oninput = ()=>{ actions.speed(+ui.speed.value); render(); };
  return {
    running, render, prepare,
    get counting() { return !!count; },
    open(title, tracks, selected) {
      panel.hidden = false;
      ui.title.textContent = title;
      ui.part.replaceChildren(...tracks.map(t=>new Option(t.name || 'Part '+(t.index+1), t.index)));
      ui.part.value = selected;
      prepare();
    },
    close() { cancel(); panel.hidden = true; phase = 'off'; },
    clock() {
      if (!count) return null;
      const speed = opts.speed/100;
      return {ms:count.ms-Math.max(0,count.until-performance.now())*speed, playing:true, speed};
    },
    pass(pct) {
      lap = 'Last '+pct+'%';
      if(ui.faster.checked && pct>=90 && opts.mode==='along' && opts.speed<100) actions.speed(Math.min(100,opts.speed+5));
      render();
    },
    finish(text,parts) {
      const weak = [...parts].sort((a,b)=>a.pct-b.pct)[0];
      phase = 'done';
      result = {text,weak};
      if(weak) {
        ui.parts.replaceChildren(...parts.map(p=>new Option(p.text+' · '+p.pct+'%',p.i)));
        ui.parts.value = weak.i;
        ui.weak.onclick = ()=>practice(+ui.parts.value);
      }
      render();
    },
    key(k,e) {
      if(panel.hidden) return false;
      if (['1','2','3'].includes(k)) {
        if (!e.repeat) {
          ui.mode.value = ['listen','along','wait'][+k-1];
          ui.mode.onchange();
        }
        return true;
      }
      const run = {space:start,escape:()=>running() || count ? pause() : actions.exit(),
        r:()=>practice(),home:()=>ui.restart.click(),s:()=>ui.skip.click(),
        h:actions.exit}[k];
      if(run) {
        if(!e.repeat && (k!=='s' || (running() && opts.mode==='wait'))) run();
        return true;
      }
      return ['l','c','ctrl+o','f','n'].includes(k) || (!!count && ['left','right','+','-'].includes(k));
    }
  };
}
