using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace CoNaToCesiLauncher
{
    class Program
    {
        private static string BaseDir;
        private static string RepoUrl = "";
        private static string TomiPaciZipUrl = "";

        static int Main(string[] args)
        {
            Console.OutputEncoding = Encoding.UTF8;
            Console.InputEncoding = Encoding.UTF8;
            Console.Title = "Co na to Češi — Spouštěč a instalátor";
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)768 | SecurityProtocolType.Tls;
            }
            catch { }

            BaseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            LoadConfig();

            bool statusOnly = false;
            if (args != null)
            {
                foreach (string a in args)
                {
                    if (string.Equals(a, "--status", StringComparison.OrdinalIgnoreCase))
                    {
                        statusOnly = true;
                    }
                }
            }

            if (statusOnly)
            {
                PrintHeader();
                PrintStatus();
                return 0;
            }

            while (true)
            {
                try { Console.Clear(); } catch { }
                PrintHeader();
                PrintStatus();
                PrintMenu();

                Console.Write("\nVyber volbu [0-6]: ");
                string choice = Console.ReadLine();
                if (choice == null) return 0;
                choice = choice.Trim();

                Console.WriteLine();
                switch (choice)
                {
                    case "1":
                        StartGame(false);
                        break;
                    case "2":
                        StartGame(true);
                        break;
                    case "3":
                        DownloadTomiPaci();
                        Pause();
                        break;
                    case "4":
                        DownloadBgeM3();
                        Pause();
                        break;
                    case "5":
                        InstallAll();
                        Pause();
                        break;
                    case "6":
                        UpdateFromGit();
                        Pause();
                        break;
                    case "0":
                        Console.WriteLine("Nashledanou!");
                        return 0;
                    default:
                        Console.WriteLine("[!] Neplatná volba. Zadej číslo 0 až 6.");
                        Pause();
                        break;
                }
            }
        }

        private static void LoadConfig()
        {
            string cfgPath = Path.Combine(BaseDir, "launcher.config.json");
            if (!File.Exists(cfgPath)) return;
            try
            {
                string json = File.ReadAllText(cfgPath, Encoding.UTF8);
                RepoUrl = ExtractJsonString(json, "repoUrl");
                TomiPaciZipUrl = ExtractJsonString(json, "tomiPaciZipUrl");
            }
            catch { }
        }

        private static string ExtractJsonString(string json, string key)
        {
            Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"([^\"]*)\"");
            return m.Success ? m.Groups[1].Value.Trim() : "";
        }

        private static void PrintHeader()
        {
            Console.ForegroundColor = ConsoleColor.Yellow;
            Console.WriteLine("╔════════════════════════════════════════════════════════════╗");
            Console.WriteLine("║          CO NA TO ČEŠI — Spouštěč a instalátor             ║");
            Console.WriteLine("╚════════════════════════════════════════════════════════════╝");
            Console.ResetColor();
            Console.WriteLine("Složka: " + BaseDir);
            Console.WriteLine();
        }

        private static bool IsNodeInstalled()
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c where node")
                {
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = true
                };
                using (Process p = Process.Start(psi))
                {
                    p.WaitForExit(5000);
                    return p.ExitCode == 0;
                }
            }
            catch
            {
                return false;
            }
        }

        private static bool HasNodeModules()
        {
            return Directory.Exists(Path.Combine(BaseDir, "node_modules"));
        }

        private static int CountTomiPaciMp3()
        {
            string cacheDir = Path.Combine(BaseDir, "tts", "cache");
            if (!Directory.Exists(cacheDir)) return 0;
            try
            {
                return Directory.GetFiles(cacheDir, "*.mp3", SearchOption.TopDirectoryOnly).Length;
            }
            catch
            {
                return 0;
            }
        }

        private static bool HasBgeM3()
        {
            string modelPath = Path.Combine(BaseDir, "data", "onnx-cache", "Xenova", "bge-m3", "onnx", "model_quantized.onnx");
            return File.Exists(modelPath);
        }

        private static void PrintStatusLine(string label, bool ok, string detail)
        {
            Console.Write("  " + label.PadRight(28) + " ");
            Console.ForegroundColor = ok ? ConsoleColor.Green : ConsoleColor.DarkYellow;
            Console.Write(ok ? "[ OK ] " : "[CHYBÍ] ");
            Console.ResetColor();
            Console.WriteLine(detail);
        }

        private static void PrintStatus()
        {
            bool nodeOk = IsNodeInstalled();
            bool modsOk = HasNodeModules();
            int mp3Count = CountTomiPaciMp3();
            bool bgeOk = HasBgeM3();

            Console.ForegroundColor = ConsoleColor.Cyan;
            Console.WriteLine("STAV INSTALACE:");
            Console.ResetColor();
            PrintStatusLine("Node.js", nodeOk, nodeOk ? "nainstalován" : "stáhni z https://nodejs.org");
            PrintStatusLine("Knihovny (node_modules)", modsOk, modsOk ? "připraveny" : "spustí se npm install");
            PrintStatusLine("Nahrávky Tomiho Paciho", mp3Count > 0, mp3Count > 0 ? (mp3Count + " MP3 souborů v tts\\cache") : "zatím nestaženy");
            PrintStatusLine("Jazykový model BGE-M3", bgeOk, bgeOk ? "stažen (offline připraven)" : "zatím nestaženo (~570 MB)");
            if (!string.IsNullOrEmpty(RepoUrl))
            {
                Console.WriteLine("  GitHub repo:                 " + RepoUrl);
            }
            if (!string.IsNullOrEmpty(TomiPaciZipUrl))
            {
                Console.WriteLine("  URL nahrávek Tomiho Paciho:  nastavena v launcher.config.json");
            }
        }

        private static void PrintMenu()
        {
            Console.WriteLine();
            Console.ForegroundColor = ConsoleColor.White;
            Console.WriteLine("MENU:");
            Console.ResetColor();
            Console.WriteLine("  [1] Spustit hru (lokální Wi-Fi — http://localhost:3000/host)");
            Console.WriteLine("  [2] Spustit hru ONLINE (ngrok tunel)");
            Console.WriteLine("  [3] Stáhnout nahrávky Tomiho Paciho (~266 MB ZIP)");
            Console.WriteLine("  [4] Stáhnout největší jazykový model BGE-M3 (~570 MB z HuggingFace)");
            Console.WriteLine("  [5] Kompletní instalace VŠEHO (knihovny + Tomi Paci + BGE-M3)");
            Console.WriteLine("  [6] Aktualizovat hru z GitHubu (git pull)");
            Console.WriteLine("  [0] Konec");
        }

        private static bool EnsureNodeAndModules()
        {
            if (!IsNodeInstalled())
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.WriteLine("[CHYBA] Node.js není nainstalovaný! Stáhni ho z https://nodejs.org");
                Console.ResetColor();
                Pause();
                return false;
            }
            if (!HasNodeModules())
            {
                Console.WriteLine("▸ Instaluji knihovny (npm install)...");
                int code = RunCmd("npm install", false);
                if (code != 0)
                {
                    Console.ForegroundColor = ConsoleColor.Red;
                    Console.WriteLine("[CHYBA] npm install skončil s kódem " + code);
                    Console.ResetColor();
                    Pause();
                    return false;
                }
            }
            return true;
        }

        private static void StartGame(bool online)
        {
            if (!EnsureNodeAndModules()) return;

            if (online)
            {
                Console.WriteLine("▸ Spouštím ONLINE server (ngrok)...");
                RunCmd("node server/start-online.js", false);
            }
            else
            {
                Console.WriteLine("▸ Spouštím lokální server a otevírám prohlížeč...");
                RunCmdDetached("timeout /t 2 /nobreak >nul && start http://localhost:3000/host");
                RunCmd("node server/index.js", false);
            }
            Pause();
        }

        private static bool DownloadTomiPaci()
        {
            string url = TomiPaciZipUrl;
            if (string.IsNullOrEmpty(url))
            {
                Console.WriteLine("V souboru launcher.config.json zatím není vyplněné \"tomiPaciZipUrl\".");
                Console.Write("Vlož přímou URL adresu na tomi-paci-audio.zip (nebo Enter pro zrušení): ");
                url = Console.ReadLine();
                if (string.IsNullOrWhiteSpace(url))
                {
                    Console.WriteLine("Stahování zrušeno.");
                    return false;
                }
                url = url.Trim();
            }

            string cacheDir = Path.Combine(BaseDir, "tts", "cache");
            string tempZip = Path.Combine(Path.GetTempPath(), "tomi-paci-audio-" + Guid.NewGuid().ToString("N") + ".zip");

            try
            {
                Console.WriteLine("▸ Stahuji nahrávky Tomiho Paciho z:");
                Console.WriteLine("  " + url);

                int lastPct = -1;
                Exception downloadErr = null;
                ManualResetEvent done = new ManualResetEvent(false);

                using (WebClient wc = new WebClient())
                {
                    wc.Headers.Add("User-Agent", "CoNaToCesiLauncher/1.0");
                    wc.DownloadProgressChanged += delegate(object s, DownloadProgressChangedEventArgs e)
                    {
                        if (e.ProgressPercentage != lastPct && (e.ProgressPercentage % 5 == 0 || e.ProgressPercentage == 100))
                        {
                            lastPct = e.ProgressPercentage;
                            double mb = e.BytesReceived / 1048576.0;
                            double totalMb = e.TotalBytesToReceive > 0 ? e.TotalBytesToReceive / 1048576.0 : 0;
                            if (totalMb > 0)
                            {
                                Console.Write("\r  Staženo: {0,3}% ({1:0.0} / {2:0.0} MB)   ", e.ProgressPercentage, mb, totalMb);
                            }
                            else
                            {
                                Console.Write("\r  Staženo: {0:0.0} MB   ", mb);
                            }
                        }
                    };
                    wc.DownloadFileCompleted += delegate(object s, System.ComponentModel.AsyncCompletedEventArgs e)
                    {
                        if (e.Error != null) downloadErr = e.Error;
                        done.Set();
                    };
                    wc.DownloadFileAsync(new Uri(url), tempZip);
                    done.WaitOne();
                }

                Console.WriteLine();
                if (downloadErr != null)
                {
                    throw downloadErr;
                }

                Console.WriteLine("▸ Rozbaluji do " + cacheDir + " ...");
                Directory.CreateDirectory(cacheDir);
                int extracted = 0;
                using (ZipArchive archive = ZipFile.OpenRead(tempZip))
                {
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        if (string.IsNullOrEmpty(entry.Name)) continue;
                        string fileName = Path.GetFileName(entry.FullName);
                        if (!fileName.EndsWith(".mp3", StringComparison.OrdinalIgnoreCase)) continue;
                        string dest = Path.Combine(cacheDir, fileName);
                        entry.ExtractToFile(dest, true);
                        extracted++;
                    }
                }

                Console.ForegroundColor = ConsoleColor.Green;
                Console.WriteLine("✓ Hotovo! Rozbaleno " + extracted + " MP3 souborů do tts\\cache.");
                Console.ResetColor();
                return true;
            }
            catch (Exception ex)
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.WriteLine("[CHYBA] Nepodařilo se stáhnout/rozbalit nahrávky: " + ex.Message);
                Console.ResetColor();
                return false;
            }
            finally
            {
                try
                {
                    if (File.Exists(tempZip)) File.Delete(tempZip);
                }
                catch { }
            }
        }

        private static bool DownloadBgeM3()
        {
            if (!EnsureNodeAndModules()) return false;
            string scriptPath = Path.Combine(BaseDir, "scripts", "download-model.js");
            if (!File.Exists(scriptPath))
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.WriteLine("[CHYBA] Chybí skript scripts\\download-model.js");
                Console.ResetColor();
                return false;
            }
            int code = RunCmd("node scripts/download-model.js bge-m3", false);
            if (code == 0)
            {
                Console.ForegroundColor = ConsoleColor.Green;
                Console.WriteLine("✓ Model BGE-M3 je připravený.");
                Console.ResetColor();
                return true;
            }
            Console.ForegroundColor = ConsoleColor.Red;
            Console.WriteLine("[CHYBA] Stažení BGE-M3 selhalo (kód " + code + ").");
            Console.ResetColor();
            return false;
        }

        private static void InstallAll()
        {
            Console.WriteLine("═══ KOMPLETNÍ INSTALACE ═══");
            if (!EnsureNodeAndModules()) return;
            Console.WriteLine();
            if (CountTomiPaciMp3() > 0)
            {
                Console.WriteLine("▸ Nahrávky Tomiho Paciho už jsou staženy — přeskakuji.");
            }
            else
            {
                DownloadTomiPaci();
            }
            Console.WriteLine();
            if (HasBgeM3())
            {
                Console.WriteLine("▸ Model BGE-M3 už je stažený — přeskakuji.");
            }
            else
            {
                DownloadBgeM3();
            }
            Console.WriteLine();
            Console.ForegroundColor = ConsoleColor.Green;
            Console.WriteLine("✓ Kompletní instalace dokončena.");
            Console.ResetColor();
        }

        private static void UpdateFromGit()
        {
            Console.WriteLine("▸ Aktualizuji hru z GitHubu (git pull)...");
            int code = RunCmd("git pull", false);
            if (code == 0)
            {
                Console.ForegroundColor = ConsoleColor.Green;
                Console.WriteLine("✓ Aktualizace dokončena.");
                Console.ResetColor();
            }
            else
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.WriteLine("[CHYBA] git pull skončil s kódem " + code + " (ujisti se, že složka je naklonovaná z GitHubu).");
                Console.ResetColor();
            }
        }

        private static int RunCmd(string command, bool hideWindow)
        {
            ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c " + command)
            {
                WorkingDirectory = BaseDir,
                UseShellExecute = false,
                CreateNoWindow = hideWindow
            };
            using (Process p = Process.Start(psi))
            {
                p.WaitForExit();
                return p.ExitCode;
            }
        }

        private static void RunCmdDetached(string command)
        {
            ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c " + command)
            {
                WorkingDirectory = BaseDir,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            Process.Start(psi);
        }

        private static void Pause()
        {
            Console.WriteLine();
            Console.Write("Stiskni Enter pro návrat do menu...");
            Console.ReadLine();
        }
    }
}
