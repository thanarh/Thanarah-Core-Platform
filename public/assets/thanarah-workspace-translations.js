(function (root) {
  'use strict';
  const entries = {
    '/company/': {
      'عمليات الشركة': 'Company operations', 'الرؤية': 'Leadership',
      'الفريق والعمل': 'People and work', 'المالية والحوكمة': 'Finance and governance',
      'الهيكل التنظيمي': 'Organization structure', 'الموظفون والصلاحيات': 'Employees and access',
      'العقود والاستحقاقات': 'Contracts and accruals', 'الطلبات الداخلية': 'Internal requests',
      'القيود المالية': 'Journal entries', 'ميزان المراجعة': 'Trial balance',
      'تسجيل الدخول': 'Sign in', 'إعادة المحاولة': 'Try again',
      'الرئيس التنفيذي': 'Chief executive', 'الرئيس التقني': 'Chief technology officer',
      'المدير التنفيذي العام': 'General director', 'العملاء والفرص': 'Clients and opportunities',
      'دليل الحسابات': 'Chart of accounts', 'سياسات الاستحقاق': 'Accrual policies',
      'سجل التدقيق': 'Audit log', 'طلبات العملاء والباقات': 'Clinic requests and plans',
      'تحديث': 'Refresh', 'خروج': 'Sign out', 'دخول آمن': 'Secure sign-in',
      'مرحبًا بعودتك': 'Welcome back', 'البريد الإلكتروني': 'Email',
      'كلمة المرور': 'Password', 'الحالة': 'Status', 'الصلاحيات': 'Permissions',
      'المسمى الوظيفي': 'Job title', 'الأدوار': 'Roles', 'الموظفون': 'Employees',
      'تاريخ البداية': 'Start date', 'تاريخ النهاية': 'End date',
      'الأجر الشهري': 'Monthly pay', 'عنوان الطلب': 'Request title',
      'التفاصيل': 'Details', 'التصنيف': 'Category', 'المسؤول': 'Owner',
      'تاريخ الاستحقاق': 'Due date', 'رمز الحساب': 'Account code',
      'النوع': 'Type', 'البيان': 'Memo', 'التاريخ': 'Date',
      'حساب المدين': 'Debit account', 'حساب الدائن': 'Credit account',
      'نشط': 'Active', 'غير نشط': 'Inactive', 'مؤرشف': 'Archived',
      'مسودة': 'Draft', 'معتمد': 'Approved', 'منتهي': 'Ended',
      'ملغي': 'Cancelled', 'مرسل للمراجعة': 'Submitted for review',
      'مرفوض': 'Rejected', 'مرحّل': 'Posted',
      'جارٍ تحميل البيانات…': 'Loading data…', 'جارٍ حفظ التغييرات…': 'Saving changes…',
      'لا توجد بيانات لعرضها.': 'No data to display.', 'لا توجد سجلات': 'No records found',
      'لا توجد نتائج': 'No results found', 'حفظ': 'Save', 'إلغاء': 'Cancel',
      'إنشاء': 'Create', 'تعديل': 'Edit', 'حذف': 'Delete', 'اعتماد': 'Approve',
      'رفض': 'Reject', 'إرسال': 'Submit', 'بحث': 'Search',
      'كل الحالات': 'All statuses', 'السابق': 'Previous', 'التالي': 'Next',
      'المستخدم': 'User', 'السبب': 'Reason', 'الإجراء': 'Action',
      'لا توجد صلاحيات تشغيلية مفعّلة لهذا الحساب.':
        'No operational permissions are enabled for this account.',
      'تعذّر تحميل البيانات': 'Could not load data',
      'مساحة العمل الداخلية': 'Internal workspace',
      'اسم الوحدة': 'Unit name', 'نوع الوحدة': 'Unit type',
      'الوحدة الأم': 'Parent unit', 'اسم الدور': 'Role name',
      'معرّف حساب المنصة': 'Platform account ID', 'اسم العميل': 'Client name',
      'بيانات التواصل': 'Contact details', 'مدير الحساب': 'Account manager',
      'المرحلة': 'Stage', 'عميل أو فرصة': 'Client or opportunity',
      'اسم الحساب': 'Account name', 'معدل الاستحقاق (%)': 'Accrual rate (%)',
      'الحد الأعلى': 'Maximum amount', 'سارية من': 'Effective from',
      'سارية حتى': 'Effective until', 'العميل المرتبط بالإيراد': 'Client linked to revenue',
      'بنود القيد': 'Journal lines', 'شركة': 'Company', 'إدارة': 'Department',
      'قسم': 'Section', 'عميل محتمل': 'Lead', 'مؤهل': 'Qualified',
      'عرض مقدم': 'Proposal sent', 'فوز': 'Won',
      'مغلق دون اتفاق': 'Closed without agreement', 'موارد بشرية': 'Human resources',
      'مبيعات': 'Sales', 'مالية': 'Finance', 'تقني': 'Technology',
      'تشغيل': 'Operations', 'أصول': 'Assets', 'التزامات': 'Liabilities',
      'حقوق ملكية': 'Equity', 'إيرادات': 'Revenue', 'مصروفات': 'Expenses',
      'عام': 'General', 'إيداع': 'Deposit', 'سحب': 'Withdrawal',
      'رواتب': 'Payroll', 'عمولات': 'Commissions', 'أرباح': 'Profits',
      'عكس قيد': 'Reversal', 'مصعّد': 'Escalated',
      'تعذّر قراءة صلاحيات الحساب.': 'Could not read account permissions.',
      'انتهت الجلسة. سجّل الدخول للمتابعة.': 'Session expired. Sign in to continue.',
      'تُحفظ جلسة الوصول في الذاكرة فقط؛ الاستعادة تتم عبر جلسة الخادم.':
        'Access stays in memory and is restored through the server session.',
      'أدخل مبلغًا موجبًا بدقتين عشريتين كحد أقصى.':
        'Enter a positive amount with no more than two decimal places.',
      'المبلغ خارج النطاق الآمن.': 'The amount is outside the safe range.',
      'تعذّر إبطال الجلسة؛ أعد محاولة الخروج.':
        'Could not revoke the session. Try signing out again.',
      'المبلغ غير متوازن': 'Amounts are not balanced',
      'يجب أن يراجع شخص مختلف عن منشئ السجل.':
        'A person other than the record creator must review it.',
      'منشئ السجل لا يراجع': 'The record creator cannot review it',
      'المستفيد لا يراجع': 'The beneficiary cannot review it',
    },
    '/customer-admin/': {
      'مكتب خدمة العيادات': 'Clinic service desk', 'مساحات العمل': 'Workspaces',
      'صندوق الطلبات': 'Request inbox', 'صندوق الاستقبال': 'Intake inbox',
      'كتالوج الخدمات': 'Service catalog', 'الفواتير': 'Invoices',
      'سجل الطلبات': 'Request history', 'طلبات جديدة غير معيّنة': 'New unassigned requests',
      'طلبات العيادات': 'Clinic requests', 'تسجيل الدخول': 'Sign in',
      'مراجعة وتسليم': 'Review and handover', 'صلاحيات محددة': 'Limited permissions',
      'تحديث': 'Refresh', 'بحث': 'Search', 'حالة الطلب': 'Request status',
      'كل الحالات': 'All statuses', 'المسودات لا تظهر هنا قبل أن يرسلها العميل.':
        'Drafts do not appear here until the customer submits them.',
      'لا توجد طلبات في هذا النطاق.': 'No requests in this scope.',
      'اختر طلبًا من القائمة لمراجعة بياناته وإجراءاته.':
        'Select a request to review its details and actions.',
      'تعذر تحميل صندوق الطلبات': 'Could not load the request inbox',
      'تحقق من صلاحياتك واتصال الخدمة.': 'Check your permissions and service connection.',
      'فتح تفاصيل الطلب': 'Open request details', 'طلب جديد': 'New request',
      'طلب تجديد': 'Renewal request', 'غير معيّن': 'Unassigned',
      'مُسند': 'Assigned', 'آخر تحديث': 'Last updated',
      'تفاصيل الطلب': 'Request details', 'مسؤول الحساب': 'Account manager',
      'المنشأة': 'Clinic', 'المتطلبات': 'Requirements', 'المستندات': 'Documents',
      'الفريق': 'Team', 'المراجعة': 'Review', 'إجراءات الطلب': 'Request actions',
      'استلام الطلب': 'Claim request', 'جارٍ تحميل الطلبات…': 'Loading requests…',
      'جارٍ تحميل تفاصيل الطلب…': 'Loading request details…',
      'تم حفظ التغيير.': 'Changes saved.',
      'تم إرسال الطلب للمراجعة.': 'Request submitted for review.',
      'تم تحديث حالة الطلب.': 'Request status updated.',
      'تعذر تحميل تفاصيل الطلب.': 'Could not load request details.',
      'لا تملك صلاحية قراءة هذا القسم.': 'You do not have permission to view this section.',
      'لا تتضمن الجلسة صلاحيات خدمة العملاء.':
        'This session does not include customer service permissions.',
      'لا تملك صلاحية إدارة جميع عملاء الشركة. لم تُعرض أي بيانات.':
        'You do not have permission to manage all company customers. No data was shown.',
      'نشر الكتالوج': 'Publish catalog', 'حفظ المسودة': 'Save draft',
      'منشور': 'Published', 'غير منشور': 'Unpublished', 'نشط': 'Active',
      'موقوف': 'Paused', 'مقبول': 'Approved', 'مطلوب استكمال': 'Changes requested',
      'مرفوض': 'Rejected', 'مرسل للمراجعة': 'Submitted for review',
      'فتح طلب': 'Open request', 'الطلبات المرسلة': 'Submitted requests',
      'إسناد الطلب': 'Assign request', 'المنشأة': 'Clinic',
      'الباقة': 'Plan', 'المستندات المطلوبة': 'Required documents',
      'الخطوة التالية': 'Next step', 'معلومات المنشأة': 'Clinic information',
      'رقم التسجيل': 'Registration number', 'المدينة': 'City',
      'بيانات ممثل المنشأة': 'Clinic representative details',
      'تسجيل خروج': 'Sign out',
    },
    '/website-builder/': {
      'موقع العيادة': 'Clinic website', 'الهوية والقالب': 'Identity and template',
      'الصفحات والأقسام': 'Pages and sections', 'معاينة المسودة': 'Preview draft',
      'الإصدارات': 'Versions', 'طلبات الحجز': 'Booking requests',
      'كل التعديلات محفوظة': 'All changes saved', 'تعديلات غير محفوظة': 'Unsaved changes',
      'حفظ المسودة': 'Save draft', 'نشر الموقع': 'Publish website',
      'جارٍ الحفظ…': 'Saving…', 'تعذّر حفظ نسخة استرداد محلية':
        'Could not save a local recovery copy',
      'إعداد حضور العيادة': 'Set up your clinic website',
      'جهّز نسخة الموقع من معلومات مساحة العمل، ثم راجعها قبل النشر.':
        'Prepare your website from workspace information, then review it before publishing.',
      'الإصدار الحالي': 'Current version', 'مصدر المحتوى': 'Content source',
      'اختر مساحة العيادة': 'Choose a clinic workspace',
      'ستُعرض سجلات الموقع والكتالوج من مساحة العمل التي تختارها.':
        'Website and catalog records will come from the workspace you choose.',
      'جارٍ استعادة جلسة العمل…': 'Restoring your session…',
      'جارٍ تحميل بيانات مساحة العمل…': 'Loading workspace data…',
      'جارٍ التحقق من الجلسة والصلاحيات…': 'Verifying session and permissions…',
      'تعذّر فتح مساحة العمل': 'Could not open the workspace',
      'لا توجد مساحة متاحة': 'No workspace available',
      'لا توجد مساحة عمل مرتبطة بحسابك حاليًا.':
        'No workspace is currently linked to your account.',
      'العودة إلى مساحة العمل': 'Return to workspace',
      'مراجعة النشر': 'Review publishing', 'إلغاء النشر': 'Unpublish',
      'قالب الموقع': 'Website template', 'الصفحة الرئيسية': 'Home page',
      'أضف قسمًا': 'Add section', 'حذف القسم': 'Delete section',
      'ترتيب الأقسام': 'Reorder sections', 'تحرير النص': 'Edit text',
      'المعاينة': 'Preview', 'سطح المكتب': 'Desktop', 'الجوال': 'Mobile',
      'حالة النشر': 'Publishing status', 'مسودة': 'Draft',
      'منشور': 'Published', 'غير منشور': 'Unpublished',
      'الصفحات': 'Pages', 'إضافة صفحة': 'Add page', 'حذف الصفحة': 'Delete page',
      'اسم الصفحة': 'Page name', 'رابط الصفحة': 'Page URL',
      'إظهار الصفحة': 'Show page', 'إخفاء الصفحة': 'Hide page',
      'الأطباء': 'Doctors', 'الخدمات': 'Services', 'الحجز': 'Booking',
      'لا توجد تغييرات للحفظ.': 'There are no changes to save.',
      'تم حفظ المسودة.': 'Draft saved.', 'تعذر حفظ المسودة.': 'Could not save the draft.',
      'تعذر نشر الموقع.': 'Could not publish the website.',
      'الأطباء والخدمات مرتبطة بسجلات Smart Clinic. طلبات الموقع لا تحجز موعدًا حتى تؤكدها العيادة.':
        'Doctors and services come from Smart Clinic records. Website requests are not appointments until the clinic confirms them.',
      'لم يتم تحميل بيانات الموقع.': 'Website data was not loaded.',
      'لا توجد تغييرات للحفظ.': 'There are no changes to save.',
      'تم حفظ المسودة.': 'Draft saved.',
      'تحقق من صلاحيات مساحة العمل.': 'Check workspace permissions.',
      'اختر مساحة عمل أخرى': 'Choose another workspace', 'تبديل المساحة': 'Switch workspace',
    },
    '/website-inquiries/': {
      'استفسارات الموقع': 'Website inquiries', 'تسجيل الدخول': 'Sign in',
      'البريد الإلكتروني': 'Email', 'كلمة المرور': 'Password',
      'جارٍ تحميل الاستفسارات…': 'Loading inquiries', 'تحديث': 'Refresh',
      'المنشأة': 'Organization', 'الموضوع': 'Topic',
      'هذه المساحة لمديري عملاء الشركة المخوّلين فقط، وليست لحساب العيادة.':
        'This workspace is for authorized company account managers, not clinic accounts.',
      'تسجيل الخروج': 'Sign out', 'لا توجد استفسارات محفوظة حتى الآن.':
        'No saved inquiries yet.',
      'تعذر تسجيل الدخول.': 'Could not sign in.',
      'لا تملك صلاحية إدارة جميع عملاء الشركة. لم تُعرض أي بيانات.':
        'You do not have permission to manage all company customers. No data was shown.',
      'تعذر تحميل الاستفسارات. لم تُعرض نتائج قديمة.':
        'Could not load inquiries. No stale results were shown.',
      'إعادة المحاولة': 'Try again', 'الاسم': 'Name', 'الباقة': 'Plan',
      'الرسالة': 'Message', 'العودة إلى صفحة الخدمات': 'Back to services',
      'تعذر تحميل البيانات': 'Could not load data',
      'هذه المساحة لمديري عملاء الشركة المخوّلين فقط، وليست لحساب العيادة.':
        'This workspace is for authorized company account managers, not clinic accounts.',
      'أحدث': 'Latest',
      'استفسارًا كحد أقصى، مرتبة من الأحدث. لا تمثل هذه القائمة إجمالي الاستفسارات.':
        'inquiries at most, sorted newest first. This list does not represent the total number of inquiries.',
      'تعذر تسجيل الدخول.': 'Could not sign in.',
      'تعذر تأكيد تسجيل الخروج. أعد تحميل الصفحة للمحاولة مجددًا.':
        'Could not confirm sign-out. Reload the page and try again.',
      'خدمة الجلسات غير متاحة مؤقتًا. أعد المحاولة دون تغيير بيانات الحساب.':
        'Session service is temporarily unavailable. Retry without changing your account details.',
      'العودة إلى الموقع العام': 'Back to the public site',
      'ثنارة': 'Thanarah', 'استفسارات الموقع العام': 'Public website inquiries',
      'الموقع العام': 'Public site',
    },
    '/platform-user-setup/': {
      'إعداد الحساب': 'Account setup',
      'تفعيل حساب مسؤول المنصة': 'Activate platform administrator account',
      'اختر كلمة مرور لحسابك. رابط التفعيل صالح لمرة واحدة فقط.':
        'Choose a password. This activation link can only be used once.',
      'كلمة المرور الجديدة': 'New password',
      'تأكيد كلمة المرور': 'Confirm password',
      '١٢ حرفًا على الأقل، وتشمل حرفًا كبيرًا وصغيرًا ورقمًا ورمزًا.':
        'At least 12 characters, including uppercase and lowercase letters, a number, and a symbol.',
      'حفظ كلمة المرور وتفعيل الحساب': 'Save password and activate account',
      'جارٍ التحقق من رابط التفعيل…': 'Verifying activation link…',
      'رابط التفعيل غير صالح أو انتهت صلاحيته. اطلب من مسؤول المنصة إنشاء رابط جديد.':
        'The activation link is invalid or expired. Ask the platform administrator for a new link.',
      'كلمتا المرور غير متطابقتين.': 'The passwords do not match.',
      'جارٍ تفعيل الحساب…': 'Activating account…',
      'تم تفعيل الحساب. يمكنك الآن تسجيل الدخول إلى إدارة المنصة.':
        'Account activated. You can now sign in to platform administration.',
      'تعذر تفعيل الحساب. اطلب رابطًا جديدًا من مسؤول المنصة.':
        'Could not activate the account. Ask the platform administrator for a new link.',
      'العودة إلى تسجيل الدخول': 'Back to sign in',
      'تفعيل الحساب': 'Activate account',
      'ثنارة': 'Thanarah',
    },
  };
  Object.assign(entries['/company/'], {
    'إنشاء استحقاق': 'Create accrual', 'وحدة تنظيمية': 'Organizational unit',
    'الأدوار المخصصة': 'Custom roles', 'دور مخصص': 'Custom role',
    'موظف': 'Employee', 'الاسم': 'Name', 'العقود والاستحقاقات الشهرية': 'Contracts and monthly accruals',
    'عقد': 'Contract', 'الموظف': 'Employee', 'عنوان العقد': 'Contract title',
    'طلب': 'Request', 'حساب': 'Account', 'سياسة': 'Policy',
    'اسم السياسة': 'Policy name', 'نوع السياسة': 'Policy type',
    'قيد': 'Journal entry', 'نوع القيد': 'Entry type', 'متقاعد': 'Retired',
    'رحلة العميل': 'Customer journey', 'مالك المنصة': 'Platform owner',
    'عضو الفريق': 'Team member', 'متصل': 'Online', 'القائمة': 'Menu',
    'مسؤول المنصة': 'Platform administrator', 'الفترة': 'Period',
    'الفترة المالية': 'Financial period', 'إدارة الشركة،': 'Company operations,',
    'بصورة أوضح.': 'with more clarity.',
    'مساحة Thanarah الداخلية للفرق والقرارات المالية اليومية — منفصلة عن مساحات عمل العملاء.':
      'Thanarah internal workspace for teams and daily financial decisions, separate from customer workspaces.',
    'THANARAH · منصة تشغيل سعودية': 'THANARAH · Saudi operations platform',
    'استخدم حساب Thanarah المرتبط بصلاحية داخلية.':
      'Use your Thanarah account with internal access.',
    'جارٍ التحقق…': 'Verifying…', 'تعذّر تسجيل الدخول.': 'Could not sign in.',
    'انتهت الجلسة. سجّل الدخول مجددًا.': 'Session expired. Sign in again.',
    'المساحة جاهزة': 'Workspace ready',
    'هذه الصفحة غير متاحة للصلاحيات الحالية.':
      'This page is unavailable with your current permissions.',
    'حدث خطأ غير متوقع.': 'An unexpected error occurred.',
    'تفاصيل': 'Details', 'إنهاء': 'End', 'إيقاف السياسة': 'Retire policy',
    'تصعيد': 'Escalate', 'ترحيل': 'Post', 'ترحيل الاستحقاق': 'Post accrual',
    'إنشاء قيد عكسي': 'Create reversing entry', 'إلغاء المسودة': 'Cancel draft',
    'لا تملك صلاحية قراءة هذا القسم.': 'You cannot view this section.',
    'وأدوار مخصصة': 'and custom roles', 'ابحث في السجلات…': 'Search records…',
    'في هذه الصفحة ·': 'On this page ·', 'الإصدار': 'Version',
    'الإجراءات': 'Actions', 'لم يعثر البحث على نتائج.': 'No matching results found.',
    'لا توجد بيانات متاحة لهذا القسم بعد.': 'No data is available for this section yet.',
    'لا يُنشأ استحقاق الرواتب إلا بعقد معتمد يغطي الشهر كاملًا وسياسة رواتب معتمدة. إنشاء الاستحقاق لا يعني الدفع أو التحويل.':
      'Payroll accruals require an approved contract covering the full month and an approved payroll policy. Creating an accrual does not pay or transfer funds.',
    'تُجرى الموافقة أو الرفض بإجراء مستقل مع توضيح السبب. لا يستطيع منشئ السجل اعتماده، حتى لو كان مسؤولًا جذريًا.':
      'Approvals and rejections are separate actions and require a reason. The record creator cannot approve it, even if they are a root administrator.',
    'القيود المرحلة غير قابلة للتعديل. العكس ينشئ مسودة منفصلة تتطلب مراجعًا مستقلًا للترحيل. يمكن إلغاء مسودة استحقاق قديمة مع سبب، ثم إنشاء احتساب مصحح.':
      'Posted entries cannot be edited. Reversals create separate drafts that need an independent reviewer to post. An old accrual draft can be cancelled with a reason before recalculating.',
    'الأدوار والصلاحيات': 'Roles and permissions',
    'الأدوار المضمنة للعرض فقط؛ الأدوار المخصصة تحفظ بقائمة صلاحيات صريحة.':
      'Built-in roles are read-only. Custom roles use an explicit permission list.',
    'الدور': 'Role', '+ إنشاء دور مخصص': '+ Create custom role',
    'مضمن': 'Built in', 'للقراءة فقط': 'Read only', 'مخصص': 'Custom',
    'لا توجد أدوار مخصصة حاليًا.': 'No custom roles yet.',
    'السجلات الفعلية للشركة. التعديلات تحفظ بإصدار متزامن مع الخادم.':
      'Live company records. Changes are saved using server-side version checks.',
    'اختر…': 'Select…', 'ملفي الوظيفي': 'My employee profile',
    'تعذّر تحميل الاختيارات:': 'Could not load choices:',
    'السجل غير موجود في القائمة الحالية. حدّث الصفحة.':
      'This record is not in the current list. Refresh the page.',
    'هذا السجل غير قابل للتعديل وفق حالته.': 'This record cannot be edited in its current state.',
    'مرجع متاح': 'Available reference',
    'لا توجد سجلات مرجعية محمّلة؛ أضف المرجع أولًا.':
      'No reference records are loaded. Add the reference record first.',
    'لا توجد أدوار متاحة.': 'No roles available.',
    'إضافة بند': 'Add line',
    'يدخل كنسبة مئوية؛ يحفظ كأساس نقاط (0–10,000).':
      'Enter a percentage; it is stored in basis points (0–10,000).',
    'UUID أو اتركه فارغًا': 'UUID or leave blank',
    'ربط حساب موجود فقط؛ إدارة الهوية في /platform-setup/.':
      'Link an existing account only; identity is managed in /platform-setup/.',
    'الحساب': 'Account', 'مدين': 'Debit', 'مدين بالريال': 'Debit in SAR',
    'دائن': 'Credit', 'دائن بالريال': 'Credit in SAR', 'إزالة': 'Remove',
    'السياسات المعتمدة تصبح غير قابلة للتعديل. يلزم مراجع مستقل، ولا تعني السياسة صرفًا أو تحويلًا ماليًا.':
      'Approved policies cannot be edited. An independent reviewer is required; a policy does not issue or transfer money.',
    'تغيير الحساب المرتبط أو الأدوار يطلب صلاحية access.manage. لا تُنشئ حساب منصة من هنا.':
      'Changing the linked account or roles requires access.manage. Platform accounts cannot be created here.',
    'سجل جديد': 'New record', 'تعديل سجل': 'Edit record',
    'إضافة': 'Add', 'الإصدار الحالي v': 'Current version v',
    '· تحفظ العملية بتحديث متفائل.': '· Changes use optimistic concurrency.',
    'تُحفظ البيانات في الخدمة الداخلية. لا يتم إنشاء بيانات تجريبية.':
      'Data is saved in the internal service. No sample records are created.',
    'إنشاء سجل': 'Create record', 'حفظ التعديلات': 'Save changes',
    'الإجمالي': 'Total', 'لقطة الاحتساب المعتمدة': 'Approved calculation snapshot',
    '· الأساس': '· Base', '· النسبة': '· Rate', '% · الاستحقاق': '% · Accrual',
    '· الإصدار': '· Version', 'إغلاق التفاصيل': 'Close details',
    'لم يُعتمد بعد': 'Not approved yet',
    'لكل بند قيمة موجبة في جهة واحدة فقط.': 'Each line must have a positive amount on one side only.',
    'يجب أن يتساوى إجمالي المدين والدائن وأن يكون موجبًا.':
      'Total debits and credits must be equal and greater than zero.',
    'اختر حسابًا لكل بند.': 'Choose an account for each line.',
    'اختر صلاحية واحدة على الأقل.': 'Choose at least one permission.',
    'المعدل بين 0 و100 بالمئة وبدقتين عشريتين كحد أقصى.':
      'The rate must be 0–100 percent with at most two decimal places.',
    'تاريخ النهاية يجب ألا يسبق تاريخ البداية.': 'The end date cannot precede the start date.',
    'تاريخ انتهاء السياسة يجب ألا يسبق تاريخ سريانها.':
      'The policy end date cannot precede its effective date.',
    'أدخل مبلغًا أكبر من صفر.': 'Enter an amount greater than zero.',
    'اختر حسابين نشطين من دليل الحسابات.': 'Choose two active accounts from the chart of accounts.',
    'يجب أن يكون حساب الدائن التزامًا.': 'The credit account must be a liability.',
    'يجب أن يكون حساب المدين من نوع': 'The debit account must be of type',
    'لهذه السياسة.': 'for this policy.',
    'سياسة الرواتب تستخدم معدل 100%.': 'Payroll policies use a 100% rate.',
    'الإيداع والسحب يتطلبان حسابي أصول نشطين.':
      'Deposits and withdrawals require two active asset accounts.',
    'الإيداع والسحب يتطلبان بندين فقط على حسابي أصول مختلفين.':
      'Deposits and withdrawals require exactly two lines on different asset accounts.',
    'جارٍ الحفظ…': 'Saving…', 'تم حفظ السجل بنجاح.': 'Record saved.',
    'تعذّر الحفظ. بيانات النموذج محفوظة.': 'Could not save. Your form data is preserved.',
    'مراجعة واعتماد': 'Review and approve', 'مراجعة ورفض': 'Review and reject',
    'تصعيد الطلب': 'Escalate request', 'إرسال للمراجعة': 'Submit for review',
    'إنهاء العقد': 'End contract', 'إحالة السياسة للتقاعد': 'Retire policy',
    'ترحيل القيد': 'Post journal entry',
    'سيُسجّل السجل كملغي دون حذفه. يمكن إنشاء مسودة مصححة جديدة؛ تبقى النسخة السابقة في سجل التدقيق.':
      'The record will be cancelled, not deleted. A corrected draft can be created; the previous version remains in the audit log.',
    'يلزم مراجع مختلف عن منشئ السجل والمستفيد. يتحقق الخادم من الفصل بين المنشئ والمستفيد؛ لن تتغير الحالة إلا عبر الإجراء المعتمد.':
      'The reviewer must differ from both the creator and beneficiary. The server enforces this separation; status changes only through the approved action.',
    'مسؤول التصعيد الجديد': 'New escalation owner',
    'اختر مسؤولًا مختلفًا': 'Choose a different owner',
    'اكتب توضيحًا مهنيًا للمراجعة وسجل التدقيق':
      'Add a professional explanation for the review and audit log',
    'تأكيد الإجراء': 'Confirm action', '(مطلوب)': '(Required)',
    'اكتب سببًا لا يقل عن 3 أحرف.': 'Enter a reason with at least 3 characters.',
    'اكتمل الإجراء.': 'Action completed.', 'تعذّر تنفيذ الإجراء.': 'Could not complete the action.',
    'نظرة الرئيس التنفيذي': 'Chief executive overview',
    'نظرة الرئيس التقني': 'Chief technology officer overview',
    'نظرة المدير التنفيذي العام': 'General director overview',
    'حسب السجلات المصرح بها': 'Based on authorized records',
    'السجلات المتاحة': 'Available records', 'لا يعرض الخادم إحصاءات إضافية':
      'The server provides no additional statistics',
    'صافي الفترة': 'Period net', 'من القيود المرحلة فقط': 'Posted entries only',
    'طلبات متأخرة': 'Overdue requests', 'قيد المراجعة': 'Under review',
    'طلبات مصعّدة': 'Escalated requests', 'الإيرادات': 'Revenue',
    'المصروفات': 'Expenses', 'صافي الربح': 'Net profit',
    'حالة الطلبات': 'Request status', 'مباشر': 'Live',
    'لا تُعرض أرقام تشغيل أو مؤشرات غير متاحة في واجهة الخدمة.':
      'Operational figures and unsupported indicators are not shown.',
    'نطاق الدور': 'Role scope', 'الصلاحيات الفعلية من جلسة الدخول':
      'Permissions from the active session',
    'مؤشرات مأخوذة من سجلات الشركة الفعلية فقط.':
      'Metrics come only from live company records.',
    'تركيز على الهيكل والموظفين والطلبات التقنية، دون عرض الرواتب أو البيانات المالية.':
      'Focus on structure, employees, and technical requests without exposing payroll or financial data.',
    'نظرة تنفيذية تجمع ما تسمح به صلاحيات الحساب، مع فصل الصلاحيات المالية.':
      'An executive view limited to account permissions, with financial access kept separate.',
    'متابعة تشغيلية للفريق والعملاء والطلبات.': 'Operational view of teams, clients, and requests.',
    'الرصيد': 'Balance', 'لا توجد قيود مرحلة لهذه الفترة': 'No posted entries for this period',
    'هذا التقرير يغطي الفترة كاملة، ولا يعتمد على قائمة القيود المعروضة.':
      'This report covers the full period and is not limited to the displayed entries.',
    'ملخص الفترة': 'Period summary', 'الربح': 'Profit',
    'أرصدة الحسابات': 'Account balances',
    'تسوية دورية من القيود المرحلة فقط ·': 'Period reconciliation from posted entries only ·',
    'إجمالي المدين': 'Total debits', 'إجمالي الدائن': 'Total credits',
    'الفرق': 'Difference', 'متوازن': 'Balanced', 'يتطلب مراجعة': 'Needs review',
    'القيود المرحلة': 'Posted entries', 'للفترة كاملة': 'For the full period',
    'غير متوازن': 'Unbalanced', 'الوحدات': 'Units',
    'عرض الوحدات كما سجلها الخادم، مع مستويات الشركة والإدارات والأقسام.':
      'Units as recorded by the server, including company, department, and section levels.',
    '+ إضافة وحدة': '+ Add unit', 'لا يمكن تكوين شجرة من العلاقات الحالية؛ راجع الوحدات الأم.':
      'The current relationships cannot form a tree; review parent units.',
    'لا توجد وحدات مسجلة': 'No units recorded',
    'أضف الشركة أو الإدارة الأولى لبدء بناء الهيكل.':
      'Add the company or first department to begin building the structure.',
    'إضافة وحدة': 'Add unit',
    'سجل معاملات ثابت للشفافية التشغيلية. لا يحتوي نسخًا من بيانات الرواتب أو المعلومات الشخصية.':
      'An immutable activity log for operational transparency. It does not copy payroll or personal data.',
    'لا توجد أحداث في هذه الصفحة': 'No events on this page',
    'إجمالي الأحداث:': 'Total events:',
    'سيظهر هنا سجل المعاملات المسجل.': 'Recorded transactions will appear here.',
    'لا تملك صلاحية إنشاء الاستحقاقات.': 'You cannot create accruals.',
    'يلزم توفر صلاحية قراءة السياسات والموظفين لاختيار أساس الاستحقاق.':
      'Reading policies and employees is required to select an accrual basis.',
    'طلب احتساب': 'Request calculation', 'لا تحويل بنكي': 'No bank transfer',
    'السياسة المعتمدة': 'Approved policy',
    'المعدل، الحد الأعلى، الحسابات، والتقريب تأتي من السياسة.':
      'The policy supplies the rate, cap, accounts, and rounding rules.',
    'الشهر': 'Month', 'القيد المصدر للعمولة (إن لزم)': 'Commission source entry (if required)',
    'غير محدد': 'Unspecified', 'العميل الفائز (إن لزم)': 'Won client (if required)',
    'حدد سياسة لفهم المراجع اللازمة. سيُنشئ الخادم قيدًا في حالة مسودة فقط.':
      'Select a policy to see required references. The server creates a draft entry only.',
    'احتساب وإنشاء مسودة': 'Calculate and create draft', 'متطلبات الاستحقاق': 'Accrual requirements',
    'عقد معتمد يغطي الشهر كاملًا': 'Approved contract covering the full month',
    'عمولة': 'Commission',
    'الحساب والإصدار وحسابات المصدر تحفظها الخدمة في لقطة غير قابلة للتعديل.':
      'The service records the calculation, version, and source accounts in an immutable snapshot.',
    'يحسب الخادم المبلغ من السياسة والمراجع الفعلية. النتيجة قيد يومية مسودة؛ لا يوجد دفع أو تحويل.':
      'The server calculates the amount from the policy and live references. The result is a draft journal entry; no payment or transfer occurs.',
    'عميل فائز مملوك للمستفيد وإيراد مرحّل':
      'Won client owned by the beneficiary and posted revenue',
    'تتطلب قراءة العملاء والمالية': 'Requires client and finance access',
    'إيرادات ومصروفات الشهر المرحلة': 'Posted revenue and expenses for the month',
    'تتطلب قراءة المالية': 'Requires finance access', 'اختر عميلًا فائزًا': 'Select a won client',
    'اختر قيد إيراد مرحّل': 'Select a posted revenue entry',
    'سيشترط الخادم عقدًا معتمدًا يغطي الشهر كاملًا، دون توزيع جزئي.':
      'The server requires an approved contract covering the full month, without partial allocation.',
    'يلزم عميل فائز مملوك للمستفيد، وقيد إيراد مرحّل للعميل نفسه وفي الشهر نفسه. لا يعاد استخدام مصدر استُخدم لاستحقاق قائم.':
      'A won client owned by the beneficiary and a posted revenue entry for that client and month are required. A source already used by an accrual cannot be reused.',
    'يحتسب الخادم ربح الشهر من الإيرادات مطروحًا منها المصروفات المرحلة؛ لا تدخل مبلغًا يدويًا.':
      'The server calculates monthly profit as posted revenue minus expenses; do not enter an amount manually.',
    'اختر سياسة استحقاق معتمدة.': 'Select an approved accrual policy.',
    'تحقق من عميل فائز مملوك للمستفيد وقيد إيراد مرحّل لنفس العميل والشهر.':
      'Choose a won client owned by the beneficiary and a posted revenue entry for the same client and month.',
    'اختر الموظف والفترة.': 'Select an employee and period.',
    'جارٍ الاحتساب…': 'Calculating…', 'أُنشئت مسودة الاستحقاق': 'Accrual draft created',
    '. لا يمثل ذلك دفعًا.': '. This does not mean payment was made.',
    'تم إنشاء قيد مسودة للاستحقاق. لن يتم تنفيذ أي تحويل.':
      'An accrual draft entry was created. No transfer will be made.',
    'اكتمل الاحتساب': 'Calculation complete', 'إغلاق': 'Close',
    'عرض القيود': 'View journal entries',
    'أُنشئ الاستحقاق، لكن لم يتضمن رد الخدمة معرّف قيد واضحًا.':
      'The accrual was created, but the service response did not include a clear entry ID.',
    'تم إرسال الطلب. راجع القيود لتأكيد النتيجة.':
      'The request was submitted. Review journal entries to confirm the result.',
    'تعذّر إنشاء الاستحقاق.': 'Could not create the accrual.',
    'الوحدة التنظيمية': 'Organizational unit', 'الشركة': 'Company',
    'تسجيل الخروج': 'Sign out',
  });
  Object.assign(entries['/customer-admin/'], {
    'مرجع إعادة المحاولة:': 'Retry reference:',
    'ملف العميل': 'Customer file',
    'استفسارات العملاء': 'Customer inquiries',
    'استقبل استفسارات الموقع، استلمها أو وزّعها، وتابع حالتها من هنا.':
      'Receive website inquiries, claim or assign them, and track their status here.',
    'استفسارات الموقع': 'Website inquiries',
    'كل استفسار أرسله العميل يظهر هنا. المسودات غير المرسلة لا تظهر للفريق.':
      'Each submitted customer inquiry appears here. Unsent drafts are not shown.',
    'صندوق الاستفسارات': 'Inquiry inbox',
    'الحالة': 'Status', 'كل الحالات': 'All statuses', 'قيد المتابعة': 'In progress',
    'جديد': 'New', 'مغلق': 'Closed', 'استلام لنفسي': 'Claim for myself',
    'تعيين المسؤول': 'Assign owner', 'الموظف المسؤول': 'Assigned employee',
    'اختر موظفًا': 'Select an employee', 'سبب الإجراء': 'Reason for action',
    'اكتب ملاحظة قصيرة توضح الإجراء': 'Add a short note explaining this action',
    'إغلاق الاستفسار': 'Close inquiry', 'إعادة فتح الاستفسار': 'Reopen inquiry',
    'تم تحديث حالة الاستفسار.': 'Inquiry status updated.',
    'تعذر تحميل استفسارات العملاء': 'Could not load customer inquiries',
    'تعذر تحديث الاستفسار.': 'Could not update the inquiry.',
    'تعذر فتح ملف العميل': 'Could not open the customer file',
    'العودة للطلب': 'Back to request',
    'الحساب والمنشأة': 'Account and organization',
    'العيادة والموقع': 'Clinic and website', 'الفواتير والتحويلات': 'Invoices and transfers',
    'مستندات الطلبات': 'Request documents', 'الاستخدام المسجل': 'Recorded usage',
    'مشاريع العميل وGitHub': 'Customer projects and GitHub',
    'استخدام الميزات الطبية': 'Clinical feature usage', 'غير مقاس': 'Not measured',
    'المعرّف المنشور': 'Published identifier', 'تاريخ النشر': 'Published on',
    'السجل التجاري': 'Commercial registration', 'الرقم الضريبي': 'Tax number',
    'ممثل المنشأة': 'Organization contact', 'العنوان': 'Address',
    'البريد': 'Email', 'الجوال': 'Mobile',
    'الدفع بالبطاقة وTabby وTamara غير متاح حاليًا. التحويل البنكي وإيصالاته تُدار من بوابة الاشتراكات؛ رفع الإيصال لا يفعّل اشتراكًا ولا يسجل السداد تلقائيًا.':
      'Card, Tabby, and Tamara payments are currently unavailable. Bank transfers and receipts are managed through the subscription portal; uploading a receipt does not activate a subscription or automatically record payment.',
    'فتح إعدادات الاشتراك والتحويل': 'Open subscription and transfer settings',
    'غير مربوط داخل ثنارة': 'Not connected in Thanarah',
    'فتح الموقع المنشور': 'Open published website', 'فتح المستودع': 'Open repository',
    'فتح الطلب': 'Open request', 'استفسار': 'inquiry',
    'هذه الشاشة تحفظ الاستفسار وحالته داخل ثنارة. لا يوجد إرسال بريد أو واتساب تلقائي من هنا.':
      'This screen stores the inquiry and its status in Thanarah. It does not send email or WhatsApp automatically.',
    'يمكنك قراءة الاستفسار، لكن استلام الطلب أو توزيعه غير متاح لصلاحيات حسابك.':
      'You can read the inquiry, but your permissions do not allow claiming or assigning it.',
    'لا يوجد حاليًا عداد موثوق لاستخدام الميزات الطبية؛ لا تُعرض أرقام تقديرية.':
      'There is no trusted clinical feature-usage meter yet, so no estimated numbers are shown.',
    'لا تظهر التفاصيل المالية دون صلاحية المالية.':
      'Financial details are hidden without finance permissions.',
    'هذا الجزء يتطلب صلاحية إدارة المشاريع؛ لم تُعرض بياناته لحسابك.':
      'This section requires project-management permission; its data was not shown.',
    'لم تُربط عيادة بطلب العميل بعد.': 'No clinic is linked to this customer request yet.',
    'لا توجد مشاريع مرتبطة.': 'No linked projects.',
    'لا توجد فواتير محفوظة.': 'No invoices saved.',
    'لا توجد تحويلات مسجلة.': 'No transfers recorded.',
    'لا توجد مستندات للطلبات.': 'No request documents.',
    'هناك عملية سابقة غير مؤكدة. أعد المحاولة بالبيانات نفسها أولًا.':
      'A previous operation has an uncertain result. Retry it with the same data first.',
    'مراجعة مسؤولة': 'Responsible review',
    'مسار العميل واضح لفريقه أيضًا.': 'The customer journey is clear to the team too.',
    'تسجيل دخول الموظفين المصرح لهم فقط. لا تملك هذه الواجهة تجاوز قواعد التهيئة أو التحقق.':
      'Authorized staff only. This workspace cannot bypass activation or verification requirements.',
    'العودة إلى صفحة الخدمات': 'Back to services', 'دخول الموظفين': 'Staff sign-in',
    'نستخدم هوية المنصة القائمة وصلاحياتها.':
      'This workspace uses existing platform identities and permissions.',
    'دخول آمن': 'Secure sign-in', 'فتح بوابة الشركة': 'Open company workspace',
    'إعادة التحقق من الجلسة': 'Recheck session',
    'سجّل الدخول بحساب موظف مخوّل.': 'Sign in with an authorized staff account.',
    'تعذر تسجيل الدخول.': 'Could not sign in.',
    'إعادة المحاولة بالبيانات نفسها': 'Retry with the same data',
    'طلبات العيادات المرسلة التي يحق لفريقك مراجعتها.':
      'Submitted clinic requests your team is allowed to review.',
    'إعداد الباقات والشروط التي تظهر للعملاء بعد النشر.':
      'Manage plans and terms shown to customers after publication.',
    'إدارة الفواتير المرتبطة بالطلبات ضمن صلاحياتك.':
      'Manage invoices linked to requests within your permissions.',
    'تتبع الإجراءات المسجلة على طلبات العملاء.':
      'Track recorded actions on customer requests.',
    'التنقل في مكتب الخدمة': 'Service desk navigation', 'موظف مخوّل': 'Authorized staff',
    'يستلمها فريق المراجعة المخوّل. لا تظهر المسودات قبل إرسال العميل لها.':
      'Authorized reviewers receive these requests. Drafts are hidden until the customer submits them.',
    'تظهر الصفحات والإجراءات حسب الصلاحيات الممنوحة للحساب.':
      'Pages and actions follow the permissions granted to the account.',
    'انتهت الجلسة.': 'Session expired.',
    'لا تتضمن الجلسة صلاحيات لمكتب العيادات.':
      'The session does not include clinic service desk permissions.',
    'تعذر التحقق من صلاحيات الجلسة.': 'Could not verify session permissions.',
    'تجديد': 'Renewal', 'طلب أولي · بلا التزام مالي': 'Preliminary request · no financial commitment',
    'كل الطلبات المسموح بها': 'All permitted requests', 'تحديث القائمة': 'Refresh list',
    'السابق': 'Previous', 'التالي': 'Next',
    'طلبات أرسلها العملاء ولم تُسند بعد. يستلمها فريق خدمة العملاء المخوّل.':
      'Customer-submitted requests not yet assigned. Authorized customer service staff can claim them.',
    'راجع الطلبات المسندة وغير المسندة ضمن صلاحيات حسابك.':
      'Review assigned and unassigned requests within your account permissions.',
    'مراجعة الطلب': 'Review request', '· الرقم الضريبي:': '· Tax number:',
    '· الجوال:': '· Mobile:', '· الإصدار': '· Version',
    'مراجعة المستندات': 'Review documents', 'الأحداث بالترتيب الزمني': 'Events in chronological order',
    'طلب تجديد · دورة جديدة': 'Renewal request · new cycle',
    '· طلب أولي بلا التزام مالي': '· Preliminary request with no financial commitment',
    'موظف معيّن': 'Assigned staff', 'الإجراء': 'Action',
    'سبب الإجراء / ملاحظة للعميل': 'Action reason / customer note',
    'تنفيذ الإجراء': 'Apply action', 'تعيين مسؤول': 'Assign owner',
    'طلب استكمال': 'Request more information', 'رفض الطلب': 'Reject request',
    'اعتماد الطلب': 'Approve request', 'ربط التهيئة الجاهزة وتفعيل': 'Link prepared setup and activate',
    'اختر موظفًا': 'Select staff member', 'العيادة المجهزة (عند التفعيل)': 'Prepared clinic (when activated)',
    'اختر عيادة': 'Select clinic', 'اشتراك مجهز مرتبط بالعيادة': 'Prepared subscription linked to clinic',
    'اختر اشتراكًا': 'Select subscription',
     'إرسال الشروط النهائية للعميل': 'Send final terms to customer',
     'الشروط النهائية للعميل': 'Final terms for the customer',
     'وافق العميل على الإصدار الحالي؛ إعادة الإرسال ستطلب موافقته مجددًا.':
       'The customer accepted the current version; resending will require consent again.',
     'بانتظار موافقة العميل.': 'Waiting for customer consent.',
     'اكتب السعر والمدة والخدمات والشروط المعتمدة لهذا الطلب':
       'Enter the approved price, duration, services, and terms for this request',
     'تظهر داخل حساب العميل فقط؛ لا يرسل النظام بريدًا أو واتساب تلقائيًا. راجع الباقة المنشورة وخطة المنصة المرتبطة بها، ولا تكتب شروطًا أو أسعارًا غير معتمدة.':
       'Shown only in the customer account; no email or WhatsApp is sent automatically. Check the published package and linked platform plan; do not enter unapproved terms or prices.',
     'الطلب أولي وينتظر الشروط النهائية.':
       'This preliminary request is waiting for final terms.',
     'اكتب الشروط المعتمدة واختر «إرسال الشروط النهائية للعميل». سيعود الطلب للمراجعة بعد موافقة العميل داخل حسابه.':
       'Enter the approved terms and choose “Send final terms to customer.” The request returns to review after the customer consents in their account.',
     'سيؤدي إرسال إصدار جديد إلى طلب موافقة العميل مرة أخرى. هل تريد المتابعة؟':
       'Sending a new version will require customer consent again. Continue?',
     'أرسل الشروط النهائية وانتظار موافقة العميل':
       'Send final terms and wait for customer consent',
    'التفعيل يتحقق من عضوية OWNER النشطة، الخطة المطابقة، الاشتراك والتخزين الأساسي. عند غياب واتساب يظل التفعيل محجوبًا؛ لا يوجد تجاوز يدوي.':
      'Activation verifies an active OWNER membership, matching plan, subscription, and base storage. Activation remains blocked without WhatsApp; there is no manual bypass.',
    'لإعداد مستأجر واشتراك عبر المسارات القائمة:':
      'Set up a tenant and subscription through the existing workflows:',
    'إعداد المنصة': 'Platform setup', 'إعداد الفريق': 'Team setup',
    'منصة الاشتراكات': 'Subscription platform', 'تنزيل محمي': 'Secure download',
    'قبول': 'Accept', 'قبول المستند': 'Accept document',
    'قبول المستند لا يثبت السداد ولا يفعّل الاشتراك.':
      'Accepting the receipt file does not confirm payment or activate the subscription.',
    'رفض': 'Reject', 'لا توجد مستندات مرفوعة.': 'No documents uploaded.',
    'الفاتورة': 'Invoice',
    'الإصدار يتطلب سياسة بائع منشورة ومراجعة مالية مستقلة واشتراكًا نشطًا. لا يمكن وضع علامة مدفوع يدويًا؛ الربط يتم بمراجعة تحويل حقيقي.':
      'Issuing requires published seller terms, an independent finance review, and an active subscription. Payments cannot be marked manually; they are matched to a real transfer.',
    '· المجموع': '· Total', '· مسودة غير صادرة وليست إقرار امتثال ضريبي':
      '· Draft only; not an issued invoice or tax-compliance statement',
    'إصدار': 'Issue invoice', 'ربط تحويل معتمد': 'Match approved transfer',
    'إبطال': 'Void', 'المبلغ الأساسي المُدخل بالهللات': 'Base amount entered in halalas',
    'قيمة الضريبة المُدخلة بالهللات (لا تُحسب تلقائيًا)':
      'Tax entered in halalas (not calculated automatically)',
    'تاريخ الاستحقاق': 'Due date', 'الوصف': 'Description',
    'إنشاء مسودة فاتورة': 'Create invoice draft',
    'أدخل المبلغ والضريبة يدويًا كهللات صحيحة؛ لا يُستنتج معدل ضريبة أو اعتماد ضريبي.':
      'Enter the amount and tax as whole halalas. No tax rate or approval is inferred.',
    'لا يوجد سجل بعد.': 'No record yet.', 'استلام الطلب لنفسي': 'Claim request for myself',
    'تم تسجيل الإجراء.': 'Action recorded.', 'تعذر الإجراء.': 'Action failed.',
    'تعذر تنزيل الملف.': 'Could not download the file.',
    'أعد المحاولة بالبيانات نفسها للعملية السابقة أولًا.':
      'Retry the previous operation with the same data first.',
    'اكتب سبب رفض المستند:': 'Enter a reason for rejecting the document:',
    'تمت مراجعة المستند.': 'Document reviewed.', 'تعذرت مراجعة الملف.': 'Could not review the document.',
    'أدخل المبالغ بالهللات كأعداد صحيحة، ووصف تاريخًا بصيغة YYYY-MM-DD.':
      'Enter amounts as whole halalas and dates in YYYY-MM-DD format.',
    'أنشئت مسودة الفاتورة.': 'Invoice draft created.',
    'تعذر إنشاء الفاتورة.': 'Could not create the invoice.',
    'أدخل معرّف التحويل المعتمد المطابق لهذا الاشتراك:':
      'Enter the approved transfer ID matching this subscription:',
    'سبب الإصدار (تأكد من المراجعة المستقلة):':
      'Reason for issuing (confirm the independent review):',
    'سبب الإبطال:': 'Reason for voiding:',
    'ربط تحويل معتمد عبر المراجعة المالية': 'Match an approved transfer through finance review',
    'تم تحديث الفاتورة.': 'Invoice updated.', 'تعذر الإجراء المالي.': 'Financial action failed.',
    'مسودة تجريبية': 'Test draft', 'تحرير مسودة الكتالوج': 'Edit catalog draft',
    '· المنشور': '· Published',
    'التسجيل في الحساب واستقبال الطلبات إعدادان منفصلان. المسودة لا تظهر للعملاء حتى ينشرها مراجع مستقل.':
      'Account registration and request intake are separate settings. Customers cannot see the draft until an independent reviewer publishes it.',
    'السماح بإنشاء حسابات العملاء': 'Allow customer account creation',
    'السماح باستقبال طلبات جديدة': 'Allow new requests',
    'شروط تقديم الطلب والسياسات': 'Request terms and policies',
    'راجع النص واستبدله بشروط معتمدة قبل نشرها للعملاء. لن تظهر تعديلات المسودة قبل النشر المستقل.':
      'Review and replace this text with approved terms before publishing. Draft changes stay hidden until an independent review.',
    'الخدمات': 'Services', 'إضافة خدمة': 'Add service', 'الباقات المحددة': 'Selected plans',
    'متطلبات المستندات': 'Document requirements', 'إضافة متطلب': 'Add requirement',
    'سياسة البائع': 'Seller policy',
    'يمكن إبقاؤها فارغة؛ الفوترة لا تتاح قبل اعتماد سياسة منشورة مستقلة.':
      'This can remain blank. Invoicing stays unavailable until an independent review publishes a policy.',
    'نشر مستقل': 'Publish with independent review',
    'النشر يتطلب مراجعًا مختلفًا عن محرر المسودة. لا يعدّل الحفظ المحتوى المنشور.':
      'Publishing requires a reviewer other than the draft editor. Saving does not change published content.',
    'يوجد إصدار منشور': 'A published version exists', 'لا يوجد إصدار منشور': 'No published version',
    'الطلبات الأولية مفتوحة للمراجعة، دون اشتراك أو التزام مالي قبل اعتماد الشروط النهائية.':
      'Preliminary requests are open for review, without a subscription or financial commitment before final terms are approved.',
    'استقبال الطلبات الأولية مغلق.': 'Preliminary request intake is closed.',
    'اسم البائع': 'Seller name', 'العنوان': 'Address', 'الرقم الضريبي': 'Tax number',
    'بادئة الفاتورة': 'Invoice prefix',
    'يمكن حفظ المسودة دون شروط، لكن النشر واستقبال الطلبات يظلان مغلقين حتى اعتماد الشروط.':
      'The draft can be saved without terms, but publishing and request intake remain closed until terms are approved.',
    'المفتاح': 'Key', 'منشورة': 'Published', 'حذف': 'Delete',
    'وصف الباقة': 'Plan description', 'الخصائص، خاصية واحدة في كل سطر':
      'Features, one per line', 'معرّف الخطة المرتبطة': 'Linked plan ID',
    'غير محدد': 'Unspecified', 'الاسم الظاهر': 'Display name', 'مطلوب': 'Required',
    'أكمل جميع حقول سياسة البائع أو اتركها كلها فارغة.':
      'Complete every seller-policy field or leave all of them blank.',
    'سبب النشر المستقل:': 'Reason for independent publication:',
    'أدخل الشروط صراحة قبل النشر.': 'Enter the terms explicitly before publishing.',
    'تم نشر الكتالوج.': 'Catalog published.', 'تم حفظ المسودة.': 'Draft saved.',
    'تعذر حفظ الكتالوج.': 'Could not save the catalog.',
    'إدارة الفواتير ضمن الطلبات': 'Manage invoices within requests',
    'اختر طلبًا من قائمة الطلبات لإدارة مسودته. لا تتوفر عملية تعيين مدفوع؛ تتم مطابقة التحويلات من مسار مراجعة الاشتراك القائم.':
      'Select a request to manage its draft. Payments cannot be marked manually; transfers are matched through the existing subscription review flow.',
    'عرض الطلبات والفواتير': 'View requests and invoices',
    'إنشاء المسودة لا يمثل فاتورة صادرة ولا ادعاء امتثال ضريبي. الإصدار يحتاج سياسة بائع منشورة ومراجعًا ماليًا مستقلاً واشتراكًا نشطًا.':
      'Creating a draft does not issue an invoice or claim tax compliance. Issuing requires published seller terms, an independent finance reviewer, and an active subscription.',
    'سجل التدقيق': 'Audit log', 'لا توجد أحداث متاحة.': 'No events available.',
    'ثنارة': 'Thanarah', 'البريد الإلكتروني': 'Email', 'كلمة المرور': 'Password',
    'خروج': 'Sign out', 'إعادة المحاولة': 'Try again', 'مسودة': 'Draft',
  });
  Object.assign(entries['/website-builder/'], {
    'واجهة الموقع': 'Website appearance', 'نبذة': 'About', 'التواصل': 'Contact',
    'رعاية هادئة': 'Calm care', 'مساحات واضحة وهوية متزنة': 'Clear spaces and a balanced identity',
    'تحريرية': 'Editorial', 'عنوان بارز ومحتوى متتابع': 'Bold heading and flowing content',
    'نسيم الساحل': 'Coastal breeze', 'درجات باردة وتكوين مفتوح': 'Cool tones and an open composition',
    'نشط': 'Active', 'مؤرشف': 'Archived', 'جديد': 'New',
    'تم التواصل': 'Contacted', 'مغلق': 'Closed', 'تسجيل الدخول': 'Sign in',
    'إعادة المحاولة': 'Try again', 'اختيار مساحة عمل أخرى': 'Choose another workspace',
    'تعديلات غير محفوظة · تعذّر حفظ نسخة استرداد محلية':
      'Unsaved changes · Could not save a local recovery copy',
    'ثنارة': 'Thanarah', 'تغيير مساحة العمل': 'Change workspace',
    'أدوات محرر الموقع': 'Website editor tools', '· الإصدار الحالي': '· Current version',
    'تراجع': 'Undo', 'إعادة': 'Redo', 'هوية الموقع': 'Website identity',
    'مسودة خاصة': 'Private draft', 'اسم العيادة كما سيظهر': 'Clinic name as displayed',
    'عبارة تعريفية': 'Tagline', 'نص الشعار': 'Logo text',
    'مسار صورة الشعار': 'Logo image path',
    'استخدم ملف شعار معتمدًا من أصول ثنارة.': 'Use an approved logo file from Thanarah assets.',
    'المعرّف التجريبي': 'Test identifier', 'الخط العربي': 'Arabic font',
    'اللون الأساسي': 'Primary color', 'لون مساعد': 'Accent color',
    'هذا رابط اختبار داخل بيئة ثنارة فقط. لم يتم ربط نطاق مخصص أو نشر استضافة.':
      'This is a test link inside Thanarah only. No custom domain or hosting has been connected.',
    'اختر التكوين': 'Choose a layout', 'يمكن تغييره قبل النشر': 'Can be changed before publishing',
    'قوالب الموقع': 'Website templates', 'صفحات الموقع': 'Website pages',
    'أنشئ صفحة أولى، ثم أضف لها أقسامًا من الأنواع المعتمدة.':
      'Create a first page, then add supported section types.',
    'عنوان الصفحة': 'Page title', 'معرّف الصفحة': 'Page ID',
    'ظاهرة للزوار': 'Visible to visitors', 'أقسام الصفحة': 'Page sections',
    'اسحب للترتيب أو استخدم أزرار التحريك': 'Drag to reorder or use the move buttons',
    'نوع القسم': 'Section type', 'إضافة قسم': 'Add section',
    'صفحة بلا عنوان': 'Untitled page', 'الصفحة الرئيسية مطلوبة': 'A home page is required',
    'لا توجد أقسام بعد. أضف قسمًا مدعومًا لبناء الصفحة.':
      'No sections yet. Add a supported section to build the page.',
    'عنوان الواجهة': 'Display heading', 'نص تمهيدي': 'Introductory text',
    'نص الزر الاختياري': 'Optional button text', 'عنوان القسم': 'Section heading',
    'النص': 'Text', 'اختر من سجل الأطباء': 'Choose from the doctor directory',
    'اختر من سجل الخدمات': 'Choose from the service catalog',
    'لا توجد سجلات متاحة في الكتالوج الحالي.':
      'No records are available in the current catalog.',
    'معلومات التواصل المتاحة': 'Available contact information',
    'رقم التواصل': 'Contact number', 'لا توجد سجلات منشورة للاختيار.':
      'No published records are available to select.',
    'المنشأة التي تستقبل طلبات الموقع': 'Clinic receiving website requests',
    'اختر منشأة': 'Choose a clinic', 'الفرع': 'Branch',
    'اختيار الفرع عند طلب الموعد': 'Choose a branch when requesting an appointment',
    'اتركه دون اختيار لعرض الفروع النشطة للزائر.':
      'Leave blank to show visitors all active branches.',
    'رسالة توضيحية': 'Helpful message',
    'الخدمات التي يقبل الموقع طلبها': 'Services available for website requests',
    'الأطباء الذين يقبل الموقع طلبهم': 'Doctors available for website requests',
    'ملاحظة الحجز': 'Booking note',
    'اسحب أو استخدم Alt مع الأسهم لإعادة الترتيب':
      'Drag or use Alt with the arrow keys to reorder',
    'اسحب أو استخدم Alt مع الأسهم': 'Drag or use Alt with the arrow keys',
    'تحريك القسم لأعلى': 'Move section up', 'تحريك القسم لأسفل': 'Move section down',
    'سجل النسخ': 'Version history', 'تحديث': 'Refresh',
    'لا توجد إصدارات محفوظة حتى الآن. بعد النشر ستظهر النسخ هنا.':
      'No saved versions yet. Versions will appear here after publishing.',
    'استعادة الإصدار': 'Restore version', 'استعادة ونشر': 'Restore and publish',
    'استعادة كمسودة': 'Restore as draft', 'طلبات الحجز من الموقع': 'Website booking requests',
    'هذه طلبات تواصل وليست مواعيد محجوزة. بعد التواصل مع المراجع، أنشئ الموعد المؤكد من صفحة':
      'These are contact requests, not booked appointments. After contacting the reviewer, create the confirmed appointment from',
    'المواعيد': 'Appointments', 'لا توجد طلبات حجز نشطة من الموقع.':
      'No active website booking requests.',
    'جارٍ تحميل الطلبات…': 'Loading requests…', 'الموقع:': 'Website:',
    'رقم الطلب:': 'Request number:', 'إغلاق الطلب': 'Close request',
    'وقت غير متاح': 'Time unavailable', 'استعادة إلى المسودة': 'Restore to draft',
    'حفظ مسودة': 'Save draft', 'نشر': 'Publish', 'إصدار محفوظ': 'Saved version',
    'معاينة خاصة للمسودة': 'Private draft preview', 'لا تمثل النسخة المنشورة':
      'This is not the published version',
    'المعرّف التجريبي:': 'Test identifier:', 'حجم المعاينة': 'Preview size',
    'حاسوب': 'Desktop', 'هاتف': 'Phone',
    'هذه المعاينة محلية للمسودة. الموقع العام يعرض النسخة المنشورة فقط.':
      'This is a local draft preview. The public site shows published content only.',
    'موصل مواقع العيادات غير متاح بعد. أعد تحميل الصفحة بعد تحديث خدمة ثنارة.':
      'The clinic website connector is not available yet. Reload after Thanarah service updates.',
    'تعذّر تحميل خدمة الدخول': 'Could not load sign-in service',
    'لم يتم العثور على موصل جلسة ثنارة في هذه الصفحة.':
      'The Thanarah session connector was not found on this page.',
    'سجّل الدخول للمتابعة': 'Sign in to continue',
    'يتطلب محرر موقع العيادة جلسة عمل مخوّلة.':
      'The clinic website editor requires an authorized workspace session.',
    'تعذّر استعادة الجلسة': 'Could not restore the session',
    'تحقق من الاتصال ثم أعد المحاولة.': 'Check your connection and try again.',
    'جارٍ تحميل مساحات العمل…': 'Loading workspaces…',
    'لا توجد مساحة عمل': 'No workspace available',
    'لم تتوفر مساحة عمل لهذا الحساب بعد.': 'No workspace is available for this account yet.',
    'تعذّر تحميل مساحات العمل': 'Could not load workspaces',
    'حاول مرة أخرى.': 'Try again.',
    'لا تتوفر صلاحية إدارة المواقع': 'Website management permission is unavailable',
    'تحتاج هذه المساحة إلى الصلاحية tenant.websites.manage. لم تُحمّل بيانات الموقع.':
      'This workspace requires tenant.websites.manage. Website data was not loaded.',
    'جارٍ تحميل إعداد الموقع وكتالوج العيادة…':
      'Loading website settings and clinic catalog…',
    'استُعيدت مسودتك المحلية. تغيّر إصدار الخادم؛ راجع التعارض قبل الحفظ.':
      'Your local draft was restored. The server version changed; review the conflict before saving.',
    'استُعيدت تعديلات المسودة المحلية غير المحفوظة.':
      'Unsaved local draft changes were restored.',
    'انتهت جلسة الدخول': 'Session expired',
    'سجّل الدخول مجددًا للعودة إلى محرر الموقع.':
      'Sign in again to return to the website editor.',
    'تأكد من صلاحيات مساحة العمل قبل متابعة تحرير الموقع.':
      'Check workspace permissions before continuing to edit the website.',
    'تعذّر تحميل بيانات الموقع': 'Could not load website data',
    'حاول تحميل البيانات مرة أخرى.': 'Try loading the data again.',
    'حُفظت المسودة.': 'Draft saved.', 'تعذّر حفظ المسودة.': 'Could not save the draft.',
    'تغيّرت النسخة على الخادم منذ تحميلها. بقيت تعديلاتك الحالية محفوظة في المحرر فقط.':
      'The server version changed since it was loaded. Your current edits remain in the editor only.',
    'إعادة المحاولة مع أحدث إصدار': 'Retry with the latest version',
    'تحميل نسخة الخادم': 'Load server version',
    'تعذّر تحديث رقم الإصدار.': 'Could not update the version number.',
    'جارٍ تحميل أحدث نسخة…': 'Loading latest version…',
    'تم تحميل أحدث نسخة من الخادم.': 'The latest server version was loaded.',
    'تعذّر إعادة التحميل.': 'Could not reload.',
    'تعذّر تحميل سجل الإصدارات.': 'Could not load version history.',
    'تعذّر تحميل طلبات الموقع.': 'Could not load website requests.',
    'سُجل التواصل مع صاحب الطلب.': 'Contact with the requester was recorded.',
    'أُغلق الطلب.': 'Request closed.', 'تعذّر تحديث الطلب.': 'Could not update the request.',
    'إلغاء': 'Cancel', 'تأكيد': 'Confirm', 'نشر نسخة الموقع؟': 'Publish this website version?',
    'سيصبح محتوى المسودة الحالية هو المحتوى المعروض على الرابط العام. يمكنك مراجعة النسخة الخاصة قبل المتابعة.':
      'The current draft will become public. You can review the private preview before continuing.',
    'متابعة': 'Continue', 'تم نشر النسخة الحالية.': 'Current version published.',
    'تعذّر نشر الموقع.': 'Could not publish the website.',
    'ستُستبدل أيضًا تعديلاتك غير المحفوظة.': 'Your unsaved changes will also be replaced.',
    'سيُستعاد الإصدار': 'This version will be restored',
    'إلى الموقع العام مباشرة، وسيُسجّل ذلك كإصدار جديد.':
      'to the public site immediately and recorded as a new version.',
    'سيُنشأ محتوى المسودة من الإصدار': 'A draft will be created from version',
    '. لا تتغير النسخة العامة.': '. The public version will not change.',
    'استعادة إصدار؟': 'Restore version?', 'تمت استعادة الإصدار ونشره.':
      'Version restored and published.',
    'تمت استعادة الإصدار إلى المسودة.': 'Version restored to the draft.',
    'تعذّرت استعادة الإصدار.': 'Could not restore the version.',
    'عنوان الصفحة الجديدة': 'New page title', 'حذف القسم؟': 'Delete this section?',
    'سيُحذف هذا القسم من المسودة. يمكنك حفظ التغيير بعد ذلك.':
      'This section will be removed from the draft. You can save the change afterward.',
    'يجب الاحتفاظ بالصفحة الرئيسية.': 'The home page must remain.',
    'حذف الصفحة؟': 'Delete this page?',
    'سيُحذف محتوى الصفحة من المسودة. لا يمكن التراجع بعد حفظ التغيير.':
      'This page will be removed from the draft. This cannot be undone after saving.',
    'طلب حجز': 'Booking request',
    'سجّل الدخول مجددًا لمتابعة إدارة الموقع.':
      'Sign in again to continue managing the website.',
    'البريد الإلكتروني': 'Email',
    'لم يتم العثور على موصل جلسة ثنارة في هذه الصفحة.':
      'The Thanarah session connector was not found on this page.',
  });
  root.ThanarahTranslations = root.ThanarahTranslations || {};
  for (const [path, dictionary] of Object.entries(entries)) {
    root.ThanarahTranslations[path] = Object.assign(root.ThanarahTranslations[path] || {}, dictionary);
  }
})(window);
