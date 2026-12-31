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
        private const string DefaultRepoUrl = "https://github.com/CapekJiri97/conato_cesi";
        private const string DefaultRepoZipUrl = "https://github.com/CapekJiri97/conato_cesi/archive/refs/heads/main.zip";
        private const string DefaultTomiPaciZipUrl = "https://github.com/CapekJiri97/conato_cesi/releases/latest/download/tomi-paci-audio.zip";
        private const string StandardNodeDir = @"C:\Program Files\nodejs";

        private static string BaseDir;
        private static string RepoUrl = DefaultRepoUrl;
        private static string RepoZipUrl = DefaultRepoZipUrl;
        private static string TomiPaciZipUrl = DefaultTomiPaciZipUrl;

        static int Main(string[] args)
        {
            Console.OutputEncoding = Encoding.UTF8;
            Console.InputEncoding = Encoding.UTF8;
            Console.Title = "Co na to Češi — Samostatný spouštěč a instalátor";
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)768 | SecurityProtocolType.Tls;
            }
            catch { }

            BaseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            LoadConfig();

            bool statusOnly = false;
            bool fetchGameOnly = false;
            if (args != null)
            {
                foreach (string a in args)
                {
                    if (string.Equals(a, "--status", StringComparison.OrdinalIgnoreCase))
                    {
                        statusOnly = true;
                    }
                    else if (string.Equals(a, "--fetch-game", StringComparison.OrdinalIgnoreCase))
                    {
                        fetchGameOnly = true;
                    }
                }
            }

            if (statusOnly)
            {
                PrintHeader();
                PrintStatus();
                return 0;
            }

            if (fetchGameOnly)
            {
                PrintHeader();
                bool ok = DownloadGameFromGitHub();
                return ok ? 0 : 1;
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
                        DownloadGameFromGitHub();
                        Pause();
                        break;
                    case "4":
                        DownloadTomiPaci();
                        Pause();
                        break;
                    case "5":
                        DownloadBgeM3();
                        Pause();
                        break;
                    case "6":
                        InstallAll();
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
            RepoUrl = DefaultRepoUrl;
            RepoZipUrl = DefaultRepoZipUrl;
            TomiPaciZipUrl = DefaultTomiPaciZipUrl;

            string cfgPath = Path.Combine(BaseDir, "launcher.config.json");
            if (!File.Exists(cfgPath)) return;
            try
            {
                string json = File.ReadAllText(cfgPath, Encoding.UTF8);
                string cfgRepo = ExtractJsonString(json, "repoUrl");
                string cfgRepoZip = ExtractJsonString(json, "repoZipUrl");
                string cfgAudio = ExtractJsonString(json, "tomiPaciZipUrl");
                if (!string.IsNullOrEmpty(cfgRepo))
                {
                    RepoUrl = cfgRepo.TrimEnd('/');
                    if (string.IsNullOrEmpty(cfgRepoZip))
                    {
                        RepoZipUrl = RepoUrl + "/archive/refs/heads/main.zip";
                    }
                }
                if (!string.IsNullOrEmpty(cfgRepoZip)) RepoZipUrl = cfgRepoZip;
                if (!string.IsNullOrEmpty(cfgAudio)) TomiPaciZipUrl = cfgAudio;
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

        private static bool HasGameFiles()
        {
            return File.Exists(Path.Combine(BaseDir, "package.json"))
                && File.Exists(Path.Combine(BaseDir, "server", "index.js"));
        }

        private static bool CommandExists(string cmdName)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c where " + cmdName)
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

        private static bool IsNodeInstalled()
        {
            if (CommandExists("node")) return true;
            return File.Exists(Path.Combine(StandardNodeDir, "node.exe"));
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
            bool gameOk = HasGameFiles();
            bool nodeOk = IsNodeInstalled();
            bool modsOk = HasNodeModules();
            int mp3Count = CountTomiPaciMp3();
            bool bgeOk = HasBgeM3();

            Console.ForegroundColor = ConsoleColor.Cyan;
            Console.WriteLine("STAV INSTALACE:");
            Console.ResetColor();
            PrintStatusLine("Soubory hry (GitHub)", gameOk, gameOk ? "staženy" : "zatím nestaženy (volba 3 nebo 6)");
            PrintStatusLine("Node.js", nodeOk, nodeOk ? "nainstalován" : "chybí — lze nainstalovat přes winget");
            PrintStatusLine("Knihovny (node_modules)", modsOk, modsOk ? "připraveny" : "spustí se npm install");
            PrintStatusLine("Nahrávky Tomiho Paciho", mp3Count > 0, mp3Count > 0 ? (mp3Count + " MP3 souborů v tts\\cache") : "zatím nestaženy (~261 MB)");
            PrintStatusLine("Jazykový model BGE-M3", bgeOk, bgeOk ? "stažen (offline připraven)" : "zatím nestaženo (~570 MB)");
            Console.WriteLine("  GitHub repo:                 " + RepoUrl);
            Console.WriteLine("  Nahrávky Tomiho Paciho URL:  " + TomiPaciZipUrl);
        }

        private static void PrintMenu()
        {
            Console.WriteLine();
            Console.ForegroundColor = ConsoleColor.White;
            Console.WriteLine("MENU:");
            Console.ResetColor();
            Console.WriteLine("  [1] Spustit hru (lokální Wi-Fi — http://localhost:3000/host)");
            Console.WriteLine("  [2] Spustit hru ONLINE (ngrok tunel)");
            Console.WriteLine("  [3] Stáhnout / aktualizovat soubory hry z GitHubu");
            Console.WriteLine("  [4] Stáhnout nahrávky Tomiho Paciho (~261 MB)");
            Console.WriteLine("  [5] Stáhnout největší jazykový model BGE-M3 (~570 MB z HuggingFace)");
            Console.WriteLine("  [6] Kompletní instalace VŠEHO na 1 klik (hra + knihovny + Tomi Paci + BGE-M3)");
            Console.WriteLine("  [0] Konec");
        }

        private static bool DownloadFileWithProgress(string url, string destPath, string label)
        {
            Console.WriteLine("▸ Stahuji " + label + " z:");
            Console.WriteLine("  " + url);

            int lastPct = -1;
            Exception downloadErr = null;
            ManualResetEvent done = new ManualResetEvent(false);

            using (WebClient wc = new WebClient())
            {
                wc.Headers.Add("User-Agent", "CoNaToCesiLauncher/2.0");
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
                wc.DownloadFileAsync(new Uri(url), destPath);
                done.WaitOne();
            }

            Console.WriteLine();
            if (downloadErr != null)
            {
                throw downloadErr;
            }
            return true;
        }

        private static bool DownloadGameFromGitHub()
        {
            bool hasGitFolder = Directory.Exists(Path.Combine(BaseDir, ".git"));
            if (hasGitFolder && CommandExists("git"))
            {
                Console.WriteLine("▸ Detekován git repozitář — aktualizuji přes git pull...");
                int code = RunCmd("git pull", false);
                if (code == 0)
                {
                    LoadConfig();
                    Console.ForegroundColor = ConsoleColor.Green;
                    Console.WriteLine("✓ Soubory hry jsou aktuální.");
                    Console.ResetColor();
                    return true;
                }
                Console.ForegroundColor = ConsoleColor.DarkYellow;
                Console.WriteLine("[!] git pull selhal (kód " + code + "), zkouším stáhnout ZIP z GitHubu...");
                Console.ResetColor();
            }

            string tempZip = Path.Combine(Path.GetTempPath(), "conato-cesi-repo-" + Guid.NewGuid().ToString("N") + ".zip");
            string fullBase = Path.GetFullPath(BaseDir);
            if (!fullBase.EndsWith(Path.DirectorySeparatorChar.ToString()))
            {
                fullBase += Path.DirectorySeparatorChar;
            }

            try
            {
                DownloadFileWithProgress(RepoZipUrl, tempZip, "soubory hry z GitHubu");

                Console.WriteLine("▸ Rozbaluji soubory hry do " + BaseDir + " ...");
                int extracted = 0;
                int skipped = 0;
                using (ZipArchive archive = ZipFile.OpenRead(tempZip))
                {
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        string normalized = entry.FullName.Replace('\\', '/');
                        int slashIdx = normalized.IndexOf('/');
                        if (slashIdx < 0) continue;
                        string rel = normalized.Substring(slashIdx + 1).TrimStart('/');
                        if (string.IsNullOrEmpty(rel) || rel.EndsWith("/")) continue;

                        string fileName = Path.GetFileName(rel);
                        if (string.Equals(rel, "CoNaToCesi.exe", StringComparison.OrdinalIgnoreCase)
                            || string.Equals(fileName, ".env", StringComparison.OrdinalIgnoreCase))
                        {
                            skipped++;
                            continue;
                        }

                        string dest = Path.GetFullPath(Path.Combine(BaseDir, rel.Replace('/', Path.DirectorySeparatorChar)));
                        if (!dest.StartsWith(fullBase, StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }

                        string parent = Path.GetDirectoryName(dest);
                        if (!string.IsNullOrEmpty(parent) && !Directory.Exists(parent))
                        {
                            Directory.CreateDirectory(parent);
                        }
                        entry.ExtractToFile(dest, true);
                        extracted++;
                    }
                }

                LoadConfig();
                Console.ForegroundColor = ConsoleColor.Green;
                Console.WriteLine("✓ Hotovo! Rozbaleno " + extracted + " souborů hry (přeskočeno " + skipped + " chráněných).");
                Console.ResetColor();
                return true;
            }
            catch (Exception ex)
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.WriteLine("[CHYBA] Nepodařilo se stáhnout soubory hry z GitHubu: " + ex.Message);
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

        private static bool EnsureNodeInstalled()
        {
            if (IsNodeInstalled()) return true;

            Console.ForegroundColor = ConsoleColor.DarkYellow;
            Console.WriteLine("[!] Node.js není nainstalovaný (potřebný pro spuštění hry a AI model).");
            Console.ResetColor();

            if (CommandExists("winget"))
            {
                Console.Write("Chceš ho teď automaticky nainstalovat přes winget? [A/n]: ");
                string ans = Console.ReadLine();
                if (ans == null || ans.Trim().Length == 0 || ans.Trim().StartsWith("a", StringComparison.OrdinalIgnoreCase) || ans.Trim().StartsWith("y", StringComparison.OrdinalIgnoreCase))
                {
                    Console.WriteLine("▸ Instaluji OpenJS.NodeJS.LTS přes winget...");
                    int code = RunCmd("winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements", false);
                    if (code == 0 && IsNodeInstalled())
                    {
                        Console.ForegroundColor = ConsoleColor.Green;
                        Console.WriteLine("✓ Node.js úspěšně nainstalován!");
                        Console.ResetColor();
                        return true;
                    }
                    Console.ForegroundColor = ConsoleColor.Red;
                    Console.WriteLine("[CHYBA] Automatická instalace Node.js selhala (kód " + code + ").");
                    Console.ResetColor();
                }
            }

            Console.WriteLine("Stáhni a nainstaluj Node.js LTS ručně z: https://nodejs.org");
            try
            {
                Console.Write("Otevřít stránku nodejs.org v prohlížeči? [A/n]: ");
                string openAns = Console.ReadLine();
                if (openAns == null || openAns.Trim().Length == 0 || openAns.Trim().StartsWith("a", StringComparison.OrdinalIgnoreCase) || openAns.Trim().StartsWith("y", StringComparison.OrdinalIgnoreCase))
                {
                    Process.Start("https://nodejs.org");
                }
            }
            catch { }
            return false;
        }

        private static bool EnsureGameAndModules()
        {
            if (!HasGameFiles())
            {
                Console.WriteLine("▸ Soubory hry v této složce ještě nejsou — stahuji je z GitHubu...");
                if (!DownloadGameFromGitHub())
                {
                    Pause();
                    return false;
                }
                Console.WriteLine();
            }

            if (!EnsureNodeInstalled())
            {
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
            if (!EnsureGameAndModules()) return;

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
                DownloadFileWithProgress(url, tempZip, "nahrávky Tomiho Paciho");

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
            if (!EnsureGameAndModules()) return false;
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
            if (!HasGameFiles())
            {
                if (!DownloadGameFromGitHub()) return;
                Console.WriteLine();
            }
            else
            {
                Console.WriteLine("▸ Soubory hry už jsou staženy — přeskakuji.");
            }

            if (!EnsureNodeInstalled()) return;
            if (!HasNodeModules())
            {
                Console.WriteLine("▸ Instaluji knihovny (npm install)...");
                int code = RunCmd("npm install", false);
                if (code != 0)
                {
                    Console.ForegroundColor = ConsoleColor.Red;
                    Console.WriteLine("[CHYBA] npm install skončil s kódem " + code);
                    Console.ResetColor();
                    return;
                }
            }
            else
            {
                Console.WriteLine("▸ Knihovny (node_modules) už jsou nainstalovány — přeskakuji.");
            }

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
            Console.WriteLine("✓ Kompletní instalace dokončena! Teď stačí vybrat volbu [1] pro spuštění hry.");
            Console.ResetColor();
        }

        private static int RunCmd(string command, bool hideWindow)
        {
            ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c " + command)
            {
                WorkingDirectory = BaseDir,
                UseShellExecute = false,
                CreateNoWindow = hideWindow
            };
            InjectStandardNodePath(psi);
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
            InjectStandardNodePath(psi);
            Process.Start(psi);
        }

        private static void InjectStandardNodePath(ProcessStartInfo psi)
        {
            if (!Directory.Exists(StandardNodeDir)) return;
            try
            {
                string currentPath = Environment.GetEnvironmentVariable("PATH") ?? "";
                if (currentPath.IndexOf(StandardNodeDir, StringComparison.OrdinalIgnoreCase) < 0)
                {
                    psi.EnvironmentVariables["PATH"] = StandardNodeDir + ";" + currentPath;
                }
            }
            catch { }
        }

        private static void Pause()
        {
            Console.WriteLine();
            Console.Write("Stiskni Enter pro návrat do menu...");
            Console.ReadLine();
        }
    }
}
