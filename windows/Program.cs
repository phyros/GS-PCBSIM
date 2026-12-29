using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace GsPcbsim;

static class Program
{
    static readonly Assembly Me = Assembly.GetExecutingAssembly();
    public static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GS-PCBSIM");

    [STAThread]
    static void Main()
    {
        // The WebView2 libraries are inside this .exe, so load them from there.
        AppDomain.CurrentDomain.AssemblyResolve += (_, e) =>
        {
            using var s = Me.GetManifestResourceStream("lib/" + new AssemblyName(e.Name).Name + ".dll");
            if (s == null) return null;
            using var m = new MemoryStream();
            s.CopyTo(m);
            return Assembly.Load(m.ToArray());
        };
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if (KicadButton.Pressed) { KicadButton.Press(); return; }
        try
        {
            if (Asked() is { } board && Handover.Send(board)) return;
            KicadButton.Refresh();
            Run(Unpack());
        }
        catch (Exception e) { MessageBox.Show(Say("GS-PCBSIM could not start.", "GS-PCBSIM no se pudo iniciar.") + "\n\n" + e.Message, "GS-PCBSIM", MessageBoxButtons.OK, MessageBoxIcon.Error); }
    }

    /* A board given on the command line, as KiCad's button and "Open with" do. */
    internal static string? Asked() => Environment.GetCommandLineArgs().Skip(1).Where(a => !a.StartsWith("--")).Select(a => { try { return Linked.Board(Path.GetFullPath(a)); } catch { return null; } }).FirstOrDefault(a => a != null);

    /* The window's own messages follow the language of Windows. The page has its own switch. */
    internal static string Say(string english, string spanish) => System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es" ? spanish : english;

    [MethodImpl(MethodImplOptions.NoInlining)]        // keeps WebView2 types out of Main, before they can be loaded
    static void Run(string files) => Application.Run(new Window(files));

    /* Writes the website and the native loader to this user's local folder, once for each build. */
    static string Unpack()
    {
        var folder = Path.Combine(Home, "app-" + Me.ManifestModule.ModuleVersionId.ToString("N"));
        var done = Path.Combine(folder, "complete");
        if (!File.Exists(done))
        {
            foreach (var name in Me.GetManifestResourceNames().Where(n => n.StartsWith("web/") || n.StartsWith("native/")))
            {
                var path = Path.Combine(folder, name.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                using var from = Me.GetManifestResourceStream(name)!;
                using var to = File.Create(path);
                from.CopyTo(to);
            }
            File.WriteAllText(done, "");
        }
        return folder;
    }
}

sealed class Window : Form
{
    const string Address = "gs-pcbsim.example";           // a reserved name, so it can never be a real address
    readonly WebView2 view = new() { Dock = DockStyle.Fill };
    readonly string files;
    string? asked = Program.Asked();                      // a board to open once the page is ready
    Linked? linked;
    bool ready;

    public Window(string files)
    {
        this.files = files;
        Text = "GS-PCBSIM";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        var room = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(room.Width, room.Width * 9 / 10), Math.Min(room.Height, room.Height * 9 / 10));
        MinimumSize = new Size(420, 480);
        Controls.Add(view);
        Load += async (_, _) => { _ = Handover.Listen(Take); await Open(); };
    }

