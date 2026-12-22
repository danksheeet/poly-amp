namespace Lad;

/// <summary>
/// Журнал ошибок: %LOCALAPPDATA%\Lad\crash.log. Сюда пишутся падения программы, ошибки интерфейса и сбои WebView2,
/// чтобы к сообщению об ошибке было что приложить. Файл не растёт бесконечно: больше 256 КБ — остаётся новая половина.
/// Одинаковые записи подряд не повторяются, и за один запуск записей не больше сотни.
/// </summary>
internal static class CrashLog
{
    private const long MaxBytes = 256 * 1024;
    private const int MaxEntriesPerRun = 100;
    private static readonly object Gate = new();
    private static int entries;
    private static string lastText = "";
    private static DateTime lastAt;

    // у самопроверок свой журнал во временной папке — их ошибки не смешиваются с ошибками пользователя
    public static string PathName => Path.Combine(AppPaths.Run, "crash.log");

    public static void Write(string kind, Exception ex) => Write(kind, ex.ToString());

    public static void Write(string kind, string text)
    {
        try
        {
            lock (Gate)
            {
                text = text.TrimEnd();
                DateTime now = DateTime.Now;
                if (text == lastText && now - lastAt < TimeSpan.FromMinutes(1)) return;
                if (++entries > MaxEntriesPerRun) return;
                lastText = text;
                lastAt = now;
                Directory.CreateDirectory(Path.GetDirectoryName(PathName)!);
                var info = new FileInfo(PathName);
                if (info.Exists && info.Length > MaxBytes)
                {
                    string all = File.ReadAllText(PathName);
                    int cut = all.IndexOf("\n[", all.Length / 2, StringComparison.Ordinal);
                    File.WriteAllText(PathName, cut > 0 ? all[(cut + 1)..] : "");
                }
                File.AppendAllText(PathName,
                    $"[{now:yyyy-MM-dd HH:mm:ss}] {kind} · build {Build} · Windows {Environment.OSVersion.Version}\n{text}\n\n");
            }
        }
        catch
        {
            // журнал не должен сам ронять программу
        }
    }

    /// <summary>Последние записи журнала (для отчёта об ошибке); пусто, если ошибок не было.</summary>
    public static string Tail(int maxChars = 16000)
    {
        try
        {
            lock (Gate)
            {
                if (!File.Exists(PathName)) return "";
                string all = File.ReadAllText(PathName);
                if (all.Length <= maxChars) return all;
                int cut = all.IndexOf("\n[", all.Length - maxChars, StringComparison.Ordinal);
                return cut > 0 ? all[(cut + 1)..] : all[^maxChars..];
            }
        }
        catch
        {
            return "";
        }
    }

    /// <summary>Сборка — по дате exe: у релизов нет своего номера версии в файле.</summary>
    private static string Build
    {
        get
        {
            try { return File.GetLastWriteTime(Environment.ProcessPath ?? "").ToString("yyyy-MM-dd HH:mm"); }
            catch { return "?"; }
        }
    }
}
