import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { createProjectTemplateArchive } from '../src/customer-projects/projects.template-archive';
import { findProjectTemplateSource } from '../src/customer-projects/projects.template-sources';

function readTarArchive(bytes: Buffer): Map<string, string> {
  const tar = gunzipSync(bytes);
  const files = new Map<string, string>();
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const expectedChecksum = Number.parseInt(
      header.subarray(148, 156).toString('ascii').replace(/\0.*$/u, '').trim(),
      8,
    );
    const checksumHeader = Buffer.from(header);
    checksumHeader.fill(0x20, 148, 156);
    expect(checksumHeader.reduce((sum, byte) => sum + byte, 0)).toBe(expectedChecksum);
    const path = header.subarray(0, 100).toString('utf8').replace(/\0.*$/u, '');
    const size = Number.parseInt(
      header.subarray(124, 136).toString('ascii').replace(/\0.*$/u, '').trim(),
      8,
    );
    expect(path).not.toMatch(/(^\/|(^|\/)\.\.(\/|$))/u);
    const start = offset + 512;
    files.set(path, tar.subarray(start, start + size).toString('utf8'));
    offset = start + Math.ceil(size / 512) * 512;
  }
  return files;
}

function extractFiles(files: Map<string, string>): string {
  const directory = mkdtempSync(join(tmpdir(), 'thanarah-project-template-'));
  for (const [path, content] of files) {
    const destination = resolve(directory, path);
    expect(destination.startsWith(`${directory}${sep}`)).toBe(true);
    mkdirSync(resolve(destination, '..'), { recursive: true });
    writeFileSync(destination, content);
  }
  return directory;
}

it('packages the static clinic website source without runtime dependencies', () => {
  const source = findProjectTemplateSource('clinic-site-basic', '1.0.0');
  expect(source).toBeDefined();
  const files = readTarArchive(createProjectTemplateArchive('clinic-site-basic', '1.0.0', source!));
  expect([...files.keys()].sort()).toEqual([
    'clinic-site-basic-1.0.0/.github/workflows/ci.yml',
    'clinic-site-basic-1.0.0/README.md',
    'clinic-site-basic-1.0.0/package.json',
    'clinic-site-basic-1.0.0/public/app.js',
    'clinic-site-basic-1.0.0/public/index.html',
    'clinic-site-basic-1.0.0/public/styles.css',
    'clinic-site-basic-1.0.0/test/site.test.mjs',
  ]);
  expect(files.get('clinic-site-basic-1.0.0/public/index.html')).toContain('lang="ar" dir="rtl"');
  expect(files.get('clinic-site-basic-1.0.0/README.md')).toContain('لا تجمع بيانات صحية');
  const siteWorkflow = files.get('clinic-site-basic-1.0.0/.github/workflows/ci.yml');
  expect(siteWorkflow).toContain('contents: read');
  expect(siteWorkflow).toContain('timeout-minutes: 5');
  expect(siteWorkflow).toContain('cancel-in-progress: true');
  expect(siteWorkflow).not.toContain('deploy');
  const directory = extractFiles(files);
  try {
    execFileSync(process.execPath, ['--check', 'clinic-site-basic-1.0.0/public/app.js'], {
      cwd: directory,
      stdio: 'pipe',
    });
    execFileSync(process.execPath, ['--test'], {
      cwd: join(directory, 'clinic-site-basic-1.0.0'),
      stdio: 'pipe',
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('packages a runnable health-only Node.js starter with a passing local test', () => {
  const source = findProjectTemplateSource('clinic-software-foundation', '1.0.0');
  expect(source).toBeDefined();
  const files = readTarArchive(
    createProjectTemplateArchive('clinic-software-foundation', '1.0.0', source!),
  );
  expect(files.get('clinic-software-foundation-1.0.0/README.md')).toContain(
    'لا يتعامل مع المرضى أو المواعيد',
  );
  const workflow = files.get('clinic-software-foundation-1.0.0/.github/workflows/ci.yml');
  expect(workflow).toContain('contents: read');
  expect(workflow).toContain('timeout-minutes: 5');
  expect(workflow).toContain('node --check src/server.mjs');
  expect(workflow).not.toContain('deploy');
  const directory = extractFiles(files);
  try {
    execFileSync(process.execPath, ['--check', 'src/server.mjs'], {
      cwd: join(directory, 'clinic-software-foundation-1.0.0'),
      stdio: 'pipe',
    });
    execFileSync(process.execPath, ['--test'], {
      cwd: join(directory, 'clinic-software-foundation-1.0.0'),
      stdio: 'pipe',
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
