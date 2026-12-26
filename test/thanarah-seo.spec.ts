import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sitemap = readFileSync('public/sitemap.xml', 'utf8');
const pages = [...sitemap.matchAll(/<loc>https:\/\/thanarah-sa\.com(\/[^<]*)<\/loc><?/gu)]
  .map((match) => match[1])
  .filter((path) => !path.startsWith('/assets/'));

describe('Thanarah search pages', () => {
  it.each(pages)('%s has one official address and readable structured data', (path) => {
    const html = readFileSync(`public${path}index.html`, 'utf8');
    expect(html.match(/rel="canonical" href="([^"]*)"/u)?.[1]).toBe(`https://thanarah-sa.com${path}`);
    expect(html.match(/name="description"/gu)).toHaveLength(1);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gsu)];
    expect(blocks).toHaveLength(1);
    expect(JSON.parse(blocks[0][1])['@graph'].length).toBeGreaterThan(3);
    for (const [, link] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/gu)) {
      expect(existsSync(`public${link.endsWith('/') ? `${link}index.html` : link}`), link).toBe(true);
    }
  });

  it('lists the topic pages and hides nothing public from crawlers', () => {
    expect(pages).toHaveLength(13);
    const robots = readFileSync('public/robots.txt', 'utf8');
    for (const path of pages.filter((p) => p !== '/')) expect(robots).not.toContain(`Disallow: ${path}\n`);
  });
});
