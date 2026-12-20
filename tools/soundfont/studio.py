"""Render the recorded patches offline. No synthesis dependencies ship with the app."""
import io
from pathlib import Path
import zipfile
import numpy as np
import soundfile as sf

SRC = Path(__file__).resolve().parents[2] / 'native/bin/bank-sources'
NOTES = 'C C# D D# E F F# G G# A A# B'.split()
ELECTRIC = dict(zip((37,40,42,45,48,51,54,57,60,63,66,69,72,75,78,81,84,86),
                    'db2 e2 gb2 a2 c3 eb3 gb3 a3 c4 eb4 gb4 a4 c5 eb5 gb5 a5 c6 d6'.split()))


def eq(x, rate, points):
    """Interpolated amplitude response (Hz, dB), zero-padded for offline filtering."""
    n = 1 << (len(x)+4096).bit_length()
    freq, db = zip(*points)
    gain = np.interp(np.fft.rfftfreq(n, 1/rate), freq, db)
    return np.fft.irfft(np.fft.rfft(x, n)*10**(gain/20))[:len(x)]


def rms(x):
    return np.sqrt(np.mean(x*x))


def cut(x, rate):
    onset = np.argmax(abs(x) > .045*np.max(abs(x)))
    x = x[max(0, onset-int(.002*rate)):].copy()
    x *= np.minimum(1, np.arange(len(x))/(.0009*rate))
    return x


def tune(x, sr, key):
    # Estimate one sustained pitch, leaving the pick transient and vibrato intact.
    hz = 440*2**((key-69)/12)
    y = x[int(.14*sr):int(.62*sr)]
    y = (y-y.mean())*np.hanning(len(y))
    period = sr/hz
    cycles = min(12,max(1,round(.043*hz)))
    lag = period*cycles
    corr = np.fft.irfft(abs(np.fft.rfft(y,65536))**2)
    lo, hi = round(lag*.967), round(lag*1.033)
    j = lo + np.argmax(corr[lo:hi+1])
    if j in (lo,hi) or corr[j] < .58*corr[0]:
        return x
    a,b,c = corr[j-1:j+2]
    shift = (j+.5*(a-c)/(a-2*b))/lag
    return np.interp(np.arange(len(x))*shift,np.arange(len(x)),x)


def loop(x, rate, join):
    # Find a phase-coherent return point across several periods of the actual note.
    end = len(x)-32
    width = int(.088*rate)
    lo, hi = end-int(.38*rate), end-int(.19*rate)
    target = x[end-width:end]
    region = x[lo-width:hi]
    n = 1 << (len(region)+width).bit_length()
    dot = np.fft.irfft(np.fft.rfft(region,n)*np.fft.rfft(target[::-1],n))[width-1:len(region)]
    power = np.r_[0, np.cumsum(region**2)]
    energy = power[width:]-power[:-width]
    idx = np.argmax(dot/np.sqrt(energy+1e-12))
    start = lo+idx
    return join(x, start, end, width), start, end


