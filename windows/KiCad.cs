using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

namespace GsPcbsim;

/* The folders with 3D models that the KiCad on this computer uses, under the names that a board calls them by. */
static class KiCad
{
    /* Lets the page read each folder at an address of its own. Returns {"KICAD9_3DMODEL_DIR": "https://...", ...}. */
    public static Dictionary<string, string> Serve(CoreWebView2 web)
    {
        var hosts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var served = new Dictionary<string, string>();
        foreach (var f in Folders())
        {
            try
            {
                if (!hosts.TryGetValue(f.Value, out var host))
                {
                    host = $"models{hosts.Count + 1}.gs-pcbsim.example";
                    web.SetVirtualHostNameToFolderMapping(host, f.Value, CoreWebView2HostResourceAccessKind.Allow);
                    hosts[f.Value] = host;
                }
                served[f.Key] = "https://" + host;
            }
            catch { }                                      // a folder that can't be served is as good as missing
        }
        return served;
    }

    static Dictionary<string, string> Folders()
    {
        var found = new Dictionary<string, string>();
        void Add(string name, string? path)
        {
            try { if (!found.ContainsKey(name) && !string.IsNullOrWhiteSpace(path) && Path.IsPathRooted(path) && Directory.Exists(path)) found[name] = Path.GetFullPath(path); } catch { }
        }
        static string Of(Environment.SpecialFolder f) => Environment.GetFolderPath(f);

        // What the user has set comes first: in Windows, then in KiCad's own settings, newest version first.
        foreach (DictionaryEntry v in Environment.GetEnvironmentVariables())
            if (Regex.IsMatch((string)v.Key, @"^(KICAD\d*_(3DMODEL_DIR|3RD_PARTY)|KISYS3DMOD)$")) Add((string)v.Key, v.Value as string);
        foreach (var version in Versions(Path.Combine(Of(Environment.SpecialFolder.ApplicationData), "kicad")))
            try
            {
                var file = Path.Combine(version.Path, "kicad_common.json");
                if (File.Exists(file) && new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.DeserializeObject(File.ReadAllText(file)) is Dictionary<string, object> all
                    && all.TryGetValue("environment", out var e) && e is Dictionary<string, object> environment && environment.TryGetValue("vars", out var l) && l is Dictionary<string, object> vars)
                    foreach (var v in vars) if (Regex.IsMatch(v.Key, @"^\w+$")) Add(v.Key, v.Value as string);
            }
            catch { }

        // Then where KiCad's installer puts them.
        foreach (var root in new[] { Path.Combine(Of(Environment.SpecialFolder.ProgramFiles), "KiCad"), Path.Combine(Of(Environment.SpecialFolder.LocalApplicationData), "Programs", "KiCad") })
            foreach (var version in Versions(root)) Add($"KICAD{version.Major}_3DMODEL_DIR", Path.Combine(version.Path, "share", "kicad", "3dmodels"));
        foreach (var version in Versions(Path.Combine(Of(Environment.SpecialFolder.MyDocuments), "KiCad"))) Add($"KICAD{version.Major}_3RD_PARTY", Path.Combine(version.Path, "3rdparty"));
        return found;
    }

    /* The folders named 8.0, 9.0 and so on in a folder, newest first. */
    static IEnumerable<(int Major, string Path)> Versions(string folder)
    {
        try
        {
            return Directory.Exists(folder)
                ? Directory.GetDirectories(folder).Select(p => (Ok: Version.TryParse(System.IO.Path.GetFileName(p), out var v), V: v, P: p)).Where(x => x.Ok).OrderByDescending(x => x.V).Select(x => (x.V!.Major, x.P)).ToList()
                : [];
        }
        catch { return []; }
    }
}
