using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace GsPcbsim;

/* Looks for a newer release on GitHub at every start, downloads its .exe, checks it and puts it in the place of this one.
   Without internet, or when anything is not as expected, the app carries on as it is. */
static class Updater
{
    public const string Page = "https://github.com/phyros/GS-PCBSIM/releases/latest";
    const string Latest = "https://api.github.com/repos/phyros/GS-PCBSIM/releases/latest";
    const string Downloads = "https://github.com/phyros/GS-PCBSIM/releases/download/";
    const string Asset = "GS-PCBSIM.exe";
    static readonly string Exe = Application.ExecutablePath, Old = Exe + ".old", New = Exe + ".new";

    /* Installed: the new file is in place and runs at the next start. Otherwise this folder can't be written, so the person has to download it. */
    public sealed class Result
    {
        public Version Version = new();
        public bool Installed;
    }

    public static async Task<Result?> Run()
    {
        var args = Environment.GetCommandLineArgs();
        // --update-from=http://127.0.0.1:... lets windows/test_update.py stand in for GitHub. Only this computer is accepted.
        var test = args.Where(a => a.StartsWith("--update-from=http://127.0.0.1:")).Select(a => a.Substring(14)).FirstOrDefault();
        if (test == null && args.Any(a => a == "--no-update" || a.StartsWith("--test-port="))) return null;
        var part = Path.Combine(Program.Home, "update-" + Guid.NewGuid().ToString("N") + ".part");
        try
        {
            await RemoveOld();
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("GS-PCBSIM");          // GitHub refuses requests without one
            var release = (Dictionary<string, object>)new JavaScriptSerializer().DeserializeObject(await http.GetStringAsync(test ?? Latest));
            if (!Version.TryParse(((string)release["tag_name"]).TrimStart('v'), out var version) || version <= Short(Assembly.GetExecutingAssembly().GetName().Version)) return null;
            var asset = ((object[])release["assets"]).Cast<Dictionary<string, object>>().FirstOrDefault(a => (string)a["name"] == Asset);
            if (asset == null) return null;                                       // GitHub is still building it
            var from = (string)asset["browser_download_url"];
            var digest = asset.TryGetValue("digest", out var d) ? d as string : null;
            if (digest == null || !from.StartsWith(test == null ? Downloads : "http://127.0.0.1:", StringComparison.OrdinalIgnoreCase)) return null;

            Directory.CreateDirectory(Program.Home);
            using (var to = File.Create(part))
            using (var data = await http.GetStreamAsync(from)) await data.CopyToAsync(to);
            using (var sha = SHA256.Create())
            using (var file = File.OpenRead(part))
                if (!digest.Equals("sha256:" + BitConverter.ToString(sha.ComputeHash(file)).Replace("-", ""), StringComparison.OrdinalIgnoreCase)) return null;
            if (!Version.TryParse(FileVersionInfo.GetVersionInfo(part).FileVersion, out var inside) || Short(inside) != Short(version)) return null;
            return new Result { Version = version, Installed = Install(part) };
        }
        catch (Exception e)
        {
            Debug.WriteLine(e);
            return null;
        }
        finally { try { File.Delete(part); } catch (Exception) { } }
    }

    static Version Short(Version v) => new(v.Major, v.Minor, Math.Max(0, v.Build));

    /* Windows lets a running .exe be renamed but not overwritten, so this one steps aside. */
    static bool Install(string part)
    {
        try
        {
            File.Copy(part, New, true);
            File.Move(Exe, Old);
            try { File.Move(New, Exe); }
            catch { File.Move(Old, Exe); throw; }
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            try { File.Delete(New); } catch (Exception) { }
            return false;
        }
    }

    /* The version before this one may still be closing. */
    static async Task RemoveOld()
    {
        for (var i = 0; i < 20 && File.Exists(Old); i++)
        {
            try { File.Delete(Old); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { await Task.Delay(500); }
        }
    }

    public static void Restart()
    {
        // the same arguments again, so that a test can follow the new window
        var args = string.Join(" ", Environment.GetCommandLineArgs().Skip(1).Select(a => "\"" + a.Replace("\"", "") + "\""));
        Process.Start(new ProcessStartInfo(Exe, args) { UseShellExecute = false });
    }
}
