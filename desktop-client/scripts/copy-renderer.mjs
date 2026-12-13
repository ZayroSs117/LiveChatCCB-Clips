import fs from 'fs/promises';
import path from 'path';
import url from 'url';

const currentFile = url.fileURLToPath(import.meta.url);
const rootDir = path.resolve(path.dirname(currentFile), '..');
const sourceDir = path.join(rootDir, 'src', 'renderer');
const targetDir = path.join(rootDir, 'dist', 'renderer');

async function copyDirectory(source, target) {
  await fs.mkdir(target, { recursive: true });
  const entries = await fs.readdir(source, { withFileTypes: true });

  for (const entry of entries) {
    const sourcePath = path.join(source, entry.name);
    const targetPath = path.join(target, entry.name);

    if (entry.isDirectory()) {
      await copyDirectory(sourcePath, targetPath);
      continue;
    }

    await fs.copyFile(sourcePath, targetPath);
  }
}

await fs.rm(targetDir, { recursive: true, force: true });
await copyDirectory(sourceDir, targetDir);
await fs.copyFile(path.resolve(rootDir, '../LICENSE'), path.join(rootDir, 'dist', 'LICENSE-LiveChatCCB.txt'));

// Keep the overlay and editor on the same parser, including when the public
// backend still serves a version of /client that drops YouTube timestamps.
const clientDir = path.resolve(rootDir, '../src/components/client');
const overlay = path.join(rootDir, 'dist', 'overlay');
const editor = path.join(rootDir, 'dist', 'editor');
await fs.mkdir(overlay, { recursive: true });
await copyDirectory(path.join(rootDir, 'src', 'editor'), editor);
for (const name of ['client.html', 'overlay.css', 'overlay.js', 'youtubeClip.js', 'youtubePlayback.js', 'playerVolume.js',
  'vidstack.js', 'vidstack.theme.css', 'vidstack.video.css']) {
  await fs.copyFile(path.join(clientDir, name), path.join(overlay, name));
}
await copyDirectory(path.join(clientDir, 'img'), path.join(overlay, 'img'));
await fs.copyFile(path.join(rootDir, 'node_modules/socket.io/client-dist/socket.io.min.js'), path.join(overlay, 'socket.io.min.js'));
for (const name of ['youtubeClip.js', 'youtubePlayback.js']) {
  await fs.copyFile(path.join(clientDir, name), path.join(editor, name));
}
