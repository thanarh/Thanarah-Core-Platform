import { resolve } from 'node:path';
import { THANARAH_EMAIL_LOGO_CID } from './customer-final-terms.template';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/gu, (c) => `&#${c.charCodeAt(0)};`);

/** A link gets a button, a lone code gets its own box, everything else is a paragraph. */
function block(line: string): string {
  if (/^https:\/\/\S+$/u.test(line)) {
    const url = escapeHtml(line);
    return `<p style="margin:24px 0;text-align:center"><a href="${url}" style="display:inline-block;background:#1f5c48;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 34px;border-radius:10px">فتح الرابط</a></p><p style="margin:0 0 16px;font-size:12px;color:#7a857f;text-align:center;word-break:break-all">إن لم يعمل الزر انسخ الرابط:<br><a href="${url}" dir="ltr" style="color:#1f5c48">${url}</a></p>`;
  }
  if (/^[A-Za-z0-9_-]{6,}$/u.test(line)) {
    return `<p dir="ltr" style="margin:20px 0;padding:16px;background:#f3f6f3;border:1px dashed #9db8ab;border-radius:10px;text-align:center;font-family:monospace;font-size:20px;font-weight:bold;color:#17352b;word-break:break-all">${line}</p>`;
  }
  return `<p style="margin:0 0 14px;font-size:16px;line-height:1.9;color:#2c3b35">${escapeHtml(line)}</p>`;
}

/** The shared Thanarah frame for account emails. Images travel inside the message. */
export function brandedMessage(subject: string, text: string) {
  const body = text.split('\n').map((line) => line.trim()).filter(Boolean).map(block).join('');
  const html = `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;padding:0;background:#f2f0ea">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f0ea;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e6e1d5;font-family:Tahoma,Arial,sans-serif;text-align:right">
<tr><td style="height:6px;background:#1f5c48;font-size:0">&nbsp;</td></tr>
<tr><td align="center" style="padding:28px 24px 8px"><img src="cid:${THANARAH_EMAIL_LOGO_CID}" width="72" height="72" alt="ثنارة" style="display:block;border:0"><div style="margin-top:10px;font-size:22px;font-weight:bold;color:#1f5c48">ثنارة</div></td></tr>
<tr><td style="padding:12px 30px 24px"><h1 style="margin:0 0 18px;font-size:19px;color:#17352b;text-align:center">${escapeHtml(subject.replace(/^ثنارة\s*—\s*/u, ''))}</h1>${body}</td></tr>
<tr><td align="center" style="padding:16px 24px;background:#faf8f3;border-top:1px solid #eee8da;font-size:12px;color:#8a8f8b">رسالة أمنية من منصة ثنارة. إن لم تطلبها فتجاهلها.</td></tr>
</table></td></tr></table></body></html>`;
  return {
    text,
    html,
    attachments: [
      {
        filename: 'thanarah-logo.png',
        path: resolve(process.cwd(), 'public/assets/logo-mark.png'),
        cid: THANARAH_EMAIL_LOGO_CID,
        contentDisposition: 'inline' as const,
        contentType: 'image/png',
      },
    ],
  };
}
