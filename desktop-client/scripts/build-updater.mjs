import { execFileSync } from 'node:child_process';
import path from 'node:path';

if (process.platform !== 'win32') throw new Error('Build the Windows portable client on Windows x64.');
const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
execFileSync(compiler, [
  '/nologo', '/target:exe', '/optimize+', '/platform:x64', '/codepage:65001',
  '/reference:System.Windows.Forms.dll', '/out:' + path.resolve('dist', 'ClipsUpdate.exe'),
  path.resolve('scripts', 'ClipsUpdate.cs'),
], { stdio: 'inherit', windowsHide: true });