def guitar(z, files, p, key, dynamic, take, seconds):
    if p == 25:
        x, sr = sf.read(next(SRC.glob(f'MartinGM2_{key:03d}_*.wav')))
    elif p == 24:
        name = NOTES[key%12]+str(key//12-1)
        path = next(SRC.glob(f'Spanish*/samples/{name}.flac'))
        x, sr = sf.read(path)
    elif p >= 33:
        name = NOTES[key%12] if key < 40 else 'E2'
        path = next(SRC.glob(('Finger' if p==33 else 'Picked') + f'*/samples/*/{name}.wav'))
        x, sr = sf.read(path)
    else:
        name = f'{ELECTRIC[key]}_{dynamic}_rr{take}.wav'
        x, sr = sf.read(io.BytesIO(z.read(files[name])))
    assert sr == 44100 and x.ndim == 1
    x = cut(x, sr)[:int(sr*seconds)]
    x = eq(x, sr, [(0,-80),(18,-16),(38 if p>=33 else 63,0)])
    x = tune(x, sr, key)
    x /= max(rms(x[:7000]), .01)
    t = np.arange(len(x))/sr
    if p in (29,30):
        # Tight preamp bass cut, two asymmetric stages and a voiced speaker response.
        x = eq(x, sr, [(0,-60),(64,-13),(115,-6),(290,-2),(800,1),(2400,3),(5800,-8),(10500,-44)])
        drive = (1.22 if p==29 else 2.65)*{'p':.48,'mp':.67,'mf':1,'f':1.37}[dynamic]
        x = np.tanh(x*drive+.12)-.1194
        x = eq(x, sr, [(0,-75),(50,-12),(120,0),(420,-2),(1200,0),(3800,2),(9800,-22)])
        x = np.tanh(x*(1.45 if p==29 else 2.15))
        x = eq(x, sr, [(0,-70),(56,-13),(106,3),(180,0),(360,-3),(640,-4 if p==30 else 0),
                       (1150,1),(1610,-1),(2260,2),(2780,-3),(3440,1),(4300,-6),(5600,-19),(7400,-40),(10000,-70)])
    elif p == 28:
        # Palm damping removes the upper partials before the fundamental dies.
        low = eq(x, sr, [(0,0),(300,0),(900,-14),(3400,-40)])
        x = np.tanh(.86*x)*np.exp(-t*25) + .55*low*np.exp(-t*14)
    elif p >= 33:
        x = eq(x, sr, [(0,-42),(39,1),(110,2),(270,-2),(750,0),(1750,3 if p==34 else -1),(4800,-5),(9000,-30)])
        # One recording per pitch. Shape the pick transient separately from
        # the sustain, so velocity changes tone without moving the onset.
        attack = {'mp':-.54,'mf':0,'f':.68}[dynamic]
        if attack:
            bright = eq(x, sr, [(0,-70),(220,-20),(900,0),(8000,0)])
            x += attack*bright*(.36+.64*np.exp(-t*12))
        x = .72*x+.6*np.tanh(1.3*x)
    elif p == 25:
        # The Martin has one take per pitch. Soften the pick on quiet notes.
        x = eq(x, sr, [(0,-60),(75,-3),(155,0),(850,0),
                       (4000,-6 if dynamic=='mp' else 1),(13000,-9)])
    elif p == 26:
        x = np.tanh(.67*x)
        x = eq(x, sr, [(0,-60),(100,2),(410,1),(1300,-2),(3300,-11),(6000,-32)])
    elif p == 27:
        x = np.tanh(.58*x)
        x = eq(x, sr, [(0,-60),(90,1),(430,-2),(1650,0),(3300,3),(4800,-2),(7800,-17),(11500,-40)])
    elif p == 24 and dynamic == 'mp':
        x = eq(x,sr,[(0,0),(700,0),(4200,-7),(9000,-18)])
    # Low-level early reflections, short enough to leave fast passages clear.
    dry = x.copy()
    for delay, gain in [(337,.068),(573,-.046),(1031,.032),(1631,.021)]:
        x[delay:] += dry[:-delay]*gain
    return x


def strings(zones, add, tc, join):
    # Each take occupies a non-overlapping velocity slice in ordinary SF2
    # players. Poly Amp groups the slices with a common PA2 sample tag.
    seconds = 1.12
    with zipfile.ZipFile(SRC/'guitar.zip') as z:
        files = {Path(name).name:name for name in z.namelist()}
        for p in [24,25,26,27,28,29,30,33,34]:
            keys = list(ELECTRIC)
            layers = [('mp',68),('mf',101),('f',127)]
            if p in (24,25):
                keys = [36,40,43,45,48,52,56,60,64,67,69,72,76,80,84]
                layers = [('mp',84),('f',127)]
            if p == 25:
                keys = [40,43,46,49,52,55,58,61,64,68,71,74,77,80,83]
            if p == 26:
                layers = [('mp',82),('f',127)]
            if p == 27:
                layers = [('p',48),('mp',76),('mf',104),('f',127)]
            if p >= 33:
                keys = list(range(28,40+(p==34)))
                layers = [('mp',68),('mf',101),('f',127)]
            zones[p] = []
            for i,key in enumerate(keys):
                lo = (keys[i-1]+key)//2+1 if i else 0
                hi = (keys[i+1]+key)//2 if i+1<len(keys) else 127
                first = 1 if 26 <= p <= 30 else 0
                count = 2 if 26 <= p <= 30 else 1
                for dyn,last in layers:
                    for take in range(count):
                        low = first + (last+1-first)*take//count
                        high = first + (last+1-first)*(take+1)//count - 1
                        rr = 1+(p+key+take)%3
                        x = guitar(z,files,p,key,dyn,rr,seconds)
                        # Half rate where the speaker or pickup removes the high band.
                        sr = 44100 if p in (25,27) else 22050
                        if sr == 22050:
                            x = eq(x,44100,[(0,0),(8500,0),(10800,-80)])[::2]
                        if p == 28:
                            x = x[:int(sr*.36)]
                            x[-256:] *= np.linspace(1,0,256)
                            data = x, 8, len(x)-8
                        else:
                            data = loop(x,sr,join)
                        target = {24:.158,25:.161,26:.161,27:.16,28:.096,
                                  29:.174,30:.18,33:.235,34:.207}[p]
                        level = min(.95, target*np.max(abs(data[0]))/rms(data[0][:int(.18*sr)]))
                        sid = add(f'PA2R{take}:{p}:{key}:{dyn}',key,data,level,sr)
                        release = .055 if p==28 else .095 if p in (29,30) else .155
                        zones[p].append([(43,lo+256*hi),(44,low+256*high),
                                         (35,tc(.35)),(36,tc(14 if p in (29,30) else 8)),
                                         (37,1000),(38,tc(release)),(54,int(p!=28)),(53,sid)])
                    first = last+1


        # Velocity 0 is note-off in MIDI. Reserve that otherwise unreachable
        # slice for recorded left-hand mutes, shared across electric patches.
        for i,key in enumerate([40,45,50,55,60]):
            x,sr = sf.read(io.BytesIO(z.read(files[f'muted{i+1}_rr1.wav'])))
            x = cut(x,sr)
            sid = add(f'PA2X:{key}',key,(x,8,len(x)-8),.43,sr)
            lo,hi = key-2 if i else 0, key+2 if i<4 else 127
            for p in range(26,31):
                zones[p].append([(43,lo+256*hi),(44,0),(38,tc(.04)),(56,12),(53,sid)])


def drums(zones,add,tc):
    # Recording, note, pan, tail length, target RMS over the first 180 ms.
    kit = {'kick_snon':(36,0,.57,.245), 'snare_center':(38,-20,.79,.148),
           'snare_rimshot':(40,-20,.69,.149), 'snare_crossstick':(37,-20,.47,.113),
           'htom_center':(48,-95,.95,.163), 'ltom_center':(43,102,1.24,.168),
           'hh_closed':(42,-146,.31,.053), 'hh_pedal':(44,-146,.38,.052),
           'hh_open':(46,-146,1.55,.089), 'ride_ride':(51,161,2.15,.085),
           'ride_bell':(53,161,1.74,.096), 'crash_crash':(49,-180,3.18,.105)}
    new = {}
    for kind,(key,pan,seconds,target) in kit.items():
        files = sorted(SRC.glob(f'oh_{kind}_vl*.flac'),key=lambda f:int(f.stem.split('_vl')[1].split('_')[0]))
        assert len(files)>=2
        extra = sorted((SRC/'alternate').glob(f'oh_{kind}_vl*.flac'),key=lambda f:int(f.stem.split('_vl')[1].split('_')[0]))
        assert len(extra)==len(files)
        pairs = list(zip(files,extra))
        for i,pair in enumerate(pairs):
            for rr,path in enumerate(pair):
                def mic(name):
                    a,sr = sf.read(path.with_name(path.name.replace('oh_',name+'_')),always_2d=True)
                    assert sr==48000
                    return a[:int(sr*seconds)].mean(axis=1)
                x = mic('oh')
                if key in (36,37,38,40):
                    close = mic('kickmic' if key==36 else 'snaremic')
                    x = close + (.24 if key==36 else .45)*x[:len(close)]*rms(close)/rms(x)
                x = cut(x,48000)
                if key == 36:
                    t = np.arange(len(x))/48000
                    punch = np.sin(2*np.pi*(54*t+.94*(1-np.exp(-t*93))))*np.exp(-15*t)
                    x = eq(x,48000,[(0,-40),(59,4),(125,0),(310,-5),(3200,4),(8400,0)]) + .52*max(abs(x))*punch
                x = np.tanh(x/np.max(abs(x))*1.92)
                fade = min(len(x)//3,13000)
                x[-fade:] *= np.cos(np.linspace(0,np.pi/2,fade))**2
                level = min(1.12,target*max(abs(x))/rms(x[:8640]))
                sid = add(f'PA2R{rr}:kit:{key}:{i}',key,(x,8,len(x)-8),level,48000)
                low,high = {2:[0,87,128],3:[0,65,101,128],4:[0,50,79,104,128]}[len(files)][i:i+2]
                middle = (low+high)//2
                low,high = (low,middle) if rr==0 else (middle,high)
                for k in {36:[35,36],43:[41,43,45],48:[47,48,50],49:[49,57],51:[51,59]}.get(key,[key]):
                    pitch = key if key in (43,48) else k
                    new.setdefault(k,[]).append([(43,k*257),(44,low+256*(high-1)),
                        (17,-pan if k==57 else pan),(36,tc(20)),(38,tc(seconds*2)),
                        (57,int(key in (42,44,46))),(58,pitch),(53,sid)])
    zones[128] = [item for row in zones[128] for item in new.get(dict(row)[43]&255,[row])]
