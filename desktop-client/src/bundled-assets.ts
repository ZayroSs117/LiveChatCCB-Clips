import { readFile } from 'node:fs/promises';
import { type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// Only static public files copied by copy-renderer.mjs are served here.
export async function serveBundledAsset(res: ServerResponse, folder: 'editor' | 'overlay', name: string) {
  const type = contentTypes[extname(name)];
  if (!type || !/^(?:img\/)?[a-zA-Z0-9_-]+(?:\.[a-z]+)*\.[a-z]+$/.test(name)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(join(__dirname, folder, name));
    res.writeHead(200, {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
    }).end(data);
  } catch {
    res.writeHead(404).end();
  }
}
