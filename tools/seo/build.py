"""Writes Thanarah's search pages, page metadata, sitemap, robots.txt and llms.txt.

Run from the project root: python3 tools/seo/build.py
Only state features that exist today; search engines and clinics both read these pages.
"""
import html
import json
import re
from pathlib import Path

SITE = 'https://thanarah-sa.com'
PUBLIC = Path('public')
SHARE = f'{SITE}/assets/thanarah-share.png'
ORG_ID = f'{SITE}/#organization'

ORGANIZATION = {
    '@type': 'Organization',
    '@id': ORG_ID,
    'name': 'ثنارة',
    'alternateName': ['Thanarah', 'ثناره', 'نظام ثنارة', 'ثنارة للأنظمة الطبية'],
    'url': f'{SITE}/',
    'logo': {'@type': 'ImageObject', 'url': f'{SITE}/assets/logo-full.png', 'width': 512, 'height': 512},
    'image': SHARE,
    'description': 'ثنارة منصة سعودية للبنية الرقمية للرعاية الصحية: نظام لإدارة العيادات والمرضى والمواعيد والزيارات.',
    'areaServed': {'@type': 'Country', 'name': 'Saudi Arabia'},
    'founder': {'@id': f'{SITE}/about/#founder'},
    'employee': [{'@id': f'{SITE}/about/#founder'}, {'@id': f'{SITE}/about/#cto'}, {'@id': f'{SITE}/about/#medical-director'}],
}
PEOPLE = [
    {'@type': 'Person', '@id': f'{SITE}/about/#founder', 'name': 'فيصل العنيزي', 'alternateName': 'Faisal Alenizi',
     'jobTitle': 'المؤسس والرئيس التنفيذي', 'image': f'{SITE}/assets/faisal-alenizi.jpg',
     'worksFor': {'@id': ORG_ID}, 'url': f'{SITE}/about/#founder'},
    {'@type': 'Person', '@id': f'{SITE}/about/#cto', 'name': 'يوسف درويش', 'alternateName': 'Youssef Darwish',
     'jobTitle': 'الرئيس التنفيذي للتقنية', 'image': f'{SITE}/assets/youssef-darwish.jpg',
     'worksFor': {'@id': ORG_ID}, 'url': f'{SITE}/about/#cto'},
    {'@type': 'Person', '@id': f'{SITE}/about/#medical-director', 'name': 'د. طلال العنيزي', 'alternateName': 'Dr. Talal Alenizi',
     'jobTitle': 'المدير الطبي', 'image': f'{SITE}/assets/talal-alenizi.jpg',
     'worksFor': {'@id': ORG_ID}, 'url': f'{SITE}/about/#medical-director'},
]
WEBSITE = {'@type': 'WebSite', '@id': f'{SITE}/#website', 'url': f'{SITE}/', 'name': 'ثنارة',
           'alternateName': 'Thanarah', 'inLanguage': 'ar-SA', 'publisher': {'@id': ORG_ID}}

LIMITS = ('المدفوعات الإلكترونية المباشرة ومطالبات التأمين المباشرة غير متاحة حاليًا، '
          'ونطاق كل منشأة يُتفق عليه قبل البدء.')

