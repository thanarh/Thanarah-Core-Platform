(function () {
  'use strict';

  function buildBrief(detail, permissions, employeeId, employees) {
    const order = detail?.order;
    if (!order) return null;

    const allowed = new Set(permissions || []);
    const activeEmployees = (employees || []).filter(
      (employee) => employee?.data?.status === 'ACTIVE',
    );
    const canClaim =
      allowed.has('customers.review') &&
      Boolean(employeeId) &&
      activeEmployees.some((employee) => employee._id === employeeId);
    const requiredMissing = (order.requirements || []).filter(
      (requirement) =>
        requirement.required &&
        !(detail.documents || []).some(
          (document) => document.key === requirement.key && document.status === 'APPROVED',
        ),
    );
    const pendingReceipts = (detail.documents || []).filter(
      (document) =>
        document.key === 'bank-transfer-receipt' && document.status === 'PENDING',
    );
    const steps = [];
    let action = null;

    if (order.preliminary && detail.catalogReadiness?.status !== 'READY') {
      steps.push({
        tone: 'warning',
        text: catalogReadinessText(detail.catalogReadiness?.status),
      });
    }

    if (order.status === 'SUBMITTED' && !order.managerId) {
      if (allowed.has('customers.manage_all') && activeEmployees.length > 0) {
        steps.push({ tone: 'next', text: 'عيّن موظفًا نشطًا مسؤولًا عن الطلب.' });
        action = 'assign';
      } else if (canClaim) {
        steps.push({ tone: 'next', text: 'استلم الطلب لنفسك لبدء المراجعة.' });
        action = 'claim';
      } else if (activeEmployees.length === 0) {
        steps.push({
          tone: 'warning',
          text: 'لا يوجد موظف نشط متاح للتعيين؛ أضف موظفًا مخولًا أولًا.',
        });
      } else {
        steps.push({
          tone: 'warning',
          text: 'يلزم لمسؤول مخول تعيين موظف قبل متابعة هذا الطلب.',
        });
      }
    } else if (
      ['SUBMITTED', 'APPROVED'].includes(order.status) &&
      order.managerId &&
      allowed.has('customers.activate')
    ) {
      steps.push({
        tone: 'next',
        text: 'الموظف معيّن. يمكنك مراجعة الحالة ثم تفعيل العميل يدويًا عند الجاهزية.',
      });
      action = 'activate';
    } else {
      steps.push({ tone: 'info', text: orderStatusText(order.status) });
    }

    if (requiredMissing.length > 0) {
      steps.push({
        tone: 'info',
        text: `مستندات مطلوبة غير معتمدة: ${requiredMissing
          .map((requirement) => requirement.label)
          .join('، ')}. هذه ملاحظة للمراجعة وليست منعًا آليًا للتفعيل.`,
      });
    }

    if (pendingReceipts.length > 0) {
      steps.push({
        tone: 'warning',
        text: 'يوجد إيصال تحويل بانتظار المراجعة. قبول الملف لا يثبت السداد ولا يسجل دفعة.',
      });
    }

    return {
      title: action ? 'الخطوة التالية المقترحة' : 'ملخص حالة الطلب',
      action,
      steps,
      disclosure: 'مقترح آلي مبني على حالة الطلب والصلاحيات الحالية؛ لا ينفذ أي إجراء تلقائيًا.',
    };
  }

  function catalogReadinessText(status) {
    const messages = {
      CATALOG_NOT_PUBLISHED: 'مؤشر الكتالوج الحالي: لا يوجد إصدار منشور.',
      PACKAGE_NOT_PUBLISHED: 'مؤشر الكتالوج الحالي: الباقة غير منشورة.',
      PLAN_NOT_LINKED: 'مؤشر الكتالوج الحالي: لا توجد خطة مرتبطة بالباقة.',
      PLAN_NOT_ACTIVE: 'مؤشر الكتالوج الحالي: الخطة المرتبطة غير نشطة.',
    };
    return `${messages[status] || 'تحقق من جاهزية الكتالوج والخطة.'} هذا تنبيه للمراجعة، وليس قرارًا آليًا على الطلب.`;
  }

  function orderStatusText(status) {
    const messages = {
      DRAFT: 'العميل لم يرسل الطلب بعد.',
      CHANGES_REQUESTED: 'الطلب ينتظر استكمال العميل للمعلومات أو المستندات.',
      REJECTED: 'الطلب مرفوض؛ راجع سبب القرار قبل أي متابعة.',
      ACTIVE: 'العميل مفعّل؛ راجع أي خطوات تسليم متبقية.',
      DELIVERED: 'تم تسليم الطلب.',
      CANCELLED: 'الطلب ملغى.',
    };
    return messages[status] || 'راجع الحالة الحالية وسجل الإجراءات.';
  }

  window.ThanarahWorkflowCopilot = Object.freeze({ buildBrief });
})();
