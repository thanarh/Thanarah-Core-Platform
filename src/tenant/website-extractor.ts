import { Parser } from 'htmlparser2';
import { parentPort, workerData } from 'node:worker_threads';
import type { WebsiteMigrationPreviewResult } from './clinic-migration.service';

export function extractClinicWebsiteData(
  html: string,
  baseUrl: string,
): WebsiteMigrationPreviewResult['extracted'] {
  const meta = new Map<string, string>();
  const headings = new Set<string>();
  const hrefs: string[] = [];
  const text: string[] = [];
  let depth = 0,
    hidden = 0,
    title = '',
    headline = '',
    about = '',
    icon = '';
  let capture: { depth: number; tag: string; value: string } | undefined;
  const clean = (value: string) => value.replace(/\s+/gu, ' ').trim();
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (++depth > 128) throw new Error('Excessive nesting');
      if (hidden) return;
      if (['script', 'style', 'noscript'].includes(tag)) {
        hidden = depth;
        return;
      }
      if (tag === 'meta' && attrs.content) {
        const key = (attrs.property || attrs.name || '').toLowerCase();
        if (
          !meta.has(key) &&
          ['og:title', 'og:site_name', 'og:description', 'og:image', 'description'].includes(key)
        )
          meta.set(key, clean(attrs.content.slice(0, 2048)));
      }
      if (attrs.href && attrs.href.length <= 2048) {
        if (tag === 'link' && /icon/iu.test(attrs.rel) && !icon) icon = attrs.href;
        if (hrefs.length < 2048) hrefs.push(attrs.href.trim());
      }
      if (['title', 'h1', 'h2', 'h3', 'p'].includes(tag)) capture = { depth, tag, value: '' };
      text.push(' ');
    },
    ontext(chunk) {
      if (hidden) return;
      text.push(chunk);
      if (capture && capture.value.length < 1024) capture.value += chunk.slice(0, 1024);
    },
    onclosetag() {
      if (depth === hidden) hidden = 0;
      if (capture?.depth === depth) {
        const value = clean(capture.value);
        switch (capture.tag) {
          case 'title':
            title ||= value;
            break;
          case 'h1':
            headline ||= value;
            break;
          case 'p':
            if (value.length >= 40 && value.length <= 420) about ||= value;
            break;
          default:
            if (value.length >= 3 && value.length <= 80 && headings.size < 14) headings.add(value);
        }
        capture = undefined;
      }
      depth--;
      text.push(' ');
    },
  });
  parser.end(html);
  const clinicName = (
    meta.get('og:site_name') ||
    title.split(/[|–—-]/u, 1)[0].trim() ||
    meta.get('og:title') ||
    ''
  ).slice(0, 120);
  const tagline = (meta.get('og:description') || meta.get('description') || '').slice(0, 280);
  const heroHeadline = (headline || clinicName).slice(0, 160);
  const aboutText = about || tagline;
  const plainText = clean(text.join(''));
  const phoneMatches =
    plainText.match(/(?:\+966|00966|05\d|\+\d{1,3}[\s.-]?)\d[\d\s.-]{6,14}\d/gu) || [];
  const phones = Array.from(
    new Set(
      phoneMatches
        .map((p) => p.replace(/\s+/gu, ' ').trim())
        .filter((p) => {
          const digits = p.replace(/\D/gu, '').length;
          return digits >= 8 && digits <= 15;
        }),
    ),
  ).slice(0, 6);

  const emails = Array.from(
    new Set(
      (plainText.match(/[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,190}\.[a-zA-Z]{2,63}/gu) || []).map(
        (e) => e.toLowerCase(),
      ),
    ),
  ).slice(0, 5);
  const whatsappLinks = Array.from(
    new Set(hrefs.filter((h) => /^https?:\/\/(?:wa\.me|api\.whatsapp\.com)\//iu.test(h))),
  ).slice(0, 3);

  const socialLinks = Array.from(
    new Set(
      hrefs.filter((h) =>
        /^https?:\/\/(?:www\.)?(?:instagram\.com|x\.com|twitter\.com|snapchat\.com|tiktok\.com|linkedin\.com|maps\.google\.com|goo\.gl\/maps)\//iu.test(
          h,
        ),
      ),
    ),
  ).slice(0, 6);

  const suggestedServices = [...headings]
    .filter((h) => h !== heroHeadline && h !== clinicName)
    .slice(0, 12);
  const rawLogo = meta.get('og:image') || icon;
  let logoUrl: string | null = null;
  if (rawLogo) {
    try {
      const resolved = new URL(rawLogo, baseUrl);
      if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
        logoUrl = resolved.toString();
      }
    } catch {
      logoUrl = null;
    }
  }

  return {
    clinicName,
    tagline,
    heroHeadline,
    aboutText,
    phones,
    emails,
    whatsappLinks,
    socialLinks,
    suggestedServices,
    logoUrl,
  };
}

if (parentPort && workerData?.websiteImport) {
  parentPort.postMessage(extractClinicWebsiteData(workerData.html, workerData.url));
}