# slug: (title, description, heading, intro, [(section, text)], [(question, answer)])
TOPICS = {
    'medical-system': (
        'نظام طبي للعيادات في السعودية | ثنارة',
        'ثنارة نظام طبي عربي للعيادات: ملفات المرضى، المواعيد، الزيارات السريرية، وصلاحيات الفريق في مكان واحد.',
        'نظام طبي للعيادات من ثنارة',
        'ثنارة (Thanarah) نظام طبي عربي يجمع العمل اليومي للعيادة: ملف المريض، الموعد، الزيارة السريرية، وصلاحيات كل موظف.',
        [('ماذا يشمل النظام؟', 'إدارة ملفات المرضى، تنظيم المواعيد، توثيق الزيارات السريرية، الأدوار والصلاحيات، وأساس للفوترة.'),
         ('لمن؟', 'للعيادات والمراكز الطبية التي تريد ربط الاستقبال بالطبيب بالإدارة دون تنقل بين برامج.'),
         ('الخصوصية', 'بيانات كل منشأة مفصولة عن غيرها، والوصول حسب دور المستخدم، مع سجل للإجراءات.')],
        [('ما هو أفضل نظام طبي لعيادتي؟', 'الأنسب هو ما يطابق طريقة عمل عيادتك. ابدأ بتحديد ما تحتاجه من المرضى والمواعيد والزيارات والفوترة، ثم اطلب مناقشة النطاق مع ثنارة.'),
         ('هل ثنارة باللغة العربية؟', 'نعم، واجهة ثنارة عربية من اليمين إلى اليسار مع إمكانية التبديل إلى الإنجليزية.')]),
    'clinic-management-software': (
        'برنامج إدارة العيادات والمجمعات الطبية | ثنارة',
        'برنامج إدارة عيادات من ثنارة: استقبال ومواعيد ومرضى وزيارات وأدوار للفريق، مع أساس للفوترة.',
        'برنامج إدارة العيادات من ثنارة',
        'برنامج ثنارة لإدارة العيادات يرتب رحلة المراجع من الحجز إلى الزيارة، ويعطي كل فرد في الفريق ما يخص عمله.',
        [('الاستقبال', 'تسجيل المريض وحجز موعده ومتابعة حالة الحضور.'),
         ('الطبيب', 'الاطلاع على ملف المريض وتوثيق الزيارة ضمن صلاحياته.'),
         ('الإدارة', 'إدارة الفريق والفروع والصلاحيات.'),
         ('الانتقال من نظام سابق', 'يمكن رفع بيانات المرضى من ملف ومراجعتها قبل اعتمادها.')],
        [('هل يمكن نقل بيانات المرضى من برنامجي الحالي؟', 'تتوفر أداة تستورد بيانات المرضى من ملف وتعرضها للمراجعة قبل الحفظ. يختلف المتاح حسب البرنامج السابق.'),
         ('هل يدعم أكثر من فرع؟', 'يدعم النظام المنشآت والفروع وتحديد نطاق كل موظف.')]),
    'electronic-medical-records': (
        'الملف الطبي الإلكتروني للمرضى | ثنارة',
        'ملف طبي إلكتروني من ثنارة يربط بيانات المريض بمواعيده وزياراته مع وصول حسب الدور.',
        'الملف الطبي الإلكتروني في ثنارة',
        'يرتبط سجل المريض بموعده ثم بزيارته السريرية، فيبقى تاريخ العمل في سياقه.',
        [('ما الذي يحفظ؟', 'بيانات المريض الأساسية ومواعيده وزياراته وما يوثقه الفريق المخول.'),
         ('من يطلع؟', 'المستخدمون المخولون فقط، حسب دور كل منهم.')],
        [('ما الفرق بين الملف الورقي والملف الطبي الإلكتروني؟', 'الملف الإلكتروني يسهل البحث فيه ويربط المواعيد بالزيارات ويحدد من يصل للمعلومة.'),
         ('هل بيانات عيادتي منفصلة؟', 'نعم، تفصل ثنارة مساحة كل منشأة عن غيرها.')]),
    'clinic-appointments': (
        'نظام حجز مواعيد العيادات | ثنارة',
        'نظام مواعيد للعيادات من ثنارة: تنظيم مواعيد الأطباء وطلبات الحجز من موقع العيادة.',
        'حجز وإدارة مواعيد العيادة',
        'تنظم ثنارة مواعيد الأطباء في العيادة، وتستقبل طلبات الحجز من موقع العيادة ليؤكدها الاستقبال.',
        [('داخل العيادة', 'تحديد الطبيب والوقت ومتابعة حالة الموعد.'),
         ('من موقع العيادة', 'يرسل المراجع طلب حجز، ولا يعد مؤكدًا حتى يراجعه موظف الاستقبال.')],
        [('هل الحجز من الموقع مؤكد تلقائيًا؟', 'لا، هو طلب يراجعه الاستقبال ثم يؤكده.')]),
    'clinic-website': (
        'تصميم موقع لعيادتك مع طلبات الحجز | ثنارة',
        'موقع لعيادتك من ثنارة: خدماتك وأطباؤك وطلبات الحجز، على نطاق خاص، حسب الباقة.',
        'موقع العيادة من ثنارة',
        'موقع تعريفي للعيادة يعرض خدماتها ويستقبل طلبات الحجز ويرتبط بنظامها. يتاح حسب الباقة.',
        [('المحتوى', 'خدمات العيادة وبيانات التواصل وصفحة الحجز.'),
         ('النطاق', 'يمكن ربط الموقع بنطاق خاص بالعيادة بعد التحقق من ملكيته.')],
        [('هل أحتاج مبرمجًا لتعديل الموقع؟', 'يتوفر محرر لموقع العيادة يعدل منه المخولون المحتوى.')]),
    'medical-software-company': (
        'شركة برمجيات طبية سعودية | ثنارة',
        'ثنارة شريك رقمي لمقدمي الرعاية الصحية في السعودية: أنظمة عيادات ومواقع طبية بوضوح في النطاق.',
        'ثنارة: برمجيات طبية لمقدمي الرعاية الصحية',
        'ثنارة شريك في البنية الرقمية الصحية، تبدأ من احتياج المنشأة وتوضح ما هو متاح وما يحتاج إلى تقييم.',
        [('ماذا نقدم؟', 'نظام لإدارة العيادات وموقع للعيادة وواتساب، كلها في باقة Main.'),
         ('القيادة', 'فيصل العنيزي المؤسس والرئيس التنفيذي، ويوسف درويش الرئيس التنفيذي للتقنية، ود. طلال العنيزي المدير الطبي.')],
        [('من مؤسس ثنارة؟', 'فيصل العنيزي هو المؤسس والرئيس التنفيذي، ويوسف درويش هو الرئيس التنفيذي للتقنية، ود. طلال العنيزي هو المدير الطبي.'),
         ('كيف أتواصل مع ثنارة؟', 'من صفحة تواصل معنا في thanarah-sa.com.')]),
}
FAQ_HOME = [
    ('ما هي ثنارة؟', 'ثنارة (Thanarah) منصة للبنية الرقمية للرعاية الصحية، تقدم نظامًا لإدارة العيادات يشمل المرضى والمواعيد والزيارات السريرية والأدوار.'),
    ('ما الموقع الرسمي لثنارة؟', 'الموقع الرسمي لثنارة هو https://thanarah-sa.com'),
    ('هل موقع العيادة وواتساب متاحان؟', 'نعم، موقع العيادة وقناة واتساب متاحان حسب الباقة.'),
    ('كم سعر ثنارة؟', 'باقة Main: ٤٩٩ ريال شهريًا، أو ٢٬٢٩٩ لستة أشهر، أو ٤٬٠٩٩ سنويًا، أو ١٠٠٬٩٩٩ ريال مدى الحياة، قبل ضريبة القيمة المضافة. وتشمل كل مميزات ثنارة.'),
    ('من يقود ثنارة؟', 'فيصل العنيزي المؤسس والرئيس التنفيذي، ويوسف درويش الرئيس التنفيذي للتقنية، ود. طلال العنيزي المدير الطبي.'),
    ('كيف أبدأ مع ثنارة؟', 'تصفح الباقات ثم أرسل استفسارك من صفحة تواصل معنا، أو أنشئ حساب عميل.'),
    ('هل تدعم ثنارة المدفوعات أو مطالبات التأمين المباشرة؟', LIMITS),
]
KEYWORDS = ['ثنارة', 'Thanarah', 'نظام طبي', 'برنامج إدارة العيادات', 'نظام عيادات', 'الملف الطبي الإلكتروني',
            'حجز مواعيد العيادات', 'موقع عيادة', 'برمجيات طبية', 'شركة برمجيات طبية في السعودية',
            'clinic management software Saudi Arabia', 'EMR', 'medical software']
