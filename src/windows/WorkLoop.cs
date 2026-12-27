using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Forms = System.Windows.Forms;
using Drawing = System.Drawing;

[assembly: AssemblyTitle("Umaru Pet")]
[assembly: AssemblyDescription("Extends the working animation of the Umaru desktop pet")]

internal sealed class WorkLoop : IDisposable {
    const int ExStyle = -20, ToolWindow = 0x80, Topmost = 8;
    const int Transparent = 0x20, NoActivate = 0x08000000;
    const int NativeMs = 3 * 820, StaleMs = 500;
    static readonly Stopwatch clock = Stopwatch.StartNew();
    static long Now { get { return clock.ElapsedMilliseconds; } }

    delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit fn, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint direction);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int count);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr handle);

    sealed class Sample {
        public IntPtr Host;
        public Rect Bounds;
        public bool Running;
        public long Time;
    }

    static bool IsUmaru(string title) {
        // Cached selections can keep the label from before the display-name change.
        foreach (string name in new[] { "Umaru Pet", "小埋 · 流畅版" })
            if (title == name || title.StartsWith(name + " ", StringComparison.Ordinal)) return true;
        return false;
    }

    static bool Running(string label) {
        return label == "正在运行" || label == "正在執行" || label == "執行中" || label == "Running";
    }

    static AutomationElement First(AutomationElement parent, ControlType type) {
        return parent == null ? null : parent.FindFirst(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.ControlTypeProperty, type));
    }

    // Only inspect the pet's accessibility label, bounds and first activity icon.
    // Do not read notification bodies or conversation titles.
    static Sample ReadPet(IntPtr host) {
        var root = AutomationElement.FromHandle(host);
        var candidates = root.FindAll(TreeScope.Descendants, new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Image),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Group)));
        foreach (AutomationElement item in candidates) {
            if (!item.Current.ClassName.StartsWith("codex-avatar-button ", StringComparison.Ordinal)) continue;
            if (item.Current.IsOffscreen || !IsUmaru(item.Current.Name)) return null;
            Rect bounds = item.Current.BoundingRectangle;
            if (bounds.IsEmpty || bounds.Width < 32 || bounds.Width > 768 ||
                Math.Abs(bounds.Width / bounds.Height - 12.0 / 13) > 0.04) return null;
            var first = First(First(root, ControlType.List), ControlType.ListItem);
            var status = First(first, ControlType.Image);
            bool active = status != null && !status.Current.IsOffscreen &&
                status.Current.ClassName == "sr-only" && Running(status.Current.Name);
            return new Sample { Host = host, Bounds = bounds, Running = active, Time = Now };
        }
        return null;
    }

    static bool IsPetWindow(IntPtr h) {
        if (!IsWindowVisible(h) || (GetWindowLong(h, ExStyle) & (Topmost | ToolWindow)) != (Topmost | ToolWindow)) return false;
        var name = new StringBuilder(64);
        GetClassName(h, name, name.Capacity);
        if (name.ToString() != "Chrome_WidgetWin_1") return false;
        int pid;
        GetWindowThreadProcessId(h, out pid);
        using (var proc = Process.GetProcessById(pid)) {
            return proc.ProcessName == "ChatGPT" || proc.ProcessName == "Codex";
        }
    }

    static Sample FindPet() {
        Sample found = null;
        EnumWindows(delegate(IntPtr h, IntPtr unused) {
            try { if (IsPetWindow(h)) found = ReadPet(h); }
            catch (ElementNotAvailableException) {}
            catch (InvalidOperationException) {}
            catch (ArgumentException) {}
            catch (COMException) {}
            catch (System.ComponentModel.Win32Exception) {}
            return found == null;
        }, IntPtr.Zero);
        return found;
    }

    volatile Sample current;
    volatile bool stopping;
    bool paused;
    readonly Playback playback = new Playback();
    readonly Window overlay;
    readonly IntPtr handle;
    readonly Image image = new Image { Stretch = Stretch.Fill, IsHitTestVisible = false };
    readonly Forms.NotifyIcon tray;
    readonly DispatcherTimer timer = new DispatcherTimer();
    readonly byte[] delays;
    readonly BitmapSource[] frames;
    long lastOrderCheck;

    static Stream Resource(string name) {
        return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
    }

    static byte[] ReadTimings() {
        using (var reader = new BinaryReader(Resource("delays"))) return reader.ReadBytes(256);
    }

    static BitmapSource[] ReadFrames(int count) {
        using (var stream = Resource("work")) {
            var atlas = BitmapFrame.Create(stream, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            if (atlas.PixelWidth != 192 || atlas.PixelHeight != 208 * count) throw new InvalidDataException();
            var result = new BitmapSource[count];
            for (int i = 0; i < count; ++i) {
                result[i] = new CroppedBitmap(atlas, new Int32Rect(0, 208 * i, 192, 208));
                result[i].Freeze();
            }
            return result;
        }
    }

    static Drawing.Icon TrayIcon() {
        using (var stream = Resource("icon"))
        using (var source = new Drawing.Bitmap(stream))
        using (var bmp = new Drawing.Bitmap(source, 32, 32)) {
            var h = bmp.GetHicon();
            try { return (Drawing.Icon)Drawing.Icon.FromHandle(h).Clone(); }
            finally { DestroyIcon(h); }
        }
    }

    void Poll() {
        IntPtr host = IntPtr.Zero;
        Process desktop = null;
        while (!stopping) {
            try {
                if (desktop != null && desktop.HasExited) {
                    desktop.Dispose();
                    timer.Dispatcher.BeginInvoke(new Action(() => Application.Current.Shutdown()));
                    return;
                }
                var sample = host == IntPtr.Zero || !IsPetWindow(host) ? FindPet() : ReadPet(host);
                current = sample;
                host = sample == null ? IntPtr.Zero : sample.Host;
                if (desktop == null && sample != null) {
                    int pid;
                    GetWindowThreadProcessId(host, out pid);
                    desktop = Process.GetProcessById(pid);
                }
            } catch (Exception) {
                // A disappearing window or unavailable accessibility tree must stop playback.
                current = null;
                host = IntPtr.Zero;
            }
            Thread.Sleep(current == null ? 900 : 150);
        }
    }

    sealed class Playback {
        Sample anchor;
        long started;

        // -1 leaves the whole character to the native pet, including after a move.
        public int Step(Sample sample, long time, bool suspended, Point cursor, byte[] lengths) {
            if (suspended || sample == null || !sample.Running || time - sample.Time > StaleMs ||
                sample.Bounds.Contains(cursor)) {
                anchor = null;
                return -1;
            }
            if (anchor == null || anchor.Host != sample.Host || anchor.Bounds != sample.Bounds) {
                anchor = sample;
                started = time;
            }
            // Allow for the 150 ms status poll when handing off the third native loop.
            if (time - started < NativeMs - 160) return -1;
            int t = (int)((time - started) % 820);
            for (int i = 0; i < lengths.Length; ++i) {
                t -= lengths[i];
                if (t < 0) return i;
            }
            throw new InvalidDataException();
        }
    }

    void Tick(object sender, EventArgs args) {
        Sample s = current;
        var pointer = Forms.Cursor.Position;
        bool suspended = paused || !SystemParameters.ClientAreaAnimation || s == null || !IsWindowVisible(s.Host);
        int frame = playback.Step(s, Now, suspended, new Point(pointer.X, pointer.Y), delays);
        if (frame < 0) {
            if (overlay.IsVisible) overlay.Hide();
            string text = paused ? "Umaru Pet · 已暂停" : "Umaru Pet · 等待任务";
            if (tray.Text != text) tray.Text = text;
            if (timer.Interval.TotalMilliseconds != 65) timer.Interval = TimeSpan.FromMilliseconds(65);
            return;
        }
        if (image.Source != frames[frame]) image.Source = frames[frame];
        if (!overlay.IsVisible) {
            Rect position = s.Bounds;
            if (!SetWindowPos(handle, new IntPtr(-1), (int)position.Left, (int)position.Top,
                (int)position.Width, (int)position.Height, 0x0010)) return;
            overlay.Show();
            timer.Interval = TimeSpan.FromMilliseconds(16);
            tray.Text = "Umaru Pet · 正在吃薯片";
        }
        // The desktop client can raise its topmost pet without moving it. Insert
        // only our own window immediately above the pet, leaving any menus above us.
        if (Now - lastOrderCheck >= 75) {
            lastOrderCheck = Now;
            IntPtr above = GetWindow(s.Host, 3 /* GW_HWNDPREV */);
            if (above != handle && IsWindowVisible(s.Host)) {
                SetWindowPos(handle, above == IntPtr.Zero ? new IntPtr(-1) : above,
                    0, 0, 0, 0, 0x0013 /* no move, resize or activation */);
            }
        }
    }

    WorkLoop() {
        delays = ReadTimings();
        frames = ReadFrames(delays.Length);
        RenderOptions.SetBitmapScalingMode(image, BitmapScalingMode.HighQuality);
        overlay = new Window {
            AllowsTransparency = true, Background = Brushes.Transparent, ShowActivated = false,
            ShowInTaskbar = false, Topmost = true, WindowStyle = WindowStyle.None,
            ResizeMode = ResizeMode.NoResize, Focusable = false, IsHitTestVisible = false,
            Content = image, Width = 1, Height = 1, Title = "Umaru Pet"
        };
        handle = new WindowInteropHelper(overlay).EnsureHandle();
        SetWindowLong(handle, ExStyle, GetWindowLong(handle, ExStyle) | ToolWindow | Transparent | NoActivate);
        var menu = new Forms.ContextMenuStrip();
        var toggle = new Forms.ToolStripMenuItem("暂停补播") { CheckOnClick = true };
        toggle.CheckedChanged += delegate { paused = toggle.Checked; };
        menu.Items.Add(toggle);
        menu.Items.Add("退出 Umaru Pet 助手", null, delegate { Application.Current.Shutdown(); });
        tray = new Forms.NotifyIcon { Icon = TrayIcon(), Visible = true, ContextMenuStrip = menu, Text = "Umaru Pet" };
        timer.Interval = TimeSpan.FromMilliseconds(65);
        timer.Tick += Tick;
        timer.Start();
        var thread = new Thread(Poll) { IsBackground = true };
        thread.SetApartmentState(ApartmentState.MTA);
        thread.Start();
    }

    public void Dispose() {
        stopping = true;
        timer.Stop();
        tray.Visible = false;
        tray.Icon.Dispose();
        tray.ContextMenuStrip.Dispose();
        tray.Dispose();
    }

    static int SelfTest() {
        var away = new Point(0, 0);
        var durations = ReadTimings();
        int sum = 0;
        foreach (var delay in durations) sum += delay;
        if (sum != 820 || ReadFrames(durations.Length).Length != 12) return 1;
        if (!IsUmaru("Umaru Pet 智能伙伴") || IsUmaru("Another pet")) return 2;
        if (!Running("正在运行") || !Running("Running") || Running("等待输入") || Running("Ready")) return 3;
        var bounds = new Rect(5, 5, 100, 108);
        var test = new Playback();
        for (int t = 0; t < 60000; t += 10) {
            var s = new Sample { Running = true, Time = t, Bounds = bounds };
            int frame = test.Step(s, t, false, away, durations);
            if (t < NativeMs - 160 && frame != -1) return 4;
            if (t >= NativeMs && (frame < 0 || frame >= 12 || (t % 820 == 0 && frame != 0))) return 5;
        }
        // Start each transition from a live running state, not an already hidden one.
        for (int i = 0; i < 7; ++i) {
            test = new Playback();
            var s = new Sample { Running = true, Time = 0, Bounds = bounds };
            test.Step(s, 0, false, away, durations);
            s = new Sample { Running = true, Time = 3000, Bounds = bounds };
            if (test.Step(s, 3000, false, away, durations) < 0) return 6;
            if (i == 0) s.Running = false;
            if (i == 1) s = null;
            if (i == 2) s.Time = 2400;
            if (i == 3) s = new Sample { Running = true, Time = 3000, Bounds = new Rect(25,5,100,108) };
            if (i == 4) s = new Sample { Running = true, Time = 3000, Bounds = bounds, Host = new IntPtr(2) };
            if (test.Step(s, 3010, i == 5, i == 6 ? new Point(20,20) : away, durations) >= 0) return 7 + i;
        }
        return 0;
    }

    [STAThread]
    public static int Main(string[] args) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        if (args.Length > 0 && args[0] == "--self-test") return SelfTest();
        using (var guard = new Mutex(false, @"Local\UmaruPet.WorkLoop")) {
            if (!guard.WaitOne(0)) return 0;
            var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            using (var helper = new WorkLoop()) return app.Run();
        }
    }
}