    /* A board from KiCad's button, while this window is open. */
    void Take(string board)
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        if (ready) linked!.Open(board); else asked = board;
    }

    /* What the page asks for. Only the app itself is ever shown here. */
    void Hear(string message)
    {
        if (new System.Web.Script.Serialization.JavaScriptSerializer().DeserializeObject(message) is not System.Collections.Generic.Dictionary<string, object> m) return;
        string Of(string key) => m.TryGetValue(key, out var v) ? v as string ?? "" : "";
        switch (Of("kind"))
        {
            case "ready": ready = true; linked!.Tell(KicadButton.Status()); if (asked != null) linked.Open(asked); asked = null; break;
            case "open": if (!linked!.Open(Of("path"))) linked.Tell(new { kind = "gone", path = Of("path") }); break;
            case "close": linked!.Close(); break;
            case "add": linked!.Tell(KicadButton.Add(Of("language") == "es")); break;
            case "remove": linked!.Tell(KicadButton.Remove()); break;
        }
    }

    async Task Open()
    {
        try
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(files, "native"));
            // --test-port=9333 lets windows/test.py drive the window
            var port = Environment.GetCommandLineArgs().Where(a => a.StartsWith("--test-port=")).Select(a => a.Substring(12)).FirstOrDefault(a => a.All(char.IsDigit));
            var options = new CoreWebView2EnvironmentOptions(port == null ? null : "--remote-debugging-port=" + port);
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Home, "data"), options);      // saved projects live here
            await view.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (MessageBox.Show(Program.Say("GS-PCBSIM needs Microsoft Edge WebView2, which is missing on this computer.\n\nOpen Microsoft's download page?", "GS-PCBSIM necesita Microsoft Edge WebView2, que falta en este equipo.\n\n¿Abrir la página de descarga de Microsoft?"), "GS-PCBSIM", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Browse("https://developer.microsoft.com/microsoft-edge/webview2/#download");
            Close();
            return;
        }
        catch (Exception e)
        {
            MessageBox.Show(Program.Say("GS-PCBSIM could not start.", "GS-PCBSIM no se pudo iniciar.") + "\n\n" + e.Message, "GS-PCBSIM", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }
        var web = view.CoreWebView2;
        web.Settings.IsStatusBarEnabled = false;
        web.Settings.AreDevToolsEnabled = false;
        web.SetVirtualHostNameToFolderMapping(Address, Path.Combine(files, "web"), CoreWebView2HostResourceAccessKind.Allow);
        web.NewWindowRequested += (_, e) => { e.Handled = true; Browse(e.Uri); };
        web.NavigationStarting += (_, e) =>            // this window shows only the app
        {
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var to) && to.Host == Address) return;
            e.Cancel = true;
        };
        await web.AddScriptToExecuteOnDocumentCreatedAsync("window.kicadModels = " + new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(KiCad.Serve(web)) + "; window.kicadLink = true;");
        linked = new Linked(web, "https://" + Address);
        web.WebMessageReceived += (_, e) => { if (Uri.TryCreate(e.Source, UriKind.Absolute, out var from) && from.Host == Address) Hear(e.TryGetWebMessageAsString()); };
        web.Navigate($"https://{Address}/index.html");
        if (await Updater.Run() is { } update && !IsDisposed) Tell(update);
    }

    /* A strip above the page, so that it doesn't interrupt the work. */
    void Tell(Updater.Result update)
    {
        var strip = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(8, 6, 8, 6), BackColor = SystemColors.Info, ForeColor = SystemColors.InfoText, Font = SystemFonts.MessageBoxFont, Name = "update" };
        Button Key(string text, Action act) { var b = new Button { Text = text, AutoSize = true, UseVisualStyleBackColor = true, Margin = new Padding(8, 0, 0, 0) }; b.Click += (_, _) => act(); return b; }
        strip.Controls.Add(new Label { AutoSize = true, Anchor = AnchorStyles.Left, Text = update.Installed
            ? Program.Say($"Version {update.Version} is installed and starts the next time you open GS-PCBSIM.", $"La versión {update.Version} está instalada y se usará la próxima vez que abras GS-PCBSIM.")
            : Program.Say($"Version {update.Version} is available, but this folder can't be changed. Download it and replace the file.", $"La versión {update.Version} está disponible, pero esta carpeta no se puede modificar. Descárgala y sustituye el archivo.") });
        strip.Controls.Add(update.Installed ? Key(Program.Say("Restart now", "Reiniciar ahora"), () => { Updater.Restart(); Close(); }) : Key(Program.Say("Open download page", "Abrir página de descarga"), () => Browse(Updater.Page)));
        strip.Controls.Add(Key(Program.Say("Close", "Cerrar"), () => { Controls.Remove(strip); strip.Dispose(); }));
        Controls.Add(strip);
        view.BringToFront();                               // docked last, so the page takes the room that is left
    }

    static void Browse(string address)
    {
        if (address.StartsWith("https://")) Process.Start(new ProcessStartInfo(address) { UseShellExecute = true });
    }
}
