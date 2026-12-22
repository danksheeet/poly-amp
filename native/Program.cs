using System.Runtime;
using System.Runtime.InteropServices;

namespace Lad;

internal static class Program
{
    private const uint SemFailCriticalErrors = 0x0001, SemNoOpenFileErrorBox = 0x8000;
    [DllImport("kernel32.dll")] private static extern uint GetErrorMode();
    [DllImport("kernel32.dll")] private static extern uint SetErrorMode(uint mode);

    [STAThread]
    private static int Main(string[] args)
    {
        // битый файл плагина не должен открывать системное окно Windows «Bad Image»:
        // LoadLibrary просто вернёт ошибку, а что сказать пользователю, решает программа
        SetErrorMode(GetErrorMode() | SemFailCriticalErrors | SemNoOpenFileErrorBox);

        // аудиоколбэк не должен ждать сборщика мусора
        GCSettings.LatencyMode = GCLatencyMode.SustainedLowLatency;

        // самопроверки работают в своей временной папке и не трогают профиль, настройки и журнал пользователя
        AppPaths.SelfTest = args.Any(a => a is "--screenshot" or "--t3ktest" or "--sstest" or "--dsptest" or "--maketest" or "--asiotest");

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

/// <summary>Shared chrome for the main window, Songsterr and VST3 editors.</summary>
internal static class AppWindow
{
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    public static void Apply(Form form)
    {
        form.Icon = AppIcon.Get();
        form.BackColor = Color.FromArgb(16, 18, 20);
        form.HandleCreated += (_, _) =>
        {
            // Windows 11 title bar. COLORREF stores the blue byte first.
            int caption = 0x00141210, text = 0x00EFF3F3;
            DwmSetWindowAttribute(form.Handle, 35, ref caption, sizeof(int));
            DwmSetWindowAttribute(form.Handle, 36, ref text, sizeof(int));
        };
    }
}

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
