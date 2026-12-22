// Got It Twisted. GPL-3.0. The window and the command line; Engine.cs does the work.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;

[assembly: AssemblyTitle("Got It Twisted")]
[assembly: AssemblyProduct("Got It Twisted")]
[assembly: AssemblyDescription("Blocks gambling sites and helps you keep the money")]
[assembly: AssemblyCopyright("\u00a9 2026 Got It Twisted. GPL-3.0. The name and logo are not covered.")]
[assembly: AssemblyVersion("1.2.0.0")]

namespace GotItTwisted
{
    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            var opt = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (string a in args)
            {
                string s = a.TrimStart('/', '-'); int c = s.IndexOf(':');
                opt[c < 0 ? s : s.Substring(0, c)] = c < 0 ? "" : s.Substring(c + 1);
            }
            try
            {
                if (opt.ContainsKey("pac")) { File.WriteAllText(opt["pac"], Engine.BuildPac(opt.ContainsKey("predictions"))); return 0; }
                Engine e = MakeEngine(opt);
                if (opt.ContainsKey("block"))
                {
                    int days;
                    if (opt["block"].ToLowerInvariant() == "forever") days = Engine.ForGood;
                    else if (!int.TryParse(opt["block"], out days) || days < 0 || days > 1830) throw new ArgumentException("Use /block:DAYS (0 to 1830) or /block:forever.");
                    return Log(opt, e.Block(days, opt.ContainsKey("predictions")));
                }
                if (opt.ContainsKey("unblock")) return Log(opt, e.Unblock());
                var app = new Application();
                var ui = new MainUi(e);
                if (opt.ContainsKey("shot")) { ui.Shot(opt["shot"]); return 0; }
                app.Run(ui.Window);
                return 0;
            }
            catch (Exception x)
            {
                if (opt.ContainsKey("out")) File.WriteAllText(opt["out"], "ERROR " + x.Message + "\r\n");
                else MessageBox.Show(x.Message, "Got It Twisted", MessageBoxButton.OK, MessageBoxImage.Warning);
                return 1;
            }
        }

        static int Log(Dictionary<string, string> opt, List<string> lines)
        {
            if (opt.ContainsKey("out")) File.WriteAllLines(opt["out"], lines.ToArray());
            return 0;
        }

        static Engine MakeEngine(Dictionary<string, string> opt)
        {
#if TEST
            return new Engine(Microsoft.Win32.Registry.CurrentUser, @"Software\GotItTwistedTest\", opt["hosts"]);
#else
            return new Engine();
#endif
        }
    }

    sealed class MainUi
    {
        public readonly Window Window;
        readonly Engine engine;

        // {0} is the amount the person typed, or "it".
        static readonly string[,] Ideas = {
            { "Pay {0} off what you owe", "A card, a loan, or someone you borrowed from" },
            { "Send {0} to someone you trust", "Ask them to hold it until next month" },
            { "Lock {0} in savings", "Pick an account that makes you wait to take it out" },
            { "Spend {0} on something you need", "Groceries, fuel, or a bill before it's due" } };
        System.Windows.Threading.DispatcherTimer timer;

        public MainUi(Engine e)
        {
            engine = e;
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("Window.xaml")) Window = (Window)XamlReader.Load(s);
            for (int i = 0; i < Ideas.GetLength(0); i++) AddIdea(Ideas[i, 1]);
            F<Label>("Brand").Content = Letters.Wordmark(18);
            Say("Better", 23, 450, new SolidColorBrush(Color.FromRgb(0x0B, 0x0B, 0x0D)), "Put the bet somewhere better");
            // Hover shows the note by itself. This adds keyboard focus and a click.
            var info = F<Button>("PredictionsInfo"); var tip = (ToolTip)info.ToolTip;
            System.Windows.Automation.AutomationProperties.SetHelpText(info, ((TextBlock)tip.Content).Text);
            tip.PlacementTarget = info;
            info.GotKeyboardFocus += delegate { tip.IsOpen = true; };
            info.LostKeyboardFocus += delegate { tip.IsOpen = false; };
            info.MouseLeave += delegate { tip.IsOpen = false; };
            info.Click += delegate { tip.IsOpen = true; };
            F<Button>("Wait").Click += delegate { StartWait(); };
            F<Button>("More").Click += delegate { Open("https://gotittwisted.com/#money"); };
            F<TextBox>("Amount").TextChanged += delegate { Refresh(); };
            var weekly = F<TextBox>("Weekly");
            weekly.Text = engine.Active && engine.Weekly > 0 ? engine.Weekly.ToString("0.##") : "";
            weekly.TextChanged += delegate { if (engine.Active) engine.Weekly = Number(weekly.Text); Refresh(); };
            F<Button>("Block").Click += delegate { OnBlock(); };
            F<Button>("Remove").Click += delegate { OnRemove(); };
            F<Button>("Help").Click += delegate { Open("https://www.gamblingtherapy.org/"); };
            Refresh();
        }

        T F<T>(string name) where T : class { return (T)Window.FindName(name); }

        // A headline in our own letters. Screen readers get the words.
        void Say(string name, double height, double width, Brush ink, params string[] lines)
        {
            var label = F<Label>(name); var stack = new StackPanel();
            foreach (string line in lines)
                stack.Children.Add(new System.Windows.Shapes.Path { Data = Letters.Line(line, width, height), Fill = ink, Height = height, Margin = new Thickness(0, stack.Children.Count > 0 ? height * .26 : 0, 0, 0), HorizontalAlignment = HorizontalAlignment.Left });
            label.Content = stack;
            System.Windows.Automation.AutomationProperties.SetName(label, string.Join(" ", lines));
        }

        static decimal Number(string s)
        {
            decimal v;
            return decimal.TryParse(s, NumberStyles.Number, CultureInfo.CurrentCulture, out v) && v > 0 ? v : 0;
        }

        // Explorer opens the link, so the browser does not inherit administrator rights.
        static void Open(string url) { Process.Start("explorer.exe", "\"" + url + "\""); }

        void AddIdea(string how)
        {
            var row = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
            row.Children.Add(new TextBlock { FontWeight = FontWeights.SemiBold, FontSize = 15 });
            row.Children.Add(new TextBlock { Text = how, Foreground = new SolidColorBrush(Color.FromRgb(0x5E, 0x5E, 0x67)), TextWrapping = TextWrapping.Wrap });
            F<StackPanel>("Ideas").Children.Add(row);
        }

        void StartWait()
        {
            DateTime end = DateTime.UtcNow.AddMinutes(20);
            var text = F<TextBlock>("WaitText"); var button = F<Button>("Wait");
            if (timer != null) timer.Stop();
            timer = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
            EventHandler tick = delegate
            {
                TimeSpan left = end - DateTime.UtcNow;
                if (left > TimeSpan.Zero) { text.Text = left.ToString(@"mm\:ss") + " left. Get up, walk, or call someone."; return; }
                timer.Stop(); button.Content = "Wait 20 minutes";
                text.Text = "You waited it out. The money is still yours.";
            };
            timer.Tick += tick; button.Content = "Start again"; tick(null, null); timer.Start();
        }

        void Refresh()
        {
            decimal amount = Number(F<TextBox>("Amount").Text);
            var rows = F<StackPanel>("Ideas").Children;
            for (int i = 0; i < rows.Count; i++)
                ((TextBlock)((StackPanel)rows[i]).Children[0]).Text = string.Format(Ideas[i, 0], amount > 0 ? amount.ToString("#,0.##") : "it");

            bool on = engine.Active;
            DateTime now = DateTime.UtcNow;
            var block = F<Button>("Block");
            if (on)
            {
                int day = Math.Max(1, (int)(now - (engine.Started ?? now)).TotalDays + 1);
                bool over = engine.Until.HasValue && now >= engine.Until.Value;
                Say("Status", 36, 358, Brushes.White, "Blocked.", "Day " + day + ".");
                F<TextBlock>("Detail").Text = engine.Permanent ? "Gambling sites are closed for good on this computer."
                    : over
                    ? "The time you chose is over. You can keep the block on or remove it."
                    : "Gambling sites stay closed until " + engine.Until.Value.ToLocalTime().ToString("d MMMM yyyy") + ". You can add time, but not take it away.";
                F<TextBlock>("PeriodLabel").Text = "Add to my block";
                block.Content = engine.Permanent ? "Update the block" : "Add time";
                var hide = engine.Permanent ? Visibility.Collapsed : Visibility.Visible;
                F<RadioButton>("ForGood").Visibility = hide; F<StackPanel>("Periods").Visibility = hide; F<TextBlock>("PeriodLabel").Visibility = hide;
                F<Button>("Remove").Visibility = over ? Visibility.Visible : Visibility.Collapsed;
                if (engine.Predictions) { F<CheckBox>("Predictions").IsChecked = true; F<CheckBox>("Predictions").IsEnabled = false; }
            }
            else
            {
                Say("Status", 36, 358, Brushes.White, "Got it twisted?", "Lock the casinos.");
                F<TextBlock>("Detail").Text = "Block gambling sites on this computer. Every day you keep the block, a window in your house lights up.";
                F<TextBlock>("PeriodLabel").Text = "Keep me blocked for";
                block.Content = "Block gambling sites";
                F<Button>("Remove").Visibility = Visibility.Collapsed;
            }
            int lit = on ? Math.Min(30, Math.Max(1, (int)(now - (engine.Started ?? now)).TotalDays + 1)) : 0;
            var lights = F<System.Windows.Controls.Primitives.UniformGrid>("Lights").Children;
            for (int i = 0; i < lights.Count; i++)
                ((System.Windows.Shapes.Rectangle)lights[i]).Fill = new SolidColorBrush(i < lit ? Colors.White : Color.FromRgb(0x17, 0x17, 0x1A));
            decimal weekly = Number(F<TextBox>("Weekly").Text);
            double days = on ? Math.Max(0, (now - (engine.Started ?? now)).TotalDays) : 0;
            F<TextBlock>("Kept").Text = weekly == 0 ? "See what you keep by not gambling"
                : on ? "About " + (weekly * (decimal)days / 7m).ToString("#,0") + " not gambled so far"
                : "That is " + (weekly * 52m).ToString("#,0") + " a year";
        }

        void OnBlock()
        {
            int days = 30; string label = "1 month";
            foreach (RadioButton r in F<StackPanel>("Periods").Children)
                if (r.IsChecked == true) { days = int.Parse((string)r.Tag); label = (string)r.Content; }
            bool first = !engine.Active, forGood = F<RadioButton>("ForGood").IsChecked == true, renew = engine.Permanent;
            if (forGood) days = Engine.ForGood;
            if (forGood && !renew)
            {
                if (MessageBox.Show(Window, "Block gambling sites on this computer for good?\n\nThere is no end date, and this app will never offer to take the block off. Only do this on a computer that is yours.", "Got It Twisted", MessageBoxButton.OKCancel, MessageBoxImage.Warning, MessageBoxResult.Cancel) != MessageBoxResult.OK) return;
            }
            else if (!renew && MessageBox.Show(Window, (first ? "Block gambling sites on this computer for " + label + "?" : "Add " + label + " to your block?") + "\n\nThis app will not take the block off early.", "Got It Twisted", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
            try
            {
                var report = engine.Block(days, F<CheckBox>("Predictions").IsChecked == true);
                if (first) engine.Weekly = Number(F<TextBox>("Weekly").Text);
                Refresh();
                MessageBox.Show(Window, string.Join("\n", report.ToArray()) + "\n\nClose and reopen your browsers now.", "Got It Twisted", MessageBoxButton.OK, MessageBoxImage.Information);
            }
            catch (Exception x) { Fail("The block could not be finished.", x); }
        }

        void OnRemove()
        {
            if (MessageBox.Show(Window, "Remove the block? You can also leave it on, at no cost.", "Got It Twisted", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
            try { engine.Unblock(); Refresh(); } catch (Exception x) { Fail("The block could not be removed.", x); }
        }

        void Fail(string what, Exception x)
        {
            Refresh();
            MessageBox.Show(Window, what + "\n\n" + x.Message + "\n\nAn antivirus may be protecting the hosts file. Allow this app there and try again.", "Got It Twisted", MessageBoxButton.OK, MessageBoxImage.Warning);
        }

        public void Shot(string path)
        {
            Window.WindowStartupLocation = WindowStartupLocation.Manual; Window.Left = -4000; Window.ShowInTaskbar = false; Window.ShowActivated = false;
            Window.Show(); Window.UpdateLayout();
            var root = (FrameworkElement)Window.Content;
            var bmp = new RenderTargetBitmap((int)(root.ActualWidth * 2), (int)(root.ActualHeight * 2), 192, 192, PixelFormats.Pbgra32);
            var back = new DrawingVisual();
            using (var dc = back.RenderOpen()) { dc.DrawRectangle(Brushes.White, null, new Rect(0, 0, root.ActualWidth, root.ActualHeight)); dc.DrawRectangle(new VisualBrush(root), null, new Rect(0, 0, root.ActualWidth, root.ActualHeight)); }
            bmp.Render(back);
            var png = new PngBitmapEncoder(); png.Frames.Add(BitmapFrame.Create(bmp));
            using (var f = File.Create(path)) png.Save(f);
            Window.Close();
        }
    }
}
