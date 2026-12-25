(function (root) {
  'use strict';

  const PROFILE_FIELDS = [
    ['legalName', 'الاسم القانوني للمنشأة'],
    ['displayName', 'الاسم التجاري'],
    ['registrationNumber', 'رقم السجل التجاري'],
    ['taxNumber', 'الرقم الضريبي'],
    ['city', 'المدينة'],
    ['address', 'العنوان'],
    ['contactName', 'اسم جهة التواصل'],
    ['phoneE164', 'رقم الجوال'],
  ];

  const STATUS_HELP = {
    DRAFT: 'المسودة محفوظة في حسابك ولم تُرسل للمراجعة بعد.',
    CHANGES_REQUESTED: 'طلب فريق ثنارة استكمالًا. راجع ملاحظة الطلب والمستندات المطلوبة.',
    SUBMITTED: 'وصل الطلب إلى فريق ثنارة للمراجعة. ستظهر أي خطوة مطلوبة في تفاصيله.',
    APPROVED: 'اعتمد الفريق الطلب ويجري تجهيز الحساب. لا يعني ذلك تسجيل دفعة.',
    ACTIVE: 'حساب العيادة جاهز. افتح التفاصيل لمراجعة رابط الوصول وخطوة الاستلام.',
    DELIVERED: 'اكتمل تسليم الحساب. يمكنك فتح مساحة العيادة من تفاصيل الطلب.',
    REJECTED: 'راجع سبب القرار في تفاصيل الطلب أو تواصل مع فريق ثنارة.',
    CANCELLED: 'أُلغي الطلب. يمكنك بدء طلب جديد إذا كان الاستقبال متاحًا.',
  };

  function answer(topic, data) {
    const account = data?.account || {};
    const profile = account.profile || {};
    const orders = Array.isArray(data?.orders) ? data.orders : [];
    const latest = orders.find((order) =>
      ['DRAFT', 'CHANGES_REQUESTED', 'SUBMITTED', 'APPROVED', 'ACTIVE'].includes(order.status),
    ) || orders.slice().sort((left, right) => timestamp(right) - timestamp(left))[0] || null;

    if (topic === 'profile') {
      const missing = missingProfile(profile);
      return {
        title: 'ملف المنشأة',
        lines: missing.length
          ? [`البيانات غير المكتملة: ${missing.map(([, label]) => label).join('، ')}.`]
          : ['اكتملت الحقول الأساسية الظاهرة في ملف المنشأة.'],
        action: missing.length ? 'profile' : null,
        fieldKey: missing[0]?.[0] || null,
        actionLabel: missing.length ? 'فتح ملف المنشأة' : null,
      };
    }

    if (topic === 'packages') {
      const catalog = data?.catalog;
      const isPublishedCatalog = catalog && catalog.demo !== true && catalog.requestOnly !== true;
      const packages = isPublishedCatalog && Array.isArray(catalog.packages)
        ? catalog.packages.filter((item) => item?.published === true)
        : [];
      if (!catalog) {
        return {
          title: 'مقارنة الباقات المنشورة',
          lines: ['تعذر تحميل الكتالوج المنشور. أعد المحاولة قبل اختيار باقة.'],
          action: null,
        };
      }
      if (!packages.length) {
        return {
          title: 'مقارنة الباقات المنشورة',
          lines: [isPublishedCatalog
            ? 'لا توجد باقات منشورة متاحة حاليًا. لا أخمّن الأسعار أو المزايا.'
            : 'لا يتوفر كتالوج منشور معتمد الآن. لا أستخدم مسودة أو باقات تجريبية للمقارنة.'],
          action: null,
        };
      }
      return {
        title: 'مقارنة الباقات المنشورة',
        lines: [
          ...(catalog.ordersOpen
            ? ['هذه الباقات كما نشرها فريق ثنارة. قارن الوصف والمزايا واختر بنفسك؛ لا يختار المساعد نيابةً عنك.']
            : ['استقبال الطلبات الجديدة مغلق حاليًا. هذه معلومات الكتالوج المنشور فقط.']),
          ...packages.map((item) => {
            const title = String(item.nameAr || item.code || 'باقة');
            const details = [item.description, ...(Array.isArray(item.features) ? item.features : [])]
              .map((value) => String(value || '').trim())
              .filter(Boolean);
            return `${title}${item.priceMinor != null ? ` — ${item.priceMinor} هللة شهريًا قبل الضريبة` : ''}${details.length ? `: ${details.join(' · ')}` : ''}`;
          }),
        ],
        action: catalog.ordersOpen ? 'new-order' : null,
        actionLabel: catalog.ordersOpen ? 'فتح نموذج الطلب' : null,
      };
    }

    if (topic === 'documents') {
      const order = data?.detail?.order || latest;
      if (!order) {
        return {
          title: 'المستندات المطلوبة',
          lines: ['ابدأ مسودة طلب أولًا لتظهر متطلبات المستندات الخاصة بها.'],
          action: null,
        };
      }
      const docs = Array.isArray(data?.detail?.documents) ? data.detail.documents : [];
      const missing = (Array.isArray(order.requirements) ? order.requirements : [])
        .filter((requirement) => requirement.required &&
          !docs.some((doc) => doc.key === requirement.key && doc.status === 'APPROVED'));
      return {
        title: 'المستندات المطلوبة',
        lines: missing.length
          ? [`المستندات المطلوبة غير المعتمدة بعد: ${missing.map((item) => item.label || item.key).join('، ')}.`]
          : ['لا تظهر متطلبات إلزامية غير معتمدة في البيانات المتاحة لهذا الطلب.'],
        action: ['DRAFT', 'CHANGES_REQUESTED'].includes(order.status) ? 'open-order' : null,
        orderId: order._id,
        actionLabel: ['DRAFT', 'CHANGES_REQUESTED'].includes(order.status) ? 'فتح تفاصيل الطلب' : null,
      };
    }

    if (topic === 'status') {
      if (!latest) {
        const missing = missingProfile(profile);
        if (missing.length) {
          return {
            title: 'ابدأ بملف المنشأة',
            lines: [`أكمل هذه البيانات أولًا قبل إنشاء الطلب: ${missing.map(([, label]) => label).join('، ')}.`],
            action: 'profile',
            fieldKey: missing[0][0],
            actionLabel: 'استكمال ملف المنشأة',
          };
        }
        return {
          title: 'متابعة الطلب',
          lines: ['لا يوجد طلب محفوظ في حسابك حتى الآن.'],
          action: 'new-order',
          actionLabel: 'استعراض نموذج الطلب',
        };
      }
      return {
        title: 'متابعة الطلب',
        lines: [
          `الحالة الحالية: ${statusLabel(latest.status)}.`,
          STATUS_HELP[latest.status] || 'افتح تفاصيل الطلب لمراجعة آخر حالة مسجلة.',
          ...(latest.reason ? [`ملاحظة الفريق: ${latest.reason}`] : []),
        ],
        action: 'open-order',
        orderId: latest._id,
        actionLabel: 'فتح تفاصيل الطلب',
      };
    }

    return {
      title: 'المساعدة',
      lines: ['اختر موضوعًا من القائمة لأعرض إرشادًا مبنيًا على بيانات حسابك.'],
      action: null,
    };
  }

  function timestamp(order) {
    return Date.parse(order?.updatedAt || order?.createdAt || '') || 0;
  }

  function missingProfile(profile) {
    return PROFILE_FIELDS.filter(([key]) => !String(profile[key] || '').trim());
  }

  function statusLabel(status) {
    return {
      DRAFT: 'مسودة',
      CHANGES_REQUESTED: 'مطلوب استكمال',
      SUBMITTED: 'مرسل للمراجعة',
      APPROVED: 'معتمد',
      ACTIVE: 'مفعّل',
      DELIVERED: 'مُسلّم',
      REJECTED: 'مرفوض',
      CANCELLED: 'ملغى',
    }[status] || 'غير محددة';
  }

  root.ThanarahCustomerWorkflowAssistant = Object.freeze({ answer });
})(window);
