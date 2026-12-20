// Run from the repo root. Use the bundled alphaTab renderer for each available bank.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const folder = 'public/vendor/alphatab';
const js = fs.readFileSync(folder + '/alphaTab.js', 'utf8');
// Expose the internal synthesizer only in this offline test process.
const api = {};
new Function('exports', 'module', js.replace('var TinySoundFont = class TinySoundFont',
  'exports.bankTest = () => ({TinySoundFont, Hydra, ByteBuffer, MidiFileWire, AlphaSynthAudioExporter, AlphaSynthMidiFileHandler, MidiFile}); var TinySoundFont = class TinySoundFont'))(api, {exports:api});
const {TinySoundFont, Hydra, ByteBuffer} = api.bankTest();
const sr = 44100;
const all = new Set(Array.from({length:128}, (_,i)=>i));
const out = 'native/bin/previews';
fs.mkdirSync(out, {recursive:true});
function load(file) {
  const bank = new Hydra();
  const bytes = new Uint8Array(fs.readFileSync(file));
  bank.load(ByteBuffer.fromBuffer(bytes), true);
  assert.equal(bank.sampleData.buffer, bytes.buffer);
  const synth = new TinySoundFont(sr);
  synth.masterVolume = 1;
  synth.loadPresets(bank, all, all, true);
  return configure(synth);
}
function configure(synth) {
  for (const ch of [0,1,2,3,4,9]) synth.channelSetVolume(ch,1);
  synth.bankNoteOn = (bank,p,k,v) => {
    const ch = bank ? 9 : p === 28 ? 3 : p >= 32 && p < 40 ? 1 : 0;
    synth.channelSetPresetNumber(ch,p,!!bank);
    synth.channelNoteOn(ch,k,v);
  };
  synth.bankNoteOff = (bank,p,k) => synth.channelNoteOff(bank ? 9 : p === 28 ? 3 : p >= 32 && p < 40 ? 1 : 0,k);
  return synth;
}
function play(synth, frames) {
  const x = new Float32Array(frames*2);
  for(let i=0;i<frames;i+=64) synth.synthesize(x,i*2, Math.min(64,frames-i));
  return x;
}
function rms(x) {
  return Math.sqrt(x.reduce((a,v)=>a+v*v,0)/x.length);
}
function check(file) {
  const s = load(file);
  const levels = {};
  for (const program of all) {
    assert(s.bankGetPresetName(0,program), 'Missing GM '+program);
    for(const key of (program>=24 && program<=34 ? [32,40,46,55,63,74,84] : [60])) {
      s.bankNoteOn(0,program,key,.8);
      const x = play(s,8192);
      assert(x.every(Number.isFinite));
      if(program>=24 && program<=34) {
        assert(rms(x)>0.0001, 'Silent '+program+' '+key);
        if(key===55) levels[program]=Math.round(20*Math.log10(rms(x)));
      }
      s.noteOffAll(true);
      play(s,2048);
    }
  }
  for(const key of [35,36,38,40,42,44,46,49]) {
    s.bankNoteOn(128,0,key,.9);
    const x = play(s,8192);
    assert(rms(x)>0.0001, 'Silent drum '+key);
    levels['d'+key]=Math.round(20*Math.log10(rms(x)));
    s.noteOffAll(true);
    play(s,2048);
  }
  console.log(file, JSON.stringify(levels));
}

