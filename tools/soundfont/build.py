"""Rebuild the bundled GM bank. Python 3 and NumPy, no network or audio input."""
from pathlib import Path
import struct
import studio
import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "public/vendor/alphatab/soundfont/poly-amp.sf2"
base = (HERE / "sonivox.sf2").read_bytes()
rate = 22050


def chunk(tag, data):
    return tag.encode() + struct.pack("<I", len(data)) + data + bytes(len(data) % 2)


def read(tag):
    start = base.index(tag.encode()) + 8
    return base[start:start + struct.unpack_from("<I", base, start - 4)[0]]


def table(tag, fmt):
    return list(struct.iter_unpack("<" + fmt, read(tag)))


def pack(rows, fmt):
    return b"".join(struct.pack("<" + fmt, *row) for row in rows)


def join_loop(x, start, end, fade):
    # Blend into the lead-in, so both amplitude and slope meet at the wrap.
    w = np.sin(np.linspace(0, np.pi / 2, fade)) ** 2
    x[end-fade:end] = x[end-fade:end] * (1-w) + x[start-fade:start] * w
    return np.r_[x[:end], x[start:start+16]]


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
    x *= .69 * peak * 32767 / np.max(np.abs(x))
    samples.append((name.encode(), np.rint(x).astype("<i2"), start, end, sample_rate, key, 0, 0, 1))
    return len(samples)-1


def tc(seconds):
    return round(1200*np.log2(seconds))


studio.strings(zones, add, tc, join_loop)
studio.drums(zones, add, tc)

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
assert len(data) < 56_000_000
print('Size:',len(data))
OUT.write_bytes(data)
print(f"{OUT.name}: {len(data):,} bytes, {len(used)} samples")
