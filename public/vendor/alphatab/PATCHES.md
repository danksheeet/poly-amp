# Changes to alphaTab 1.9.0

`alphaTab.js` is the `dist/alphaTab.js` build from the `@coderline/alphatab@1.9.0` package (MPL 2.0 license,
source: https://github.com/CoderLine/alphaTab) with a fix for tuplet rendering and patches for audio
output and sample playback. Each changed place is marked with a `Poly Amp patch` comment.

## A tuplet that doesn't start on the first note of a beam group

When rendering rhythm, alphaTab took the tuplet group from the first note of a beam group
(`h.beats[0].tupletGroup`) without checking that it exists. If the tuplet starts on the second or a later
note, the group is `null`, and rendering of the whole tab failed with
`Cannot read properties of null (reading 'beats')` — the page stayed blank.

For example, the official CHON tabs from Sheet Happens (“Perfect Pillow”, “Ghost”, “Knot”, “But” and
others) and Polyphia's “Champagne” didn't open because of this.

Fixed in three places:

- `BarRendererBase._computeBeamingBounds` — a beamed rest with a tuplet: the block runs only if the first
  note has a tuplet group.
- `TabBarRenderer.emitHelperSkyline` (rhythm under the tab) and `emitHelperSkyline` in the renderer with
  the top line — instead of the first note, all notes under the beam are checked, and space for the tuplet
  bracket is reserved for every tuplet that starts inside the group.

## Audio output goes through the app's reverb

alphaTab's synthesizer has no effects of its own, so tabs sounded completely dry. The two web audio
outputs (`AlphaSynthAudioWorkletOutput` and the `ScriptProcessor` fallback) used to connect straight to
`ctx.destination`. Now they connect to `WebAudioHelper.outputFor(ctx)`, a new helper that returns the node
from `window.alphaTabOutputNode(ctx)` when the app provides one, and `ctx.destination` otherwise. Poly Amp
provides a node with a reverb and a limiter (`public/js/modes/tabreverb.js`). Without the hook alphaTab
behaves exactly as before.

## Poly Amp GM playback

The bank generator assigns alternate takes disjoint velocity slices for compatibility with ordinary SF2 players.
TinySoundFont groups samples tagged `PA2R<take>:<program>:<key>:<layer>` by key range and tag suffix.
A separate counter for each preset, channel and MIDI key rotates the takes and varies gain by at most
0.325 dB. The whole region changes, including its loop points. Untagged samples retain normal SF2 behavior.

The note generator carries palm mute, dead note and harmonic flags in the spare seventh word of a
MidiFileWire note and in the JSON fallback. This leaves exported MIDI bytes and note times unchanged.
Tagged strings use per-voice filtering and damping. Electric guitar patches reserve the otherwise
unplayed velocity-zero range for `PA2X` mute recordings. See `tools/soundfont/preview.cjs` for tests.

## SoundFont loading

URL downloads transfer their buffer to the synth worker. Caller-provided buffers stay attached.
The synth worker owns its copy of the bank, so Hydra can retain a view of the sample chunk.
After setting up playback for a score, Hydra drops decoded samples unused by that score.
Other callers keep the original copy semantics. PCM decoding reads the selected byte range
through a view before writing to the float cache. Run `node --expose-gc tools/soundfont/preview.cjs --bench`
to measure setup and rendering separately.

## Reopening the tab player

On destruction, the API unregisters its container resize listener and disposes the scroll handler.
Poly Amp reuses the same DOM containers when it restores a score after inactivity.
