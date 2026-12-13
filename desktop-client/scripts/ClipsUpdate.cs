// Windows-only helper for electron-builder's portable target. No network or elevation.
using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

internal static class ClipsUpdate {
    const string Product = "LiveChatCCB Clips";

    static void Check(bool condition) {
        if (!condition) throw new InvalidDataException();
    }

    static string Digest(string file) {
        using (var stream = File.OpenRead(file))
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }

    static Version VersionOf(string file) {
        var metadata = FileVersionInfo.GetVersionInfo(file);
        Check(metadata.ProductName == Product && metadata.ProductVersion != null);
        return new Version(metadata.ProductVersion.Replace("-clips.", "."));
    }

    static Process Launch(string exe, string id, string profile) {
        var info = new ProcessStartInfo(exe) {
            UseShellExecute = false,
            WorkingDirectory = Path.GetDirectoryName(exe),
        };
        if (profile != null) info.Arguments = "--user-data-dir=\"" + profile + "\"";
        info.EnvironmentVariables.Remove("CLIPS_UPDATE_ID");
        if (id != null) info.EnvironmentVariables["CLIPS_UPDATE_ID"] = id;
        var child = Process.Start(info);
        Check(child != null);
        return child;
    }

    static void Swap(string next, string exe, string backup) {
        // The parent NSIS launcher keeps the executable locked briefly after Electron exits.
        for (int attempt = 0; ; attempt++) {
            try {
                File.Replace(next, exe, backup);
                return;
            } catch (Exception e) {
                if (!(e is IOException || e is UnauthorizedAccessException) ||
                    File.Exists(backup) || !File.Exists(exe) || !File.Exists(next) || attempt >= 120) throw;
                Thread.Sleep(250);
            }
        }
    }

    static void Clean(string dir) {
        // Never recursively delete a staging directory. A backup may still be needed.
        try {
            File.Delete(Path.Combine(dir, "started"));
            File.Delete(Path.Combine(dir, "next.exe"));
            Directory.Delete(dir);
        } catch { }
    }

    static int Run(string[] args) {
        Check(args.Length == 5 || args.Length == 6);
        string exe = Path.GetFullPath(args[0]), id = args[1], hash = args[2];
        Check(Regex.IsMatch(id, "^[a-f0-9]{24}$") && Regex.IsMatch(hash, "^[a-f0-9]{64}$"));
        string profile = args.Length == 6 ? Path.GetFullPath(args[5]) : null;
        string dir = Path.Combine(Path.GetDirectoryName(exe), ".clips-update-" + id);
        string next = Path.Combine(dir, "next.exe"), backup = Path.Combine(dir, "previous.exe");
        string started = Path.Combine(dir, "started");
        var version = new Version(args[3]);
        var installed = VersionOf(exe);
        Check(version > installed && Digest(next) == hash && VersionOf(next) == version);
        Check(!File.Exists(backup) && !File.Exists(started));

        using (var app = Process.GetProcessById(int.Parse(args[4]))) {
            Console.WriteLine("READY");
            Console.Out.Flush();
            if (!app.WaitForExit(60000)) { Clean(dir); return 2; }
        }

        try {
            Check(VersionOf(exe) == installed && Digest(next) == hash);
            Swap(next, exe, backup);
            Check(Digest(exe) == hash);
            using (var launched = Launch(exe, id, profile)) {
                // The new client signals that its control page finished loading.
                for (int i = 0; i < 450; i++) {
                    if (File.Exists(started)) {
                        try { File.Delete(backup); } catch { }
                        Clean(dir);
                        return 0;
                    }
                    if (launched.WaitForExit(200)) throw new IOException();
                }
                // A slow but live client must not be killed. Leave its backup intact.
                return 3;
            }
        } catch {
            try {
                if (File.Exists(backup)) {
                    if (File.Exists(exe)) File.Replace(backup, exe, null);
                    else File.Move(backup, exe);
                }
                Check(VersionOf(exe) == installed);
                Clean(dir);
                Launch(exe, null, profile).Dispose();
                MessageBox.Show("Mise à jour interrompue. Clips a relancé la version précédente.",
                    Product, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            } catch {
                MessageBox.Show("Impossible de relancer Clips. Vérifie le fichier " + exe +
                    ".\nDossier de récupération\n" + dir, Product, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            return 4;
        }
    }

    static int Main(string[] args) {
        // Before READY the current client is still open and reports the error in its own UI.
        try { return Run(args); } catch { return 1; }
    }
}
