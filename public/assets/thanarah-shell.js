(function (root, document) {
  'use strict';

  if (!document || document.querySelector('[data-thanarah-shell]')) return;

  // Browser and touch icons use the same supplied symbol as every in-page logo.
  // A versioned URL also refreshes favicons browsers may cache independently.
  var brandVersion = '?v=owner-symbol';
  document.querySelectorAll('link[rel~="icon"]').forEach(function (link) {
    link.href = '/assets/thanarah-icon-32.png' + brandVersion;
    link.type = 'image/png';
    link.sizes = '32x32';
  });
  [
    ['icon', '/assets/thanarah-icon-16.png', '16x16'],
    ['icon', '/assets/thanarah-icon-192.png', '192x192'],
    ['apple-touch-icon', '/assets/thanarah-icon-180.png', '180x180']
  ].forEach(function (item) {
    var link = document.createElement('link');
    link.rel = item[0]; link.href = item[1] + brandVersion; link.sizes = item[2];
    if (item[0] === 'icon') link.type = 'image/png';
    document.head.appendChild(link);
  });

  var publicLocaleKey = 'thanarah.public-locale';
  var workspaceLocaleKey = 'thanarah.ui-language';
  var path = (root.location.pathname.replace(/\/+$/, '') || '/');
  var customerPage = path === '/customer';
  var platformSetupPage = path === '/platform-setup';
  var language = 'ar';
  var authenticatedAudience = '';
  var publicRoutes = [
    '/', '/welcome', '/site', '/about', '/services', '/packages', '/why-thanarah', '/contact'
  ];
  var isPublicPage = publicRoutes.indexOf(path) !== -1;
  var authStatus = isPublicPage ? 'checking' : 'guest';
  var companyApiLoad = null;
  var staffRoutes = [
    '/platform', '/platform-saas', '/platform-setup', '/clinic-setup',
    '/doctor-setup', '/team-setup', '/catalog-setup', '/customer-admin',
    '/company', '/ai-admin', '/appointments', '/patients', '/encounters',
    '/clinical-work', '/health-os', '/finance', '/communications', '/website-inquiries', '/website-builder', '/studio'
  ];
  var isStaffRoute = staffRoutes.indexOf(path) !== -1;
  var tenantWorkspaceRoutes = [
    '/clinic-setup', '/doctor-setup', '/team-setup', '/catalog-setup',
    '/appointments', '/patients', '/encounters', '/clinical-work', '/health-os',
    '/finance', '/communications', '/ai-admin', '/website-builder', '/studio'
  ];
  var isTenantWorkspaceRoute = tenantWorkspaceRoutes.indexOf(path) !== -1;
  if (document.body && document.body.classList) {
    if (isStaffRoute) document.body.classList.add('thanarah-workspace-route');
    if (isTenantWorkspaceRoute) document.body.classList.add('thanarah-tenant-workspace');
  }
  var pageNames = {
    '/': ['الرئيسية', 'Home'],
    '/welcome': ['الرئيسية', 'Home'],
    '/site': ['الرئيسية', 'Home'],
    '/about': ['من نحن', 'About'],
    '/services': ['الخدمات', 'Services'],
    '/packages': ['الباقات', 'Packages'],
    '/why-thanarah': ['لماذا ثنارة', 'Why Thanarah'],
    '/contact': ['التواصل', 'Contact'],
    '/customer': ['مساحة العميل', 'Customer workspace'],
    '/platform': ['مساحات العمل', 'Workspaces'],
    '/platform-saas': ['اشتراكات المنصة', 'Platform subscriptions'],
    '/platform-setup': ['إعداد المنصة', 'Platform setup'],
    '/clinic-setup': ['إعداد العيادة', 'Clinic setup'],
    '/doctor-setup': ['الأطباء والخدمات', 'Doctors and services'],
    '/team-setup': ['الفريق والصلاحيات', 'Team and access'],
    '/catalog-setup': ['كتالوج الخدمات', 'Service catalog'],
    '/customer-admin': ['مكتب خدمة العيادات', 'Clinic service desk'],
    '/company': ['عمليات الشركة', 'Company operations'],
    '/website-inquiries': ['استفسارات الموقع', 'Website inquiries'],
    '/website-builder': ['محرر موقع العيادة', 'Clinic website builder'],
    '/studio': ['المتاجر وبناء الأنظمة', 'Stores & systems studio'],
    '/ai-admin': ['إدارة الذكاء الاصطناعي', 'AI administration'],
    '/appointments': ['المواعيد', 'Appointments'],
    '/patients': ['المرضى', 'Patients'],
    '/encounters': ['الزيارات الطبية', 'Encounters'],
    '/clinical-work': ['الطلبات الطبية', 'Clinical work'],
    '/health-os': ['ثنارة Health OS', 'Health OS'],
    '/finance': ['المالية', 'Finance'],
    '/communications': ['التواصل', 'Communications']
  };

  function readLanguage() {
    try {
      var isPublicSite = path === '/' || path === '/welcome' || path === '/site' ||
        ['/about', '/contact', '/packages', '/services', '/why-thanarah'].indexOf(path) !== -1;
      var preferredKey = isPublicSite ? publicLocaleKey : workspaceLocaleKey;
      var fallbackKey = isPublicSite ? workspaceLocaleKey : publicLocaleKey;
      var value = root.localStorage.getItem(preferredKey) || root.localStorage.getItem(fallbackKey);
      return value === 'en' ? 'en' : 'ar';
    } catch (_) {
      return document.documentElement.lang === 'en' ? 'en' : 'ar';
    }
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function navItems(ar) {
    // Staff tools own their navigation. A second global menu mixed company,
    // platform, and clinic links unrelated to the current role.
    if (isStaffRoute) return [];
    if (customerPage) {
      return [
        ['/customer/', ar ? 'طلباتي' : 'My requests', 'customer'],
        ['/packages/', ar ? 'الباقات' : 'Packages', 'packages'],
        ['/contact/', ar ? 'الدعم والتواصل' : 'Support', 'contact'],
        ['/', ar ? 'الرئيسية' : 'Home', 'home']
      ];
    }
    return [
      ['/', ar ? 'الرئيسية' : 'Home', 'home'],
      ['/about/', ar ? 'من نحن' : 'About', 'about'],
      ['/services/', ar ? 'الخدمات' : 'Services', 'services'],
      ['/packages/', ar ? 'الباقات' : 'Packages', 'packages'],
      ['/contact/', ar ? 'تواصل معنا' : 'Contact', 'contact']
    ];
  }

  function workspaceDestination(audience) {
    return ({
      platform: '/platform-setup/',
      staff: '/company/',
      tenant: '/appointments/',
      customer: '/customer/'
    })[audience] || '/customer/';
  }

  function workspaceLabel(audience, ar) {
    var labels = {
      platform: ar ? 'لوحة المنصة' : 'Platform dashboard',
      staff: ar ? 'لوحة الشركة' : 'Company dashboard',
      tenant: ar ? 'لوحة العيادة' : 'Clinic workspace',
      customer: ar ? 'مساحة العميل' : 'Customer workspace'
    };
    return labels[audience] || labels.customer;
  }

  function isProtectedWorkspaceAudience() {
    return authenticatedAudience === 'platform' ||
      authenticatedAudience === 'staff' ||
      authenticatedAudience === 'tenant';
  }

  function authControlsMarkup(ar) {
    if (customerPage && !authenticatedAudience && authStatus === 'guest') return '';
    if (authStatus === 'checking') {
      return '<span class="thanarah-shell-auth-status" role="status" aria-live="polite">' +
        (ar ? 'جارٍ التحقق من الجلسة…' : 'Checking your session…') + '</span>';
    }
    if (authStatus === 'unavailable') {
      return '<span class="thanarah-shell-auth-status" role="status">' +
        (ar ? 'تعذر التحقق من الجلسة' : 'Could not verify your session') + '</span>' +
        '<button class="thanarah-shell-action" type="button" data-session-retry>' +
        (ar ? 'إعادة المحاولة' : 'Try again') + '</button>';
    }
    if (authenticatedAudience) {
      return (customerPage && authenticatedAudience === 'customer' ? '' :
        '<a class="thanarah-shell-action thanarah-shell-action-primary" data-authenticated-workspace href="' +
        workspaceDestination(authenticatedAudience) + '">' +
        workspaceLabel(authenticatedAudience, ar) + '</a>') +
        '<button class="thanarah-shell-action" type="button" data-session-logout>' +
        (ar ? 'خروج' : 'Sign out') + '</button>';
    }
    if (isStaffRoute) {
      return '<button class="thanarah-shell-action thanarah-shell-action-primary" type="button" data-thanarah-auth="login" data-auth-audience="staff">' +
        (ar ? 'دخول' : 'Sign in') + '</button>';
    }
    return '<button class="thanarah-shell-action" type="button" aria-label="' +
      (ar ? 'تسجيل الدخول' : 'Sign in') + '" data-thanarah-auth="login" data-auth-audience="customer">' +
      (ar ? 'دخول' : 'Sign in') + '</button>' +
      '<button class="thanarah-shell-action thanarah-shell-action-primary" type="button" data-thanarah-auth="register" data-auth-audience="customer">' +
      (ar ? 'إنشاء حساب' : 'Create account') + '</button>';
  }

  function activeNav(item) {
    var key = item[2];
    if (key === 'workspace') return path === '/platform';
    if (key === 'customer-admin') return path === '/customer-admin';
    if (key === 'company') return path === '/company';
    if (key === 'website-inquiries') return path === '/website-inquiries';
    if (key === 'home') return path === '/' || path === '/welcome' || path === '/site';
    if (key === 'platform') return isStaffRoute && path !== '/customer-admin';
    if (key === 'customer') return path === '/customer' || path === '/customer-admin';
    return path === '/' + key || path.indexOf('/' + key + '/') === 0;
  }

  function pageName(ar) {
    var labels = pageNames[path];
    if (!labels && isStaffRoute) return ar ? 'مساحة الفريق' : 'Team workspace';
    return labels ? labels[ar ? 0 : 1] : (ar ? 'ثنارة' : 'Thanarah');
  }

  function languageControl(ar, extraClass) {
    var languageClass = 'thanarah-shell-language-wrap' + (extraClass ? ' ' + extraClass : '');
    return '<div class="' + languageClass + '"><button class="thanarah-shell-language" type="button" ' +
      'data-locale-toggle aria-expanded="false" aria-controls="thanarah-shell-language-menu" lang="' +
      (ar ? 'ar' : 'en') + '" aria-label="' +
      (ar ? 'اختيار اللغة، الحالية العربية' : 'Choose language, currently English') + '">' +
      '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.25"></circle>' +
      '<path d="M2.9 10h14.2M10 2.75c1.8 1.95 2.7 4.37 2.7 7.25s-.9 5.3-2.7 7.25C8.2 15.3 7.3 12.88 7.3 10s.9-5.3 2.7-7.25Z"></path></svg>' +
      '<span class="thanarah-shell-language-label" lang="' + (ar ? 'ar' : 'en') + '">' +
      (ar ? 'العربية' : 'English') + '</span><span class="thanarah-shell-language-chevron" aria-hidden="true">⌄</span></button>' +
      '<div class="thanarah-shell-language-menu" id="thanarah-shell-language-menu" data-locale-skip role="group" aria-label="' +
      (ar ? 'اختيار اللغة' : 'Choose language') + '" hidden>' +
      '<button type="button" data-locale-choice="ar" lang="ar" dir="rtl" aria-pressed="' + String(ar) +
      '"><span>العربية</span></button><button type="button" data-locale-choice="en" lang="en" dir="ltr" aria-pressed="' +
      String(!ar) + '"><span>English</span></button></div></div>';
  }

  function ensureCustomerLanguageControl() {
    if (!customerPage) return;
    var actions = document.querySelector('#app .appbar-inner > div:last-child');
    var authMain = document.querySelector('#app .auth-main');
    var authDialog = document.querySelector('.thanarah-auth');
    var authHead = authDialog
      ? authDialog.querySelector('.ta-head')
      : document.querySelector('.thanarah-auth .ta-head');
    if (authDialog && authDialog.dataset && !authDialog.dataset.customerLanguageBound) {
      authDialog.dataset.customerLanguageBound = 'true';
      authDialog.addEventListener('close', ensureCustomerLanguageControl);
    }
    var authOpen = Boolean(authDialog && authDialog.open);
    var control = document.querySelector('.thanarah-customer-language');
    if (!control) {
      var controlHost = document.createElement('div');
      controlHost.innerHTML = languageControl(language === 'ar');
      control = controlHost.firstElementChild;
      if (!control) return;
      control.classList.add('thanarah-customer-language');
    }
    var utility = document.querySelector('.thanarah-customer-language-utility');
    if (authOpen && authHead) {
      if (control.parentElement !== authHead) {
        authHead.insertBefore(control, authHead.querySelector('.ta-close'));
      }
    } else if (actions) {
      if (control.parentElement !== actions) actions.insertBefore(control, actions.firstChild);
    } else if (authMain) {
      if (control.parentElement !== authMain) authMain.insertBefore(control, authMain.firstChild);
    } else if (authHead) {
      if (control.parentElement !== authHead) {
        authHead.insertBefore(control, authHead.querySelector('.ta-close'));
      }
    } else if (document.body) {
      if (!utility) {
        utility = document.createElement('header');
        utility.className = 'thanarah-shell thanarah-shell-header thanarah-customer-language-utility';
        utility.innerHTML = '<div class="thanarah-shell-inner"></div>';
        document.body.insertBefore(utility, document.body.firstChild);
      }
      var utilityContent = utility.querySelector('.thanarah-shell-inner');
      if (utilityContent && control.parentElement !== utilityContent) {
        utilityContent.appendChild(control);
      }
      return;
    }
    if (utility) utility.remove();
  }

  function ensureTenantLanguageControl() {
    if (!isTenantWorkspaceRoute || !document.body) return;
    var targetSelectors = [
      '#app .main-area > .topbar .top-actions',
      '#app .topbar .top-actions',
      '#app .ai-topbar .ai-top-actions',
      '#app .topbar .topbar-right',
      '#app .appbar-inner > div:last-child',
      '#app .cw-topbar .cw-top-actions',
      '#app .encounter-header .encounter-actions',
      '#app .cw-heading-actions',
      '#app .main-area > .topbar',
      '#app .encounter-header',
      '#app .cw-heading'
    ];
    var target = null;
    for (var i = 0; i < targetSelectors.length && !target; i += 1) {
      target = document.querySelector(targetSelectors[i]);
    }
    if (!target) return;
    var control = document.querySelector(
      '.thanarah-shell-header-workspace .thanarah-shell-language-wrap, ' +
      '.thanarah-shell-language-wrap:not(.thanarah-customer-language)'
    );
    if (!control) {
      var controlHost = document.createElement('div');
      controlHost.innerHTML = languageControl(language === 'ar');
      control = controlHost.firstElementChild;
    }
    if (!control) return;
    var skip = document.querySelector('.thanarah-shell-header-workspace .thanarah-shell-skip');
    if (skip && skip.parentElement !== target) target.insertBefore(skip, target.firstChild);
    if (control.parentElement !== target) {
      target.insertBefore(control, skip && skip.parentElement === target ? skip.nextSibling : target.firstChild);
    }
    var primaryLanguageToggle = control.querySelector('[data-locale-toggle]');
    if (primaryLanguageToggle) {
      Array.prototype.forEach.call(target.querySelectorAll('[data-locale-toggle]'), function (candidate) {
        if (candidate === primaryLanguageToggle) return;
        var duplicateWrap = candidate.closest('.thanarah-shell-language-wrap');
        if (duplicateWrap && duplicateWrap !== control) duplicateWrap.remove();
        else candidate.remove();
      });
    }
    document.body.classList.add('thanarah-workspace-language-inline');
  }

  function header(ar) {
    var mainAudience = isStaffRoute ? 'staff' : 'customer';
    var showGlobalNavigation = !isStaffRoute && !customerPage;
    var links = navItems(ar).map(function (item) {
      return '<a href="' + item[0] + '"' + (activeNav(item) ? ' aria-current="page"' : '') +
        '>' + item[1] + '</a>';
    }).join('');
    var brand = (isStaffRoute && !platformSetupPage) || customerPage ? '' :
      '<a class="thanarah-shell-brand" href="/" aria-label="' +
      (ar ? 'ثنارة | الرئيسية' : 'Thanarah | Home') + '"><img src="/assets/logo-mark.svg" width="39" height="39" alt="">' +
      '<span>' + (ar ? 'ثنارة' : 'Thanarah') + '<small>' + pageName(ar) + '</small></span></a>';
    var platformNavigationControl = platformSetupPage
      ? '<button class="mobile-nav-toggle thanarah-platform-nav-toggle" type="button" data-action="toggle-nav" ' +
        'aria-controls="platform-sidebar" aria-expanded="false" aria-label="' +
        (ar ? 'فتح قائمة إدارة المنصة' : 'Open platform navigation') + '" hidden>' +
        '<span class="platform-menu-glyph" aria-hidden="true"><i></i><i></i><i></i></span>' +
        '<span class="thanarah-platform-nav-label">' + (ar ? 'القائمة' : 'Menu') + '</span></button>'
      : '';
    var workspaceActions = isStaffRoute || customerPage ? '' :
      '<span class="thanarah-shell-auth-actions">' + authControlsMarkup(ar) + '</span>';
    var shellHeaderClass = isStaffRoute
      ? ' thanarah-shell-header-workspace'
      : customerPage
        ? ' thanarah-customer-language-utility'
        : '';
    return '<header class="thanarah-shell thanarah-shell-header' +
      shellHeaderClass +
      '" data-thanarah-shell data-shell-audience="' +
      mainAudience + '">' +
      '<a class="thanarah-shell-skip" href="#main">' + (ar ? 'تجاوز إلى المحتوى' : 'Skip to content') + '</a>' +
      '<div class="thanarah-shell-inner">' + brand +
      (showGlobalNavigation ? '<nav class="thanarah-shell-nav" id="thanarah-main-navigation" aria-label="' +
      (ar ? 'التنقل الرئيسي' : 'Main navigation') + '">' + links + '</nav>' : '') +
      '<div class="thanarah-shell-actions">' +
      platformNavigationControl +
      languageControl(ar, customerPage ? 'thanarah-customer-language' : '') +
      workspaceActions +
      (showGlobalNavigation ? '<button class="thanarah-shell-menu" type="button" aria-expanded="false" aria-controls="thanarah-main-navigation" ' +
      'aria-label="' + (ar ? 'فتح القائمة' : 'Open menu') + '"><span class="thanarah-shell-menu-glyph" aria-hidden="true"><i></i><i></i></span></button>' : '') +
      '</div></div></header>';
  }

  function footer(ar) {
    var quick = ar ? 'روابط سريعة' : 'Explore';
    if (isStaffRoute) {
      return '<footer class="thanarah-shell thanarah-shell-footer thanarah-shell-footer-workspace" data-thanarah-shell>' +
        '<div class="thanarah-shell-footer-main"><div class="thanarah-shell-footer-brand">' +
        '<a class="thanarah-shell-brand" href="/"><img src="/assets/logo-mark.svg" width="39" height="39" alt="">' +
        '<span>' + (ar ? 'ثنارة' : 'Thanarah') + '<small>' + pageName(ar) + '</small></span></a><p>' +
        (ar ? 'مساحة عمل موحدة؛ تتغير أدواتها بحسب صلاحيات الحساب.' :
          'A shared workspace with tools determined by account permissions.') +
        '</p></div><div class="thanarah-shell-footer-col"><h2>' + (ar ? 'المساعدة' : 'Help') + '</h2>' +
        '<a href="/contact/?topic=technical">' + (ar ? 'الدعم الفني' : 'Technical support') +
        '</a><a href="/welcome/">' + (ar ? 'الموقع العام' : 'Public site') + '</a></div></div>' +
        '<div class="thanarah-shell-footer-bottom"><span>© ' + new Date().getFullYear() +
        ' THANARAH</span><span>' + (ar ? 'مساحة عمل ثنارة' : 'Thanarah workspace') + '</span></div></footer>';
    }
    if (customerPage) {
      return '<footer class="thanarah-shell thanarah-shell-footer thanarah-shell-footer-customer" data-thanarah-shell>' +
        '<div class="thanarah-shell-footer-main"><div class="thanarah-shell-footer-brand">' +
        '<a class="thanarah-shell-brand" href="/"><img src="/assets/logo-mark.svg" width="39" height="39" alt="">' +
        '<span>' + (ar ? 'ثنارة' : 'Thanarah') + '<small>' + pageName(ar) + '</small></span></a><p>' +
        (ar ? 'تابع طلباتك ووثائقك ضمن مساحة العميل.' : 'Follow your requests and documents in your customer workspace.') +
        '</p></div><div class="thanarah-shell-footer-col"><h2>' + (ar ? 'مساحة العميل' : 'Customer workspace') + '</h2>' +
        '<a href="/customer/">' + (ar ? 'طلباتي' : 'My requests') + '</a><a href="/packages/">' +
        (ar ? 'الباقات' : 'Packages') + '</a><a href="/contact/">' +
        (ar ? 'الدعم والتواصل' : 'Support') + '</a></div></div>' +
        '<div class="thanarah-shell-footer-bottom"><span>© ' + new Date().getFullYear() +
        ' THANARAH</span><span>' + (ar ? 'مساحة العميل' : 'Customer workspace') + '</span></div></footer>';
    }
    return '<footer class="thanarah-shell thanarah-shell-footer" data-thanarah-shell>' +
      '<div class="thanarah-shell-footer-main"><div class="thanarah-shell-footer-brand">' +
      '<a class="thanarah-shell-brand" href="/"><img src="/assets/logo-mark.svg" width="39" height="39" alt="">' +
      '<span>' + (ar ? 'ثنارة' : 'Thanarah') + '<small>Thanarah · ثنارة</small></span></a><p>' +
      (ar ? 'منظومة تقنية متكاملة تدعم تشغيل العيادات والمراكز الطبية ونموها.' :
        'An integrated technology ecosystem for clinic operations and sustainable growth.') +
      '</p></div><div class="thanarah-shell-footer-col"><h2>' + quick + '</h2>' +
      '<a href="/about/">' + (ar ? 'من نحن' : 'About Thanarah') + '</a><a href="/services/">' +
      (ar ? 'الخدمات' : 'Services') + '</a><a href="/packages/">' + (ar ? 'الباقات' : 'Packages') +
      '</a><a href="/why-thanarah/">' + (ar ? 'لماذا ثنارة' : 'Why Thanarah') + '</a></div>' +
      '<div class="thanarah-shell-footer-col"><h2>' + (ar ? 'المنظومة' : 'Platform') + '</h2>' +
      '<a href="/#clinic">' + (ar ? 'ثنارة كلينك' : 'Thanarah Clinic') + '</a><a href="/customer/">' +
      (ar ? 'مساحة العملاء' : 'Customer workspace') + '</a></div><div class="thanarah-shell-footer-col">' +
      '<h2>' + (ar ? 'تواصل' : 'Connect') + '</h2><a href="/contact/">' +
      (ar ? 'تواصل معنا' : 'Contact us') + '</a><a href="/contact/?topic=technical">' +
      (ar ? 'الدعم الفني' : 'Technical support') + '</a></div></div>' +
      '<div class="thanarah-shell-footer-bottom"><span>© ' + new Date().getFullYear() +
      ' THANARAH</span><span>' + (ar ? 'جميع الحقوق محفوظة' : 'All rights reserved') + '</span></div></footer>';
  }

  var tenantNavigation = [
    { path: '/appointments', group: 'care', any: ['tenant.appointments.read'], ar: 'لوحة العيادة', en: 'Clinic home' },
    { path: '/patients', group: 'care', any: ['tenant.patients.read'], ar: 'المرضى', en: 'Patients' },
    {
      path: '/encounters',
      group: 'care',
      any: ['tenant.encounters.read', 'tenant.encounters.patient-history.read'],
      ar: 'السجلات الطبية',
      en: 'Medical records'
    },
    {
      path: '/clinical-work',
      group: 'care',
      any: [
        'tenant.prescriptions.read', 'tenant.prescriptions.create', 'tenant.prescriptions.sign',
        'tenant.prescriptions.dispense', 'tenant.labs.orders.read', 'tenant.labs.orders.create',
        'tenant.labs.results.write', 'tenant.imaging.orders.read', 'tenant.imaging.orders.create',
        'tenant.imaging.reports.write', 'tenant.insurance.read', 'tenant.insurance.manage'
      ],
      ar: 'الطلبات الطبية',
      en: 'Clinical work'
    },
    {
      path: '/health-os',
      group: 'care',
      any: ['tenant.patients.read'],
      ar: 'ثنارة Health OS',
      en: 'Thanarah Health OS'
    },
    {
      path: '/clinic-setup',
      group: 'setup',
      any: ['tenant.facilities.read', 'tenant.branches.read'],
      ar: 'المنشآت والفروع',
      en: 'Facilities and branches'
    },
    { path: '/doctor-setup', group: 'setup', any: ['tenant.doctors.read'], ar: 'الأطباء', en: 'Doctors' },
    {
      path: '/catalog-setup',
      group: 'setup',
      any: ['tenant.departments.read', 'tenant.specialties.read', 'tenant.services.read'],
      ar: 'التخصصات والخدمات',
      en: 'Specialties and services'
    },
    {
      path: '/team-setup',
      group: 'setup',
      any: ['tenant.members.read', 'tenant.staff.read'],
      ar: 'الفريق والصلاحيات',
      en: 'Team and access'
    },
    { path: '/website-builder', group: 'operations', any: ['tenant.websites.manage'], ar: 'موقع العيادة', en: 'Clinic website' },
    { path: '/studio', group: 'operations', any: ['tenant.websites.manage'], ar: 'المتاجر وبناء الأنظمة', en: 'Stores & systems' },
    { path: '/clinic-system', group: 'operations', any: ['tenant.finance.read', 'tenant.patients.read'], ar: 'نظام العيادة', en: 'Clinic system' },
    { path: '/finance', group: 'operations', any: ['tenant.finance.read'], ar: 'المالية', en: 'Finance' },
    {
      path: '/communications',
      group: 'operations',
      any: ['tenant.communications.read'],
      ar: 'التواصل',
      en: 'Communications'
    },
    { path: '/ai-admin', group: 'operations', any: ['tenant.ai.read'], ar: 'المساعد الذكي', en: 'AI assistant' }
  ];
  var activeWorkspacePermissions = null;
  var activeWorkspaceName = '';
  var tenantRoutesWithNativeSidebar = [
    '/appointments', '/patients', '/clinical-work', '/clinic-setup', '/doctor-setup',
    '/team-setup', '/catalog-setup', '/finance', '/ai-admin', '/website-builder'
  ];

  function tenantNavigationMarkup(items, activePath) {
    function safeLabel(value) {
      return typeof escapeHtml === 'function' ? escapeHtml(value) : String(value);
    }
    var groups = [
      { key: 'care', ar: 'الرعاية والمرضى', en: 'Care and patients' },
      { key: 'setup', ar: 'إدارة العيادة', en: 'Clinic setup' },
      { key: 'operations', ar: 'التشغيل والخدمات', en: 'Operations' }
    ];
    return groups.map(function (group, index) {
      var members = items.filter(function (item) { return item.group === group.key; });
      if (!members.length) return '';
      var containsActivePath = members.some(function (item) { return item.path === activePath; });
      var hasAnyActivePath = items.some(function (item) { return item.path === activePath; });
      return '<details class="thanarah-tenant-nav-group" data-workspace-nav-group="' +
        group.key + '"' + (containsActivePath || (index === 0 && !hasAnyActivePath) ? ' open' : '') + '><summary>' +
        (language === 'en' ? group.en : group.ar) +
        '<span aria-hidden="true"></span></summary><div class="thanarah-tenant-nav-items">' +
        members.map(function (item) {
          var isActive = activePath === item.path;
          return '<a href="' + item.path + '/"' +
            (isActive ? ' aria-current="page"' : '') + '>' +
            safeLabel(language === 'en' ? item.en : item.ar) + '</a>';
        }).join('') + '</div></details>';
    }).join('');
  }

  function renderTenantSidebars() {
    if (!isTenantWorkspaceRoute || !activeWorkspacePermissions || !document.body) return;
    var granted = new Set(activeWorkspacePermissions);
    document.querySelectorAll('.sidebar .side-nav').forEach(function (nav) {
      var workspaceSection = nav.querySelector('.thanarah-tenant-workspace-links');
      var existingLinks = Array.from(nav.querySelectorAll('a[href]')).filter(function (link) {
        return !link.closest('.thanarah-tenant-workspace-links');
      });
      var items = tenantNavigation.filter(function (item) {
        if (!item.any.some(function (permission) { return granted.has(permission); })) return false;
        var hasManualRoute = existingLinks.some(function (link) {
          var href = (link.getAttribute('href') || '').split(/[?#]/u)[0].replace(/\/+$/u, '');
          return href === item.path;
        });
        var hasLocalRoute = nav.querySelector(
          '[data-workspace-path="' + item.path + '"]'
        );
        var hasCurrentNativeItem = item.path === path &&
          nav.querySelector('.nav-item.active:not(a[href]), .nav-item[aria-current="page"]:not(a[href])');
        return !hasManualRoute && !hasLocalRoute && !hasCurrentNativeItem;
      });
      if (!items.length) {
        if (workspaceSection) workspaceSection.remove();
        return;
      }
      if (!workspaceSection) {
        workspaceSection = document.createElement('section');
        workspaceSection.className = 'thanarah-tenant-workspace-links';
        workspaceSection.setAttribute(
          'aria-label',
          language === 'en' ? 'Clinic workspace navigation' : 'التنقل بين أقسام العيادة'
        );
        nav.appendChild(workspaceSection);
      }
      var signature = language + '|' + items.map(function (item) {
        return item.path + ':' + (item.path === path ? '1' : '0');
      }).join('|') + '|' + activeWorkspaceName;
      if (workspaceSection.dataset.navSignature !== signature) {
        workspaceSection.dataset.navSignature = signature;
        workspaceSection.innerHTML =
          (activeWorkspaceName
            ? '<p class="thanarah-tenant-workspace-heading">' + escapeHtml(activeWorkspaceName) + '</p>'
            : '') + tenantNavigationMarkup(items, path);
      }
    });
    document.querySelectorAll('.sidebar .side-nav a[href]').forEach(function (link) {
      var targetPath = (link.getAttribute('href') || '').split(/[?#]/u)[0].replace(/\/+$/u, '');
      var item = tenantNavigation.find(function (entry) { return entry.path === targetPath; });
      if (!item) return;
      var visible = item.any.some(function (permission) { return granted.has(permission); });
      link.hidden = !visible;
      if (visible) link.removeAttribute('aria-hidden');
      else link.setAttribute('aria-hidden', 'true');
    });

    var editorRail = document.querySelector('#app .workspace-layout > .rail');
    if (editorRail) {
      var editorLinks = tenantNavigation.filter(function (item) {
        return item.any.some(function (permission) { return granted.has(permission); });
      });
      var editorSection = editorRail.querySelector('.thanarah-tenant-workspace-links');
      if (editorLinks.length) {
        if (!editorSection) {
          editorSection = document.createElement('section');
          editorSection.className = 'thanarah-tenant-workspace-links';
          editorSection.setAttribute(
            'aria-label',
            language === 'en' ? 'Clinic workspace navigation' : 'التنقل بين أقسام العيادة'
          );
          editorRail.appendChild(editorSection);
        }
        var editorSignature = language + '|' + editorLinks.map(function (item) {
          return item.path + ':' + (item.path === path ? '1' : '0');
        }).join('|');
        if (editorSection.dataset.navSignature !== editorSignature) {
          editorSection.dataset.navSignature = editorSignature;
          editorSection.innerHTML = '<div class="thanarah-tenant-workspace-heading">' +
            (language === 'en' ? 'Clinic workspace' : 'مساحة العيادة') +
            '</div><div class="thanarah-tenant-workspace-groups">' +
            tenantNavigationMarkup(editorLinks, path) + '</div>';
        }
      } else if (editorSection) editorSection.remove();
    }

    var aiSidebar = document.querySelector('#app .ai-sidebar');
    if (!aiSidebar) return;
    var aiItems = tenantNavigation.filter(function (item) {
      return item.any.some(function (permission) { return granted.has(permission); });
    }).map(function (item) {
      return {
        path: item.path + '/',
        label: language === 'en' ? item.en : item.ar,
        active: path === item.path
      };
    });
    var aiSection = aiSidebar.querySelector('.thanarah-tenant-workspace-links');
    if (!aiItems.length) {
      if (aiSection) aiSection.remove();
      return;
    }
    if (!aiSection) {
      aiSection = document.createElement('section');
      aiSection.className = 'thanarah-tenant-workspace-links';
      var aiNav = aiSidebar.querySelector('.ai-nav');
      if (aiNav && aiNav.parentNode) aiNav.parentNode.insertBefore(aiSection, aiNav.nextSibling);
      else aiSidebar.appendChild(aiSection);
    }
    var aiSignature = language + '|' + aiItems.map(function (item) {
      return item.path + ':' + item.label + ':' + (item.active ? '1' : '0');
    }).join('|');
    if (aiSection.dataset.navSignature !== aiSignature) {
      aiSection.dataset.navSignature = aiSignature;
      aiSection.innerHTML =
        '<div class="thanarah-tenant-workspace-heading">' +
        (language === 'en' ? 'Clinic workspace' : 'مساحة العيادة') +
        '</div><div class="thanarah-tenant-workspace-groups" aria-label="' +
        (language === 'en' ? 'Clinic workspace destinations' : 'صفحات مساحة العيادة') + '">' +
        tenantNavigationMarkup(aiItems.map(function (item) {
          var source = tenantNavigation.find(function (entry) {
            return entry.path + '/' === item.path;
          });
          return source || item;
        }), path) + '</div>';
    }
  }

  root.ThanarahWorkspaceNavigation = Object.freeze({
    setPermissions: function (permissionCodes, workspaceName) {
      activeWorkspacePermissions = Array.isArray(permissionCodes) ? permissionCodes.slice() : [];
      activeWorkspaceName = typeof workspaceName === 'string' ? workspaceName.trim() : '';
      renderTenantSidebars();
      enhanceWorkspaceNavigation();
    },
    getItems: function () {
      if (!activeWorkspacePermissions) return [];
      var granted = new Set(activeWorkspacePermissions);
      return tenantNavigation.filter(function (item) {
        return item.any.some(function (permission) { return granted.has(permission); });
      }).map(function (item) {
        return {
          path: item.path + '/',
          group: item.group,
          label: language === 'en' ? item.en : item.ar,
          active: path === item.path
        };
      });
    },
    clear: function () {
      activeWorkspacePermissions = null;
      activeWorkspaceName = '';
    }
  });

  var workspaceEnhancementScheduled = false;
  function scheduleWorkspaceEnhancements() {
    if (workspaceEnhancementScheduled) return;
    workspaceEnhancementScheduled = true;
    var run = function () {
      workspaceEnhancementScheduled = false;
      renderTenantSidebars();
      ensureCustomerLanguageControl();
      ensureTenantLanguageControl();
      enhanceWorkspaceNavigation();
    };
    if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(run);
    else root.setTimeout(run, 0);
  }

  if (typeof root.MutationObserver !== 'undefined' && document.body) {
    var appRoot = document.getElementById('app');
    var observerTarget = appRoot || document.body;
    new root.MutationObserver(scheduleWorkspaceEnhancements).observe(observerTarget, {
      childList: true,
      subtree: true
    });
    if (customerPage && appRoot) {
      new root.MutationObserver(scheduleWorkspaceEnhancements).observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  }

  function enhanceWorkspaceNavigation() {
    if (!document.body || (!isStaffRoute && !customerPage)) return;
    document.body.classList.toggle('thanarah-customer-workspace-route', customerPage);

    // The customer portal has its own three-line control. Keep its destinations
    // inside the authenticated workspace rather than mixing in the public site.
    if (customerPage || document.querySelector('[data-menu], .mobile-nav-toggle, [data-customer-workspace-toggle]')) return;

    var app = document.getElementById('app') || document.querySelector('main');
    if (!app) return;
    var nativeSidebar = document.querySelector(
      '#app > .app-frame > .sidebar, #app > .app-shell > .sidebar, #app .ai-sidebar, ' +
      '#app .cw-sidebar, #app .service-sidebar, #app .sidebar, #app .workspace-layout > .rail'
    );
    var tenantItems = isTenantWorkspaceRoute && root.ThanarahWorkspaceNavigation
      ? root.ThanarahWorkspaceNavigation.getItems()
      : [];
    var generatedNav = document.getElementById('thanarah-generated-workspace-nav');

    var waitingForNativeSidebar = isTenantWorkspaceRoute &&
      tenantRoutesWithNativeSidebar.indexOf(path) !== -1;
    if (!nativeSidebar && tenantItems.length && !waitingForNativeSidebar) {
      if (!generatedNav) {
        generatedNav = document.createElement('aside');
        generatedNav.id = 'thanarah-generated-workspace-nav';
        generatedNav.className = 'thanarah-generated-workspace-nav';
        generatedNav.setAttribute('aria-label', language === 'en' ? 'Clinic workspace' : 'مساحة العيادة');
        document.body.insertBefore(generatedNav, document.body.firstChild);
        document.body.classList.add('thanarah-generated-nav');
      }
      var signature = language + '|' + activeWorkspaceName + '|' + tenantItems.map(function (item) {
        return item.path + ':' + item.label + ':' + (item.active ? '1' : '0');
      }).join('|');
      if (generatedNav.dataset.navSignature !== signature) {
        generatedNav.dataset.navSignature = signature;
        var navEntries = tenantItems.map(function (item) {
          var cleanPath = (item.path || '').replace(/\/+$/u, '');
          var source = tenantNavigation.find(function (entry) { return entry.path === cleanPath; });
          return source || {
            path: cleanPath,
            group: item.group || 'care',
            ar: item.label,
            en: item.label
          };
        });
        generatedNav.innerHTML =
        '<a class="thanarah-generated-brand" href="/appointments/"><img src="/assets/logo-mark.svg" alt=""><span>' +
        (language === 'en' ? 'Thanarah' : 'ثنارة') + '<small>' +
        (language === 'en' ? 'Clinic workspace' : 'مساحة العيادة') + '</small>' +
        (activeWorkspaceName ? '<small class="thanarah-generated-workspace-name">' + escapeHtml(activeWorkspaceName) + '</small>' : '') +
        '</span></a><nav class="thanarah-generated-groups" aria-label="' +
        (language === 'en' ? 'Workspace destinations' : 'وجهات مساحة العمل') + '">' +
        tenantNavigationMarkup(navEntries, path) + '</nav>';
      }
    } else if (generatedNav) {
      // Authentication can finish before the route renders its real sidebar.
      // Retire the temporary navigation once that sidebar arrives.
      generatedNav.remove();
      generatedNav = null;
      document.body.classList.remove('thanarah-generated-nav');
    }

    var target = generatedNav || nativeSidebar;
    if (!target) return;
    document.body.classList.add('thanarah-injected-workspace-nav');
    if (!target.id) target.id = 'thanarah-workspace-destinations';
    var toggle = document.getElementById('thanarah-workspace-menu-toggle');
    if (!toggle) {
      toggle = document.createElement('button');
      toggle.id = 'thanarah-workspace-menu-toggle';
      toggle.type = 'button';
      toggle.className = 'thanarah-workspace-menu-toggle';
      toggle.setAttribute('aria-controls', target.id);
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', language === 'en' ? 'Open workspace navigation' : 'فتح قائمة مساحة العمل');
      toggle.innerHTML = '<span aria-hidden="true"><i></i><i></i><i></i></span>';
      document.body.appendChild(toggle);
    } else {
      toggle.setAttribute('aria-controls', target.id);
      toggle.setAttribute('aria-label', language === 'en' ? 'Open workspace navigation' : 'فتح قائمة مساحة العمل');
    }
    var backdrop = document.getElementById('thanarah-workspace-menu-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('button');
      backdrop.id = 'thanarah-workspace-menu-backdrop';
      backdrop.type = 'button';
      backdrop.className = 'thanarah-workspace-menu-backdrop';
      document.body.appendChild(backdrop);
    }
    backdrop.setAttribute('aria-label', language === 'en' ? 'Close workspace navigation' : 'إغلاق قائمة مساحة العمل');
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.tabIndex = -1;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character];
    });
  }

  document.addEventListener('click', function (event) {
    var toggle = event.target.closest && event.target.closest('#thanarah-workspace-menu-toggle');
    var backdrop = event.target.closest && event.target.closest('#thanarah-workspace-menu-backdrop');
    var open = document.body.classList.contains('thanarah-workspace-nav-open');
    if (toggle) {
      document.body.classList.toggle('thanarah-workspace-nav-open', !open);
      toggle.setAttribute('aria-expanded', String(!open));
      toggle.setAttribute('aria-label', !open
        ? (language === 'en' ? 'Close workspace navigation' : 'إغلاق قائمة مساحة العمل')
        : (language === 'en' ? 'Open workspace navigation' : 'فتح قائمة مساحة العمل'));
      var backdropElement = document.getElementById('thanarah-workspace-menu-backdrop');
      if (backdropElement) {
        backdropElement.setAttribute('aria-hidden', String(open));
        backdropElement.tabIndex = open ? -1 : 0;
      }
      if (!open) {
        var nav = document.getElementById(toggle.getAttribute('aria-controls'));
        var first = nav && nav.querySelector('a, button');
        if (first) first.focus({ preventScroll: true });
      } else toggle.focus({ preventScroll: true });
      return;
    }
    if (backdrop || (open && event.target.closest &&
      event.target.closest('#thanarah-generated-workspace-nav a, #app .sidebar a, #app .sidebar button, ' +
        '#app .ai-sidebar a, #app .cw-sidebar a, #app .service-sidebar button, ' +
        '#app .workspace-layout > .rail a, #app .workspace-layout > .rail button'))) {
      document.body.classList.remove('thanarah-workspace-nav-open');
      var backdropElement = document.getElementById('thanarah-workspace-menu-backdrop');
      if (backdropElement) {
        backdropElement.setAttribute('aria-hidden', 'true');
        backdropElement.tabIndex = -1;
      }
      var menuToggle = document.getElementById('thanarah-workspace-menu-toggle');
      if (menuToggle) {
        menuToggle.setAttribute('aria-expanded', 'false');
        menuToggle.setAttribute('aria-label', language === 'en' ? 'Open workspace navigation' : 'فتح قائمة مساحة العمل');
      }
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !document.body.classList.contains('thanarah-workspace-nav-open')) return;
    document.body.classList.remove('thanarah-workspace-nav-open');
    var backdrop = document.getElementById('thanarah-workspace-menu-backdrop');
    if (backdrop) {
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.tabIndex = -1;
    }
    var toggle = document.getElementById('thanarah-workspace-menu-toggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', language === 'en' ? 'Open workspace navigation' : 'فتح قائمة مساحة العمل');
      toggle.focus({ preventScroll: true });
    }
  });

  function setLocaleUI(ar) {
    var button = document.querySelector('.thanarah-shell-language');
    var languageLabel = button && button.querySelector('.thanarah-shell-language-label');
    var languageMenu = document.querySelector('.thanarah-shell-language-menu');
    var brandContext = document.querySelector('.thanarah-shell-header .thanarah-shell-brand small');
    var nav = document.querySelector('.thanarah-shell-nav');
    var menu = document.querySelector('.thanarah-shell-menu');
    var actions = document.querySelector('.thanarah-shell-auth-actions');
    var shellHeader = document.querySelector('.thanarah-shell-header');
    var platformNavToggle = document.querySelector('.thanarah-platform-nav-toggle');
    if (platformNavToggle) {
      platformNavToggle.hidden = authStatus !== 'authenticated';
      var platformNavExpanded = platformNavToggle.getAttribute('aria-expanded') === 'true';
      platformNavToggle.setAttribute('aria-label', ar
        ? (platformNavExpanded ? 'إغلاق قائمة إدارة المنصة' : 'فتح قائمة إدارة المنصة')
        : (platformNavExpanded ? 'Close platform navigation' : 'Open platform navigation'));
      var platformNavLabel = platformNavToggle.querySelector('.thanarah-platform-nav-label');
      if (platformNavLabel) platformNavLabel.textContent = ar ? 'القائمة' : 'Menu';
    }
    if (shellHeader) {
      if (isProtectedWorkspaceAudience() && isStaffRoute) {
        shellHeader.setAttribute('data-shell-actions-hidden', 'true');
      } else {
        shellHeader.removeAttribute('data-shell-actions-hidden');
      }
    }
    if (brandContext) brandContext.textContent = pageName(ar);
    if (button) {
      if (languageLabel) languageLabel.textContent = ar ? 'العربية' : 'English';
      button.setAttribute('aria-label', ar
        ? 'اختيار اللغة، الحالية العربية'
        : 'Choose language, currently English');
      button.setAttribute('lang', ar ? 'ar' : 'en');
      button.setAttribute('aria-expanded', 'false');
    }
    if (languageMenu) {
      languageMenu.setAttribute('aria-label', ar ? 'اختيار اللغة' : 'Choose language');
      languageMenu.hidden = true;
      languageMenu.querySelectorAll('[data-locale-choice]').forEach(function (choice) {
        choice.setAttribute('aria-pressed', String(choice.dataset.localeChoice === (ar ? 'ar' : 'en')));
      });
    }
    if (nav) {
      nav.setAttribute('aria-label', ar ? 'التنقل الرئيسي' : 'Main navigation');
      nav.innerHTML = navItems(ar).map(function (item) {
        return '<a href="' + item[0] + '"' + (activeNav(item) ? ' aria-current="page"' : '') +
          '>' + item[1] + '</a>';
      }).join('');
    }
    if (menu) menu.setAttribute('aria-label', ar ? 'فتح القائمة' : 'Open menu');
    if (actions) {
      var hideForWorkspace = isProtectedWorkspaceAudience() && isStaffRoute;
      actions.innerHTML = hideForWorkspace ? '' : authControlsMarkup(ar);
      actions.hidden = Boolean(hideForWorkspace);
    }
    var oldFooter = document.querySelector('.thanarah-shell-footer');
    if (oldFooter) {
      var holder = document.createElement('div');
      holder.innerHTML = footer(ar);
      oldFooter.replaceWith(holder.firstElementChild);
    }
    renderTenantSidebars();
  }

  function updateAuthState(event) {
    if (!event || !event.detail) return;
    if (event.detail.authenticated === false) {
      authenticatedAudience = '';
      authStatus = 'guest';
      var shellHeader = document.querySelector('.thanarah-shell-header');
      if (shellHeader) shellHeader.removeAttribute('data-shell-actions-hidden');
      if (root.ThanarahWorkspaceNavigation) root.ThanarahWorkspaceNavigation.clear();
      setLocaleUI(language === 'ar');
      return;
    }
    var audience = ['platform', 'staff', 'tenant', 'customer'].indexOf(event.detail.audience) !== -1
      ? event.detail.audience
      : 'customer';
    authenticatedAudience = audience;
    authStatus = 'authenticated';
    var ar = language === 'ar';
    setLocaleUI(ar);
    var actions = document.querySelector('.thanarah-shell-auth-actions');
    if (!actions) return;
    if (isProtectedWorkspaceAudience() && isStaffRoute) {
      var shellHeader = document.querySelector('.thanarah-shell-header');
      if (shellHeader) shellHeader.setAttribute('data-shell-actions-hidden', 'true');
      actions.innerHTML = '';
      actions.hidden = true;
      return;
    }
    var shellHeader = document.querySelector('.thanarah-shell-header');
    if (shellHeader) shellHeader.removeAttribute('data-shell-actions-hidden');
    actions.hidden = false;
    actions.innerHTML = authControlsMarkup(ar);
  }

  function loadCompanyApi() {
    if (root.CompanyApi) return Promise.resolve(root.CompanyApi);
    if (companyApiLoad) return companyApiLoad;
    companyApiLoad = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = '/company/api.js';
      script.onload = function () {
        if (root.CompanyApi) resolve(root.CompanyApi);
        else {
          companyApiLoad = null;
          reject(new Error('Sign-in service did not initialize.'));
        }
      };
      script.onerror = function () {
        script.remove();
        companyApiLoad = null;
        reject(new Error('Could not load the sign-in service.'));
      };
      document.head.appendChild(script);
    });
    return companyApiLoad;
  }

  async function resolveSessionAudience(api) {
    try {
      var platformAccess = await api.request('/auth/permissions');
      if (Array.isArray(platformAccess && platformAccess.permissionCodes) &&
          platformAccess.permissionCodes.length) return 'platform';
    } catch (error) {
      if (![401, 403, 404].includes(error && error.status)) throw error;
    }
    var probes = [
      ['/internal/session', 'staff']
    ];
    for (var i = 0; i < probes.length; i += 1) {
      try {
        await api.request(probes[i][0]);
        return probes[i][1];
      } catch (error) {
        if (![401, 403, 404].includes(error && error.status)) throw error;
      }
    }
    try {
      await api.request('/customer/me');
      return 'customer';
    } catch (error) {
      if (![401, 403, 404].includes(error && error.status)) throw error;
    }
    try {
      var workspaces = await (typeof api.listWorkspaces === 'function'
        ? api.listWorkspaces()
        : api.request('/session/tenants'));
      if (Array.isArray(workspaces && workspaces.items) && workspaces.items.length) return 'tenant';
    } catch (error) {
      if (![401, 403, 404].includes(error && error.status)) throw error;
    }
    return '';
  }

  async function restorePublicSession() {
    if (!isPublicPage) return;
    var hasSessionHint = false;
    try {
      hasSessionHint = localStorage.getItem('thanarah.hasSession') === '1';
    } catch (_) {}
    if (!hasSessionHint) {
      authStatus = 'guest';
      setLocaleUI(language === 'ar');
      return;
    }
    authStatus = 'checking';
    setLocaleUI(language === 'ar');
    try {
      var api = await loadCompanyApi();
      if (!(await api.restoreSession())) {
        try { localStorage.removeItem('thanarah.hasSession'); } catch (_) {}
        authStatus = 'guest';
        setLocaleUI(language === 'ar');
        return;
      }
      var audience = await resolveSessionAudience(api);
      if (audience) {
        root.dispatchEvent(new CustomEvent('thanarah:auth-changed', {
          detail: { audience: audience }
        }));
      } else {
        try { localStorage.removeItem('thanarah.hasSession'); } catch (_) {}
        authStatus = 'guest';
        setLocaleUI(language === 'ar');
      }
    } catch (_) {
      authStatus = 'unavailable';
      setLocaleUI(language === 'ar');
    }
  }

  async function logoutFromPublicHeader(button) {
    button.disabled = true;
    try {
      var api = await loadCompanyApi();
      await api.logout();
      try { localStorage.removeItem('thanarah.hasSession'); } catch (_) {}
      root.dispatchEvent(new CustomEvent('thanarah:auth-changed', {
        detail: { authenticated: false }
      }));
    } catch (_) {
      button.disabled = false;
      button.textContent = language === 'ar' ? 'تعذر الخروج' : 'Sign-out failed';
    }
  }

  function closeMenu() {
    var menu = document.querySelector('.thanarah-shell-menu');
    var nav = document.querySelector('.thanarah-shell-nav');
    if (!menu || !nav || menu.getAttribute('aria-expanded') !== 'true') return;
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', language === 'ar' ? 'فتح القائمة' : 'Open menu');
    nav.classList.remove('is-open');
  }

  function closeLanguageMenu(returnFocus) {
    var button = document.querySelector('.thanarah-shell-language');
    var menu = document.querySelector('.thanarah-shell-language-menu');
    if (!button || !menu || menu.hidden) return;
    if (returnFocus) button.focus({ preventScroll: true });
    menu.hidden = true;
    menu.style.removeProperty('position');
    menu.style.removeProperty('top');
    menu.style.removeProperty('bottom');
    menu.style.removeProperty('left');
    menu.style.removeProperty('right');
    button.setAttribute('aria-expanded', 'false');
  }

  function positionLanguageMenu(button, menu) {
    var buttonRect = button.getBoundingClientRect();
    var menuRect = menu.getBoundingClientRect();
    var viewportWidth = root.innerWidth;
    var viewportHeight = root.innerHeight;
    var edge = 8;
    var gap = 8;
    var belowTop = buttonRect.bottom + gap;
    var aboveTop = buttonRect.top - menuRect.height - gap;
    var top = belowTop + menuRect.height <= viewportHeight - edge
      ? belowTop
      : Math.max(edge, Math.min(aboveTop >= edge ? aboveTop : belowTop, viewportHeight - menuRect.height - edge));
    var isRtl = root.getComputedStyle(document.documentElement).direction === 'rtl';
    var requestedLeft = isRtl
      ? buttonRect.left
      : buttonRect.right - menuRect.width;
    var left = Math.max(edge, Math.min(requestedLeft, viewportWidth - menuRect.width - edge));

    menu.style.position = 'fixed';
    menu.style.zIndex = '9999';
    menu.style.top = top + 'px';
    menu.style.bottom = 'auto';
    menu.style.left = left + 'px';
    menu.style.right = 'auto';
  }

  function openLanguageMenu() {
    var button = document.querySelector('.thanarah-shell-language');
    var menu = document.querySelector('.thanarah-shell-language-menu');
    if (!button || !menu) return;
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    positionLanguageMenu(button, menu);
    var current = menu.querySelector('[data-locale-choice][aria-pressed="true"]');
    if (current) current.focus();
  }

  language = readLanguage();
  var existingApp = document.getElementById('app') || document.getElementById('encounter-app');
  var shellHeader = null;
  {
    var headerHost = document.createElement('div');
    headerHost.innerHTML = header(language === 'ar');
    shellHeader = headerHost.firstElementChild;
    if (existingApp && existingApp.parentNode) existingApp.parentNode.insertBefore(shellHeader, existingApp);
    else document.body.insertBefore(shellHeader, document.body.firstChild);
    var skip = shellHeader.querySelector('.thanarah-shell-skip');
    var skipTarget = document.querySelector('main[id]') || existingApp || document.getElementById('inbox');
    if (skipTarget) {
      skip.href = '#' + skipTarget.id;
      if (!skipTarget.hasAttribute('tabindex')) skipTarget.setAttribute('tabindex', '-1');
    }
  }
  ensureCustomerLanguageControl();
  ensureTenantLanguageControl();

  if (!customerPage && !isStaffRoute) {
    var footerHost = document.createElement('div');
    footerHost.innerHTML = footer(language === 'ar');
    var shellFooter = footerHost.firstElementChild;
    if (existingApp && existingApp.parentNode) existingApp.parentNode.insertBefore(shellFooter, existingApp.nextSibling);
    else document.body.appendChild(shellFooter);
  }

  document.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    var logoutButton = target.closest('[data-session-logout]');
    if (logoutButton) {
      event.preventDefault();
      void logoutFromPublicHeader(logoutButton);
      return;
    }
    if (target.closest('[data-session-retry]')) {
      event.preventDefault();
      void restorePublicSession();
      return;
    }
    if (!target.closest('.thanarah-shell-language-wrap')) closeLanguageMenu(false);
    var menu = target.closest('.thanarah-shell-menu');
    if (menu) {
      var nav = document.querySelector('.thanarah-shell-nav');
      var open = menu.getAttribute('aria-expanded') === 'true';
      menu.setAttribute('aria-expanded', String(!open));
      menu.setAttribute('aria-label', !open
        ? (language === 'ar' ? 'إغلاق القائمة' : 'Close menu')
        : (language === 'ar' ? 'فتح القائمة' : 'Open menu'));
      if (nav) nav.classList.toggle('is-open', !open);
      return;
    }
    if (target.closest('.thanarah-shell-nav a')) closeMenu();

    var localeChoice = target.closest('[data-locale-choice]');
    if (localeChoice) {
      var next = localeChoice.dataset.localeChoice === 'en' ? 'en' : 'ar';
      closeLanguageMenu(true);
      if (next === language) return;
      language = next;
      try {
        root.localStorage.setItem(publicLocaleKey, next);
        root.localStorage.setItem(workspaceLocaleKey, next);
      } catch (_) {}
      document.documentElement.lang = next;
      document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
      if (root.ThanarahLocale) {
        root.ThanarahLocale.setLocale(next);
      }
      setLocaleUI(next === 'ar');
      root.dispatchEvent(new CustomEvent('thanarah:locale-changed', { detail: { locale: next } }));
      return;
    }
    var localeButton = target.closest('.thanarah-shell-language');
    if (localeButton) {
      if (localeButton.getAttribute('aria-expanded') === 'true') closeLanguageMenu(false);
      else openLanguageMenu();
      return;
    }
    if (!target.closest('.thanarah-shell-header')) closeMenu();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var languageMenu = document.querySelector('.thanarah-shell-language-menu:not([hidden])');
    if (languageMenu) {
      closeLanguageMenu(true);
      return;
    }
    var menu = document.querySelector('.thanarah-shell-menu[aria-expanded="true"]');
    if (!menu) return;
    closeMenu();
    menu.focus();
  });
  root.addEventListener('thanarah:auth-changed', updateAuthState);
  root.addEventListener('thanarah:locale-changed', function (event) {
    language = event.detail && event.detail.locale === 'en' ? 'en' : 'ar';
    setLocaleUI(language === 'ar');
    enhanceWorkspaceNavigation();
  });
  var prefetchedUrls = Object.create(null);
  function prefetchNavigationLink(target) {
    var link = target && target.closest ? target.closest('a[href]') : null;
    if (!link) return;
    var href = link.getAttribute('href') || '';
    if (!href.startsWith('/') || href.startsWith('//') || href.includes('#') || prefetchedUrls[href]) return;
    prefetchedUrls[href] = true;
    var hint = document.createElement('link');
    hint.rel = 'prefetch';
    hint.as = 'document';
    hint.href = href;
    document.head.appendChild(hint);
  }
  document.addEventListener('pointerover', function (event) { prefetchNavigationLink(event.target); }, { passive: true });
  document.addEventListener('touchstart', function (event) { prefetchNavigationLink(event.target); }, { passive: true });
  enhanceWorkspaceNavigation();
  void restorePublicSession();
})(window, document);
