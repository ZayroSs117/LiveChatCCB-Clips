// Wait outside the installation directory while the per-user NSIS installer
// replaces Clips. No network access, elevation or forced process termination.
using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class ClipsUpdate {
    const string Product = "LiveChatCCB Clips";

    static void Check(bool condition) {
        if (!condition) throw new InvalidDataException();
    }

    static Version VersionOf(string file, bool installer) {
        var info = FileVersionInfo.GetVersionInfo(file);
        // electron-builder stores the full version in different string fields
        // on the NSIS installer and the packaged Electron executable.
        var text = installer ? info.ProductVersion : info.FileVersion;
        Check(info.ProductName == Product && text != null);
        return new Version(text.Replace("-clips.", "."));
    }

    static int Run(string[] args) {
        Check(args.Length == 5);
        var id = args[0];
        var hash = args[1];
        Check(Regex.IsMatch(id, "^[a-f0-9]{24}$") && Regex.IsMatch(hash, "^[a-f0-9]{64}$"));
        var size = long.Parse(args[2]);
        var version = new Version(args[3]);
        var folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, id);
        var setup = Path.Combine(folder, "LiveChatCCB-Clips-Setup.exe");
        bool ready = false;
        try {
            // Keep the verified file open without write or delete sharing until
            // NSIS has opened it. The running app stays open on preflight errors.
            using (var stream = File.OpenRead(setup))
            using (var app = Process.GetProcessById(int.Parse(args[4]))) {
                Check(size > 0 && stream.Length == size);
                using (var sha = SHA256.Create()) {
                    Check(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant() == hash);
                }
                string exe = app.MainModule.FileName;
                var installed = VersionOf(exe, false);
                Check(version > installed && VersionOf(setup, true) == version);
                Console.WriteLine("READY");
                Console.Out.Flush();
                ready = true;
                Check(app.WaitForExit(60000));
                Check(VersionOf(exe, false) == installed);
                using (var process = Process.Start(new ProcessStartInfo(setup) {
                    Arguments = "/S --updated --force-run",
                    UseShellExecute = false,
                    WorkingDirectory = folder,
                })) {
                    Check(process != null);
                    process.WaitForExit();
                    Check(process.ExitCode == 0 && VersionOf(exe, false) == version);
                }
            }
            return 0;
        } catch {
            if (ready) {
                MessageBox.Show("La mise à jour de Clips n’a pas abouti. Relance Clips depuis le menu Démarrer. " +
                    "Si nécessaire, réinstalle la dernière version depuis GitHub.",
                    Product, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            return 1;
        } finally {
            // Only delete this update's exact file and its empty directory.
            try { File.Delete(setup); Directory.Delete(folder); } catch { }
        }
    }

    static int Main(string[] args) {
        try { return Run(args); } catch { return 1; }
    }
}
