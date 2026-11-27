import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workspaceRoutes = [
  'platform-setup',
  'platform-saas',
  'platform-user-setup',
  'company',
  'customer-admin',
  'customer',
  'clinic-setup',
  'doctor-setup',
  'team-setup',
  'catalog-setup',
  'appointments',
  'patients',
  'encounters',
  'clinical-work',
  'finance',
  'communications',
  'website-builder',
  'website-inquiries',
  'ai-admin',
];

function finalStylesheet(markup: string) {
  const bodyStart = markup.indexOf('<body');
  const documentHead = markup.slice(0, bodyStart < 0 ? markup.length : bodyStart);
  return [...documentHead.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/giu)].at(-1)?.[0];
}

describe('shared workspace visual foundation', () => {
  it.each(workspaceRoutes)('loads after the route styles on /%s/', (route) => {
    const markup = readFileSync(`public/${route}/index.html`, 'utf8');
    expect(finalStylesheet(markup)).toContain('/assets/thanarah-workspace-foundation.css');
  });

  it.each(['services', 'packages', 'patient-portal', 'clinic-sites'])(
    'does not change the public or patient-facing /%s/ surface',
    (route) => {
      const markup = readFileSync(`public/${route}/index.html`, 'utf8');
      expect(markup).not.toContain('thanarah-workspace-foundation.css');
    },
  );

  it('scopes the foundation to authenticated workspace classes', () => {
    const styles = readFileSync('public/assets/thanarah-workspace-foundation.css', 'utf8');
    expect(styles).toContain('body.thanarah-workspace-route');
    expect(styles).toContain('body.thanarah-customer-workspace-route');
    expect(styles).not.toMatch(/^\s*body\s*\{/mu);
  });
});
