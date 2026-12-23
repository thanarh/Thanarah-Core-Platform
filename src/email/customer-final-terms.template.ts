export interface CustomerFinalTermsTemplateInput {
  customerName: string;
  orderId: string;
  termsVersion: number;
  termsText: string;
  customerPortalUrl: string;
}

export const THANARAH_EMAIL_LOGO_CID = 'thanarah-logo@thanarah.com';
export const THANARAH_EMAIL_HERO_CID = 'thanarah-customer-journey@thanarah.com';
export const THANARAH_EMAIL_FOOTER_CID = 'thanarah-clinic-space@thanarah.com';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/gu, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character]!;
  });
}

export function buildCustomerFinalTermsEmail(message: CustomerFinalTermsTemplateInput): {
  subject: string;
  text: string;
  html: string;
} {
  const customerName = escapeHtml(message.customerName);
  const orderId = escapeHtml(message.orderId);
  const termsText = escapeHtml(message.termsText);
  const customerPortalUrl = new URL('/customer/', message.customerPortalUrl).toString();
  const publicHomeUrl = new URL('/', message.customerPortalUrl).toString();
  const instructions =
    'أرسل فريق ثنارة الشروط النهائية لطلب العيادة الموضح أدناه. يمكنك، إن رغبت، تسجيل موافقتك الاختيارية داخل حساب العميل في ثنارة: افتح الطلب واختر «أوافق على الشروط النهائية». عدم الموافقة لا يوقف تجهيز العيادة أو تفعيلها.';
  const subject = `الشروط النهائية لطلب العيادة · الإصدار ${message.termsVersion}`;
  const text = [
    `مرحبًا ${message.customerName}،`,
    '',
    instructions,
    '',
    `رقم الطلب: ${message.orderId}`,
    `إصدار الشروط: ${message.termsVersion}`,
    '',
    'الشروط النهائية:',
    message.termsText,
    '',
    `حساب العيادة: ${customerPortalUrl}`,
    `موقع ثنارة: ${publicHomeUrl}`,
    '',
    'إذا لم تكن أنت من قدّم الطلب، تجاهل هذه الرسالة وتواصل مع ثنارة.',
  ].join('\n');
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#e8eee9;color:#26372f;font-family:Arial,Tahoma,sans-serif;-webkit-text-size-adjust:100%">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(instructions)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#e8eee9">
      <tr>
        <td align="center" style="padding:28px 12px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:680px;background-color:#f8faf7;border:1px solid #d9e2db;border-radius:16px;overflow:hidden">
            <tr>
              <td style="padding:18px 24px;background-color:#f8faf7;border-bottom:1px solid #d9e2db">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="right" valign="middle">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td valign="middle" style="padding-left:10px">
                            <img src="cid:${THANARAH_EMAIL_LOGO_CID}" width="42" height="42" alt="شعار ثنارة" style="display:block;width:42px;height:42px;border:0;outline:none;text-decoration:none">
                          </td>
                          <td valign="middle" style="font-size:23px;font-weight:800;letter-spacing:0;color:#1d5039">ثنارة<span style="display:block;padding-top:4px;font-size:10px;font-weight:500;color:#52645a">بنية رقمية للرعاية الصحية</span></td>
                        </tr>
                      </table>
                    </td>
                    <td align="left" valign="middle">
                      <a href="${escapeHtml(customerPortalUrl)}" style="display:inline-block;padding:10px 15px;border:1px solid #d9e2db;border-radius:12px;color:#1d5039;background-color:#f3f6f2;font-size:13px;font-weight:700;text-decoration:none">حساب العيادة</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0;background-color:#e9f0e9">
                <img src="cid:${THANARAH_EMAIL_HERO_CID}" width="680" alt="منظومة ثنارة ومساحة العيادة" style="display:block;width:100%;max-width:680px;height:auto;border:0;outline:none;text-decoration:none">
              </td>
            </tr>
            <tr>
              <td style="padding:26px 32px 8px">
                <p style="margin:0 0 8px;font-size:12px;line-height:1.7;font-weight:700;color:#285b41">رحلة عيادتك مع ثنارة</p>
                <h1 style="margin:0;font-size:27px;line-height:1.5;font-weight:800;color:#26372f">الشروط النهائية لطلب العيادة</h1>
                <p style="margin:14px 0 0;font-size:16px;line-height:1.9;color:#26372f">مرحبًا ${customerName}،</p>
                <p style="margin:8px 0 0;font-size:14px;line-height:1.9;color:#52645a">${escapeHtml(instructions)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 24px 20px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:8px 0">
                  <tr>
                    <td width="65%" valign="top" style="padding:14px 16px;background-color:#f3f6f2;border:1px solid #d9e2db;border-radius:12px">
                      <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#52645a">رقم الطلب</p>
                      <p dir="ltr" style="margin:0;font-size:14px;line-height:1.6;font-weight:700;text-align:right;overflow-wrap:anywhere;color:#26372f">${orderId}</p>
                    </td>
                    <td width="35%" valign="top" style="padding:14px 16px;background-color:#f3f6f2;border:1px solid #d9e2db;border-radius:12px">
                      <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#52645a">إصدار الشروط</p>
                      <p style="margin:0;font-size:14px;line-height:1.6;font-weight:700;color:#26372f">${message.termsVersion}</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 24px">
                <h2 style="margin:0 0 12px;font-size:18px;line-height:1.6;color:#26372f">الشروط النهائية</h2>
                <div style="padding:18px 20px;background-color:#fffefa;border:1px solid #d9e2db;border-right:4px solid #285b41;border-radius:12px;font-size:14px;line-height:2;color:#26372f;white-space:pre-wrap;overflow-wrap:anywhere">${termsText}</div>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:0 32px 28px">
                <a href="${escapeHtml(customerPortalUrl)}" style="display:inline-block;padding:14px 28px;border-radius:12px;background-color:#1d5039;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none">افتح حساب العيادة</a>
                <p style="margin:12px 0 0;font-size:12px;line-height:1.8;color:#52645a">موافقتك داخل الحساب اختيارية، ولا توقف تجهيز العيادة أو تفعيلها.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 24px;background-color:#1d5039">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td valign="middle" style="padding-left:18px">
                      <img src="cid:${THANARAH_EMAIL_FOOTER_CID}" width="170" alt="مساحة عيادة هادئة" style="display:block;width:170px;max-width:100%;height:auto;border:0;border-radius:10px;outline:none;text-decoration:none">
                    </td>
                    <td valign="middle" style="font-size:13px;line-height:1.9;color:#f8faf7">
                      <p style="margin:0 0 6px;font-size:16px;font-weight:700;color:#ffffff">مساحة عيادتك، بخطوات أوضح</p>
                      <p style="margin:0;color:#dce8dd">نرافقك من الطلب إلى تجهيز حساب العيادة.</p>
                      <p style="margin:12px 0 0">
                        <a href="${escapeHtml(publicHomeUrl)}" style="color:#e1edc3;text-decoration:underline">زيارة موقع ثنارة</a>
                        <span style="padding:0 7px;color:#a6c1ab">·</span>
                        <a href="${escapeHtml(customerPortalUrl)}" style="color:#e1edc3;text-decoration:underline">حساب العيادة</a>
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 24px;background-color:#f3f6f2">
                <p style="margin:0;font-size:12px;line-height:1.8;color:#52645a">إذا لم تكن أنت من قدّم الطلب، تجاهل هذه الرسالة وتواصل مع فريق ثنارة.</p>
                <p style="margin:8px 0 0;font-size:11px;line-height:1.7;color:#718077">رسالة آلية مرتبطة بطلبك لدى ثنارة.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
