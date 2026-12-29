using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;

namespace GsPcbsim;

/* A board opened from KiCad goes to the window that is already open, over a named pipe that belongs to this user. */
static class Handover
{
    static readonly string Pipe = "GS-PCBSIM-" + WindowsIdentity.GetCurrent().User;

    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int process);

    /* Returns whether a window took it. */
    public static bool Send(string board)
    {
        try
        {
            using var to = new NamedPipeClientStream(".", Pipe, PipeDirection.InOut);
            to.Connect(400);
            AllowSetForegroundWindow(-1);                          // else Windows only makes that window's taskbar button blink
            var data = Encoding.UTF8.GetBytes(board + "\n");
            to.Write(data, 0, data.Length);
            return to.ReadByte() == 1;
        }
        catch (Exception e) when (e is IOException or TimeoutException or UnauthorizedAccessException) { return false; }
    }

    /* Waits for boards as long as the app runs. When several windows are open, the first one takes them. */
    public static async Task Listen(Action<string> open)
    {
        for (; ; )
        {
            try
            {
                using var from = new NamedPipeServerStream(Pipe, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
                await from.WaitForConnectionAsync();
                using var reader = new StreamReader(from, new UTF8Encoding(false), false, 1024, true);
                var line = reader.ReadLineAsync();
                if (await Task.WhenAny(line, Task.Delay(3000)) != line || Linked.Board(await line) is not { } board) continue;
                from.WriteByte(1);
                from.WaitForPipeDrain();
                open(board);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { await Task.Delay(1000); }       // another window has it
        }
    }
}
