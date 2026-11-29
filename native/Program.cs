using System.Runtime;

namespace Lad;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        // аудиоколбэк не должен ждать сборщика мусора
        GCSettings.LatencyMode = GCLatencyMode.SustainedLowLatency;

        if (args.Length >= 2 && args[0] == "--dsptest") return Tests.Dsp(args[1]);
        if (args.Length >= 2 && args[0] == "--maketest") { NamTests.WriteSamples(args[1]); return 0; }
        if (args.Length >= 2 && args[0] == "--asiotest") return Tests.Asio(args[1], args.ElementAtOrDefault(2));
        // процесс-сканер плагинов VST3: загружает один модуль и выходит (звук и окно не открываются)
        if (args.Length >= 3 && args[0] == "--vst3scan") return Vst3Scanner.ScanChild(args[1], args[2]);

        ApplicationConfiguration.Initialize();
        // ошибки, которые никто не поймал, — в журнал crash.log и понятным сообщением, а не молчаливым закрытием
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Errors.OnUiThread(e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Errors.OnFatal(e.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            CrashLog.Write("task", e.Exception);
            e.SetObserved();
        };
        Application.Run(new MainForm(args));
        return 0;
    }
}

/// <summary>Что делать с ошибкой, которую никто не поймал.</summary>
internal static class Errors
{
    private static DateTime lastDialog;

    /// <summary>Ошибка в окне: программа работает дальше, причина — в журнал и (не чаще раза в 30 с) на экран.</summary>
    public static void OnUiThread(Exception ex)
    {
        CrashLog.Write("error", ex);
        if (MainForm.Hidden || DateTime.Now - lastDialog < TimeSpan.FromSeconds(30)) return;
        lastDialog = DateTime.Now;
        if (MessageBox.Show(
                "Something went wrong, but Poly Amp keeps running.\n\n" + ex.Message +
                "\n\nThe details are saved in " + CrashLog.PathName + ". Copy them for a bug report?",
                "Poly Amp", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
            CopyLog();
    }

    /// <summary>Ошибка в фоновом потоке: .NET закроет программу — успеваем записать причину и сказать об этом.</summary>
    public static void OnFatal(Exception? ex)
    {
        CrashLog.Write("crash", ex?.ToString() ?? "unknown error");
        if (MainForm.Hidden) return;
        try
        {
            MessageBox.Show(
                "Poly Amp hit an error it can't recover from and has to close.\n\n" + (ex?.Message ?? "") +
                "\n\nThe details are saved in " + CrashLog.PathName + ". Attach them to a bug report on GitHub.",
                "Poly Amp", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        catch
        {
            // окно уже не показать — запись в журнале есть
        }
    }

    /// <summary>Журнал ошибок — в буфер обмена (только из потока окна). false — журнал пуст или буфер занят.</summary>
    public static bool CopyLog()
    {
        string text = CrashLog.Tail();
        if (text.Length == 0) return false;
        try
        {
            Clipboard.SetText(text);
            return true;
        }
        catch
        {
            return false;
        }
    }
}

/// <summary>Иконка приложения для окон (шестиугольник с волной — как логотип в шапке).</summary>
internal static class AppIcon
{
    private static Icon? icon;

    public static Icon Get()
    {
        if (icon != null) return icon;
        using Stream? s = typeof(AppIcon).Assembly.GetManifestResourceStream("PolyAmp.app.ico");
        return icon = s != null ? new Icon(s) : SystemIcons.Application;
    }
}
