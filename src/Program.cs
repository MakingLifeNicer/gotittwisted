// Give, Not Gamble. GPL-3.0. The window and the command line; Engine.cs does the work.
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

[assembly: AssemblyTitle("Give, Not Gamble")]
[assembly: AssemblyProduct("Give, Not Gamble")]
[assembly: AssemblyDescription("Blocks gambling sites and points the money somewhere good")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace GiveNotGamble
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
                    if (!int.TryParse(opt["block"], out days) || days < 0 || days > 1830) throw new ArgumentException("Use /block:DAYS, 0 to 1830.");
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
                else MessageBox.Show(x.Message, "Give, Not Gamble", MessageBoxButton.OK, MessageBoxImage.Warning);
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
            return new Engine(Microsoft.Win32.Registry.CurrentUser, @"Software\GiveNotGambleTest\", opt["hosts"]);
#else
            return new Engine();
#endif
        }
    }

    sealed class MainUi
    {
        public readonly Window Window;
        readonly Engine engine;

        static readonly string[,] Charities = {
            { "GiveDirectly", "Sends cash to people living in poverty", "https://www.givedirectly.org/donate/" },
            { "Against Malaria Foundation", "Buys nets that protect families", "https://www.againstmalaria.com/donation.aspx" },
            { "Gordon Moody", "Treats people harmed by gambling", "https://gordonmoody.org.uk/" } };

        public MainUi(Engine e)
        {
            engine = e;
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("Window.xaml")) Window = (Window)XamlReader.Load(s);
            for (int i = 0; i < Charities.GetLength(0); i++) AddCharity(Charities[i, 0], Charities[i, 1], Charities[i, 2]);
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

        static decimal Number(string s)
        {
            decimal v;
            return decimal.TryParse(s, NumberStyles.Number, CultureInfo.CurrentCulture, out v) && v > 0 ? v : 0;
        }

        // Explorer opens the link, so the browser does not inherit administrator rights.
        static void Open(string url) { Process.Start("explorer.exe", "\"" + url + "\""); }

        void AddCharity(string name, string what, string url)
        {
            var row = new DockPanel { Margin = new Thickness(0, 14, 0, 0) };
            var give = new Button { Style = (Style)Window.FindResource("Give"), Tag = name, VerticalAlignment = VerticalAlignment.Center };
            give.Click += delegate { Open(url); };
            System.Windows.Automation.AutomationProperties.SetName(give, "Give to " + name);
            DockPanel.SetDock(give, Dock.Right);
            var text = new StackPanel { Margin = new Thickness(0, 0, 12, 0) };
            text.Children.Add(new TextBlock { Text = name, FontWeight = FontWeights.SemiBold, FontSize = 15 });
            text.Children.Add(new TextBlock { Text = what, Foreground = new SolidColorBrush(Color.FromRgb(0x4A, 0x63, 0x5B)), TextWrapping = TextWrapping.Wrap });
            row.Children.Add(give); row.Children.Add(text);
            F<StackPanel>("Charities").Children.Add(row);
        }

        void Refresh()
        {
            decimal amount = Number(F<TextBox>("Amount").Text);
            foreach (DockPanel row in F<StackPanel>("Charities").Children)
                ((Button)row.Children[0]).Content = amount > 0 ? "Give " + amount.ToString("#,0.##") : "Give";

            bool on = engine.Active;
            DateTime now = DateTime.UtcNow;
            var block = F<Button>("Block");
            if (on)
            {
                int day = Math.Max(1, (int)(now - (engine.Started ?? now)).TotalDays + 1);
                bool over = engine.Until.HasValue && now >= engine.Until.Value;
                F<TextBlock>("Status").Text = "Blocked. Day " + day + ".";
                F<TextBlock>("Detail").Text = over
                    ? "The time you chose is over. You can keep the block on or remove it."
                    : "Gambling sites stay closed until " + engine.Until.Value.ToLocalTime().ToString("d MMMM yyyy") + ". You can add time, but not take it away.";
                F<TextBlock>("PeriodLabel").Text = "Add to my block";
                block.Content = "Add time";
                F<Button>("Remove").Visibility = over ? Visibility.Visible : Visibility.Collapsed;
                if (engine.Predictions) { F<CheckBox>("Predictions").IsChecked = true; F<CheckBox>("Predictions").IsEnabled = false; }
            }
            else
            {
                F<TextBlock>("Status").Text = "Close every casino you can.";
                F<TextBlock>("Detail").Text = "Blocks thousands of known gambling sites, and new ones with casino, slot or betting words in their address, in Chrome, Edge, Brave and Firefox.";
                F<TextBlock>("PeriodLabel").Text = "Keep me blocked for";
                block.Content = "Block gambling sites";
                F<Button>("Remove").Visibility = Visibility.Collapsed;
            }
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
            bool first = !engine.Active;
            if (MessageBox.Show(Window, (first ? "Block gambling sites on this computer for " + label + "?" : "Add " + label + " to your block?") + "\n\nThis app will not take the block off early.", "Give, Not Gamble", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
            try
            {
                var report = engine.Block(days, F<CheckBox>("Predictions").IsChecked == true);
                if (first) engine.Weekly = Number(F<TextBox>("Weekly").Text);
                Refresh();
                MessageBox.Show(Window, string.Join("\n", report.ToArray()) + "\n\nClose and reopen your browsers now.", "Give, Not Gamble", MessageBoxButton.OK, MessageBoxImage.Information);
            }
            catch (Exception x) { Fail("The block could not be finished.", x); }
        }

        void OnRemove()
        {
            if (MessageBox.Show(Window, "Remove the block? You can also leave it on, at no cost.", "Give, Not Gamble", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
            try { engine.Unblock(); Refresh(); } catch (Exception x) { Fail("The block could not be removed.", x); }
        }

        void Fail(string what, Exception x)
        {
            Refresh();
            MessageBox.Show(Window, what + "\n\n" + x.Message + "\n\nAn antivirus may be protecting the hosts file. Allow this app there and try again.", "Give, Not Gamble", MessageBoxButton.OK, MessageBoxImage.Warning);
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
