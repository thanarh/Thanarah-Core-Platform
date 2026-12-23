export interface CustomerFinalTermsTemplateInput {
  customerName: string;
  orderId: string;
  termsVersion: number;
  termsText: string;
}

export const THANARAH_EMAIL_LOGO_CID = 'thanarah-logo@thanarah.com';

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
  <body style="margin:0;padding:0;background-color:#f1f3ee;color:#20352b;font-family:Arial,Tahoma,sans-serif;-webkit-text-size-adjust:100%">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(instructions)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f3ee">
      <tr>
        <td align="center" style="padding:28px 12px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;background-color:#fffefa;border:1px solid #d9e1d7;border-radius:16px;overflow:hidden">
            <tr>
              <td style="height:6px;background-color:#28583f;font-size:0;line-height:0">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:24px 28px 20px;border-bottom:1px solid #e6ebe3">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="right" valign="middle">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td valign="middle" style="padding-left:12px">
                            <img src="cid:${THANARAH_EMAIL_LOGO_CID}" width="48" height="48" alt="شعار ثنارة" style="display:block;width:48px;height:48px;border:0;outline:none;text-decoration:none">
                          </td>
                          <td valign="middle" style="font-size:24px;font-weight:700;letter-spacing:0;color:#174634">ثنارة</td>
                        </tr>
                      </table>
                    </td>
                    <td align="left" valign="middle" style="font-size:12px;color:#718077">بنية رقمية للرعاية الصحية</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:30px 32px 8px">
                <p style="margin:0 0 10px;font-size:13px;line-height:1.7;font-weight:700;color:#66816e">معلومات طلبك</p>
                <h1 style="margin:0;font-size:27px;line-height:1.5;font-weight:700;color:#20352b">الشروط النهائية لطلب العيادة</h1>
                <p style="margin:14px 0 0;font-size:16px;line-height:1.9;color:#46584c">مرحبًا ${customerName}،</p>
                <p style="margin:8px 0 0;font-size:14px;line-height:1.9;color:#596b60">${escapeHtml(instructions)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:8px 0">
                  <tr>
                    <td width="65%" valign="top" style="padding:14px 16px;background-color:#f3f6f0;border:1px solid #e0e8df;border-radius:10px">
                      <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#718077">رقم الطلب</p>
                      <p dir="ltr" style="margin:0;font-size:14px;line-height:1.6;font-weight:700;text-align:right;overflow-wrap:anywhere;color:#20352b">${orderId}</p>
                    </td>
                    <td width="35%" valign="top" style="padding:14px 16px;background-color:#f3f6f0;border:1px solid #e0e8df;border-radius:10px">
                      <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#718077">إصدار الشروط</p>
                      <p style="margin:0;font-size:14px;line-height:1.6;font-weight:700;color:#20352b">${message.termsVersion}</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 28px">
                <h2 style="margin:0 0 12px;font-size:18px;line-height:1.6;color:#20352b">الشروط النهائية</h2>
                <div style="padding:18px 20px;background-color:#f8f7f1;border:1px solid #e7e4d7;border-right:4px solid #b69a5a;border-radius:10px;font-size:14px;line-height:2;color:#37483e;white-space:pre-wrap;overflow-wrap:anywhere">${termsText}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background-color:#edf3ec;border-top:1px solid #dce7da">
                <p style="margin:0;font-size:13px;line-height:1.9;color:#46584c">موافقتك داخل الحساب اختيارية، ولا توقف تجهيز العيادة أو تفعيلها.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px 24px">
                <p style="margin:0;font-size:12px;line-height:1.8;color:#718077">إذا لم تكن أنت من قدّم الطلب، تجاهل هذه الرسالة وتواصل مع فريق ثنارة.</p>
                <p style="margin:12px 0 0;font-size:13px;line-height:1.8;font-weight:700;color:#28583f">فريق ثنارة</p>
              </td>
            </tr>
          </table>
          <p style="margin:14px 0 0;font-size:11px;line-height:1.7;color:#87938a">هذه رسالة آلية مرتبطة بطلبك لدى ثنارة.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
