using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace GsPcbsim;

/* One question to KiCad's API: which board is open? KiCad answers protobuf messages on a named pipe, in the request-reply protocol of nng.
   See https://dev-docs.kicad.org/en/apis-and-binding/ipc-api/ and api/proto in KiCad's sources. */
static class KicadApi
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafePipeHandle CreateFile(string name, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);

    public static string OpenBoard()
    {
        var socket = Environment.GetEnvironmentVariable("KICAD_API_SOCKET");
        if (string.IsNullOrEmpty(socket)) socket = Path.Combine(Path.GetTempPath(), "kicad", "api.sock");
        if (socket.StartsWith("ipc://")) socket = socket.Substring(6);
        for (var i = 0; ; i++)
        {
            var (status, text, board) = Ask(socket);
            if (status == 1) return board;
            if ((status == 4 || status == 7) && i < 10) { Thread.Sleep(500); continue; }          // not ready yet, or busy
            throw new IOException(Program.Say("KiCad could not say which board is open.", "KiCad no pudo decir qué placa está abierta.") + "\n\n" + text);
        }
    }

    static (int Status, string Text, string Board) Ask(string socket)
    {
        SafePipeHandle? handle = null;
        for (var i = 0; i < 20; i++)
        {
            handle = CreateFile(@"\\.\pipe\" + socket, 0xC0000000, 0, IntPtr.Zero, 3, 0, IntPtr.Zero);      // read and write, an existing pipe
            if (!handle.IsInvalid) break;
            var error = Marshal.GetLastWin32Error();
            if (error != 231) throw new IOException(Program.Say("KiCad can't be reached. Turn on its API under Preferences, Plugins, then restart KiCad.", "No se puede conectar con KiCad. Activa su API en Preferencias, Complementos, y reinicia KiCad.") + "\n\n" + new Win32Exception(error).Message);
            Thread.Sleep(100);                                                                          // all its pipes are busy
        }
        using var pipe = new NamedPipeClientStream(PipeDirection.InOut, false, true, handle!);
        pipe.Write(new byte[] { 0, (byte)'S', (byte)'P', 0, 0, 0x30, 0, 0 }, 0, 8);                       // "I send requests"
        var hello = Read(pipe, 8);
        if (hello[1] != 'S' || hello[2] != 'P' || hello[5] != 0x31) throw new IOException("Unexpected greeting");

        var id = new byte[] { 0x80, 0, 0, 1 };
        var header = Field(1, Environment.GetEnvironmentVariable("KICAD_API_TOKEN") ?? "").Concat(Field(2, "gs-pcbsim-" + Process.GetCurrentProcess().Id));
        var question = Field(1, "type.googleapis.com/kiapi.common.commands.GetOpenDocuments").Concat(Field(2, new byte[] { 0x08, 3 }));      // type = DOCTYPE_PCB
        var body = id.Concat(Field(1, header.ToArray())).Concat(Field(2, question.ToArray())).ToArray();
        var frame = new byte[] { 1, 0, 0, 0, 0, 0, 0, (byte)(body.Length >> 8), (byte)body.Length }.Concat(body).ToArray();
        pipe.Write(frame, 0, frame.Length);
        pipe.Flush();

        var size = Read(pipe, 9).Skip(1).Aggregate(0L, (n, b) => n << 8 | b);
        if (size < 4 || size > 1 << 20) throw new IOException("Unexpected answer");
        var reply = Read(pipe, (int)size);
        if (!reply.Take(4).SequenceEqual(id)) throw new IOException("Unexpected answer");
        var answer = Fields(reply.Skip(4).ToArray());
        var status = Fields(Bytes(answer, 2));
        var documents = Fields(Bytes(Fields(Bytes(answer, 3)), 2));
        var document = Fields(Bytes(documents, 1));
        string file = Text(document, 4), folder = Text(Fields(Bytes(document, 5)), 2);
        return ((int)status.Where(f => f.Id == 1).Select(f => f.Number).FirstOrDefault(), Text(status, 2), file == "" || folder == "" ? "" : Path.GetFullPath(Path.Combine(folder, file)));
    }

    static byte[] Read(Stream from, int count)
    {
        var all = new byte[count];
        for (int at = 0, n; at < count; at += n) if ((n = from.Read(all, at, count - at)) == 0) throw new EndOfStreamException();
        return all;
    }

    /* ---------- as much of protobuf as this needs ---------- */
    static byte[] Field(int id, string text) => Field(id, Encoding.UTF8.GetBytes(text));
    static byte[] Field(int id, byte[] data) => new[] { (byte)(id << 3 | 2) }.Concat(Length(data.Length)).Concat(data).ToArray();
    static IEnumerable<byte> Length(int n) { for (; n > 127; n >>= 7) yield return (byte)(n & 127 | 128); yield return (byte)n; }

    static List<(int Id, ulong Number, byte[] Data)> Fields(byte[] m)
    {
        var all = new List<(int, ulong, byte[])>();
        var at = 0;
        ulong Number() { ulong v = 0; for (var s = 0; ; s += 7) { if (at >= m.Length || s > 63) throw new IOException("Unexpected answer"); var b = m[at++]; v |= (ulong)(b & 127) << s; if (b < 128) return v; } }
        while (at < m.Length)
        {
            var key = Number();
            ulong number = 0;
            var data = new byte[0];
            var kind = (int)(key & 7);
            if (kind == 0) number = Number();
            else
            {
                var n = kind switch { 1 => 8UL, 5 => 4UL, 2 => Number(), _ => ulong.MaxValue };
                if (n > (ulong)(m.Length - at)) throw new IOException("Unexpected answer");
                data = m.Skip(at).Take((int)n).ToArray();
                at += (int)n;
            }
            all.Add(((int)(key >> 3), number, data));
        }
        return all;
    }

    static byte[] Bytes(List<(int Id, ulong Number, byte[] Data)> m, int id) => m.Where(f => f.Id == id).Select(f => f.Data).FirstOrDefault() ?? new byte[0];
    static string Text(List<(int Id, ulong Number, byte[] Data)> m, int id) => Encoding.UTF8.GetString(Bytes(m, id));
}
