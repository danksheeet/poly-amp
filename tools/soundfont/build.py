"""Rebuild the bundled GM bank. Python 3 and NumPy, no network or audio input."""
from pathlib import Path
import struct
import sys
import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "public/vendor/alphatab/soundfont/poly-amp.sf2"
base = (HERE / "sonivox.sf2").read_bytes()
rate = 22050
tau = 2 * np.pi
rng = np.random.default_rng(2741)


def chunk(tag, data):
    return tag.encode() + struct.pack("<I", len(data)) + data + bytes(len(data) % 2)


def read(tag):
    start = base.index(tag.encode()) + 8
    return base[start:start + struct.unpack_from("<I", base, start - 4)[0]]


def table(tag, fmt):
    return list(struct.iter_unpack("<" + fmt, read(tag)))


def pack(rows, fmt):
    return b"".join(struct.pack("<" + fmt, *row) for row in rows)


def filt(x, cutoff, kind, sr=rate):
    size = 1 << (len(x) + 2048).bit_length()
    f = np.fft.rfftfreq(size, 1/sr)
    def low(hz):
        return 1 / np.sqrt(1 + (f/hz)**4)
    def high(hz):
        return (f/hz)**2 * low(hz)
    if kind == "bandpass":
        gain = high(cutoff[0]) * low(cutoff[1])
    else:
        gain = high(cutoff) if kind == "highpass" else low(cutoff)
    return np.fft.irfft(np.fft.rfft(x, size) * gain)[:len(x)]


def noise(t, lo, hi, sr=rate):
    return filt(rng.standard_normal(len(t)), [lo, hi], "bandpass", sr)


def join_loop(x, start, end, fade):
    # Blend into the lead-in, so both amplitude and slope meet at the wrap.
    w = np.sin(np.linspace(0, np.pi / 2, fade)) ** 2
    x[end-fade:end] = x[end-fade:end] * (1-w) + x[start-fade:start] * w
    return np.r_[x[:end], x[start:start+16]]


