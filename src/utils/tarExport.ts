import type { AppletSourceFile } from '../types/applet';
import { ARCHIVE_BASENAME } from '../version';

/**
 * Pure TypeScript POSIX USTAR tar archive generator with browser-native gzip
 * compression via CompressionStream. Produces a standard .tar.gz archive
 * extractable directly on Linux Mint with `tar -xzf`.
 */

const BLOCK_SIZE = 512;

function writeOctal(target: Uint8Array, offset: number, length: number, value: number): void {
  const octal = value.toString(8).padStart(length - 1, '0');
  for (let i = 0; i < length - 1; i += 1) {
    target[offset + i] = octal.charCodeAt(i);
  }
  target[offset + length - 1] = 0;
}

function writeString(target: Uint8Array, offset: number, maxLength: number, text: string): void {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(text);
  const len = Math.min(bytes.length, maxLength);
  for (let i = 0; i < len; i += 1) {
    target[offset + i] = bytes[i];
  }
}

function createTarHeader(filePath: string, size: number, mode: number, mtime: number): Uint8Array {
  const header = new Uint8Array(BLOCK_SIZE);

  // Split path into ustar prefix (max 155 bytes) and name (max 100 bytes) if needed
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
  writeOctal(header, 108, 8, 1000); // uid
  writeOctal(header, 116, 8, 1000); // gid
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, mtime);

  // Fill checksum field with spaces before calculation
  for (let i = 148; i < 156; i += 1) {
    header[i] = 0x20;
  }

  header[156] = 0x30; // Regular file typeflag ('0')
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

export async function buildAppletTarGz(
  files: AppletSourceFile[],
  rootFolder = ARCHIVE_BASENAME
): Promise<{ blob: Blob; filename: string }> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const nowSec = Math.floor(Date.now() / 1000);

  for (const file of files) {
    const data = encoder.encode(file.content);
    const fullPath = `${rootFolder}/${file.path}`;
    const mode = file.executable ? 0o755 : 0o644;
    chunks.push(createTarHeader(fullPath, data.length, mode, nowSec));
    chunks.push(data);

    const remainder = data.length % BLOCK_SIZE;
    if (remainder !== 0) {
      chunks.push(new Uint8Array(BLOCK_SIZE - remainder));
    }
  }

  // Two 512-byte zero blocks terminate a POSIX tar archive
  chunks.push(new Uint8Array(BLOCK_SIZE * 2));

  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const tarBuffer = new Uint8Array(totalLength);
  let cursor = 0;
  for (const chunk of chunks) {
    tarBuffer.set(chunk, cursor);
    cursor += chunk.length;
  }

  // Compress with native CompressionStream('gzip') when supported
  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([tarBuffer]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressedBlob = await new Response(stream).blob();
    return {
      blob: new Blob([compressedBlob], { type: 'application/gzip' }),
      filename: `${rootFolder}.tar.gz`,
    };
  }

  return {
    blob: new Blob([tarBuffer], { type: 'application/x-tar' }),
    filename: `${rootFolder}.tar`,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
