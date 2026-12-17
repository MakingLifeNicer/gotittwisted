// Got It Twisted. GPL-3.0. Everything that changes the computer is in this file.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace GotItTwisted
{
    public sealed class Engine
    {
        const string HostsBegin = "# >>> Got It Twisted >>>";
        const string HostsEnd = "# <<< Got It Twisted <<<";
        // Version 1.0.0 was called Give, Not Gamble. Its block is taken over, never left behind.
        const string OldBegin = "# >>> Give, Not Gamble >>>";
        const string OldEnd = "# <<< Give, Not Gamble <<<";
        static readonly string[,] Chromium = {
            { "Chrome", @"SOFTWARE\Policies\Google\Chrome" },
            { "Edge", @"SOFTWARE\Policies\Microsoft\Edge" },
            { "Brave", @"SOFTWARE\Policies\BraveSoftware\Brave" },
            { "Vivaldi", @"SOFTWARE\Policies\Vivaldi" },
            { "Chromium", @"SOFTWARE\Policies\Chromium" } };
        const string FirefoxProxy = @"SOFTWARE\Policies\Mozilla\Firefox\Proxy";

        readonly RegistryKey root;
        readonly string prefix, hosts;

        public Engine()
        {
            root = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            prefix = "";
            hosts = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), @"drivers\etc\hosts");
            TakeOverOldName();
        }

        // Used by the self test: a scratch registry key and a scratch hosts file.
        public Engine(RegistryKey testRoot, string testPrefix, string testHosts)
        {
            root = testRoot; prefix = testPrefix; hosts = testHosts;
            TakeOverOldName();
        }

        void TakeOverOldName()
        {
            string oldKey = prefix + @"SOFTWARE\GiveNotGamble";
            using (var old = root.OpenSubKey(oldKey))
            {
                if (old == null || Active) return;
                // The start date goes last: until it is there, a run that was cut short starts over.
                foreach (string n in old.GetValueNames()) if (n != "StartedUtc") Set(n, Convert.ToString(old.GetValue(n), CultureInfo.InvariantCulture));
                var started = old.GetValue("StartedUtc") as string;
                if (started != null) Set("StartedUtc", started);
            }
            root.DeleteSubKeyTree(oldKey, false);
        }

        string StateKey { get { return prefix + @"SOFTWARE\GotItTwisted"; } }

        // ---- lists -------------------------------------------------------
        static List<string> Data(string name)
        {
            var list = new List<string>();
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            using (var r = new StreamReader(s))
            {
                string line;
                while ((line = r.ReadLine()) != null)
                {
                    line = line.Trim();
                    if (line.Length > 0 && line[0] != '#') list.Add(line);
                }
            }
            return list;
        }

        static string JsList(List<string> l) { return "\"" + string.Join(" ", l.ToArray()) + "\".split(\" \")"; }

        public static string BuildPac(bool predictions)
        {
            string names = string.Join("|", Data("names.txt").ToArray());
            string allowNames = string.Join("|", Data("allow_names.txt").ToArray());
            var nameRule = new Regex(names, RegexOptions.CultureInvariant);
            var exact = new List<string>();
            foreach (string d in Data("domains.txt")) if (!nameRule.IsMatch(d)) exact.Add(d);
            var allow = Data("allow.txt");
            if (predictions) exact.AddRange(Data("predictions.txt")); else allow.AddRange(Data("predictions.txt"));
            return "var A={},B={};" + JsList(allow) + ".forEach(function(d){A[d]=1});"
                + JsList(exact) + ".forEach(function(d){B[d]=1});"
                + "var K=/" + names + "/,N=/" + allowNames + "/;"
                + "function FindProxyForURL(u,h){h=h.toLowerCase().replace(/\\.$/,\"\");var p=h.split(\".\"),i,s,b=K.test(h);"
                + "for(i=0;i<p.length-1;i++){s=p.slice(i).join(\".\");if(A[s]===1)return\"DIRECT\";if(B[s]===1)b=true}"
                + "return b&&!N.test(h)?\"PROXY 127.0.0.1:9\":\"DIRECT\"}";
        }

        static string PacUrl(bool predictions)
        {
            return "data:application/x-ns-proxy-autoconfig;base64," + Convert.ToBase64String(Encoding.ASCII.GetBytes(BuildPac(predictions)));
        }

        static string Hash(string s)
        {
            using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-", "");
        }

        // ---- state -------------------------------------------------------
        string Get(string name)
        {
            using (var k = root.OpenSubKey(StateKey)) return k == null ? null : k.GetValue(name) as string;
        }

        void Set(string name, string value)
        {
            using (var k = root.CreateSubKey(StateKey)) k.SetValue(name, value, RegistryValueKind.String);
        }

        DateTime? GetDate(string name)
        {
            DateTime d; string s = Get(name);
            if (s == null || !DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out d)) return null;
            return d;
        }

        /// "For good" is stored as this date. No button, command or later run brings it forward.
        static readonly DateTime Forever = new DateTime(9999, 12, 31, 0, 0, 0, DateTimeKind.Utc);
        public const int ForGood = -1;
        public bool Permanent { get { DateTime? u = Until; return u.HasValue && u.Value.Year == 9999; } }

        static string Iso(DateTime d) { return d.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture); }

        public bool Active { get { return Get("StartedUtc") != null; } }
        public DateTime? Started { get { return GetDate("StartedUtc"); } }
        public DateTime? Until { get { return GetDate("UntilUtc"); } }
        public bool Predictions { get { return Get("Predictions") == "1"; } }

        public decimal Weekly
        {
            get { decimal v; return decimal.TryParse(Get("Weekly"), NumberStyles.Number, CultureInfo.InvariantCulture, out v) ? v : 0; }
            set { Set("Weekly", value.ToString(CultureInfo.InvariantCulture)); }
        }

        // ---- block -------------------------------------------------------
        /// Turns the block on for some days, or adds days to a running block. The end never moves earlier.
        public List<string> Block(int days, bool predictions)
        {
            var report = new List<string>();
            DateTime now = DateTime.UtcNow, start = now;
            DateTime? old = Until;
            if (old.HasValue && old.Value > now) start = old.Value;
            DateTime until;
            if (days == ForGood || Permanent) until = Forever;
            else
            {
                until = start.AddDays(days);
                DateTime limit = now.AddYears(5);
                if (until > limit) until = start > limit ? start : limit;
            }
            if (Active && Predictions) predictions = true;

            // State first: if anything below fails, Unblock can still clean up.
            if (!Active) Set("StartedUtc", Iso(now));
            Set("UntilUtc", Iso(until));
            Set("Predictions", predictions ? "1" : "0");

            string pac = PacUrl(predictions);
            string json = "{\"ProxyMode\":\"pac_script\",\"ProxyPacUrl\":\"" + pac + "\"}";
            for (int i = 0; i < Chromium.GetLength(0); i++)
                report.Add(Chromium[i, 0] + ": " + WritePolicy(prefix + Chromium[i, 1], "ProxySettings", json, "Own" + Chromium[i, 0]));
            report.Add("Firefox: " + WriteFirefox(pac));
            WriteHosts(predictions);
            report.Add("All programs: list installed");
            return report;
        }

        // Someone else's rule (an employer's, another blocker's) is never overwritten.
        string WritePolicy(string key, string name, string value, string ownName)
        {
            using (var k = root.CreateSubKey(key))
            {
                foreach (string other in new[] { "ProxyMode", "ProxyPacUrl", "ProxyServer" })
                    if (k.GetValue(other) != null) return "left alone, it already has its own network rule";
                var current = k.GetValue(name) as string;
                if (current != null && Hash(current) != Get(ownName)) return "left alone, it already has its own network rule";
                Set(ownName, Hash(value));
                k.SetValue(name, value, RegistryValueKind.String);
                return "blocked";
            }
        }

        string WriteFirefox(string pac)
        {
            using (var k = root.CreateSubKey(prefix + FirefoxProxy))
            {
                var current = k.GetValue("AutoConfigURL") as string;
                bool foreign = current == null ? k.GetValue("Mode") != null : Hash(current) != Get("OwnFirefox");
                if (foreign) return "left alone, it already has its own network rule";
                Set("OwnFirefox", Hash(pac));
                k.SetValue("AutoConfigURL", pac, RegistryValueKind.String);
                k.SetValue("Mode", "autoConfig", RegistryValueKind.String);
                k.SetValue("Locked", 1, RegistryValueKind.DWord);
                return "blocked";
            }
        }

        static string CutSection(string text) { return Cut(Cut(text, HostsBegin, HostsEnd), OldBegin, OldEnd); }

        static string Cut(string text, string begin, string end)
        {
            int a = text.IndexOf(begin, StringComparison.Ordinal);
            if (a < 0) return text;
            int b = text.IndexOf(end, a, StringComparison.Ordinal);
            if (b < 0) return text; // damaged by hand: do not guess
            b += end.Length;
            if (b < text.Length && text[b] == '\r') b++;
            if (b < text.Length && text[b] == '\n') b++;
            return text.Substring(0, a) + text.Substring(b);
        }

        // Latin-1 keeps every existing byte of the hosts file as it was.
        static readonly Encoding Raw = Encoding.GetEncoding(28591);

        void SaveHosts(string text)
        {
            FileAttributes keep = FileAttributes.Normal;
            if (File.Exists(hosts))
            {
                keep = File.GetAttributes(hosts);
                if ((keep & FileAttributes.ReadOnly) != 0) File.SetAttributes(hosts, keep & ~FileAttributes.ReadOnly);
            }
            File.WriteAllText(hosts, text, Raw);
            File.SetAttributes(hosts, keep);
        }

        void WriteHosts(bool predictions)
        {
            string before = File.Exists(hosts) ? File.ReadAllText(hosts, Raw) : "";
            string text = CutSection(before);
            if (text.IndexOf(HostsBegin, StringComparison.Ordinal) >= 0 || text.IndexOf(OldBegin, StringComparison.Ordinal) >= 0) throw new InvalidOperationException("The hosts file holds a damaged Got It Twisted section.");
            var all = Data("domains.txt");
            if (predictions) all.AddRange(Data("predictions.txt"));
            var sb = new StringBuilder();
            sb.Append(HostsBegin).Append("\r\n");
            for (int i = 0; i < all.Count; i += 4)
            {
                var row = new StringBuilder();
                for (int j = i; j < Math.Min(i + 4, all.Count); j++) row.Append(' ').Append(all[j]).Append(" www.").Append(all[j]);
                sb.Append("0.0.0.0").Append(row).Append("\r\n::").Append(row).Append("\r\n");
            }
            sb.Append(HostsEnd).Append("\r\n");
            // The section goes first, so what was there is kept byte for byte behind it.
            SaveHosts(sb + text);
        }

        /// Takes the block off once the chosen time is over. Removes only what this app wrote.
        public List<string> Unblock()
        {
            if (!Active) throw new InvalidOperationException("The block is not on.");
            if (Permanent) throw new InvalidOperationException("You chose to block gambling for good.");
            DateTime? until = Until;
            if (!until.HasValue || DateTime.UtcNow < until.Value)
                throw new InvalidOperationException("You chose to stay blocked until " + (until.HasValue ? until.Value.ToLocalTime().ToString("d MMMM yyyy") : "a later date") + ".");
            var report = new List<string>();
            for (int i = 0; i < Chromium.GetLength(0); i++)
                using (var k = root.OpenSubKey(prefix + Chromium[i, 1], true))
                {
                    if (k == null) continue;
                    var v = k.GetValue("ProxySettings") as string;
                    if (v != null && Hash(v) == Get("Own" + Chromium[i, 0])) { k.DeleteValue("ProxySettings"); report.Add(Chromium[i, 0] + ": removed"); }
                }
            using (var k = root.OpenSubKey(prefix + FirefoxProxy, true))
                if (k != null)
                {
                    var v = k.GetValue("AutoConfigURL") as string;
                    if (v != null && Hash(v) == Get("OwnFirefox"))
                    {
                        foreach (string n in new[] { "AutoConfigURL", "Mode", "Locked" }) k.DeleteValue(n, false);
                        report.Add("Firefox: removed");
                    }
                }
            if (File.Exists(hosts))
            {
                string t = File.ReadAllText(hosts, Raw), cut = CutSection(t);
                if (cut != t) { SaveHosts(cut); report.Add("All programs: list removed"); }
            }
            root.DeleteSubKeyTree(StateKey, false);
            return report;
        }
    }
}
