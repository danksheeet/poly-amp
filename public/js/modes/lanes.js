// A fixed string grid. Time moves right to left, stacked numbers share an attack.
const names = 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ');
const colors = ['#ff9690','#efbc79','#e6d88e','#83d7b3','#86cafa','#b9a6fa'];
const pitch = midi => names[midi % 12] || '';
const fret = it => it.dead ? '×' : String(it.f);
function technique(it) {
  return [it.pm && 'PM', it.tap && 'T', it.harm && '◇', it.tech].filter(Boolean).join(' ');
}

export function drawLanes(c, w, h, tl, now, lowerBound, visible, reverse, look, stats, feedback, waiting, range, guides=true, running=true) {
  const n = tl.strings;
  const small = w < 760 || h < 410;
  const pad = small ? 15 : 32;
  const head = Math.min(h * .23, small ? 76 : 118);
  const step = Math.min(96, (h - head - 44) / (n + .65));
  const top = head + (h - head - step * n) / 2;
  const base = top + step * n;
  const y = s => top + ((reverse ? s : n-1-s) + .5) * step;
  const color = s => n <= 6 ? colors[s] : ['#9cb4c9','#ea9dd5',...colors].slice(-n)[s] || '#d5dfdc';
  const rail = small ? 74 : 105;
  const line = Math.round(Math.max(rail + 56, w * .239));
  const rate = (w-line-12)/(look*1000);
  const x = ms => line + (ms-now)*rate;
  const size = Math.max(12, Math.min(step*.71, w*.05, 58));
  function text(t, a, b, px, ink, align='center', max=w, weight=600) {
    c.font = weight+' '+Math.round(px)+'px "Segoe UI", sans-serif';
    c.fillStyle = ink;
    c.textAlign = align;
    c.fillText(t,a,b,max);
  }
  function box(a,b,width,height,ink,r=0) {
    c.fillStyle=ink;
    if (!r) return c.fillRect(a,b,width,height);
    c.beginPath();
    c.roundRect(a,b,width,height,r);
    c.fill();
  }
  c.textBaseline='middle';
  box(0,0,w,h,'#131918');
  const groups=[];
  for(let i=lowerBound(now-8500); i<tl.items.length; i++) {
    const it=tl.items[i];
    if(it.ms > now+look*1000+250) break;
    if(it.endMs<now-1200 || !visible(it) || (range && (it.tick<range.startTick || it.tick>range.endTick))) continue;
    if(groups.at(-1)?.ms!==it.ms) groups.push({ms:it.ms, notes:[]});
    groups.at(-1).notes.push(it);
  }
  // Release an old attack early enough to reveal the next on fast runs.
  const target = waiting ? groups.find(g=>g.notes[0].tick===waiting.tick) :
    groups.find((g,i)=>{
      const grace = Math.min(90, ((groups[i+1]?.ms ?? Infinity)-g.ms)*.4);
      return g.ms >= now-grace && !g.notes[0].state;
    });
  const focus = target?.notes || [];
  const hit = target && Math.abs(target.ms-now)<90;
  const one = focus[0];
  const chord = focus.length>1;
  const accent = chord || !one ? '#c5dcae' : color(one.s);
  const caption = small ? 11 : 13;
  const main = Math.min(head*.34,w*.029,38);
  const stamp = head*.34;
  text(!running ? 'PREVIEW' : waiting ? 'PLAY TO CONTINUE' : hit ? 'PLAY' : one ? 'NEXT' : 'REST',pad,stamp,caption,accent,'left',w*.23,700);
  const info = chord ? (one.chord?.name || 'Chord')+'   ·   '+focus.length+' strings' :
    one ? 'String '+(n-one.s)+'   '+pitch(tl.tuning[one.s])+'    /    '+(one.dead?'Mute':one.f?'Fret '+one.f:'Open') : '—';
  text(info,pad,head*.68,main,'#e2e8df','left',w*.42);
  if(one) {
    const finger = guides && one.f>0 && !one.dead && ['Thumb','Index finger','Middle finger','Ring finger','Little finger'][one.finger];
    const position = one.s===0 ? 'Thickest string' : one.s===n-1 ? 'Thinnest string' :
      ['1st','2nd','3rd','4th','5th','6th','7th','8th'][n-one.s-1]+' from top';
    const action = chord ? Array.from({length:n},(_,s)=>focus.find(it=>it.s===s)).map(it=>it?fret(it):'–').join('  ') :
      [finger || (reverse ? position.replace('top','bottom') : position),technique(one)].filter(Boolean).join('   ·   ');
    text(chord?'TOGETHER   /   THICK → THIN':'POSITION',w*.49,stamp,caption,'#9daea6','left',w*.25);
    text(action,w*.49,head*.68,main*.66,accent,'left',w*.25);
  }
  text(feedback?.text || (stats?'ACCURACY':'READ RIGHT TO LEFT'), w-pad,stamp,caption,feedback?.color||'#aab8ae','right',w*.19);
  text(stats ? (stats.total?Math.round(stats.hit*100/stats.total)+'%':'—')+'   ×'+stats.streak : '0  open    ×  mute',w-pad,head*.68,main*.67,'#c9d4ce','right',w*.2);
  box(0,head,w,1,'#35413d');
  for(let s=0;s<n;s++) {
    const active=focus.some(it=>it.s===s);
    box(0,y(s)-step*.5,w,step,active?color(s)+'14':s%2?'#ffffff03':'#ffffff07');
    box(rail,y(s),w-rail,1+2*(1-s/n),color(s)+(active?'a0':'44'));
    text(n-s,rail*.27,y(s),Math.min(step*.48,26),active?'#fff':'#b4c0bb');
    text(pitch(tl.tuning[s]),rail*.68,y(s),Math.min(step*.48,25),color(s));
  }
  c.save();
  c.beginPath();c.rect(rail,head+1,w-rail,h-head);c.clip();
  for(const times of guides ? [tl.beats,tl.bars] : [tl.bars]) {
    let a=0,b=times.length;
    while(a<b) { const m=(a+b)>>1; if(x(times[m])<rail) a=m+1; else b=m; }
    for(let i=a;i<times.length && x(times[i])<w;i++){
      const pos=x(times[i]), major=times===tl.bars;
      box(pos,top,1,step*n,major?'#52625c':'#303a37');
      if(major && Math.abs(pos-line)>48) text(i+1,pos,base+16,12,'#899f94');
    }
  }
  box(rail,top,line-rail,step*n,'#090e1077');
  box(line-7,top,14,step*n,'#cbf3b51b');
  box(line-1,top-5,3,step*n+10,'#d2e5c5');
  text('▼',line,top-14,16,'#d2e5c5');
  text('PLAY',line,base+16,12,'#d2e5c5');
  // Sustains are behind every attack, even across the next beat.
  for(const g of groups) {
    for(const it of g.notes) {
      if(it.endMs-it.ms>520 && x(it.endMs)>rail)
        box(x(it.ms),y(it.s)-3,(it.endMs-it.ms)*rate,6,color(it.s)+'55',3);
    }
  }
  for(let j=groups.length-1;j>=0;j--) {
    const g=groups[j], active=g===target, pos=x(g.ms);
    const past=g.ms<now-90;
    const gap=Math.min(groups[j+1]?.ms-g.ms || Infinity,g.ms-groups[j-1]?.ms || Infinity)*rate;
    const width=Math.max(14,Math.min(size, gap*.87));
    const height=Math.min(size,width*1.28);
    c.globalAlpha = active ? 1 : past ? .35 : .92;
    if(g.notes.length>1 && pos>=rail) {
      const ys=g.notes.map(it=>y(it.s));
      box(pos-width*.47,Math.min(...ys),width*.94,Math.max(...ys)-Math.min(...ys),active?'#c4e1b745':'#869d9436',5);
      if(gap>48 && Math.abs(pos-line)>36) text(g.notes[0].chord?.name || '',pos,top-14,14,'#c0ccbf','center',gap*.86);
    }
    for(const it of g.notes) {
      const row=y(it.s), col=color(it.s);

      if(pos<rail+width/2) continue;
      if(active) box(pos-width/2-4,row-height/2-4,width+8,height+8,'#eff6e7',9);
      box(pos-width/2,row-height/2,width,height,active?col:'#202927',6);
      if(!active) box(pos-width/2,row-height/2,width,height,col+'3d',6);
      text(it.state==='hit'?'✓':fret(it),pos,row-1,height*.68,active?'#0d1618':it.state==='miss'?'#ff948e':col,'center',width*.91,750);
      if(it.prevMiss && !past) text('!',pos-width/2-10,row,15,'#ff948e');
      const tech=technique(it);
      if(tech && gap>width+20) text(tech,pos+width/2+5,row-8,13,col,'left',gap-width-6);
    }
  }
  c.restore();
}
