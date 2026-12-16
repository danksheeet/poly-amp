// Type specimens for the Sound panel. Only static labels are inserted in the SVG.
const ink = 'var(--ink)', accent = 'currentColor';
const repeat = (n, fn) => Array.from({length:n}, (_,i)=>fn(i)).join('');
function word(text, size, y, color=ink, x=270, outline=false) {
  const paint = outline ? `fill="none" stroke="${color}" stroke-width="2"` : `fill="${color}"`;
  return `<text x="${x}" y="${y}" ${paint} text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${size}" letter-spacing="-.055em">${text}</text>`;
}
const group = (transform, body) => `<g transform="${transform}">${body}</g>`;
const arrow = (x,y) => `<path stroke="currentColor" stroke-width="18" fill="none" d="M${x} ${y}h121m-55 -55l55 55 -55 55"/>`;
export function signalFigure(type, cabType=0) {
  switch (type) {
    case 'vst3':
      return group('translate(32 0) skewX(-9)',word('VST',201,269,ink,189)+word('3',167,186,accent,451));
    case 'delay':
      return repeat(3,i=>`<g opacity="${.23+i*.22}">${word('Delay',165,262-i*30,accent,301-i*18,true)}</g>`)+word('Delay',165,172,ink,247);
    case 'gate':
      return word('Gate',198,252)+`<path d="M19 72V288M521 72V288" stroke="currentColor" stroke-width="10"/>`;
    case 'comp':
      return group('translate(0 81) scale(1 .68)',word('Comp',170,201))+
        `<path d="M70 78H470M70 264H470" stroke="currentColor" stroke-width="9"/>`;
    case 'drive':
      return group('translate(45 0) skewX(-16)',word('Drive',194,253,accent));
    case 'pedal':
      return word('Pedal',165,248)+word('•',95,126,accent,494);
    case 'chorus':
      return word('Chorus',151,217,accent,249,true)+word('Chorus',151,247,ink,285);
    case 'phaser':
      return group('rotate(-12 270 180)',word('Phaser',157,228,accent));
    case 'tremolo':
      return word('Trem',155,238,ink,191)+word('olo',103,238,accent,451);
    case 'reverb':
      return word('Verb',182,277,ink,300)+word('Re',125,123,accent,120);
    case 'space':
      return word('Space',178,238,accent,270,true);
    case 'amp':
      return word('Amp',203,238,ink,246)+word('+',112,118,accent,496);
    case 'polyamp':
      return word('Poly',135,119,accent,152)+word('Amp',172,283,ink,325);
    case 'cab':
      return word('Cab',210,257,ink,235)+word('IR',68,140,accent,494);
    case 'polycab':
      return word('Cab',208,261,ink,211)+word(['4×12','2×12','1×12'][cabType]||'4×12',72,129,accent,444);
    case 'in': return arrow(54,180)+word('IN',228,262,ink,347);
    case 'out': return word('OUT',177,241,ink,183)+arrow(379,180);
    default: return '';
  }
}
