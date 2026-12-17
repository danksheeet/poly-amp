using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace Lad;

// Windows mixes our stereo output with other apps. Capture is opt-in.
internal sealed class SharedAudio : IWaveProvider, IDisposable
{
    public const string Name = "WASAPI Shared";
    private readonly WasapiOut output;
    private readonly WasapiCapture? capture;
    private readonly SharedInput? input;
    private readonly Action<float[], float[]> render;
    private readonly float[] mono, stereo;
    private int offset;
    private volatile bool disposed;
    public event Action? Failed;
    public WaveFormat WaveFormat { get; }
    public int Frames => mono.Length;

    /// <summary>Input choices for the settings: "Off", then each channel of the default Windows input.</summary>
    public static string[] Inputs()
    {
        try
        {
            using var devices = new MMDeviceEnumerator();
            using MMDevice device = devices.GetDefaultAudioEndpoint(DataFlow.Capture, Role.Console);
            using AudioClient client = device.AudioClient;
            int count = client.MixFormat.Channels;
            string name = device.FriendlyName;
            // Interfaces label their jacks by number. On many of them the instrument input is channel 2.
            return ["Off", .. Enumerable.Range(1, count).Select(c => count == 1 ? name : $"Channel {c} · {name}")];
        }
        catch
        {
            return ["Off"];
        }
    }

    /// <param name="channel">Input channel of the default Windows input, from 0. Negative: no input.</param>
    public SharedAudio(int channel, Action<float[], float[]> render)
    {
        this.render = render;
        output = new WasapiOut(AudioClientShareMode.Shared, true, 30);
        try
        {
            int rate = 48000;
            if (channel >= 0)
            {
                capture = new WasapiCapture(WasapiCapture.GetDefaultCaptureDevice(), true, 20);
                rate = capture.WaveFormat.SampleRate;
                input = new SharedInput(capture.WaveFormat, channel, rate / 100);
                capture.DataAvailable += (_, e) => input.Add(e.Buffer, e.BytesRecorded);
                capture.RecordingStopped += Stopped;
            }
            WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(rate, 2);
            mono = new float[rate / 100];
            stereo = new float[Frames * 2];
            offset = stereo.Length * sizeof(float);
            output.PlaybackStopped += Stopped;
            output.Init(this);
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    private void Stopped(object? sender, StoppedEventArgs e)
    {
        if (!disposed && e.Exception != null) Failed?.Invoke();
    }

    public void Start()
    {
        capture?.StartRecording();
        output.Play();
    }

    // WASAPI requests variable packet sizes. Keep the DSP block size fixed.
    public int Read(byte[] buffer, int start, int count)
    {
        int bytes = stereo.Length * sizeof(float);
        for (int written = 0; written < count;)
        {
            if (offset == bytes)
            {
                input?.Read(mono);
                render(mono, stereo);
                offset = 0;
            }
            int take = Math.Min(bytes - offset, count - written);
            Buffer.BlockCopy(stereo, offset, buffer, start + written, take);
            written += take;
            offset += take;
        }
        return count;
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        try { output.Dispose(); }
        finally { capture?.Dispose(); }
    }
}

/// <summary>
/// Captured audio waits here until the output asks for it. Input and output can be different devices
/// with their own clocks, so the queue slowly fills or drains. Without care the input latency only grows
/// (up to the whole queue), and an empty queue crackles on every block.
/// </summary>
internal sealed class SharedInput
{
    private const int MarginMs = 10, CheckMs = 1000;
    private readonly BufferedWaveProvider queue;
    private readonly ISampleProvider source;
    private readonly float[] frames;
    private readonly byte[] discard;
    private readonly int channel, stride, blockBytes, marginBytes, checkBlocks, align;
    private int lowest = int.MaxValue, blocks;

    /// <summary>Blocks that were silent because the queue had run dry.</summary>
    public int Gaps { get; private set; }
    /// <summary>Bytes dropped to keep the latency low.</summary>
    public long Trimmed { get; private set; }
    public int QueuedBytes => queue.BufferedBytes;

    public SharedInput(WaveFormat format, int channel, int frames)
    {
        queue = new BufferedWaveProvider(format)
        {
            BufferDuration = TimeSpan.FromMilliseconds(120),
            DiscardOnBufferOverflow = true
        };
        source = queue.ToSampleProvider();
        stride = format.Channels;
        this.channel = Math.Clamp(channel, 0, stride - 1);
        this.frames = new float[frames * stride];
        align = format.BlockAlign;
        blockBytes = frames * align;
        marginBytes = format.SampleRate * MarginMs / 1000 * align;
        checkBlocks = Math.Max(1, CheckMs * format.SampleRate / 1000 / frames);
        discard = new byte[queue.BufferLength];
    }

    /// <summary>Capture thread.</summary>
    public void Add(byte[] data, int count) => queue.AddSamples(data, 0, count);

    /// <summary>Output thread: one block of the chosen channel.</summary>
    public void Read(float[] mono)
    {
        int queued = queue.BufferedBytes;
        if (queued < blockBytes)
        {
            // A partly empty block would put a click into every block from now on.
            // One silent block instead lets the queue refill by a whole block.
            Array.Clear(mono);
            Gaps++;
            lowest = int.MaxValue;
            blocks = 0;
            return;
        }
        if (queued < lowest) lowest = queued;
        if (++blocks >= checkBlocks)
        {
            // Over the last second the queue never went below `lowest`. Anything above one block
            // plus the margin for timing jitter is only delay: drop the oldest part of it.
            int extra = lowest - blockBytes - marginBytes;
            extra -= extra % align;
            if (extra > 0)
            {
                queue.Read(discard, 0, extra);
                Trimmed += extra;
            }
            lowest = int.MaxValue;
            blocks = 0;
        }
        source.Read(frames, 0, frames.Length);
        for (int i = 0; i < mono.Length; i++) mono[i] = frames[i * stride + channel];
    }
}