STATIC = {'': '', 'about': '', 'services': '', 'packages': '', 'why-thanarah': '', 'contact': ''}
NAV = [('/', 'الرئيسية'), ('/services/', 'الخدمات'), ('/packages/', 'الباقات'), ('/about/', 'من نحن'),
       ('/faq/', 'الأسئلة الشائعة'), ('/contact/', 'تواصل معنا')]


def esc(value):
    return html.escape(value, quote=True)


def ld(*nodes):
    data = json.dumps({'@context': 'https://schema.org', '@graph': list(nodes)}, ensure_ascii=False)
    return '<script type="application/ld+json">' + data.replace('<', '\\u003c') + '</script>'


def faq_node(url, items):
    return {'@type': 'FAQPage', '@id': f'{url}#faq', 'mainEntity': [
        {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in items]}


def crumbs(url, name):
    return {'@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'ثنارة', 'item': f'{SITE}/'},
        {'@type': 'ListItem', 'position': 2, 'name': name, 'item': url}]}


def social(url, title, description):
    return [f'<meta property="og:url" content="{url}">', '<meta property="og:locale" content="ar_SA">',
            f'<meta property="og:image" content="{SHARE}">', '<meta property="og:image:width" content="1200">',
            '<meta property="og:image:height" content="630">', '<meta name="twitter:card" content="summary_large_image">',
            f'<meta name="twitter:title" content="{esc(title)}">', f'<meta name="twitter:description" content="{esc(description)}">',
            f'<meta name="twitter:image" content="{SHARE}">',
            '<meta name="robots" content="index,follow,max-image-preview:large">',
            '<link rel="icon" href="/favicon.ico" sizes="48x48">',
            '<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png">',
            '<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">',
            '<link rel="apple-touch-icon" href="/apple-touch-icon.png">']


