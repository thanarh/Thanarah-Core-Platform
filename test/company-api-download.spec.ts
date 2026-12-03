import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

it('downloads a project source archive through the authenticated binary API helper', async () => {
  const calls: Array<{ url: string; options: RequestInit }> = [];
  const anchor = {
    href: '',
    download: '',
    clicked: false,
    removed: false,
    click() {
      this.clicked = true;
    },
    remove() {
      this.removed = true;
    },
  };
  const document = {
    createElement: () => anchor,
    body: { append: () => undefined },
  };
  const response = {
    status: 200,
    ok: true,
    blob: async () => new Blob(['synthetic archive']),
    headers: {
      get: (name: string) =>
        name === 'content-disposition'
          ? `attachment; filename*=UTF-8''clinic-site-basic-1.0.0.tar.gz`
          : null,
    },
  };
  const fetch = async (url: string, options: RequestInit) => {
    calls.push({ url, options });
    return response;
  };
  const window = {};

  runInNewContext(readFileSync('public/company/api.js', 'utf8'), {
    window,
    document,
    fetch,
    Headers,
    FormData,
    URL: {
      createObjectURL: () => 'blob:synthetic',
      revokeObjectURL: () => undefined,
    },
    setTimeout: () => 0,
  });

  await (
    window as {
      CompanyApi: { downloadProjectTemplate: (id: string, version: string) => Promise<void> };
    }
  ).CompanyApi.downloadProjectTemplate('clinic-site-basic', '1.0.0');

  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('/api/v1/internal/projects/templates/clinic-site-basic/1.0.0/archive');
  expect(calls[0].options.credentials).toBe('include');
  expect(anchor).toMatchObject({
    href: 'blob:synthetic',
    download: 'clinic-site-basic-1.0.0.tar.gz',
    clicked: true,
    removed: true,
  });
});
