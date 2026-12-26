import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { ClinicMigrationService, patientMigrationCommitSchema } from '../src/tenant/clinic-migration.service';

const map = require('../public/data-pull/map.js');

describe('old system data pull', () => {
  it('matches SmartSoftPro patient columns and keeps unclear values visible', () => {
    const mapping = map.suggest(['ID', 'FILE_NO', 'NAME', 'BIRTH_DATE', 'MOBILE1_NO', 'IDCARDNUMBER', 'GENDER']);
    expect(mapping).toMatchObject({ patientNumber: 'FILE_NO', fullName: 'NAME', phone: 'MOBILE1_NO' });
    const good = map.patient(
      { FILE_NO: 7, NAME: 'سارة محمد', BIRTH_DATE: '1989-12-31T21:00:00.000Z', MOBILE1_NO: '٠٥٠٠٠٠٠٠٠٠' },
      mapping,
      0,
    );
    expect(good).toEqual({
      record: { patientNumber: '7', fullName: 'سارة محمد', phone: '0500000000', dateOfBirth: '1990-01-01' },
      warnings: [],
    });
    const unclear = map.patient({ NAME: 'x', BIRTH_DATE: '1410-05-01', MOBILE1_NO: 'none' }, mapping, 2);
    expect(unclear.record).toEqual({ patientNumber: 'IMP-00003', fullName: 'x' });
    expect(unclear.warnings).toHaveLength(3);
  });

  it('neutralizes spreadsheet formulas in the CSV export', () => {
    expect(map.csv([{ a: '=1+1' }])).toContain(`"'=1+1"`);
  });

  it('reads replies only, keeps nested details, drops secrets and ships the same files in the download', () => {
    class Xhr {
      status = 200;
      responseType = '';
      responseText = '';
      listener = () => {};
      open() {}
      send() {
        this.listener();
      }
      addEventListener(_: string, listener: () => void) {
        this.listener = listener;
      }
    }
    const window: Record<string, any> = { XMLHttpRequest: Xhr };
    const context = createContext({
      window,
      URL,
      location: new URL('https://old.example/app'),
      document: { body: null, createElement: () => ({ style: {} }) },
    });
    runInContext(readFileSync('tools/pull-extension/hook.js', 'utf8'), context);
    for (const method of ['GET', 'POST', 'DELETE']) {
      const request = new Xhr() as any;
      request.open(method, `/api/${method}-patients/3`);
      request.responseText = JSON.stringify({
        data: [
          {
            NAME: 'a',
            PASSWORD: 'p',
            nested: {},
            patient: { id: 7, token: 't' },
            visits: [{ day: 'x', USER_PWD: 'p' }],
          },
        ],
        doctors: [{ NAME: 'b' }],
      });
      request.send();
    }
    const rows = [{ NAME: 'a', 'patient.id': 7, visits: '[{"day":"x"}]' }];
    expect(JSON.parse(JSON.stringify(window.__thanarahPull.file().datasets))).toEqual([
      { name: 'GET-patients', rows },
      { name: 'GET-patients:doctors', rows: [{ NAME: 'b' }] },
      { name: 'POST-patients', rows },
      { name: 'POST-patients:doctors', rows: [{ NAME: 'b' }] },
    ]);
    const structure = JSON.stringify(window.__thanarahPull.structure());
    expect(structure).toContain('patient.id');
    for (const value of ['"a"', '"b"', '"x"', 'day']) expect(structure).not.toContain(value);
    for (const file of ['manifest.json', 'hook.js', 'popup.html', 'popup.js']) {
      expect(
        execFileSync('unzip', ['-p', 'public/data-pull/thanarah-pull-extension.zip', file]).toString(),
      ).toBe(readFileSync(`tools/pull-extension/${file}`, 'utf8'));
    }
  });
});

describe('pulled rows through the clinic import', () => {
  it('previews on the server and still passes validation when saved', async () => {
    const service = new ClinicMigrationService({ list: async () => ({ items: [] }) } as never);
    const rows = [{ FILE_NO: '12', NAME: 'سارة محمد', BIRTH_DATE: '1990-01-01T00:00:00', GENDER: 'F' }];
    const mapping = map.suggest(Object.keys(rows[0]));
    const preview = await service.previewPatientImport({} as never, {
      format: 'json',
      rawText: JSON.stringify(rows.map((row, i) => map.patient(row, mapping, i).record)),
      ownerConsentConfirmed: true,
    });
    expect(preview.readyCount).toBe(1);
    const data = JSON.parse(JSON.stringify(preview.rows[0].data));
    data.dateOfBirth = data.dateOfBirth.slice(0, 10);
    expect(patientMigrationCommitSchema.safeParse({ ownerConsentConfirmed: true, rows: [data] }).success).toBe(true);
  });
});

it('the patients page import also saves only the date part', () => {
  expect(readFileSync('public/patients/app.js', 'utf8')).toContain('dateOfBirth: r.data.dateOfBirth.slice(0, 10)');
});