def topic_links():
    return ''.join(f'<li><a href="/{slug}/">{esc(t[2])}</a></li>' for slug, t in TOPICS.items())


def article(slug, title, description, heading, intro, sections, faq):
    url = f'{SITE}/{slug}/'
    body = ''.join(f'<section><h2>{esc(h)}</h2><p>{esc(t)}</p></section>' for h, t in sections)
    answers = ''.join(f'<h3>{esc(q)}</h3><p>{esc(a)}</p>' for q, a in faq)
    graph = [ORGANIZATION, WEBSITE, *PEOPLE,
             {'@type': 'WebPage', '@id': url, 'url': url, 'name': title, 'description': description,
              'inLanguage': 'ar-SA', 'isPartOf': {'@id': f'{SITE}/#website'}, 'about': {'@id': ORG_ID}},
             crumbs(url, heading), faq_node(url, faq)]
    head = '\n  '.join([
        '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f'<title>{esc(title)}</title>', f'<meta name="description" content="{esc(description)}">',
        f'<link rel="canonical" href="{url}">', '<meta property="og:type" content="website">',
        '<meta property="og:site_name" content="ثنارة">', f'<meta property="og:title" content="{esc(title)}">',
        f'<meta property="og:description" content="{esc(description)}">', *social(url, title, description),
        '<link rel="stylesheet" href="/assets/thanarah-seo.css">',
        '<link rel="stylesheet" href="/assets/thanarah-web-experience.css">', ld(*graph)])
    nav = ''.join(f'<a href="{href}">{label}</a>' for href, label in NAV)
    return f'''<!doctype html>
<html lang="ar" dir="rtl">
<head>
  {head}
</head>
<body class="seo-page">
  <header><a class="seo-brand" href="/"><img src="/assets/logo-mark.png" width="44" height="44" alt="شعار ثنارة"> ثنارة</a><nav aria-label="التنقل الرئيسي">{nav}</nav></header>
  <main>
    <h1>{esc(heading)}</h1>
    <p class="seo-lead">{esc(intro)}</p>
    {body}
    <section><h2>أسئلة شائعة</h2>{answers}</section>
    <p class="seo-note">{esc(LIMITS)}</p>
    <p><a class="seo-action" href="/contact/">ناقش احتياج منشأتك</a> <a href="/customer/">أنشئ حساب عميل</a></p>
    <section><h2>اقرأ أيضًا</h2><ul>{topic_links()}</ul></section>
  </main>
  <footer>© ثنارة · Thanarah</footer>
</body>
</html>
'''


