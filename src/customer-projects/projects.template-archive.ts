import { gzipSync } from 'node:zlib';
import type { ProjectTemplateSourceFile } from './projects.template-sources';

function octal(value: number, length: number): string {
  return value.toString(8).padStart(length - 1, '0') + '\0';
}

function makeTarHeader(path: string, size: number): Buffer {
  const header = Buffer.alloc(512);
  header.write(path, 0, 100, 'utf8');
  header.write(octal(0o644, 8), 100, 8, 'ascii');
  header.write(octal(0, 8), 108, 8, 'ascii');
  header.write(octal(0, 8), 116, 8, 'ascii');
  header.write(octal(size, 12), 124, 12, 'ascii');
  header.write(octal(0, 12), 136, 12, 'ascii');
  header.fill(0x20, 148, 156);
  header[156] = '0'.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  header.write('thanarah', 265, 32, 'utf8');
  header.write('templates', 297, 32, 'utf8');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return header;
}

function validatePath(path: string): void {
  if (
    !/^[A-Za-z0-9._/-]+$/u.test(path) ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').some((part) => !part || part === '.' || part === '..') ||
    Buffer.byteLength(path) > 100
  ) {
    throw new Error('Project template contains an unsafe archive path.');
  }
}

export function createProjectTemplateArchive(
  id: string,
  version: string,
  files: readonly ProjectTemplateSourceFile[],
): Buffer {
  if (!/^[a-z0-9-]{1,60}$/u.test(id) || !/^\d+\.\d+\.\d+$/u.test(version) || !files.length) {
    throw new Error('Project template archive metadata is invalid.');
  }
  const root = `${id}-${version}`;
  const names = new Set<string>();
  const parts: Buffer[] = [];
  for (const file of files) {
    const archivePath = `${root}/${file.path}`;
    validatePath(archivePath);
    if (names.has(archivePath))
      throw new Error('Project template contains a duplicate archive path.');
    names.add(archivePath);
    const content = Buffer.from(file.content, 'utf8');
    parts.push(makeTarHeader(archivePath, content.length), content);
    const padding = (512 - (content.length % 512)) % 512;
    if (padding) parts.push(Buffer.alloc(padding));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts), { level: 9 });
}
