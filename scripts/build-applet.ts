import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

import { ALL_APPLET_SOURCE_FILES } from '../src/data/appletSources/index.ts';
import type { AppletSourceFile } from '../src/types/applet.ts';
import { APP_VERSION, ARCHIVE_BASENAME } from '../src/version.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const APPLET_DIR = path.join(REPO_ROOT, 'applet');
const DIST_APPLET_DIR = path.join(REPO_ROOT, 'dist-applet');

const BLOCK_SIZE = 512;

function writeOctal(target: Uint8Array, offset: number, length: number, value: number): void {
  const octal = value.toString(8).padStart(length - 1, '0');
  for (let i = 0; i < length - 1; i += 1) {
    target[offset + i] = octal.charCodeAt(i);
  }
  target[offset + length - 1] = 0;
}

function writeString(target: Uint8Array, offset: number, maxLength: number, text: string): void {
  const bytes = Buffer.from(text, 'utf8');
  const len = Math.min(bytes.length, maxLength);
  for (let i = 0; i < len; i += 1) {
    target[offset + i] = bytes[i];
  }
}

function createTarHeader(filePath: string, size: number, mode: number, mtime: number): Uint8Array {
  const header = new Uint8Array(BLOCK_SIZE);

  let name = filePath;
  let prefix = '';
  if (filePath.length > 99) {
    const splitIdx = filePath.lastIndexOf('/');
    if (splitIdx > 0) {
      prefix = filePath.slice(0, splitIdx);
      name = filePath.slice(splitIdx + 1);
    }
  }

  writeString(header, 0, 100, name);
  writeOctal(header, 100, 8, mode);
  writeOctal(header, 108, 8, 1000);
  writeOctal(header, 116, 8, 1000);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, mtime);

  for (let i = 148; i < 156; i += 1) {
    header[i] = 0x20;
  }

  header[156] = 0x30; // Regular file
  writeString(header, 257, 6, 'ustar');
  header[262] = 0;
  header[263] = 0x30;
  header[264] = 0x30;
  writeString(header, 265, 32, 'mint');
  writeString(header, 297, 32, 'mint');
  if (prefix) {
    writeString(header, 345, 155, prefix);
  }

  let checksum = 0;
  for (let i = 0; i < BLOCK_SIZE; i += 1) {
    checksum += header[i];
  }
  const chkStr = checksum.toString(8).padStart(6, '0');
  for (let i = 0; i < 6; i += 1) {
    header[148 + i] = chkStr.charCodeAt(i);
  }
  header[154] = 0;
  header[155] = 0x20;

  return header;
}

function buildTarGzBuffer(files: AppletSourceFile[], rootFolder: string): Buffer {
  const chunks: Uint8Array[] = [];
  const nowSec = Math.floor(Date.now() / 1000);

  for (const file of files) {
    const data = Buffer.from(file.content, 'utf8');
    const fullPath = `${rootFolder}/${file.path}`;
    const mode = file.executable ? 0o755 : 0o644;
    chunks.push(createTarHeader(fullPath, data.length, mode, nowSec));
    chunks.push(data);

    const remainder = data.length % BLOCK_SIZE;
    if (remainder !== 0) {
      chunks.push(new Uint8Array(BLOCK_SIZE - remainder));
    }
  }

  // Two 512-byte zero blocks terminate a POSIX USTAR tar archive
  chunks.push(new Uint8Array(BLOCK_SIZE * 2));

  const tarBuffer = Buffer.concat(chunks);
  return zlib.gzipSync(tarBuffer, { level: zlib.constants.Z_BEST_COMPRESSION });
}

function listRelativeFiles(dir: string, baseDir = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listRelativeFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, fullPath).split(path.sep).join('/'));
    }
  }
  return results.sort();
}

function syncAppletDirectory(): void {
  fs.rmSync(APPLET_DIR, { recursive: true, force: true });
  fs.mkdirSync(APPLET_DIR, { recursive: true });

  for (const file of ALL_APPLET_SOURCE_FILES) {
    const destPath = path.join(APPLET_DIR, file.path);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, file.content, 'utf8');
    fs.chmodSync(destPath, file.executable ? 0o755 : 0o644);
  }

  console.log(
    `Synced ${ALL_APPLET_SOURCE_FILES.length} applet files for v${APP_VERSION} into ./applet/`
  );
}

function verifyAppletDirectory(): void {
  if (!fs.existsSync(APPLET_DIR)) {
    console.error('Error: ./applet/ directory does not exist. Run `npm run sync:applet`.');
    process.exit(1);
  }

  const expectedPaths = ALL_APPLET_SOURCE_FILES.map((f) => f.path).sort();
  const actualPaths = listRelativeFiles(APPLET_DIR);

  const missing = expectedPaths.filter((p) => !actualPaths.includes(p));
  const extra = actualPaths.filter((p) => !expectedPaths.includes(p));

  if (missing.length > 0 || extra.length > 0) {
    if (missing.length > 0) console.error('Missing files in ./applet/:', missing.join(', '));
    if (extra.length > 0) console.error('Unexpected files in ./applet/:', extra.join(', '));
    console.error('Run `npm run sync:applet` to synchronize ./applet/ with src/data/appletSources.');
    process.exit(1);
  }

  const drifted: string[] = [];
  for (const file of ALL_APPLET_SOURCE_FILES) {
    const actual = fs.readFileSync(path.join(APPLET_DIR, file.path), 'utf8');
    if (actual !== file.content) {
      drifted.push(file.path);
    }
  }

  if (drifted.length > 0) {
    console.error('Out-of-sync files in ./applet/:', drifted.join(', '));
    console.error('Run `npm run sync:applet` to update ./applet/.');
    process.exit(1);
  }

  console.log(
    `Verified ./applet/ (${ALL_APPLET_SOURCE_FILES.length} files, v${APP_VERSION}) matches src/data/appletSources.`
  );
}

function packageAppletArchive(): void {
  fs.mkdirSync(DIST_APPLET_DIR, { recursive: true });
  const archiveFilename = `${ARCHIVE_BASENAME}.tar.gz`;
  const archivePath = path.join(DIST_APPLET_DIR, archiveFilename);
  const checksumPath = path.join(DIST_APPLET_DIR, 'SHA256SUMS.txt');

  const gzBuffer = buildTarGzBuffer(ALL_APPLET_SOURCE_FILES, ARCHIVE_BASENAME);
  fs.writeFileSync(archivePath, gzBuffer);

  const sha256 = crypto.createHash('sha256').update(gzBuffer).digest('hex');
  fs.writeFileSync(checksumPath, `${sha256}  ${archiveFilename}\n`, 'utf8');

  console.log(`Built ${path.relative(REPO_ROOT, archivePath)} (${gzBuffer.length} bytes)`);
  console.log(`SHA256: ${sha256}`);
}

const args = new Set(process.argv.slice(2));

if (args.has('--check')) {
  verifyAppletDirectory();
} else if (args.has('--package')) {
  syncAppletDirectory();
  packageAppletArchive();
} else {
  syncAppletDirectory();
}