def patch_static(slug):
    path = PUBLIC / slug / 'index.html'
    text = path.read_text()
    url = f'{SITE}/{slug}/' if slug else f'{SITE}/'
    title = html.unescape(re.search(r'<title>(.*?)</title>', text, re.S).group(1).strip())
    if not slug:
        title = 'ثنارة | نظام طبي لإدارة العيادات في السعودية'
        description = 'ثنارة (Thanarah) نظام طبي لإدارة العيادات: المرضى والمواعيد والزيارات السريرية وصلاحيات الفريق. الموقع الرسمي.'
        text = re.sub(r'<title>.*?</title>', f'<title>{title}</title>', text, flags=re.S)
        text = re.sub(r'(<meta\s+name="description"\s+content=")[^"]*(")', rf'\g<1>{description}\g<2>', text)
        text = re.sub(r'(<meta property="og:title" content=")[^"]*(")', rf'\g<1>{title}\g<2>', text)
    description = re.search(r'<meta\s+name="description"\s+content="([^"]*)"', text).group(1)
    # Replace earlier generated blocks so the script can run again safely.
    text = re.sub(r'\n?[ \t]*<!-- seo:start -->.*?<!-- seo:end -->', '', text, flags=re.S)
    text = re.sub(r'\n[ \t]*<meta property="og:image" content="[^"]*" />', '', text)
    text = re.sub(r'\n[ \t]*<link rel="icon" type="image/svg\+xml" href="/assets/logo-mark.svg" />', '', text)
    text = re.sub(r'<link rel="canonical" href="[^"]*" />', f'<link rel="canonical" href="{url}" />', text)
    graph = [ORGANIZATION, WEBSITE, *PEOPLE]
    if slug:
        graph.append(crumbs(url, title.split('|')[0].strip()))
    block = '\n    '.join(['<!-- seo:start -->', *social(url, title, description), ld(*graph), '<!-- seo:end -->'])
    text = text.replace('</head>', f'    {block}\n  </head>', 1) if '    <!-- seo' not in text else text
    path.write_text(text)


def main():
    for slug, page in TOPICS.items():
        (PUBLIC / slug).mkdir(exist_ok=True)
        (PUBLIC / slug / 'index.html').write_text(article(slug, *page))
    (PUBLIC / 'faq').mkdir(exist_ok=True)
    (PUBLIC / 'faq' / 'index.html').write_text(article(
        'faq', 'الأسئلة الشائعة عن ثنارة | Thanarah', 'إجابات مباشرة: ما هي ثنارة، ماذا يشمل النظام، من يقودها، وكيف تبدأ.',
        'الأسئلة الشائعة عن ثنارة', 'إجابات قصيرة ومباشرة عن ثنارة ونظامها الطبي.',
        [('عن ثنارة', ORGANIZATION['description'])],
        FAQ_HOME + [item for page in TOPICS.values() for item in page[5]]))
    for slug in STATIC:
        patch_static(slug)

    slugs = [*STATIC, *TOPICS, 'faq']
    images = {'': ['logo-full.png', 'faisal-alenizi.jpg', 'youssef-darwish.jpg'], 'about': ['faisal-alenizi.jpg', 'youssef-darwish.jpg', 'talal-alenizi.jpg', 'logo-full.png']}
    entries = []
    for slug in slugs:
        url = f'{SITE}/{slug}/' if slug else f'{SITE}/'
        extra = ''.join(f'<image:image><image:loc>{SITE}/assets/{i}</image:loc></image:image>' for i in images.get(slug, []))
        entries.append(f'  <url><loc>{url}</loc>{extra}</url>')
    (PUBLIC / 'sitemap.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
        'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + '\n'.join(entries) + '\n</urlset>\n')
    # Private workspaces need sign-in; keeping them out of results is not a security control.
    private = ['api', 'docs', 'login', 'account', 'platform', 'platform-setup', 'platform-user-setup', 'patients',
               'appointments', 'encounters', 'clinic-system', 'data-pull', 'finance', 'communications', 'customer-admin']
    (PUBLIC / 'robots.txt').write_text(
        'User-agent: *\nAllow: /\n' + ''.join(f'Disallow: /{p}/\n' for p in private) + f'\nSitemap: {SITE}/sitemap.xml\n')
    lines = ['# ثنارة (Thanarah)', '', f'> {ORGANIZATION["description"]} الموقع الرسمي: {SITE}', '', '## حقائق']
    lines += [f'- {q} {a}' for q, a in FAQ_HOME]
    lines += ['', '## الصفحات']
    lines += [f'- [{t[2]}]({SITE}/{s}/): {t[1]}' for s, t in TOPICS.items()]
    lines += [f'- [الأسئلة الشائعة]({SITE}/faq/)', f'- [من نحن]({SITE}/about/)', f'- [الباقات]({SITE}/packages/)',
              f'- [تواصل معنا]({SITE}/contact/)', '', f'## مجالات\n{"، ".join(KEYWORDS)}', '']
    (PUBLIC / 'llms.txt').write_text('\n'.join(lines))


if __name__ == '__main__':
    main()