function demo(file, s = load(file)) {
  const events = [];
  const beat = sr*60/106;
  function note(time, program, key, velocity, duration) {
    const bank=program===-1 ? 128 : 0, p=program===-1 ? 0 : program;
    events.push([Math.round(time*beat),()=>s.bankNoteOn(bank,p,key,velocity)]);
    events.push([Math.round((time+duration)*beat),()=>s.bankNoteOff(bank,p,key)]);
  }
  const chords=[[40,47,52,55,59,66],[36,43,52,55,59,64],[43,50,55,59,62,67],[38,45,50,54,57,64]];
  for(let bar=0;bar<8;bar++) {
    const notes=chords[bar%4], start=bar*4;
    for(let i=0;i<8;i++) {
      const t=start+i*.5;
      if(bar<4) note(t,bar<2?27:25,notes[[0,2,3,5,4,2,3,4][i]],i%2?.72:.88,.95);
      else if([0,3,4,6].includes(i)) {
        for(const d of [0,7,12]) note(t+d*.001,bar<6?29:30,notes[0]+d,.72,i===0?1.1:.44);
      } else note(t,28,notes[0],.77,.22);
      if(bar===0) continue;
      if([0,3,4,7].includes(i)) note(t,bar<4?33:34,notes[0]-12+(i===7?7:0),.83,i%2?.4:1.32);
      note(t,-1,i===7 && bar%2?46:42,i%2?.57:.79,.4);
      if(i===2 || i===6) note(t,-1,38,.88,.48);
      if(i===0 || i===4 || i===3 && bar%2) note(t,-1,36,.95,.48);
    }
  }
  const mix=new Float32Array(Math.ceil(beat*34)*2);
  let at=0;
  for(const [frame,trigger] of events.sort((a,b)=>a[0]-b[0])) {
    mix.set(play(s,frame-at),at*2);
    trigger();
    at=frame;
  }
  mix.set(play(s,mix.length/2-at),at*2);
  assert(mix.every(Number.isFinite));
  return mix;
}
const pairs = [['standard',folder+'/soundfont/poly-amp.sf2']];
if (process.argv.includes('--bench')) {
  assert(global.gc, 'Use node --expose-gc tools/soundfont/preview.cjs --bench');
  const bytes = new Uint8Array(fs.readFileSync(pairs[0][1]));
  const results = [];
  for (let i=0;i<8;i++) {
    global.gc();
    const bank = new Hydra();
    const synth = new TinySoundFont(sr);
    const start = performance.now();
    bank.load(ByteBuffer.fromBuffer(bytes), true);
    const parsed = performance.now();
    synth.loadPresets(bank, new Set([25,27,28,29,30,33,34]), new Set([36,38,42,46]), true);
    const loaded = performance.now();
    const buffers = process.memoryUsage().arrayBuffers / 1e6;
    const audio = demo(null,configure(synth));
    const rendered = performance.now();
    assert(rms(audio)>.001);
    if(i) results.push([parsed-start,loaded-start,buffers,rendered-loaded,audio.length/2/sr]);
  }
  console.log('Median parse ms, total setup ms, live + pending GC buffers MB, render ms, audio seconds:',
    results[0].map((_,i)=>results.map(r=>r[i]).sort((a,b)=>a-b)[3].toFixed(2)));
  process.exit(0);
}
for(const [name,file] of [['original','original']]){
  const sf=out+'/'+file+'.sf2';
  if(fs.existsSync(sf)) pairs.push([name,sf]);
}
function checkVoices(file, takes){
  const s=load(file);
  const voice=(ch,program,key,art=0,v=.82)=>{
    s.channelSetPresetNumber(ch,program,ch===9);
    s.channelNoteOn(ch,key,v,art);
    const live=s._voices.filter(v=>v.playingPreset!==-1);
    assert.equal(live.length,1,'one voice per attack');
    const r=live[0].region;
    const x=play(s,4096);
    assert(x.every(Number.isFinite) && rms(x)>.0001,'audible '+r.paName);
    s.noteOffAll(true);
    play(s,4096);
    return {r,x};
  };
  for(const [ch,p,key,count] of [[0,27,52,takes],[0,30,40,takes],[9,0,38,2],[9,0,42,2]]){
    const cycle=Array.from({length:count+1},()=>voice(ch,p,key));
    assert.equal(new Set(cycle.map(a=>a.r.samples)).size,count);
    assert.equal(cycle[0].r,cycle[count].r);
    assert.notDeepEqual(cycle[0].x,cycle[1].x);
  }
  assert.match(voice(0,27,40,2).r.paName,/^PA2X/);
  const clean=voice(1,27,56).x;
  for(const art of [1,3])assert.notDeepEqual(voice(2+art,27,56,art).x,clean);
  for(const p of [33,34]){
    const zones=[.4,.7,.92].map(v=>voice(1,p,35,0,v).r);
    assert.equal(new Set(zones).size,3);
  }
  for(const p of s.presets)for(const r of p.regions){
    if(r.paName && r.loopMode)assert(r.loopStart<r.loopEnd && r.loopEnd<r.samples.length);
  }
  console.log('Verified alternate takes, mutes, harmonics, bass layers and loops:',file);
}
function checkSongChanges(file) {
  const bank = new Hydra();
  bank.load(ByteBuffer.fromBuffer(new Uint8Array(fs.readFileSync(file))),true);
  const s = new TinySoundFont(sr);
  const switchTo = (...programs) => {
    s.loadPresets(bank,new Set(programs),new Set(),false);
    bank.pruneSamples();
    return new Set(bank._sampleCache.values());
  };
  const guitar = switchTo(27);
  const both = switchTo(27,33);
  const bass = switchTo(33);
  assert(guitar.size && bass.size && both.size > bass.size);
  for(const sample of guitar) assert(both.has(sample) && !bass.has(sample));
  for(const sample of bass) assert(both.has(sample));
  const again = switchTo(27);
  assert.equal(again.size,guitar.size);
  assert.deepEqual([...again][0],[...guitar][0]);
  console.log('Cached samples on song changes:',guitar.size,both.size,bass.size,again.size);
}
function checkExercise() {
  const {AlphaSynthAudioExporter, AlphaSynthMidiFileHandler, MidiFile, MidiFileWire} = api.bankTest();
  const settings = new api.Settings();
  const tabs = fs.readFileSync('public/js/modes/tabs.js','utf8');
  const tex = tabs.split('const DEMO = `')[1].split('`;')[0].replaceAll('\\\\','\\');
  const score = api.importer.ScoreLoader.loadAlphaTex(tex, settings);
  // Score -> MIDI generator -> transferable worker buffer -> note-on.
  const first=score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
  for(const [prop,value,art] of [['isPalmMute',true,1],['isDead',true,2],['harmonicType',1,3]]){
    const original=first[prop],file=new MidiFile();
    first[prop]=value;
    new api.midi.MidiFileGenerator(score,settings,new AlphaSynthMidiFileHandler(file)).generate();
    const decoded=MidiFileWire.decode(MidiFileWire.encode(file));
    assert(decoded.tracks.some(t=>t.events.some(e=>e.paArt===art)),prop+' lost in transit');
    first[prop]=original;
  }
  const midi = new MidiFile();
  new api.midi.MidiFileGenerator(score, settings, new AlphaSynthMidiFileHandler(midi)).generate();
  const exporter = new AlphaSynthAudioExporter({sampleRate:sr, masterVolume:1, metronomeVolume:0});
  exporter.loadMidiFile(midi);
  exporter.loadSoundFont(new Uint8Array(fs.readFileSync(pairs[0][1])));
  exporter.setup();
  const x=exporter.render(26000).samples;
  assert(x.length > sr*40 && x.every(Number.isFinite) && rms(x)>.001);
  console.log('Warm-up:',score.tracks.length,'tracks,',x.length/2/sr,'s, peak',x.reduce((a,b)=>Math.max(a,Math.abs(b)),0));
}
checkExercise();
checkSongChanges(pairs[0][1]);
const takes=pairs.map(([name,file])=>{
  if(name==="standard") checkVoices(file,2);
  check(file);
  const x=demo(file);
  console.log(name,'rms',rms(x),'peak',x.reduce((a,b)=>Math.max(a,Math.abs(b)),0));
  return x;
});
const gain=Math.min(...takes.map(x=>.88*rms(x)/x.reduce((a,b)=>Math.max(a,Math.abs(b)),0)));
for(const [i,x] of takes.entries()){
  const data=Buffer.alloc(44+x.length*2);
  data.write('RIFF'); data.writeUInt32LE(data.length-8,4); data.write('WAVEfmt ',8);
  data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(2,22);
  data.writeUInt32LE(sr,24);data.writeUInt32LE(sr*4,28);data.writeUInt16LE(4,32);data.writeUInt16LE(16,34);
  data.write('data',36);data.writeUInt32LE(data.length-44,40);
  const scale=32767*gain/rms(x);
  x.forEach((v,j)=>data.writeInt16LE(Math.round(v*scale),44+j*2));
  fs.writeFileSync(path.join(out,pairs[i][0]+'.wav'),data);
}