def string(program, key, sample_rate):
    bass = program >= 32
    drive = program in (29, 30)
    sr = sample_rate * 2
    f = 440 * 2 ** ((key - 69) / 12)
    start = int(sample_rate * (.128 if bass else .116))
    length = round(max(3, round(f * .076)) * sample_rate / f)
    end = start + length
    t = np.arange(2 * (end + 32)) / sr
    pick = {24: .22, 25: .145, 26: .24, 27: .177, 28: .11,
            29: .148, 30: .102, 33: .215, 34: .115}[program]
    # Dispersive string modes, pickup comb, slight pitch drop as tension settles.
    phase = tau * f * (t + .00036 * (1 - np.exp(-t * 43)))
    x = np.zeros_like(t)
    for n in range(1, min(92, int(9100 / f)) + 1):
        a = np.sin(np.pi * n * pick) * np.sin(np.pi * n * (.18 if bass else .095))
        a /= n ** (1.78 if program in (24, 26, 33) else 1.49)
        decay = .85 + (n*f / 1180) ** 1.32 + (.075 * n if bass else 0)
        p = phase * n * np.sqrt(1 + (n*n-1) * .000033)
        x += a * np.exp(-t * decay) * np.sin(p + .09 * n)
    x /= np.max(np.abs(x))
    attack = .045 if program in (24, 26, 33) else .14
    x += attack * noise(t, 950, 6700, sr) * np.exp(-t * 95)
    if program in (24, 25):
        for hz, gain in [(104, .14), (197, .1), (388, .06), (820, .032)]:
            x += gain * np.sin(tau * hz * t) * np.exp(-t * 32)
        if program == 25:
            x += .13 * np.sin(phase * 2.006) * np.exp(-t * 4)
    if drive:
        x = filt(x, 125, "highpass", sr)
        x = np.tanh((3.1 if program == 29 else 6.4) * x + .09) - .09
        x = filt(x, 80, "highpass", sr)
        x += .3 * filt(x, [980, 2800], "bandpass", sr)
        x = filt(filt(x, 4100, "lowpass", sr), 4300, "lowpass", sr)
    elif program == 28:
        x *= np.exp(-t * 19)
    else:
        x = np.tanh(1.35 * x)
    x *= 1 - np.exp(-t * 1800)
    kernel = np.sinc(.44*np.arange(-32, 33)) * np.hanning(65)
    x = np.convolve(x, kernel/kernel.sum(), mode="same")[::2]
    x = join_loop(x, start, end, min(length//2, 850))
    return x, start, end


def drum(key):
    t = np.arange(int(rate * {36: .33, 38: .34, 42: .122, 46: .56}[key])) / rate
    if key == 36:
        phase = tau * (52*t + 1.45*(1-np.exp(-t*87)) + .74*(1-np.exp(-t*23)))
        x = np.sin(phase) * np.exp(-t*13) + .32 * noise(t, 2000, 5400) * np.exp(-t*290)
        x = np.tanh(1.85*x)
    elif key == 38:
        x = .8*np.sin(tau*(186*t + .57*(1-np.exp(-t*83)))) * np.exp(-t*24)
        x += .32*np.sin(tau*332*t) * np.exp(-t*33)
        x += .57*noise(t, 1300, 9100) * np.exp(-t*17)
        x += .18*noise(t, 380, 3700) * np.exp(-t*14)
        x = np.tanh(1.6*x)
    else:
        metal = sum(np.sin(tau*hz*t) for hz in (4131, 5317, 6183, 7313, 8749))
        x = (.11*metal + noise(t, 5700, 9800)) * np.exp(-t*(43 if key == 42 else 9))
        x += .28*noise(t, 2350, 7100) * np.exp(-t*85)
    x *= np.minimum(1, t*3400) * np.minimum(1, (t[-1]-t)*90)
    return x, 8, len(x)-8


headers = table("shdr", "20sIIIIIBbHH")[:-1]
inst = table("inst", "20sH")
bags = table("ibag", "HH")
gens = table("igen", "Hh")
zones = [[gens[bags[j][0]:bags[j+1][0]] for j in range(inst[i][1], inst[i+1][1])]
         for i in range(len(inst)-1)]
pcm = np.frombuffer(read("smpl"), dtype="<i2")
samples = [(h[0], pcm[h[1]:h[2]], h[3]-h[1], h[4]-h[1], *h[5:]) for h in headers]
assert len(samples) == 182 and len(samples[-1][1]) == 412551
# The very long SONiVOX noise wave is only used by brushes and sound effects.
short = join_loop(samples[-1][1][:8300].astype(float), 512, 8192, 512)
samples[-1] = (b"Noise loop", short, 512, 8192, *samples[-1][4:])


def add(name, key, data, peak, sample_rate=rate):
    x, start, end = data
    # Leave headroom for bass, drums and stacked guitar notes playing together.
    x *= .80 * peak * 32767 / np.max(np.abs(x))
    samples.append((name.encode(), np.rint(x), start, end, sample_rate, key, 0, 0, 1))
    return len(samples)-1


# Program: peak level, SF2 decay and release in seconds.
patches = {24: (.43, 8, .18), 25: (.46, 8, .17), 26: (.42, 9, .14),
           27: (.385, 9, .14), 28: (.57, 1.2, .055), 29: (.44, 12, .1),
           30: (.48, 16, .08), 33: (.46, 8, .12), 34: (.46, 7, .095)}


def tc(seconds):
    return round(1200*np.log2(seconds))


compact = '--compact' in sys.argv
if not compact:
    import studio
    studio.strings(zones, add, tc, join_loop)
    studio.drums(zones, add, tc)
else:
    OUT = HERE.parents[1] / 'native/bin/previews/compact.sf2'
    OUT.parent.mkdir(parents=True, exist_ok=True)
    for program, (level, decay, release) in patches.items():
        keys = [28, 35, 42, 49, 56] if program >= 32 else [40, 47, 54, 61, 68, 75, 82]
        zones[program] = []
        for i, key in enumerate(keys):
            # Keep the extra high end on the steel-string and clean electric.
            sr = rate if program in (25, 27) else 16000
            sid = add(f"PA {program} {key}", key, string(program, key, sr), level, sr)
            lo, hi = (key-3 if i else 0), (key+3 if i+1 < len(keys) else 127)
            for low, high, cutoff in [(0, 70, 10000), (71, 101, 11600), (102, 127, 13500)]:
                zones[program].append([(43, lo+256*hi), (44, low+256*high), (8, cutoff),
                                       (35, tc(.085)), (36, tc(decay)), (37, 1000),
                                       (38, tc(release)), (54, 1), (53, sid)])


    kit = {k: add(f"PA kit {k}", k, drum(k), level)
           for k, level in [(36, .49), (38, .47), (42, .51), (46, .55)]}
    for i, zone in enumerate(zones[128]):
        key = dict(zone)[43] & 255
        source = {35: 36, 40: 38, 44: 42}.get(key, key)
        if source in kit:
            hat = source in (42, 46)
            zones[128][i] = [(43, key*257), (17, 105 if hat else 0), (36, tc(8)), (38, tc(.5)),
                             (57, int(hat)), (58, key), (53, kit[source])]

# Repack only referenced waves. Keep program numbers, drum banks and attribution.
used = sorted({v for group in zones for zone in group for op, v in zone if op == 53})
wave, shdr, ibag, igen, instruments = bytearray(), [], [], [], []
for sid in used:
    name, x, a, b, *rest = samples[sid]
    pos = len(wave)//2
    wave.extend(np.asarray(x, dtype="<i2").tobytes() + bytes(92))
    shdr.append((name, pos, pos+len(x), pos+a, pos+b, *rest))
shdr.append((b"EOS", *([0]*9)))
for (name, _), group in zip(inst, zones + [[]]):
    instruments.append((name, len(ibag)))
    for zone in group:
        ibag.append((len(igen), 0))
        igen.extend((op, used.index(v) if op == 53 else v) for op, v in zone)
ibag.append((len(igen), 0))
igen.append((0, 0))
pdta = b"".join(chunk(k, read(k)) for k in ("phdr", "pbag", "pmod", "pgen"))
pdta += chunk("inst", pack(instruments, "20sH")) + chunk("ibag", pack(ibag, "HH"))
pdta += chunk("imod", read("imod")) + chunk("igen", pack(igen, "Hh"))
pdta += chunk("shdr", pack(shdr, "20sIIIIIBbHH"))
info = read("LIST").replace(chunk("INAM", read("INAM")), chunk("INAM", b"Poly Amp GM\0"))
info = info.replace(chunk("ICMT", read("ICMT")), chunk("ICMT", b"Modified SONiVOX EAS 2.10: Poly Amp strings, drums and noise loop.\0"))
data = chunk("RIFF", b"sfbk" + chunk("LIST", info) + chunk("LIST", b"sdta"+chunk("smpl", wave)) + chunk("LIST", b"pdta"+pdta))
assert len(data) < (len(base) if compact else 36_000_000)
print('Size:',len(data))
OUT.write_bytes(data)
print(f"{OUT.name}: {len(data):,} bytes, {len(used)} samples")
