# Poly Amp

**Play guitar through your own effects chain while a Guitar Pro tab plays the rest of the band.** Poly Amp is a free, open-source Windows app with an amp simulator and a tab player that listens to you play.

[![Download for Windows x64](https://img.shields.io/badge/Download-Windows%20x64-94daf8?style=for-the-badge&labelColor=191c1e)](https://github.com/danksheeet/poly-amp/releases/latest/download/PolyAmp-win-x64.zip)
[![Build](https://github.com/danksheeet/poly-amp/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/danksheeet/poly-amp/actions/workflows/build.yml)
[![License](https://img.shields.io/badge/License-MIT-94daf8)](LICENSE)

![The Sound view with the effects browser, guitar chain and Poly Amp controls](docs/screenshots/play.png)

[Get started](#get-started) · [Sound](#sound-and-effects) · [Tabs](#tabs) · [Shortcuts](#keyboard-shortcuts) · [Build from source](#building-from-source)

## Get started

1. On **Windows 10 or 11 x64**, [download the latest ZIP](https://github.com/danksheeet/poly-amp/releases/latest), extract the whole folder and run **PolyAmp.exe**. Keep `lib`, `ui` and `licenses` beside the executable. Releases are unsigned until code signing is approved: if Windows stops the app, see [Windows won't start the app](#audio-setup-and-troubleshooting). The app uses the Microsoft Edge WebView2 Runtime.
2. **Try it without a guitar.** Open **Tabs → Example exercise** and press **Space** to hear the built-in warm-up. You can also open a Guitar Pro or MusicXML file.
3. **Plug in a guitar.** Install your audio interface's ASIO driver, connect the guitar to its instrument input and turn on **Inst / Hi-Z**. Turn off **Direct Monitor** to hear just the processed sound. Plug headphones or speakers into the interface.
4. Press **Ctrl+,** to choose the driver and input if Poly Amp hasn't connected automatically. Select **Sound** and try the starter chain. Use **T** to tune up.
5. Set your interface as the Windows default output if you want to hear the tab and guitar through the same headphones. Tab playback uses Windows audio. Your guitar and the standalone metronome use the driver selected in Audio settings.

To play alongside Spotify or another app, press **Ctrl+,** and select **WASAPI Shared**. It uses the Windows default output and may have more latency than ASIO. For guitar, set your interface as the default Windows input, use headphones to avoid feedback and choose the input channel your guitar is plugged into (on many interfaces, including the Focusrite Scarlett Solo, the instrument input is **Channel 2**). Shared input starts off each session. For a dedicated ASIO interface, Poly Amp remembers the channels, sample rate and startup preference separately for each driver.

Realtek ASIO can interrupt playback in other apps. Poly Amp leaves it disconnected at startup by default. Press **Ctrl+,** and click **Connect** when you want to play. Enable **Connect on startup** to connect automatically next time.

You can play local files without an account. Songsterr and TONE3000 have their own sign-in requirements. If your interface has no dedicated ASIO driver, you can try [FlexASIO](https://github.com/dechamps/FlexASIO) or [ASIO4ALL](https://asio4all.org/).

## Sound and effects

Read the **Guitar** column from **IN** to **OUT**. Drag an effect from **Effects** into the chain, or click **+** to insert it after the selected slot. Drag slots to reorder them. Click a blue dot to switch an effect off, or press **B** to compare the whole chain with the dry guitar.

Select a slot to edit it on the right. The built-in amp has **Clean**, **Crunch** and **Lead** channels. Drag a fader, use the arrow keys for small adjustments or click the value to type it. Double-click the fader to reset it.

- **VST3 plugins** · Choose **Find my plugins** to scan `C:\Program Files\Common Files\VST3`. Double-click a plugin slot to reopen its editor. Poly Amp remembers plugin settings.
- **Amp and pedal captures** · Load a local `.nam` model or browse [TONE3000](#tone3000). Use **Lite** on supported A2 models to reduce processing time.
- **Cabinets and spaces** · Load a `.wav` impulse response. When an amp capture already includes a cabinet, Poly Amp switches off separate cabinets after it.
- **Levels** · Select **IN** or **OUT** to see recent peaks in dBFS and adjust gain or output level. The speaker button mutes the master. The arrow beside it opens the mixer for guitar, metronome and tabs.

### Which effect is using the most CPU?

Click the audio readout beside the mixer. **Audio CPU** ranks effects by their share of the time available for each audio buffer. Slot numbers match the Guitar column. Hover over a row to see its processing time in milliseconds. **Mix & audio I/O** covers the remaining work in the callback.

At 48 kHz, a 128-sample buffer gives the engine about 2.67 ms. A reading of 50% means processing takes roughly 1.33 ms per buffer. This measures the audio thread's deadline. Windows Task Manager measures overall CPU use. Open **Audio settings** at the bottom of the panel to change your setup.

## Tabs

![Wait for me on the built-in exercise, with the next note marked on the score and fretboard](docs/screenshots/tabs.png)

Open a Guitar Pro (`.gp`, `.gpx`, `.gp5`, `.gp4`, `.gp3`) or MusicXML file, drag it into the window or choose a folder in **Library**. Search by song, band or album. Star songs to keep them in **Favorites**. Deleting a library song moves its files to the Windows Recycle Bin.

To import from **Songsterr**, choose **Add from Songsterr** or paste a song link with **Ctrl+V** in Tabs. Sign in to Songsterr and use its Guitar Pro download option. Poly Amp saves the file under **Songsterr** in your library.

| Mode | What happens |
| --- | --- |
| **Listen** | Hear the arrangement and follow the score. |
| **Play along** | Your part is muted while the band plays. The score marks hits and misses. |
| **Wait for me** | The cursor waits for the next note or chord. Press **F** to see the fretboard and click a string to try a note. |

Select a track to follow its part. Click its headphones to solo it, or **Ctrl+click** to include another track. Open **Mixer** for individual volume, mute and solo controls. Slow a passage to 25%, select bars to loop and enable a count-in when you need a lead-in.

*Screenshots use the bundled warm-up and illustrative audio readings. Your device, latency and effect load will vary.*

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| **F1** | All shortcuts, also available from the keyboard icon |
| **Ctrl+1 / Ctrl+2** | Sound / Tabs |
| **Ctrl+,** | Audio settings |
| **Ctrl+F** | Find an effect or a song |
| **T / M / 0** | Tuner / standalone metronome / mute master |
| **B** | Bypass the effects chain in Sound |
| **↑ / ↓ / Delete** | Move between focused slots or remove the selected slot |
| **Space / Home** | Play or pause / return to the start in Tabs |
| **← / →** | A bar back / forward |
| **1 / 2 / 3** | Listen / Play along / Wait for me |
| **− / +** | Slower / faster (the metronome outside Tabs) |
| **F / L / C / N** | Fretboard / loop / count-in / notation above the tab |
| **S** | Skip a note in Wait for me |
| **Ctrl+O** | Open a tab file |

## TONE3000

Poly Amp uses the [TONE3000 API](https://www.tone3000.com/api) with your own TONE3000 account: you sign in in the app
window, and tones download to `Documents\Poly Amp\Tones`. Choosing tones from the catalog needs an app key
(*publishable key*) from your account settings on tone3000.com; the app asks for it the first time. Tones belong to
their creators and carry the licenses they chose. Powered by TONE3000.

## Audio setup and troubleshooting

- **The driver won't open**: another program (a DAW, a browser tab) may be holding the interface; close it.
  Some drivers allow only one app at a time.
- **Crackles** · Check Audio CPU for expensive effects. Try **Lite** for A2 models or increase the buffer in **Audio settings → Driver panel…**.
- **Sample rate**: on first launch the app sets 48 kHz if the interface supports it, because neural models are
  designed for 48 kHz (at other rates they sound slightly different and the app warns you). You can choose another rate
  in Audio settings.
- **Hearing the dry guitar on top**: turn off Direct Monitor on the interface.
- **Quiet guitar**: set the gain knob on the interface so hard strums don't clip, then use **Gain** on the IN slot.
- **Tab playback is silent**: tabs use the Windows default output device; make your interface (or headphones) the
  default device.
- **The app asks for WebView2**: the UI runs on the Microsoft Edge WebView2 Runtime, which comes with Windows 11 and
  almost every Windows 10. If it's missing, the app offers the download page.
- **Older CPUs**: neural models use AVX2 when the CPU has it and a compatible build otherwise, picked automatically.
- **Windows won't start the app**: releases are unsigned until code signing is approved. If SmartScreen says *Windows protected your PC*,
  click **More info → Run anyway**. Smart App Control blocks unsigned apps without that option; signed releases fix
  this (see [Code signing policy](#code-signing-policy)).

Settings are stored in `%LOCALAPPDATA%\Lad`; downloaded tones in `Documents\Poly Amp`. To uninstall, delete the app
folder and `%LOCALAPPDATA%\Lad`, and `Documents\Poly Amp` if you no longer need your tones.

## Support the project

Poly Amp is free and will stay free. If it helps you play, you can help it grow:

- ⭐ **Star this repository.** It's the easiest way to help other guitarists find it.
- 🗣️ **Tell a friend** or share it in your guitar community.
- 🐞 **Report bugs**, especially with your audio interface, driver, buffer size and sample rate.
- 💎 **Donate in crypto.** Send only the listed coin on the listed network. Coins sent on any other network are lost.

| Coin | Network | Address |
| --- | --- | --- |
| USDT | TRON (TRC-20) | `TG7dDuWyayxfNRWzjEp7yBvVKjz3g3tNYF` |
| USDT | BNB Smart Chain (BEP-20) | `0x8846e0340A85f2058F0C79407714A06E33038CD2` |

## Building from source

Requirements: **Windows 10/11 x64**, the [.NET 10 SDK](https://dotnet.microsoft.com/download) and
**Visual Studio 2022** (any edition) with the *Desktop development with C++* workload (for the NAM library and the
VST3 host).

```bash
git clone --recursive https://github.com/danksheeet/poly-amp.git
cd poly-amp
build.bat
```

`build.bat` builds the NAM library (`native\namcore\build.bat`, two variants: AVX2 and SSE2) and the VST3 host
(`native\vst3host\build.bat`) once, then publishes a self-contained app into `dist`. Run `dist\PolyAmp.exe`, or zip `dist` to share it. If you cloned without
`--recursive`, run `git submodule update --init --recursive` first.

There's also a **web version** of the UI for trying tabs without installing anything: `npm start` (or
`start.bat`), then open <http://localhost:5173>. It has no effects chain and noticeable latency, because browsers
can't do better.

### Self-tests

The app has headless self-tests that write a report to a file:

```
PolyAmp.exe --dsptest out.txt      effects chain, note and chord recognition, ASIO sample formats, buffer sizes,
                                   NAM models (both library variants) checked against a reference implementation,
                                   the VST3 host (error handling, plugin info files), which files the library may delete
PolyAmp.exe --asiotest out.txt     opens the first ASIO driver that works (or: --asiotest out.txt "Driver name") for a few
                                   seconds with the output muted and measures the callback
PolyAmp.exe --sstest out.txt       Songsterr window: saving downloads into the library, duplicates, file names
PolyAmp.exe --screenshot out.png   starts the app, saves a screenshot of the UI and exits
```

Set `POLYAMP_NAM=sse2` to force the SSE2 build of the NAM library (to test the fallback on any machine).
GitHub Actions builds the app and runs `--dsptest` on every push; version tags (`v*`) publish a release zip.

### Project structure

```
native/                 the app: .NET 10, WinForms + WebView2, NAudio ASIO and WASAPI
  AudioEngine.cs        audio host: ASIO driver callback, sample formats, global levels, applying the chain
  SharedAudio.cs        WASAPI Shared: the Windows default output and an optional input channel
  RealtekHost.cs        keeps Realtek ASIO calls on their own thread so a slow driver can't freeze the window
  Blocks.cs             chain blocks and the chain itself
  BuiltinRig.cs         built-in drive, three-channel amp and cabs
  Dsp.cs, LongConvolver.cs, Ir.cs   filters, delay, reverb, FFT convolution, impulse responses
  Nam.cs, NativeNam.cs  .nam models: the official NAM library (namcore.dll) and a built-in fallback (A1, LSTM)
  Analysis.cs, Synth.cs pitch and chord detection, reference notes and the metronome
  Vst3.cs               VST3 plugins: the bridge to vst3host.dll, the chain block, scanning, plugin windows
  Tone3000.cs           TONE3000 client and window
  Songsterr.cs          Songsterr window: their Guitar Pro download goes straight into the tab library
  MainForm.cs           the window and messaging with the UI
  CrashLog.cs           error log for bug reports (%LOCALAPPDATA%\Lad\crash.log)
  Tests.cs, NamTests.cs self-tests
  namcore/              C wrapper around the NAM library and its build script
  vst3host/             C wrapper around the VST3 SDK hosting classes and its build script
  third_party/          NeuralAmpModelerCore (with Eigen) and the VST3 SDK (git submodules)
public/                 the UI (HTML/CSS/JS, no build step), shared by the app and the web version
  js/modes/             Sound (rig.js), the tuner, tabs (tabs.js, reverb in tabreverb.js) and the tab library (tablib.js)
  js/rig/               browser, channel slots, block window, TONE3000 tones (js/blocks.js: block types, starting chain)
  vendor/alphatab/      alphaTab with a tuplet rendering fix and an audio output hook (see PATCHES.md), notation font, sound bank
licenses/               license texts of third-party components (copied into every build)
```

## Contributing

Issues and pull requests are welcome. Bug reports with your audio interface, driver, buffer size and sample rate are
especially useful. If the app crashed or showed an error, attach `%LOCALAPPDATA%\Lad\crash.log`. Code comments are currently in Russian; translations are welcome too.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by
[SignPath Foundation](https://signpath.org/).

- Committers and reviewers: [danksheeet](https://github.com/danksheeet)
- Approvers: [danksheeet](https://github.com/danksheeet)

Releases are built from this repository by [GitHub Actions](.github/workflows/build.yml). `PolyAmp.exe` and the
libraries in `lib` are signed, and an approver confirms every signing request by hand. Signing starts with the first
release after SignPath Foundation approves the project; earlier releases are unsigned.

**Privacy policy.** This program will not transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it. When you use TONE3000 or Songsterr from the app,
those services receive your requests under their own privacy policies:
[TONE3000](https://www.tone3000.com/privacy), [Songsterr](https://www.songsterr.com/privacy).

## SoundFont

Tabs use the bundled 20.8 MB Poly Amp GM bank. It combines recorded guitars, fingered and picked bass, and an acoustic drum kit with the remaining SONiVOX instruments. The app needs no extra downloads. See the [recording credits](public/vendor/alphatab/soundfont/README.md).

To regenerate the sound banks, use Python with NumPy and SoundFile, curl, and a tar implementation supporting 7z (Windows bsdtar). From the repository root run the following commands.

```sh
python tools/soundfont/fetch.py
python tools/soundfont/build.py
python tools/soundfont/build.py --compact
node tools/soundfont/preview.cjs
```

The last command tests alphaTab playback and renders the same riff at matched RMS levels. The compact bank and comparison WAVs go to `native/bin/previews`. Only the full bank ships with the app.

## License

Poly Amp is released under the [MIT License](LICENSE). It uses third-party components under their own licenses: NAM
core (MIT), Eigen (MPL 2.0), NAudio (MIT), WebView2 SDK, alphaTab (MPL 2.0), the Bravura font (OFL) and the Sonivox
sound bank (Apache 2.0); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Not affiliated with Arobas Music (Guitar Pro), Steinberg, TONE3000, or Songsterr. Guitar Pro is a trademark of
Arobas Music; Poly Amp only opens its file formats. VST is a registered trademark of Steinberg Media Technologies GmbH.
Amp and pedal names in tone titles are trademarks of their owners and are used only to describe the
captured gear.
