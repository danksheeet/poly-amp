"""Fetch only the CC0 sources used in the full bank, outside the release."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256, sha1
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
source = HERE.parents[1] / 'native/bin/bank-sources'
source.mkdir(exist_ok=True, parents=True)
guitar = 'https://codeload.github.com/sfzinstruments/karoryfer.emilyguitar/zip/b4920dc662fd9cad6dcaccdeecffdd91c8725d8c'
bass = 'https://github.com/freepats/electric-bass-YR/releases/download/2019-09-30/'
steel = 'https://raw.githubusercontent.com/sfzinstruments/Discord-SFZ-GM-Bank/7a9c478fe331f94f246d33332f0adedb25bbbe27/Discord%20GM/Melodic/026-Acoustic%20Guitar%20%28steel%29/'
kit = 'https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/9f04cf9a734527edfbb0a4eee1f674e45bbf71bc/'


def download(url, name, checksum):
    target = source / name
    if not target.exists():
        subprocess.run(['curl', '-fsSL', '--retry', '3', url, '-o', str(target)], check=True)
    data = target.read_bytes()
    digest = (sha1(f'blob {len(data)}\0'.encode() + data) if len(checksum) == 40 else sha256(data))
    if digest.hexdigest() != checksum.lower():
        raise ValueError(f'Unexpected file contents: {target}')


def acoustic(line):
    digest,name = line.split()
    download(steel + name, name, digest)


def drum(line, folder=""):
    digest, path = line.split()
    download(kit + path, folder + Path(path).name, digest)


if __name__ == '__main__':
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(acoustic, (HERE / 'martin.txt').read_text().splitlines()))
        list(pool.map(drum, (HERE / 'drums.txt').read_text().splitlines()))
        (source / 'alternate').mkdir(exist_ok=True)
        list(pool.map(lambda line: drum(line, 'alternate/'), (HERE / 'alternates.txt').read_text().splitlines()))
    download(guitar, 'guitar.zip', '66D8BDF802842DF23EE56EDB265B8A1E5F8AC2686616B5D0A22EB5E85E5183F1')
    download('https://freepats.zenvoid.org/Guitar/SpanishClassicalGuitar/SpanishClassicalGuitar-SFZ+FLAC-20190618.7z',
             'Nylon.7z', '903916921A21662D2237ADE7F0E98E55DE93CB7B86DA219E4E10F4AD385B8F5E')
    subprocess.run(['tar', '-xf', 'Nylon.7z', '*.flac'], cwd=source, check=True)
    for name, digest in [('Finger', '7A8075F8560C0F397283B221E35139473A2517A6FC427BEED4F3FFFA0619333D'),
                         ('Picked', 'BA301F87E5E677D486D0C112950006531523479E54B891AEF21DC71B754A0E3A')]:
        download(bass + name + 'BassYR-SFZ+WAV-20190930.7z', name + '.7z', digest)
        subprocess.run(['tar', '-xf', name + '.7z', '*.wav'], cwd=source, check=True)
