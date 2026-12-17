using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace Lad;

// Windows mixes our stereo output with other apps. Capture is opt-in.
internal sealed class SharedAudio : IWaveProvider, IDisposable
{
    public const string Name = "WASAPI Shared";
    private readonly WasapiOut output;
    private readonly WasapiCapture? capture;
    private readonly BufferedWaveProvider? queue;
    private readonly ISampleProvider? source;
    private readonly Action<float[], float[]> render;
    private readonly float[] channels, mono, stereo;
    private int offset;
    private volatile bool disposed;
    public event Action? Failed;
    public WaveFormat WaveFormat { get; }
    public int Frames => mono.Length;

    public SharedAudio(bool input, Action<float[], float[]> render)
    {
        this.render = render;
        output = new WasapiOut(AudioClientShareMode.Shared, true, 30);
        try
        {
            if (input)
            {
                capture = new WasapiCapture(WasapiCapture.GetDefaultCaptureDevice(), true, 20);
                queue = new BufferedWaveProvider(capture.WaveFormat)
                {
                    BufferDuration = TimeSpan.FromMilliseconds(80),
                    DiscardOnBufferOverflow = true
                };
                source = queue.ToSampleProvider();
                capture.DataAvailable += (_, e) => queue.AddSamples(e.Buffer, 0, e.BytesRecorded);
                capture.RecordingStopped += Stopped;
            }
            int rate = source?.WaveFormat.SampleRate ?? 48000;
            WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(rate, 2);
            mono = new float[rate / 100];
            channels = new float[Frames * (source?.WaveFormat.Channels ?? 1)];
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
                if (source != null)
                {
                    source.Read(channels, 0, channels.Length);
                    int stride = source.WaveFormat.Channels;
                    for (int i = 0; i < Frames; i++) mono[i] = channels[i * stride];
                }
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
