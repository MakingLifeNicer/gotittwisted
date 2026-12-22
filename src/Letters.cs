// Got It Twisted. GPL-3.0. Our own letters: capitals that get wider until a line is full.
// The shapes are in letters.txt, where every number comes twice: for the slim and for the wide letter.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace GotItTwisted
{
    static class Letters
    {
        const double Cap = 700;
        static readonly Dictionary<string, string[]> all = Load();

        static Dictionary<string, string[]> Load()
        {
            var d = new Dictionary<string, string[]>();
            using (var r = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("letters.txt")))
                for (string s; (s = r.ReadLine()) != null; ) { var p = s.Split(' '); if (p.Length > 2) d[p[0]] = p; }
            return d;
        }

        static string[] Of(char c) { string[] g; return all.TryGetValue(c == ' ' ? "space" : c.ToString(), out g) ? g : all["space"]; }
        static double At(string[] g, int i, double k) { double a = double.Parse(g[i], CultureInfo.InvariantCulture); return a + (double.Parse(g[i + 1], CultureInfo.InvariantCulture) - a) * k; }

        // Draws text from x to the right. With "only", the other letters just take up their room.
        static Geometry Draw(string text, double size, double k, char only)
        {
            var shape = new StreamGeometry { FillRule = FillRule.Nonzero };
            double x = 0, height = size * Cap;
            using (var c = shape.Open())
                foreach (char ch in text.ToUpperInvariant())
                {
                    var g = Of(ch); double left = x;
                    Func<int, Point> at = i => new Point(left + At(g, i, k) * size, height - At(g, i + 2, k) * size);
                    if (only == '\0' || only == ch)
                        for (int i = 3; i < g.Length; )
                        {
                            if (g[i] == "M") { c.BeginFigure(at(i + 1), true, true); i += 5; }
                            else if (g[i] == "L") { c.LineTo(at(i + 1), false, false); i += 5; }
                            else { c.QuadraticBezierTo(at(i + 1), at(i + 5), false, false); i += 9; }
                        }
                    x += At(g, 1, k) * size;
                }
            shape.Freeze();
            return shape;
        }

        public static Geometry Line(string text, double width, double height)
        {
            double slim = 0, wide = 0, size = height / Cap;
            foreach (char ch in text.ToUpperInvariant()) { slim += At(Of(ch), 1, 0); wide += At(Of(ch), 1, 1); }
            double k = (width / size - slim) / (wide - slim);
            if (k < 0) { k = 0; size = width / slim; }
            return Draw(text, size, Math.Min(k, 1), '\0');
        }

        // The name. The T of TWISTED has a stem that turns over: white above, pink below.
        public static UIElement Wordmark(double height)
        {
            var g = new Grid { Height = height, HorizontalAlignment = HorizontalAlignment.Left };
            g.Children.Add(new System.Windows.Shapes.Path { Data = Draw("Got it <wisted", height / Cap, .16, '\0'), Fill = Brushes.White });
            g.Children.Add(new System.Windows.Shapes.Path { Data = Draw("Got it >", height / Cap, .16, '>'), Fill = new SolidColorBrush(Color.FromRgb(0xFF, 0x6F, 0xAE)) });
            return g;
        }
    }
}
