(function (root) {
  'use strict';

  function create(locale, t, helpers) {
    var ar = locale === 'ar';
    var esc = helpers && helpers.escape ? helpers.escape : function (value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
      });
    };
    function packagePrice(value) {
      try {
        var minor = BigInt(String(value));
        var whole = (minor / 100n).toLocaleString(ar ? 'ar-SA' : 'en-US');
        var fraction = String(minor % 100n).padStart(2, '0');
        var amount = whole + (fraction === '00' ? '' : '.' + fraction);
        return root.ThanarahCurrency.valueMarkup(amount, 'SAR');
      } catch (_) {
        return null;
      }
    }
    var icon = function (name) {
      var paths = {
        shield: '<path d="M12 3 19 6v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3Z"/><path d="m9 12 2 2 4-5"/>',
        chart: '<path d="M4 19V11m5 8V7m5 12V4m5 15v-9"/><path d="m3 8 6-4 5 2 6-4"/>',
        layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
        bolt: '<path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/>',
        people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1"/><path d="M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/>',
        calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h2m4 0h2m-8 4h2"/>',
        document: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6m-6 4h6"/>',
        chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 9h6v6H9zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/>',
        globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18m0-18a14 14 0 0 0 0 18"/>',
        message: '<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 2 1.5-4A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h8m-8 3h5"/>',
        megaphone: '<path d="m3 11 17-6v14L3 13v-2Z"/><path d="m7 14 2 6h4l-2-5m9-8v12"/>',
        heart: '<path d="M20.8 8.8c0 5.3-8.8 11-8.8 11s-8.8-5.7-8.8-11A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 8.8 2.8Z"/><path d="m8 12 2.5 2.5L16 9"/>',
        compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>'
      };
      return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
        (paths[name] || paths.layers) + '</svg>';
    };
    var nav = [
      ['/', t.navHome, 'home'],
      ['/about/', t.navAbout, 'about'],
      ['/services/', t.navServices, 'services'],
      ['/packages/', t.navPackages, 'packages'],
      ['/contact/', t.navContact, 'contact']
    ];
    function header() {
      return '<a class="skip-link" href="#main">' + esc(t.skip) +
        '</a><header class="reference-home-header"><div class="rh-header-inner">' +
        '<a class="rh-brand" href="/" aria-label="' + esc(t.brand) + ' | ' + esc(t.navHome) +
        '"><img src="/assets/logo-mark.svg" width="40" height="40" alt=""><span>' +
        (ar ? 'ثنارة' : 'Thanarah') + '<small>Thanarah · ثنارة</small></span></a>' +
        '<nav class="main-nav rh-nav" id="main-navigation" aria-label="' +
        (ar ? 'التنقل الرئيسي' : 'Main navigation') + '">' +
        nav.map(function (item) {
          return '<a href="' + item[0] + '"' + (item[2] === 'home' ? ' aria-current="page"' : '') +
            '>' + esc(item[1]) + '</a>';
        }).join('') + '</nav><div class="rh-nav-actions">' +
        '<button class="language-button rh-language" type="button" data-language aria-label="' +
        (ar ? 'Switch to English' : 'التبديل إلى العربية') + '">' + esc(t.language) + '</button>' +
        '<a class="rh-signin" href="/customer/">' + (ar ? 'تسجيل الدخول' : 'Sign in') + '</a>' +
        '<a class="rh-start" href="/welcome/">' + (ar ? 'ابدأ الآن' : 'Get started') + '</a>' +
        '<button class="menu-button rh-menu" type="button" aria-expanded="false" aria-controls="main-navigation" aria-label="' +
        (ar ? 'فتح القائمة' : 'Open menu') + '"><span class="menu-glyph" aria-hidden="true"><i></i><i></i></span></button>' +
        '</div></div></header>';
    }
    function footer() {
      return '<footer class="reference-home-footer"><div class="rh-footer-main">' +
        '<div class="rh-footer-brand"><a class="rh-brand" href="/"><img src="/assets/logo-mark.svg" width="40" height="40" alt=""><span>' +
        (ar ? 'ثنارة' : 'Thanarah') + '<small>Thanarah · ثنارة</small></span></a><p>' +
        esc(t.footerSummary) + '</p></div><div class="rh-footer-col"><h2>' +
        (ar ? 'روابط سريعة' : 'Explore') + '</h2><a href="/about/">' + esc(t.navAbout) +
        '</a><a href="/services/">' + esc(t.navServices) + '</a><a href="/packages/">' +
        esc(t.navPackages) + '</a><a href="/why-thanarah/">' + esc(t.navWhy) + '</a></div>' +
        '<div class="rh-footer-col"><h2>' + (ar ? 'الخدمات' : 'Services') +
        '</h2><a href="/services/">' + esc(t.serviceSmart) + '</a><a href="/contact/?topic=website">' +
        esc(t.serviceWebsite) + '</a><a href="/contact/?topic=communications">' +
        esc(t.serviceCommunications) + '</a><a href="/contact/">' + esc(t.navContact) + '</a></div>' +
        '<div class="rh-footer-col"><h2>' + (ar ? 'الشركة' : 'Company') +
        '</h2><a href="/about/">' + esc(t.navAbout) + '</a><a href="/contact/">' +
        esc(t.navContact) + '</a><a href="/customer/">' + (ar ? 'دخول العملاء' : 'Customer sign-in') +
        '</a><a href="/platform/">' + (ar ? 'مساحات عمل الفريق' : 'Team workspaces') + '</a></div>' +
        '<div class="rh-faq"><details id="home-faq"><summary>' +
        (ar ? 'الأسئلة الشائعة' : 'Frequently asked questions') + '</summary><div class="rh-faq-content">' +
        [[t.faq1, t.faq1Body], [t.faq2, t.faq2Body], [t.faq3, t.faq3Body], [t.faq4, t.faq4Body], [t.faq5, t.faq5Body]]
          .map(function (faq) { return '<details><summary>' + esc(faq[0]) + '</summary><p>' + esc(faq[1]) + '</p></details>'; }).join('') +
        '<details><summary>' + esc(t.securityTitle) + '</summary><p>' + esc(t.securityBody) +
        '</p><p>' + esc(t.securityNote) + '</p></details><details><summary>' +
        (ar ? 'ما الذي يشمله الأساس السريري؟' : 'What is included in the clinical foundation?') +
        '</summary><p>' + esc(t.capabilityBody) + '</p><p>' + esc(t.capOne + ': ' + t.capOneBody) +
        '</p><p>' + esc(t.capTwo + ': ' + t.capTwoBody) + '</p><p>' +
        esc(t.capThree + ': ' + t.capThreeBody) + '</p><p>' + esc(t.capFour + ': ' + t.capFourBody) +
        '</p><p>' + esc(t.clinicalNote) + '</p></details><details><summary>' +
        (ar ? 'عن ثنارة ونهجنا' : 'About Thanarah and our approach') + '</summary><p>' +
        esc(t.homeTitle.replace(/<[^>]+>/g, '')) + '</p><p>' +
        esc(t.homeIntro) + '</p><p><strong>' + esc(t.positionTitle) + '</strong></p><p>' +
        esc(t.positionBody) + '</p></details><details><summary>' +
        (ar ? 'طريقة العمل والقيمة' : 'How we work and the value') + '</summary><p>' +
        esc(t.howDesc) + '</p><p>' + esc([t.step1, t.step1Body, t.step2, t.step2Body, t.step3, t.step3Body,
          t.step4, t.step4Body].join(' · ')) + '</p><p>' +
        esc([t.benefit1, t.benefit1Body, t.benefit2, t.benefit2Body, t.benefit3, t.benefit3Body,
          t.benefit4, t.benefit4Body].join(' · ')) + '</p></details>' +
        '<p class="rh-clinical-note">' + (ar ? 'ملاحظة: لا ترسل بيانات مرضى أو معلومات صحية حساسة عبر نموذج التواصل.' :
          'Please do not submit patient details or sensitive health information through the contact form.') +
        '</p></div></details></div></div><div class="rh-footer-bottom"><span>© ' +
        new Date().getFullYear() + ' THANARAH</span><span>' + esc(t.rights) +
        '</span><span class="rh-footer-marks" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div></footer>';
    }
    function home() {
      var solutions = ar ? [
        ['chip', 'المساعد الذكي', 'مساعد ذكي لدعم العيادات', 'قيد التطوير', 'ai'],
        ['globe', 'الموقع الإلكتروني', 'حضور رقمي احترافي للعيادة', 'غير متاح حاليًا', 'website'],
        ['message', 'التواصل الذكي', 'قنوات التواصل والواتساب', 'غير متاح حاليًا', 'communications'],
        ['megaphone', 'التسويق والحملات', 'تواصل أوضح مع جمهورك', 'قيد التقييم', 'general']
      ] : [
        ['chip', 'AI assistant', 'A smarter assistant for clinics', 'In development', 'ai'],
        ['globe', 'Clinic website', 'A considered digital presence', 'Not available yet', 'website'],
        ['message', 'Smart communication', 'Communication and WhatsApp channels', 'Not available yet', 'communications'],
        ['megaphone', 'Marketing & campaigns', 'Clearer outreach to your audience', 'Under assessment', 'general']
      ];
      var principles = ar ? ['سهل في التشغيل والتنفيذ', 'أمان وخصوصية', 'منظومة موحدة', 'دعم مستمر', 'قابلية التوسع'] :
        ['Simple to operate', 'Privacy & security', 'One connected system', 'Ongoing support', 'Room to grow'];
      var heroSlides = [
        {
          src: '/assets/thanarah-reception.webp',
          width: 1400,
          height: 946,
          label: ar ? 'استقبال العيادة الذكي' : 'Smart Clinic Reception',
          alt: ar
            ? 'مشهد تصوري لاستقبال ثنارة بتصميم خشبي ونباتات ومكتب استقبال'
            : 'Conceptual Thanarah reception scene with warm timber, plants and a reception desk',
        },
        {
          src: '/assets/thanarah-devices.webp',
          width: 1400,
          height: 933,
          label: ar ? 'لوحة تحكم العيادة والطبيب' : 'Unified Clinic Workspace',
          alt: ar
            ? 'منظومة ثنارة كلينك الرقمية عبر الحاسوب والهاتف'
            : 'Thanarah Clinic digital workspace across desktop and mobile',
        },
        {
          src: '/assets/home-clinic-scene.webp',
          width: 1200,
          height: 800,
          label: ar ? 'تجربة مريض هادئة ومنظمة' : 'Calm Patient Experience',
          alt: ar
            ? 'بيئة عيادة صحية منظمة مدعومة بمنظومة ثنارة'
            : 'Calm modern healthcare clinic environment powered by Thanarah',
        },
        {
          src: '/assets/home-facade.webp',
          width: 1200,
          height: 800,
          label: ar ? 'حضور رقمي سعودي متكامل' : 'Integrated Saudi Healthcare Presence',
          alt: ar
            ? 'واجهة عيادة طبية حديثة بهوية ثنارة'
            : 'Modern medical center architectural presence with Thanarah',
        },
      ];
      return '<main id="main" class="reference-home-root' + (ar ? ' is-ar' : ' is-en') + '">' +
        '<section class="rh-hero"><div class="rh-hero-photo" data-rh-hero-carousel>' +
        heroSlides
          .map(function (slide, idx) {
            return (
              '<img class="rh-hero-slide' +
              (idx === 0 ? ' is-active' : '') +
              '" src="' +
              slide.src +
              '" width="' +
              slide.width +
              '" height="' +
              slide.height +
              '" ' +
              (idx === 0 ? 'fetchpriority="high" decoding="sync"' : 'loading="eager" decoding="async"') +
              ' alt="' +
              esc(slide.alt) +
              '">'
            );
          })
          .join('') +
        '<div class="rh-hero-stage-ui" aria-label="' +
        (ar ? 'مشاهد ثنارة' : 'Thanarah scenes') +
        '"><span class="rh-hero-stage-label" data-rh-hero-label>' +
        esc(heroSlides[0].label) +
        '</span><div class="rh-hero-dots">' +
        heroSlides
          .map(function (slide, idx) {
            return (
              '<button type="button" class="rh-hero-dot' +
              (idx === 0 ? ' is-active' : '') +
              '" data-rh-slide="' +
              idx +
              '" data-rh-label="' +
              esc(slide.label) +
              '" aria-label="' +
              esc(slide.label) +
              '" aria-pressed="' +
              (idx === 0 ? 'true' : 'false') +
              '"></button>'
            );
          })
          .join('') +
        '</div></div></div><div class="rh-hero-copy"><span class="rh-eyebrow">' +
        (ar ? 'منظومة تقنية متكاملة للرعاية الصحية' : 'An integrated technology ecosystem for healthcare') +
        '</span><h1>' + (ar ? 'ثنارة' : 'Thanarah') + '</h1><h2>' +
        (ar ? 'تشغّل، تنظّم، وتنمّي<br>أعمالك الصحية.' : 'Operate, organise and grow<br>your healthcare practice.') +
        '</h2><p>' + (ar ? 'منصة موحدة لإدارة العيادات والمراكز الطبية، تجمع المواعيد وملفات المرضى والزيارات السريرية والفواتير في مساحة عمل واحدة.' :
          'A unified platform for clinics and medical centres, starting with clinical operations and clarifying what exists today and what needs assessment.') +
        '</p><div class="rh-hero-actions"><a class="rh-pill rh-pill-primary" href="/welcome/">' +
        (ar ? 'ابدأ رحلتك مع ثنارة' : 'Start your Thanarah journey') + '<span aria-hidden="true">←</span></a>' +
        '<a class="rh-pill rh-pill-outline" href="#clinic">' + (ar ? 'شاهد كيف نعمل' : 'See how we work') +
        '<span aria-hidden="true">◉</span></a></div></div></section>' +
        '<section class="rh-benefit-bar" aria-label="' + (ar ? 'مميزات ثنارة' : 'Thanarah benefits') + '">' +
        [[icon('bolt'), ar ? 'تشغيل يومي سلس' : 'Smooth daily operations'], [icon('layers'), ar ? 'حلول متكاملة' : 'Connected solutions'],
          [icon('chart'), ar ? 'دعم النمو والتوسع' : 'Support growth'], [icon('shield'), ar ? 'أمان وخصوصية' : 'Privacy and security']]
          .map(function (x) { return '<div class="rh-benefit-item"><span>' + x[0] + '</span><strong>' + x[1] + '</strong></div>'; }).join('') +
        '</section><section class="rh-clinic" id="clinic"><div class="rh-clinic-image">' +
        '<div class="rh-reel" data-rh-clinic-reel aria-label="' +
        (ar ? 'عرض حي تفاعلي لمنظومة ثنارة كلينك' : 'Interactive walkthrough of Thanarah Clinic') +
        '">' +
        '<div class="rh-reel-topbar">' +
        '<div class="rh-reel-dots" aria-hidden="true"><i></i><i></i><i></i></div>' +
        '<div class="rh-reel-title"><span class="rh-reel-live-dot" aria-hidden="true"></span><span>' +
        (ar ? 'ثنارة كلينك · تحكّم في كل تفصيلة دون تشتيت' : 'Thanarah Clinic · Every detail in one workspace') +
        '</span></div>' +
        '<button type="button" class="rh-reel-toggle" data-rh-reel-toggle aria-pressed="false">' +
        (ar ? 'إيقاف' : 'Pause') +
        '</button>' +
        '</div>' +
        '<div class="rh-reel-banner">' +
        (ar
          ? '<strong>ليه التشتيت بين 5 أنظمة؟</strong><span>المواعيد، المرضى، الزيارات، الفوترة، والذكاء الاصطناعي في شاشة واحدة.</span>'
          : '<strong>Why juggle 5 separate tools?</strong><span>Scheduling, patients, encounters, billing, and AI in one place.</span>') +
        '</div>' +
        '<div class="rh-reel-stage">' +
        '<article class="rh-reel-slide is-active" data-rh-reel-slide="0">' +
        '<div class="rh-reel-mock">' +
        '<div class="rh-mock-head"><div><small>' + (ar ? 'شاشة الاستقبال والجدولة' : 'RECEPTION & SCHEDULING') + '</small><h4>' + (ar ? 'جدول مواعيد اليوم · عيادة الرياض' : 'Today’s Schedule · Riyadh Clinic') + '</h4></div><span class="rh-mock-badge is-live">' + (ar ? 'تحديث لحظي' : 'Live sync') + '</span></div>' +
        '<div class="rh-mock-kpis">' +
        '<div><span>' + (ar ? 'مواعيد اليوم' : 'Today') + '</span><strong>28</strong></div>' +
        '<div><span>' + (ar ? 'في الانتظار' : 'Checked-in') + '</span><strong>6</strong></div>' +
        '<div><span>' + (ar ? 'نسبة الالتزام' : 'Attendance') + '</span><strong>98%</strong></div>' +
        '</div>' +
        '<div class="rh-mock-rows">' +
        '<div class="rh-mock-row"><span class="rh-mock-time">09:30</span><div><b>' + (ar ? 'د. سارة العتيبي · الأسنان' : 'Dr. Sara Alotaibi · Dental') + '</b><small>' + (ar ? 'حجز مؤكد · غرفة 2' : 'Confirmed · Room 2') + '</small></div><em class="is-ok">' + (ar ? 'حضر' : 'Arrived') + '</em></div>' +
        '<div class="rh-mock-row"><span class="rh-mock-time">10:15</span><div><b>' + (ar ? 'د. خالد الحربي · الجلدية' : 'Dr. Khalid Alharbi · Derm') + '</b><small>' + (ar ? 'متابعة علاجية · غرفة 4' : 'Follow-up · Room 4') + '</small></div><em class="is-wait">' + (ar ? 'قيد الكشف' : 'In visit') + '</em></div>' +
        '<div class="rh-mock-row"><span class="rh-mock-time">11:00</span><div><b>' + (ar ? 'د. نورة القحطاني · الباطنية' : 'Dr. Noura Alqahtani · Internal') + '</b><small>' + (ar ? 'موعد جديد · تذكير تلقائي' : 'New visit · Auto reminder') + '</small></div><em>' + (ar ? 'مؤكد' : 'Booked') + '</em></div>' +
        '</div></div></article>' +
        '<article class="rh-reel-slide" data-rh-reel-slide="1">' +
        '<div class="rh-reel-mock">' +
        '<div class="rh-mock-head"><div><small>' + (ar ? 'سجل المرضى الموحّد' : 'UNIFIED PATIENT REGISTRY') + '</small><h4>' + (ar ? 'ملف المريض ومنع التكرار' : 'Patient File & Duplicate Guard') + '</h4></div><span class="rh-mock-badge">' + (ar ? 'معزول للعيادة' : 'Tenant isolated') + '</span></div>' +
        '<div class="rh-mock-rows">' +
        '<div class="rh-mock-row"><span class="rh-mock-time">MRN-1042</span><div><b>' + (ar ? 'ملف مريض موثّق · بوابة المريض مفعّلة' : 'Verified patient file · Portal active') + '</b><small>' + (ar ? 'آخر زيارة قبل 12 يوماً · 3 زيارات مسجّلة' : 'Last visit 12 days ago · 3 visits') + '</small></div><em class="is-ok">' + (ar ? 'نشط' : 'Active') + '</em></div>' +
        '<div class="rh-mock-row"><span class="rh-mock-time">CSV</span><div><b>' + (ar ? 'استيراد بيانات العيادة من النظام السابق' : '1-click migration from legacy systems') + '</b><small>' + (ar ? 'فحص تلقائي للأرقام المكررة قبل الحفظ' : 'Automatic duplicate screening before import') + '</small></div><em class="is-wait">' + (ar ? 'جاهز' : 'Ready') + '</em></div>' +
        '<div class="rh-mock-row"><span class="rh-mock-time">OTP</span><div><b>' + (ar ? 'تحقق آمن لفواتير المريض ومواعيده' : 'Verified patient billing & visits') + '</b><small>' + (ar ? 'صلاحيات دقيقة تفصل السجل السريري عن الاستقبال' : 'Role-scoped clinical & reception access') + '</small></div><em class="is-ok">' + (ar ? 'محمي' : 'Secured') + '</em></div>' +
        '</div></div></article>' +
        '<article class="rh-reel-slide" data-rh-reel-slide="2">' +
        '<div class="rh-reel-mock">' +
        '<div class="rh-mock-head"><div><small>' + (ar ? 'مساحة الطبيب والزيارة السريرية' : 'DOCTOR ENCOUNTER COCKPIT') + '</small><h4>' + (ar ? 'توثيق الزيارة والوصفة والفاتورة بخطوة واحدة' : 'Notes, Prescription & Billing in One Flow') + '</h4></div><span class="rh-mock-badge is-live">' + (ar ? 'مسار موحّد' : 'Single flow') + '</span></div>' +
        '<div class="rh-mock-kpis">' +
        '<div><span>' + (ar ? 'العلامات الحيوية' : 'Vitals') + '</span><strong>120/80</strong></div>' +
        '<div><span>' + (ar ? 'حالة الزيارة' : 'Status') + '</span><strong>' + (ar ? 'مكتملة' : 'Closed') + '</strong></div>' +
        '<div><span>' + (ar ? 'فاتورة ضريبية' : 'VAT 15%') + '</span><strong>' + (ar ? 'صادرة' : 'Issued') + '</strong></div>' +
        '</div>' +
        '<div class="rh-mock-rows">' +
        '<div class="rh-mock-row"><span class="rh-mock-time">01</span><div><b>' + (ar ? 'التشخيص والملاحظات السريرية المحفوظة بأمان' : 'Diagnosis & immutable clinical notes') + '</b><small>' + (ar ? 'سجل تدقيق كامل لكل تعديل وصلاحية طبيب' : 'Full audit trail per clinician action') + '</small></div><em class="is-ok">✓</em></div>' +
        '<div class="rh-mock-row"><span class="rh-mock-time">02</span><div><b>' + (ar ? 'إصدار الفاتورة ومطابقة التحويل البنكي' : 'Invoice issuance & transfer verification') + '</b><small>' + (ar ? 'تظهر تلقائياً في بوابة المريض والتقارير المالية' : 'Synced to patient portal & finance ledger') + '</small></div><em class="is-ok">✓</em></div>' +
        '</div></div></article>' +
        '<article class="rh-reel-slide" data-rh-reel-slide="3">' +
        '<div class="rh-reel-mock">' +
        '<div class="rh-mock-head"><div><small>' + (ar ? 'الذكاء الاصطناعي والاتصالات والموقع' : 'AI, VOICE & CLINIC WEBSITE') + '</small><h4>' + (ar ? 'مساعدون أذكياء + استقبال صوتي + موقع لعيادتك' : '4 AI Assistants + Voice Reception + Website') + '</h4></div><span class="rh-mock-badge">' + (ar ? 'منظومة واحدة' : 'All-in-one') + '</span></div>' +
        '<div class="rh-mock-rows">' +
        '<div class="rh-mock-row"><span class="rh-mock-time">AI</span><div><b>' + (ar ? '4 مساعدين بقاعدة معرفة معزولة لكل عيادة' : '4 tenant-isolated knowledge assistants') + '</b><small>' + (ar ? 'المريض · العيادة · الدعم الفني · مدير الحساب' : 'Patient · Clinic · Tech Support · Account') + '</small></div><em class="is-ok">' + (ar ? 'معزول' : 'Isolated') + '</em></div>' +
        '<div class="rh-mock-row"><span class="rh-mock-time">CALL</span><div><b>' + (ar ? 'موظف استقبال صوتي باللهجة السعودية' : 'Saudi Arabic AI Voice Receptionist') + '</b><small>' + (ar ? 'رد على استفسارات الحجز والتحويل التلقائي للاستقبال' : 'Booking intake & instant human handoff') + '</small></div><em class="is-wait">' + (ar ? 'تفاعلي' : 'Active') + '</em></div>' +
        '<div class="rh-mock-row"><span class="rh-mock-time">WEB</span><div><b>' + (ar ? 'منشئ موقع العيادة الإلكتروني' : 'Dedicated Clinic Website Builder') + '</b><small>' + (ar ? 'استيراد تلقائي للخدمات والفروع ونشر فوري' : 'Auto-import services & instant publishing') + '</small></div><em class="is-ok">' + (ar ? 'متكامل' : 'Ready') + '</em></div>' +
        '</div></div></article>' +
        '<article class="rh-reel-slide rh-reel-slide-devices" data-rh-reel-slide="4">' +
        '<img src="/assets/thanarah-devices.webp" width="1400" height="933" loading="eager" decoding="sync" alt="' +
        (ar ? 'منظومة ثنارة كلينك تعمل بانسيابية على الحاسوب والجوال' :
          'Thanarah Clinic running seamlessly across desktop and mobile devices') + '">' +
        '<div class="rh-reel-device-caption">' +
        (ar ? 'حاسوب · تابلت · جوال — تجربة متسقة أينما كنت' : 'Desktop · Tablet · Mobile — seamless everywhere') +
        '</div></article>' +
        '</div>' +
        '<div class="rh-reel-tabs" role="tablist" aria-label="' + (ar ? 'أقسام النظام' : 'System modules') + '">' +
        [
          ar ? 'المواعيد' : 'Appointments',
          ar ? 'المرضى' : 'Patients',
          ar ? 'الزيارات والفوترة' : 'Visits & Billing',
          ar ? 'الذكاء والاتصال' : 'AI & Calling',
          ar ? 'الجوال والويب' : 'Web & Mobile',
        ]
          .map(function (label, idx) {
            return (
              '<button type="button" class="rh-reel-tab' +
              (idx === 0 ? ' is-active' : '') +
              '" data-rh-reel-tab="' +
              idx +
              '" aria-selected="' +
              (idx === 0 ? 'true' : 'false') +
              '"><span>' +
              label +
              '</span><i class="rh-reel-progress" aria-hidden="true"></i></button>'
            );
          })
          .join('') +
        '</div>' +
        '</div>' +
        '</div><div class="rh-clinic-copy">' +
        '<span class="rh-eyebrow">' + (ar ? 'المنظومة الأساسية' : 'THE CLINICAL FOUNDATION') + '</span><h2>' +
        (ar ? 'ثنارة كلينك' : 'Thanarah Clinic') + '</h2><p>' +
        (ar ? 'نظام متكامل لإدارة العيادات والمراكز الطبية، من المرضى والمواعيد إلى الزيارات السريرية والأدوار.' :
          'A connected system for clinics and medical centres, from patients and appointments to clinical encounters and user roles.') +
        '</p><div class="rh-clinic-features"><span>' + icon('people') + (ar ? 'إدارة المرضى' : 'Patient management') +
        '</span><span>' + icon('calendar') + (ar ? 'تنظيم المواعيد' : 'Appointments') + '</span><span>' +
        icon('document') + (ar ? 'الزيارات السريرية' : 'Clinical encounters') + '</span><span>' + icon('shield') +
        (ar ? 'الأدوار والصلاحيات' : 'Roles & permissions') + '</span></div><a class="rh-pill rh-pill-primary" href="/services/">' +
        (ar ? 'اكتشف ثنارة كلينك' : 'Explore Thanarah Clinic') + '<span aria-hidden="true">←</span></a>' +
        '<small class="rh-image-caption">' + (ar ? 'مشهد تصوري من المرجع التصميمي؛ لا يعرض واجهة تشغيل فعلية.' :
          'Conceptual reference scene; not a live product interface.') + '</small></div></section>' +
        '<section class="rh-solutions"><header class="rh-section-heading"><span class="rh-eyebrow">' +
        (ar ? 'حلول ثنارة' : 'THANARAH SOLUTIONS') + '</span><h2>' +
        (ar ? 'أكثر من إدارة عيادة، منظومة متكاملة للنمو' : 'More than clinic operations, a connected ecosystem for growth') +
        '</h2></header><div class="rh-solution-grid">' + solutions.map(function (solution) {
          return '<a class="rh-solution-card" href="/contact/?topic=' + encodeURIComponent(solution[4]) +
            '"><span class="rh-solution-icon">' + icon(solution[0]) + '</span><span class="rh-solution-title">' +
            solution[1] + '</span><span class="rh-solution-description">' + solution[2] +
            '</span><span class="rh-status">' + solution[3] + '</span><span class="rh-card-arrow" aria-hidden="true">←</span></a>';
        }).join('') + '</div><p class="rh-status-note">' +
        (ar ? 'هذه المجالات قيد التطوير أو التقييم، وليست خدمات متاحة حاليًا. تواصل معنا لمناقشة الاحتياج.' :
          'These areas are in development or assessment, not currently available services. Contact us to discuss a need.') +
        '</p></section><section class="rh-packages" id="plans"><div class="rh-package-curve"></div><div class="rh-packages-inner">' +
        '<span class="rh-eyebrow">' + (ar ? 'الباقات' : 'PACKAGES') + '</span><h2>' +
        (ar ? 'اختر الباقة المناسبة لعملك' : 'Choose a package for your practice') + '</h2><p>' +
        (ar ? 'باقات مرنة تناسب احتياجات العيادات والمراكز الطبية.' :
          'Flexible packages for the needs of clinics and medical centres.') + '</p><div class="rh-package-grid" id="home-packages" aria-live="polite"><div class="rh-package-loading"></div><div class="rh-package-loading"></div><div class="rh-package-loading"></div></div><small>' + (ar ? 'النطاق والتسعير عبر عرض سعر بعد مناقشة الاحتياج.' :
          'Scope and pricing are quote-based after discussing your needs.') + '</small></div></section>' +
        '<section class="rh-why"><div class="rh-why-content"><span class="rh-eyebrow">' +
        (ar ? 'لماذا ثنارة؟' : 'WHY THANARAH') + '</span><h2>' +
        (ar ? 'قيمة حقيقية لقطاع صحي أكثر تطورًا' : 'Meaningful value for a more connected healthcare sector') +
        '</h2><div class="rh-principles">' + principles.map(function (text, index) {
          var names = ['people', 'layers', 'shield', 'bolt', 'chart'];
          return '<div><span>' + icon(names[index]) + '</span><strong>' + text + '</strong></div>';
        }).join('') + '</div></div></section><section class="rh-cta"><div class="rh-cta-copy"><span class="rh-eyebrow">' +
        (ar ? 'خطوتك القادمة' : 'YOUR NEXT STEP') + '</span><h2>' +
        (ar ? 'ابدأ الآن، وطوّر تجربة الرعاية في عيادتك.' : 'Start today. Build a better care experience.') +
        '</h2><p>' + (ar ? 'انضم إلى ثنارة واستفد من منظومة متكاملة تدعم نمو منشأتك.' :
          'Talk with Thanarah about a connected foundation for your practice.') + '</p></div><a class="rh-pill rh-cta-button" href="/welcome/">' +
        (ar ? 'ابدأ الآن' : 'Get started') + '<span aria-hidden="true">←</span></a><div class="rh-chair">' +
        '<img src="/assets/home-chair.webp" width="266" height="196" loading="lazy" decoding="async" alt="' +
        (ar ? 'مشهد تصوري لكرسي عيادة ضمن مساحة رعاية صحية' : 'Conceptual clinical chair in a healthcare space') +
        '"></div></section><section class="rh-home-faq" aria-labelledby="home-faq-heading"><h2 id="home-faq-heading">' +
        (ar ? 'الأسئلة الشائعة' : 'Frequently asked questions') + '</h2>' +
        [[t.faq1, t.faq1Body], [t.faq2, t.faq2Body], [t.faq3, t.faq3Body], [t.faq4, t.faq4Body], [t.faq5, t.faq5Body],
          [t.securityTitle, t.securityBody + ' ' + t.securityNote],
          [ar ? 'ما الذي يشمله الأساس السريري؟' : 'What is included in the clinical foundation?',
            t.capabilityBody + ' ' + t.capOne + ': ' + t.capOneBody + ' ' + t.capTwo + ': ' + t.capTwoBody +
            ' ' + t.capThree + ': ' + t.capThreeBody + ' ' + t.capFour + ': ' + t.capFourBody + ' ' + t.clinicalNote]]
          .map(function (faq) { return '<details><summary>' + esc(faq[0]) + '</summary><p>' + esc(faq[1]) + '</p></details>'; }).join('') +
        '</section></main>';
    }
    function packageCard(pack, catalog) {
      var code = pack[0];
      var item = catalog && catalog.packages && catalog.packages.find(function (entry) {
        return entry.code === code && entry.published === true;
      });
      var enDefaults = {
        Lite: {
          description: 'Essential clinic suite for patient records, appointment scheduling, and daily clinical visits.',
          features: [
            'Patient records, scheduling & clinical encounters',
            'Role-based staff & doctor access control',
            'Clinic invoicing & bank-transfer tracking',
          ],
        },
        Pro: {
          description: 'Expanded suite for multi-branch clinics and medical centers with patient portal and website.',
          features: [
            'Everything in Lite',
            'Multi-branch, facility & specialty management',
            'Verified patient portal & clinic website builder',
          ],
        },
        Customize: {
          description: 'Tailored healthcare architecture built around specialized medical groups and enterprise workflows.',
          features: [
            'Custom operational scope per facility',
            'Dedicated technical project & integrations',
          ],
        },
      };
      var hasArabic = function (text) { return /[\u0600-\u06FF]/.test(String(text || '')); };
      var rawDescription = item && item.description ? String(item.description) : '';
      var description = (!ar && rawDescription && hasArabic(rawDescription) && enDefaults[code])
        ? esc(enDefaults[code].description)
        : (rawDescription ? esc(rawDescription) : esc(t.unconfirmed));
      var rawFeatures = item && Array.isArray(item.features) ? item.features : [];
      var features = (!ar && rawFeatures.some(hasArabic) && enDefaults[code])
        ? enDefaults[code].features
        : rawFeatures;
      var price = item && item.priceMinor !== null && item.priceMinor !== undefined
        ? packagePrice(item.priceMinor)
        : null;
      var priceLabel = String((catalog && catalog.termsText) || '').includes('تجريبي')
        ? t.demoPriceLabel
        : t.publishedPriceLabel;
      var orderOpen = catalog && catalog.ordersOpen === true;
      var actionUrl = orderOpen
        ? '/customer/?package=' + encodeURIComponent(code)
        : '/contact/?package=' + encodeURIComponent(code);
      var actionLabel = orderOpen
        ? (ar ? 'ابدأ طلب الباقة' : 'Start this package')
        : (code === 'Customize' ? (ar ? 'ناقش احتياجك' : 'Discuss your needs') :
          (ar ? 'اطلب الباقة' : 'Discuss this package'));
      return '<article class="rh-package-card' + (code === 'Pro' ? ' rh-package-pro' : '') +
        '"><span class="rh-package-icon">' + icon(code === 'Lite' ? 'bolt' : code === 'Pro' ? 'layers' : 'compass') +
        '</span><h3 dir="ltr">' + code + '</h3><strong class="rh-package-code">' + pack[1] + '</strong><p>' +
        description + '</p>' + (price ? '<strong class="rh-package-price">' + esc(priceLabel) + ' · ' +
        price + '</strong>' : '') + (features.length ? '<ul>' + features.map(function (feature) {
          return '<li>' + esc(feature) + '</li>';
        }).join('') + '</ul>' : '') + '<a href="' + esc(actionUrl) + '">' +
        esc(actionLabel) + '<span aria-hidden="true">←</span></a></article>';
    }
    function packages(data) {
      var labels = ar ? {
        Customize: ['مخصصة', 'حل مصمم حسب احتياجاتك'],
        Pro: ['احترافية', 'مزايا متقدمة لاحتياجات أكبر'],
        Lite: ['أساسية', 'كل ما تحتاجه لبدء إدارة عيادتك']
      } : {
        Customize: ['Custom', 'A scope shaped around your needs'],
        Pro: ['Professional', 'More room for growing practices'],
        Lite: ['Essential', 'A clear place to begin']
      };
      return ['Customize', 'Pro', 'Lite'].map(function (code) {
        return packageCard([code, labels[code][0], labels[code][1]], data);
      }).join('');
    }
    function packageFallback() {
      return packages({ packages: [] });
    }
    return { header: header, footer: footer, home: home, packages: packages, packageFallback: packageFallback };
  }
  var heroTimer = null;
  function initHeroCarousel() {
    if (heroTimer) {
      root.clearInterval(heroTimer);
      heroTimer = null;
    }
    var stage = root.document && root.document.querySelector('[data-rh-hero-carousel]');
    if (!stage || stage.dataset.rhBound === 'true') return;
    var slides = stage.querySelectorAll('.rh-hero-slide');
    var dots = stage.querySelectorAll('[data-rh-slide]');
    var labelEl = stage.querySelector('[data-rh-hero-label]');
    if (slides.length < 2) return;
    stage.dataset.rhBound = 'true';
    var current = 0;
    var paused = false;
    function show(index) {
      current = (index + slides.length) % slides.length;
      for (var i = 0; i < slides.length; i += 1) {
        slides[i].classList.toggle('is-active', i === current);
      }
      for (var j = 0; j < dots.length; j += 1) {
        var active = j === current;
        dots[j].classList.toggle('is-active', active);
        dots[j].setAttribute('aria-pressed', active ? 'true' : 'false');
        if (active && labelEl && dots[j].dataset.rhLabel) {
          labelEl.textContent = dots[j].dataset.rhLabel;
        }
      }
    }
    stage.addEventListener('click', function (event) {
      var dot = event.target && event.target.closest ? event.target.closest('[data-rh-slide]') : null;
      if (!dot) return;
      show(Number(dot.dataset.rhSlide || 0));
    });
    stage.addEventListener('mouseenter', function () { paused = true; });
    stage.addEventListener('mouseleave', function () { paused = false; });
    var reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      heroTimer = root.setInterval(function () {
        if (!stage.isConnected) {
          root.clearInterval(heroTimer);
          heroTimer = null;
          return;
        }
        if (!paused) show(current + 1);
      }, 4500);
    }
  }
  var clinicReelTimer = null;
  function initClinicReel() {
    if (clinicReelTimer) {
      root.clearInterval(clinicReelTimer);
      clinicReelTimer = null;
    }
    var reel = root.document && root.document.querySelector('[data-rh-clinic-reel]');
    if (!reel || reel.dataset.rhReelBound === 'true') return;
    var slides = reel.querySelectorAll('[data-rh-reel-slide]');
    var tabs = reel.querySelectorAll('[data-rh-reel-tab]');
    var toggle = reel.querySelector('[data-rh-reel-toggle]');
    if (slides.length < 2) return;
    reel.dataset.rhReelBound = 'true';
    var current = 0;
    var paused = false;
    var hoverPaused = false;
    function show(index) {
      current = (index + slides.length) % slides.length;
      for (var i = 0; i < slides.length; i += 1) {
        slides[i].classList.toggle('is-active', i === current);
      }
      for (var j = 0; j < tabs.length; j += 1) {
        var active = j === current;
        tabs[j].classList.toggle('is-active', active);
        tabs[j].setAttribute('aria-selected', active ? 'true' : 'false');
      }
    }
    reel.addEventListener('click', function (event) {
      var tab = event.target && event.target.closest ? event.target.closest('[data-rh-reel-tab]') : null;
      if (tab) {
        show(Number(tab.dataset.rhReelTab || 0));
        return;
      }
      var btn = event.target && event.target.closest ? event.target.closest('[data-rh-reel-toggle]') : null;
      if (btn) {
        paused = !paused;
        reel.classList.toggle('is-paused', paused);
        btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
        var isAr = root.document.documentElement.lang !== 'en';
        btn.textContent = paused ? (isAr ? 'تشغيل' : 'Play') : (isAr ? 'إيقاف' : 'Pause');
      }
    });
    reel.addEventListener('mouseenter', function () { hoverPaused = true; reel.classList.add('is-hover'); });
    reel.addEventListener('mouseleave', function () { hoverPaused = false; reel.classList.remove('is-hover'); });
    var reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      clinicReelTimer = root.setInterval(function () {
        if (!reel.isConnected) {
          root.clearInterval(clinicReelTimer);
          clinicReelTimer = null;
          return;
        }
        if (!paused && !hoverPaused) show(current + 1);
      }, 3800);
    }
  }
  if (root.document && typeof root.MutationObserver === 'function') {
    var obs = new root.MutationObserver(function () {
      var stage = root.document.querySelector('[data-rh-hero-carousel]');
      if (stage && stage.dataset.rhBound !== 'true') initHeroCarousel();
      var reel = root.document.querySelector('[data-rh-clinic-reel]');
      if (reel && reel.dataset.rhReelBound !== 'true') initClinicReel();
    });
    root.document.addEventListener('DOMContentLoaded', function () {
      initHeroCarousel();
      initClinicReel();
      var appEl = root.document.getElementById('app');
      if (appEl) obs.observe(appEl, { childList: true, subtree: true });
    });
  }
  root.ThanarahReferenceHome = create;
})(window);
