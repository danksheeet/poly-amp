using System.Text.Encodings.Web;
using System.Text.Json;

namespace Lad;

/// <summary>
/// Где программа хранит свои данные: %LOCALAPPDATA%\Lad. Самопроверки (--screenshot, --t3ktest, --sstest) берут
/// отдельную папку во временном каталоге: профиль WebView2 с настройками и избранным пользователя они не открывают.
/// Иначе тестовый запуск (особенно из другой программы, которая подменяет AppData своей копией) мог оставить
/// базу настроек пользователя без файлов, и при следующем запуске она начиналась пустой.
/// </summary>
internal static class AppPaths
{
    public static bool SelfTest { get; set; }

    // POLYAMP_DATA_DIR — вся папка данных в другом месте (переносная копия, проверка восстановления настроек)
    private static readonly string? Custom =
        Environment.GetEnvironmentVariable("POLYAMP_DATA_DIR") is { Length: > 0 } d ? Path.GetFullPath(d) : null;

    public static string User { get; } =
        Custom ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Lad");

    /// <summary>
    /// Данные, которые пишет сам запуск: у пользователя — его папка, у самопроверки — временная
    /// (если папку данных не задали явно: тогда она и так отдельная).
    /// </summary>
    public static string Run => SelfTest && Custom == null ? Path.Combine(Path.GetTempPath(), "PolyAmp-selftest") : User;

    /// <summary>Профиль WebView2: localStorage интерфейса, куки сайтов, кэш.</summary>
    public static string WebView2 => Path.Combine(Run, "WebView2");

    /// <summary>
    /// Запуск работает с настройками пользователя: не самопроверка и профиль WebView2 не подменён снаружи
    /// (WEBVIEW2_USER_DATA_FOLDER). Только тогда копия настроек пишется и восстанавливается — иначе чужой
    /// профиль получил бы настройки пользователя, а его состояние затёрло бы их копию.
    /// </summary>
    public static bool OwnsSettings =>
        Run == User && string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER"));
}

/// <summary>
/// Копия настроек интерфейса в обычном файле: %LOCALAPPDATA%\Lad\settings.json. Сами настройки живут
/// в localStorage профиля WebView2, интерфейс присылает их снимок после каждого изменения. Если при запуске
/// в хранилище нет ни одной настройки (профиль сброшен или его база повреждена), они возвращаются из копии
/// до того, как интерфейс их прочитает. settings.json.bak — снимок, с которого начался прошлый запуск.
/// </summary>
internal static class SettingsBackup
{
    private const string Prefix = "lad.";
    private static string PathName => Path.Combine(AppPaths.User, "settings.json");
    private static string Previous => PathName + ".bak";
    private static bool rotated, failed;

    public static void Save(JsonElement items)
    {
        if (!AppPaths.OwnsSettings || items.ValueKind != JsonValueKind.Object) return;
        var map = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (var p in items.EnumerateObject())
            if (p.Name.StartsWith(Prefix, StringComparison.Ordinal) && p.Value.ValueKind == JsonValueKind.String)
                map[p.Name] = p.Value.GetString()!;
        if (map.Count == 0) return;
        try
        {
            Directory.CreateDirectory(AppPaths.User);
            string tmp = PathName + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(new { version = 1, saved = DateTime.Now, items = map }));
            // первый снимок за запуск откладывает прежний файл в .bak (испорченный — нет: хорошая копия в .bak важнее),
            // дальше файл просто подменяется целиком
            if (!rotated && Read(PathName) != null) File.Replace(tmp, PathName, Previous, true);
            else File.Move(tmp, PathName, true);
            rotated = true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            if (!failed) CrashLog.Write("settings", "Couldn't save " + PathName + ": " + ex.Message);
            failed = true;
        }
    }

    /// <summary>Настройки из копии: settings.json, а если он испорчен — прошлый снимок; null — копии нет.</summary>
    public static Dictionary<string, string>? Load() => Read(PathName) ?? Read(Previous);

    private static Dictionary<string, string>? Read(string file)
    {
        try
        {
            if (!File.Exists(file)) return null;
            using var doc = JsonDocument.Parse(File.ReadAllText(file));
            if (!doc.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Object) return null;
            var map = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var p in items.EnumerateObject())
                if (p.Name.StartsWith(Prefix, StringComparison.Ordinal) && p.Value.ValueKind == JsonValueKind.String)
                    map[p.Name] = p.Value.GetString()!;
            return map.Count > 0 ? map : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            return null;
        }
    }

    /// <summary>
    /// Скрипт, который WebView2 выполняет в начале каждой страницы, раньше её собственных: если у адреса
    /// интерфейса в localStorage нет ни одной настройки, он кладёт туда копию. null — восстанавливать нечего.
    /// </summary>
    public static string? RestoreScript(string host)
    {
        if (!AppPaths.OwnsSettings || Load() is not { } map) return null;
        // кодировщик по умолчанию экранирует всё, кроме ASCII, и символы HTML: строка годится как литерал JavaScript
        string items = JsonSerializer.Serialize(map, new JsonSerializerOptions { Encoder = JavaScriptEncoder.Default });
        return "(() => { try {" +
               $" if (location.host !== {JsonSerializer.Serialize(host)}) return;" +
               $" for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith('{Prefix}')) return;" +
               $" const items = {items};" +
               " for (const k in items) localStorage.setItem(k, items[k]);" +
               " console.info('Poly Amp: settings restored from settings.json (' + Object.keys(items).length + ')');" +
               " } catch (e) { console.warn('Poly Amp: settings restore failed', e); } })();";
    }
}
