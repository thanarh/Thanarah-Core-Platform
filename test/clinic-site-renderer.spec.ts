import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

class RenderNode {
  className = '';
  id = '';
  href = '';
  textContent = '';
  dataset: Record<string, string> = {};
  children: RenderNode[] = [];
  attributes: Record<string, string> = {};
  parentElement: RenderNode | null = null;
  style = { setProperty: (_name: string, _value: string) => undefined };

  constructor(readonly tagName: string) {}

  get childElementCount() {
    return this.children.length;
  }

  append(...nodes: RenderNode[]) {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }

  replaceChildren(...nodes: RenderNode[]) {
    this.children = [];
    this.append(...nodes);
  }

  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
}

function loadRenderer() {
  const document = {
    createElement: (tagName: string) => new RenderNode(tagName),
  };
  const context = { document, window: {} as Record<string, unknown> };
  runInNewContext(readFileSync('public/clinic-sites/renderer.js', 'utf8'), context);
  return context.window.ThanarahClinicRenderer as {
    render(
      target: RenderNode,
      draft: Record<string, unknown>,
      catalog: Record<string, unknown>,
      options: Record<string, unknown>,
    ): RenderNode;
  };
}

function walk(node: RenderNode): RenderNode[] {
  return [node, ...node.children.flatMap(walk)];
}

function visibleText(node: RenderNode): string {
  return [node.textContent, ...node.children.map(visibleText)].filter(Boolean).join(' ');
}

describe('clinic public website renderer', () => {
  it('renders real clinic content with public booking links and no sample clinic fixture', () => {
    const renderer = loadRenderer();
    const target = new RenderNode('main');
    const draft = {
      templateId: 'coastal',
      brand: {
        name: 'عيادة النخيل',
        logoText: 'النخيل',
        tagline: 'رعاية قريبة من أسرتك',
        primaryColor: '#315d48',
        accentColor: '#8b6849',
      },
      pages: [{
        slug: 'home',
        title: 'الرئيسية',
        visible: true,
        sections: [
          {
            id: 'hero-id',
            type: 'hero',
            content: { heading: 'رعاية الأسرة', body: 'محتوى العيادة المنشور' },
          },
          {
            id: 'service-id',
            type: 'serviceList',
            content: { title: 'خدماتنا' },
            sourceIds: ['service-1'],
          },
          {
            id: 'doctor-id',
            type: 'doctorList',
            content: { title: 'فريقنا الطبي' },
            sourceIds: ['doctor-1'],
          },
          {
            id: 'booking-section-id',
            type: 'booking',
            content: { title: 'أرسل طلب موعد' },
            sourceIds: ['service-1', 'doctor-1'],
          },
        ],
      }],
    };
    const catalog = {
      services: [{ id: 'service-1', name: 'استشارة طب الأسرة', description: 'خدمة منشورة' }],
      doctors: [{ id: 'doctor-1', displayName: 'د. سارة', title: 'طب الأسرة' }],
      facilities: [],
      branches: [],
    };

    const site = renderer.render(target, draft, catalog, { slug: 'palm-clinic' });
    const nodes = walk(site);
    const form = nodes.find((node) => node.className === 'site-booking-form');

    expect(visibleText(site)).toContain('عيادة النخيل');
    expect(visibleText(site)).toContain('استشارة طب الأسرة');
    expect(visibleText(site)).toContain('د. سارة');
    expect(visibleText(site)).toContain('لا يحجز الوقت');
    expect(nodes.find((node) => node.className === 'site-hero')?.id).toBe('clinic-section-1');
    expect(nodes.find((node) => node.className === 'site-header-cta')?.href).toBe('#clinic-section-4');
    expect(form?.dataset.siteSlug).toBe('palm-clinic');
    expect(form?.dataset.sectionId).toBe('booking-section-id');
    expect(visibleText(site)).not.toContain('عيادات سُدرة');
  });

  it('keeps clinic public pages independent from Thanarah marketing and uses the same preview styles', () => {
    const publicPage = readFileSync('public/clinic-sites/index.html', 'utf8');
    const publicScript = readFileSync('public/clinic-sites/public.js', 'utf8');
    const editorPage = readFileSync('public/website-builder/index.html', 'utf8');
    const editorScript = readFileSync('public/website-builder/app.js', 'utf8');
    const siteStyles = readFileSync('public/clinic-sites/styles.css', 'utf8');
    const editorStyles = readFileSync('public/website-builder/styles.css', 'utf8');

    expect(publicPage).toContain('/clinic-sites/styles.css');
    expect(publicPage).toContain('class="clinic-site-public"');
    expect(publicPage).toContain('src="/assets/logo-mark.svg"');
    expect(publicScript).toContain("mark.src = '/assets/logo-mark.svg'");
    expect(publicPage).not.toContain('/assets/thanarah-shell.js');
    expect(publicPage).not.toContain('/assets/thanarah-auth.js');
    expect(editorPage).toContain('/clinic-sites/styles.css');
    expect(editorPage).toContain('src="/assets/logo-mark.svg"');
    expect(editorScript).toContain('src="/assets/logo-mark.svg"');
    expect(editorScript).not.toContain('state-mark" aria-hidden="true">TH');
    expect(siteStyles).toContain("font-family: 'Tajawal'");
    expect(siteStyles).toContain('body.clinic-site-public');
    expect(siteStyles).toContain('@media (max-width: 650px)');
    expect(siteStyles).toContain('object-fit: contain');
    expect(editorStyles).toContain('.state-mark');
  });
});
