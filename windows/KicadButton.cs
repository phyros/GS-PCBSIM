using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace GsPcbsim;

/* The button in the toolbar of KiCad's PCB editor. It is a plugin of KiCad 9 and later: a folder with plugin.json, icons and a copy of this .exe,
   because KiCad starts only programs from the plugin's own folder. The copy asks KiCad which board is open and passes it on to the app. */
static class KicadButton
{
    const string Name = "gs-pcbsim", Launcher = "gs-pcbsim-button.exe", Argument = "--from-kicad";
    static readonly string Where = Path.Combine(Program.Home, "app.txt");           // the place of the app itself
    static readonly string[] Icons = { "icon-24.png", "icon-48.png" };

    public static bool Pressed => Environment.GetCommandLineArgs().Contains(Argument);

    /* ---------- in the app ---------- */
    sealed class Kicad
    {
        public string Version = "", Folder = "";
        public bool Api;                                                             // plugins run only when the person has allowed KiCad's API
        public bool Installed => File.Exists(Path.Combine(Folder, "plugin.json"));
    }

    static List<Kicad> Found()
    {
        var home = Environment.GetEnvironmentVariable("KICAD_DOCUMENTS_HOME");
        var documents = Path.Combine(string.IsNullOrEmpty(home) ? Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) : home, "KiCad");
        var settings = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "kicad");
        var names = new[] { documents, settings }.SelectMany(d => { try { return Directory.Exists(d) ? Directory.GetDirectories(d) : []; } catch { return []; } }).Select(Path.GetFileName);
        return names.Where(n => Regex.IsMatch(n, @"^\d+\.\d+$") && Version.Parse(n).Major >= 9).Distinct().OrderBy(Version.Parse)
            .Select(n => new Kicad { Version = n, Folder = Path.Combine(documents, n, "plugins", Name), Api = Allowed(Path.Combine(settings, n, "kicad_common.json")) }).ToList();
    }

    static bool Allowed(string file)
    {
        try
        {
            return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.DeserializeObject(File.ReadAllText(file)) is Dictionary<string, object> all
                && all.TryGetValue("api", out var a) && a is Dictionary<string, object> api && api.TryGetValue("enable_server", out var on) && on is true;
        }
        catch { return false; }
    }

    /* For the page: {kind: "button", versions: [{version, installed, api}], error} */
    public static Dictionary<string, object> Status(string error = "") => new()
    {
        ["kind"] = "button",
        ["versions"] = Found().Select(k => new Dictionary<string, object> { ["version"] = k.Version, ["installed"] = k.Installed, ["api"] = k.Api }).ToArray(),
        ["error"] = error
    };

    public static Dictionary<string, object> Add(bool spanish)
    {
        try { foreach (var k in Found()) Write(k.Folder, spanish); return Status(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Status(e.Message); }
    }

    static void Write(string folder, bool spanish)
    {
        Directory.CreateDirectory(folder);
        foreach (var i in Icons)
        {
            using var from = Assembly.GetExecutingAssembly().GetManifestResourceStream("kicad/" + i)!;
            using var to = File.Create(Path.Combine(folder, i));
            from.CopyTo(to);
        }
        File.Copy(Application.ExecutablePath, Path.Combine(folder, Launcher), true);
        var icons = Icons.ToArray();
        var action = new Dictionary<string, object>
        {
            ["identifier"] = "open", ["name"] = spanish ? "Abrir en GS-PCBSIM" : "Open in GS-PCBSIM",
            ["description"] = spanish ? "Calcula el calor y la corriente de esta placa" : "Calculate the heat and current of this board",
            ["entrypoint"] = Launcher, ["args"] = new[] { Argument }, ["show-button"] = true, ["scopes"] = new[] { "pcb" }, ["icons-light"] = icons, ["icons-dark"] = icons
        };
        // last, because KiCad looks for this file
        File.WriteAllText(Path.Combine(folder, "plugin.json"), new JavaScriptSerializer().Serialize(new Dictionary<string, object>
        {
            ["$schema"] = "https://go.kicad.org/api/schemas/v1", ["identifier"] = "com.github.phyros.gs-pcbsim", ["name"] = "GS-PCBSIM",
            ["description"] = spanish ? "Calor y corriente de placas de KiCad" : "Heat and current of KiCad boards",
            ["runtime"] = new Dictionary<string, object> { ["type"] = "exec" }, ["actions"] = new[] { action }
        }));
    }

    public static Dictionary<string, object> Remove()
    {
        try
        {
            foreach (var k in Found().Where(k => k.Installed))
            {
                foreach (var f in new[] { "plugin.json", Launcher }.Concat(Icons)) File.Delete(Path.Combine(k.Folder, f));
                if (!Directory.EnumerateFileSystemEntries(k.Folder).Any()) Directory.Delete(k.Folder);
            }
            return Status();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Status(e.Message); }
    }

    /* At every start: the app may have been moved or updated since the button was added. */
    public static void Refresh()
    {
        try
        {
            Directory.CreateDirectory(Program.Home);
            File.WriteAllText(Where, Application.ExecutablePath);
            foreach (var k in Found().Where(k => k.Installed))
            {
                var copy = Path.Combine(k.Folder, Launcher);
                if (!File.Exists(copy) || Number(copy) < Number(Application.ExecutablePath)) File.Copy(Application.ExecutablePath, copy, true);
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Debug.WriteLine(e); }
    }

    static Version Number(string exe) => Version.TryParse(FileVersionInfo.GetVersionInfo(exe).FileVersion, out var v) ? v : new Version(0, 0);

    /* ---------- in the copy that KiCad starts ---------- */
    public static void Press()
    {
        try
        {
            var board = "";
            Exception? wrong = null;
            var ask = new Thread(() => { try { board = KicadApi.OpenBoard(); } catch (Exception e) { wrong = e; } }) { IsBackground = true };      // a pipe that nobody answers would wait forever
            ask.Start();
            if (!ask.Join(15000)) throw new IOException(Program.Say("KiCad did not answer. Close any open KiCad dialog and press the button again.", "KiCad no respondió. Cierra cualquier diálogo abierto de KiCad y vuelve a pulsar el botón."));
            if (wrong != null) throw wrong;
            if (!File.Exists(board)) throw new IOException(Program.Say("Save the board in KiCad first, then press the button again.", "Guarda primero la placa en KiCad y vuelve a pulsar el botón."));
            if (Handover.Send(board)) return;
            var app = File.Exists(Where) ? File.ReadAllText(Where).Trim() : "";
            if (!File.Exists(app)) throw new IOException(Program.Say("GS-PCBSIM.exe is not where it was. Start it once yourself, then press the button again.", "GS-PCBSIM.exe ya no está donde estaba. Ábrelo una vez y vuelve a pulsar el botón."));
            Process.Start(new ProcessStartInfo(app, "\"" + board + "\"") { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(app)! });
        }
        catch (Exception e) { MessageBox.Show(e.Message, "GS-PCBSIM", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    }
}
