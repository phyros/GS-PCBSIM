using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace GsPcbsim;

/* A board opened by its path. The page reads it and its schematic and models from here, and is told when they are saved again. */
sealed class Linked
{
    const string Address = "https://project.gs-pcbsim.example/";
    readonly CoreWebView2 web;
    readonly string page;
    readonly Timer timer = new() { Interval = 700 };
    readonly Dictionary<string, string> served = new();              // address → file. Nothing else can be read.
    string? board;
    string seen = "", last = "";
    string[] watched = [];
    int round;

    public Linked(CoreWebView2 web, string page)
    {
        this.web = web;
        this.page = page;
        web.AddWebResourceRequestedFilter(Address + "*", CoreWebView2WebResourceContext.All);
        web.WebResourceRequested += (_, e) => Answer(e);
        timer.Tick += (_, _) => Look();
    }

    /* The full path of a board that exists, or null. */
    public static string? Board(string? path)
    {
        try { return path != null && Path.IsPathRooted(path) && path.EndsWith(".kicad_pcb", StringComparison.OrdinalIgnoreCase) && File.Exists(path) ? Path.GetFullPath(path) : null; }
        catch { return null; }
    }

    public void Tell(object message) => web.PostWebMessageAsJson(new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(message));

    public bool Open(string? path)
    {
        if (Board(path) is not { } full) return false;
        board = full;
        Send();
        timer.Start();
        return true;
    }

    public void Close() { timer.Stop(); board = null; served.Clear(); }

    void Send()
    {
        var home = Path.GetDirectoryName(board)!;
        var files = Files(home, board!);
        served.Clear();
        round++;
        var list = files.Select((f, i) => { var url = $"{Address}{round}/{i}"; served[url] = f; return new Dictionary<string, object> { ["path"] = f.Substring(home.Length).TrimStart('\\', '/').Replace('\\', '/'), ["url"] = url }; }).ToArray();
        watched = files.Where(f => Regex.IsMatch(f, @"\.kicad_(pcb|sch)$", RegexOptions.IgnoreCase)).ToArray();
        seen = last = Stamp();
        using var sha = SHA256.Create();
        var id = "k" + BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(board!.ToLowerInvariant())), 0, 10).Replace("-", "").ToLowerInvariant();
        Tell(new Dictionary<string, object> { ["kind"] = "board", ["id"] = id, ["path"] = board!, ["files"] = list });
    }

    /* The board first, then what lies in its folder and below. Large folders are not searched to the end. */
    static List<string> Files(string home, string board)
    {
        var all = new List<string> { board };
        var todo = new Queue<(string Folder, int Depth)>();
        todo.Enqueue((home, 0));
        var count = 0;
        while (todo.Count > 0 && count < 20000)
        {
            var (folder, depth) = todo.Dequeue();
            try
            {
                foreach (var f in Directory.EnumerateFiles(folder))
                {
                    if (++count > 20000) break;
                    if (Regex.IsMatch(f, @"\.(kicad_sch|step|stp|wrl)$", RegexOptions.IgnoreCase) && !Regex.IsMatch(Path.GetFileName(f), @"^(_autosave-|~|\._)")) all.Add(f);
                }
                if (depth < 5) foreach (var d in Directory.EnumerateDirectories(folder)) if (!Regex.IsMatch(Path.GetFileName(d), @"^\.|-backups$|^node_modules$|^__MACOSX$")) todo.Enqueue((d, depth + 1));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        return all;
    }

    string Stamp() => string.Join("|", watched.Select(f => { var i = new FileInfo(f); return i.Exists ? i.Length + "," + i.LastWriteTimeUtc.Ticks : "-"; }));

    /* A save takes a moment, so the files must have been still for one round. */
    void Look()
    {
        if (board == null) return;
        try
        {
            var now = Stamp();
            if (now != last) { last = now; return; }
            if (now != seen && File.Exists(board)) Send();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    void Answer(CoreWebView2WebResourceRequestedEventArgs e)
    {
        try
        {
            if (!served.TryGetValue(e.Request.Uri, out var file)) throw new FileNotFoundException();
            var data = new MemoryStream();
            using (var from = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) from.CopyTo(data);
            data.Position = 0;
            e.Response = web.Environment.CreateWebResourceResponse(data, 200, "OK", $"Content-Type: application/octet-stream\nCache-Control: no-store\nAccess-Control-Allow-Origin: {page}");
        }
        catch (Exception x) when (x is IOException or UnauthorizedAccessException)
        {
            e.Response = web.Environment.CreateWebResourceResponse(null, 404, "Not Found", $"Access-Control-Allow-Origin: {page}");
        }
    }
}
