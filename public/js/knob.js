// Linear parameter controls share the chain's original value domain and formatter.
export function createKnob({label,min,max,def,value,fmt = v=>v.toFixed(2),vertical=false,displayScale=1,onChange}) {
  const el = document.createElement(vertical ? 'div' : 'label');
  el.className = 'z-fader';
  const name = document.createElement('span');
  const input = document.createElement('input');
  const readout = document.createElement(vertical ? 'input' : 'output');
  Object.assign(input,{type:'range',min,max,step:'any'});
  input.setAttribute('role','slider');
  if (vertical) input.setAttribute('aria-orientation','vertical');
  if (vertical) {
    readout.className = 'amp-value';
    readout.inputMode = 'decimal';
    readout.title = 'Type a value from 0 to 10 · Enter to apply · Esc to cancel';
    readout.onfocus = () => readout.select();
    const commit = () => {
      const text = readout.value.trim().replace(',', '.');
      const number = Number(text);
      if (text !== fmt(value) && /^(\d+\.?\d*|\.\d+)$/.test(text) &&
          number >= min * displayScale && number <= max * displayScale) {
        set(number / displayScale);
      } else readout.value = fmt(value);
    };
    readout.onblur = commit;
    readout.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') readout.value = fmt(value);
      else commit();
      input.focus();
    };
  }
  el.append(name,input,readout);
  function setLabel(text) {
    name.textContent = text;
    if (vertical) readout.setAttribute('aria-label', text + ' value (0 to 10)');
    input.setAttribute('aria-label',text);
  }
  function set(v,silent=false) {
    const next = Math.max(min,Math.min(max,v));
    const changed = next !== value;
    value = next;
    input.value = value;
    if (vertical) input.style.setProperty('--position', ((value-min)/(max-min)*100)+'%');
    readout.value = fmt(value);
    input.setAttribute('aria-valuetext',readout.value);
    if (changed && !silent) onChange(value);
  }
  function step(dir,fine) { set(value + dir*(max-min)*(fine ? .005 : .02)); }
  // Reserve the width of the longest formatted value. Dragging across 9.9/10.0
  // or zero must not shift the track underneath the pointer.
  readout.style.minWidth = Math.max(...[min,max,def].map(v=>fmt(v).length))+'ch';
  input.title = 'Drag to adjust · Shift + arrows for fine control · Double-click to reset';
  input.oninput = ()=>set(input.valueAsNumber);
  el.ondblclick = e=>{ if (!vertical || e.target !== readout) set(def); };
  input.addEventListener('wheel',e=>{
    if (!e.deltaY) return;
    e.preventDefault();
    step(-Math.sign(e.deltaY),e.shiftKey);
  },{passive:false});
  input.onkeydown = e=>{
    const dir = {ArrowLeft:-1,ArrowRight:1,ArrowUp:1,ArrowDown:-1}[e.key];
    if (!dir) return;
    e.preventDefault();
    step(dir,e.shiftKey);
  };
  setLabel(label);
  set(value,true);
  return {el,set,setLabel,get:()=>value};
}
