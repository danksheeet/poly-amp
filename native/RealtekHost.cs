namespace Lad;

// Realtek can spend ten seconds inside ReleaseDriver. Keep all its COM calls
// on one STA with a message pump, including control panel and shutdown.
internal sealed class RealtekHost
{
    private readonly Control dispatcher;

    public RealtekHost()
    {
        var ready = new TaskCompletionSource<Control>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            try
            {
                using var control = new Control();
                _ = control.Handle;
                control.BeginInvoke(() => ready.SetResult(control));
                Application.Run();
            }
            catch (Exception ex)
            {
                if (!ready.TrySetException(ex)) CrashLog.Write("Realtek", ex);
            }
        }) { IsBackground = true, Name = "Realtek ASIO" };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        dispatcher = ready.Task.GetAwaiter().GetResult();
    }

    public void Run(Action action) => dispatcher.Invoke(action);
    public Task ReleaseAsync(Action release) => dispatcher.InvokeAsync(() =>
    {
        try { release(); }
        finally { Application.ExitThread(); }
    });
}
