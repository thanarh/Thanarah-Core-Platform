export type ProjectMode = 'ISOLATED_SITE' | 'SOFTWARE_PROJECT';

export interface CustomerProjectTemplate {
  id: string;
  version: string;
  name: string;
  mode: ProjectMode;
  summary: string;
  scope: string[];
}

export const CUSTOMER_PROJECT_TEMPLATES: readonly CustomerProjectTemplate[] = [
  {
    id: 'clinic-site-basic',
    version: '1.0.0',
    name: 'موقع عيادة أساسي',
    mode: 'ISOLATED_SITE',
    summary: 'نطاق تأسيسي لموقع عيادة عربي متجاوب.',
    scope: ['الصفحة الرئيسية', 'الخدمات', 'معلومات التواصل'],
  },
  {
    id: 'clinic-software-foundation',
    version: '1.0.0',
    name: 'أساس مشروع برمجي',
    mode: 'SOFTWARE_PROJECT',
    summary: 'نطاق تأسيسي لتطبيق عيادة يحتاج تطويرًا مستقلًا.',
    scope: ['تحديد الوحدات', 'واجهات API', 'اختبارات أساسية'],
  },
];

export function findCustomerProjectTemplate(id: string, version: string) {
  return CUSTOMER_PROJECT_TEMPLATES.find(
    (template) => template.id === id && template.version === version,
  );
}
