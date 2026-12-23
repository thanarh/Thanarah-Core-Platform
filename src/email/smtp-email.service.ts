import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { ConfigService } from '../config/config.service';

export interface CustomerFinalTermsEmail {
  to: string;
  customerName: string;
  orderId: string;
  termsVersion: number;
  termsText: string;
}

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

@Injectable()
export class SmtpEmailService {
  constructor(private readonly config: ConfigService) {}

  async sendCustomerFinalTerms(message: CustomerFinalTermsEmail): Promise<void> {
    if (!this.config.smtpEnabled || !this.config.smtpPassword.trim()) {
      throw new ServiceUnavailableException({
        code: 'CUSTOMER_EMAIL_NOT_CONFIGURED',
        message: 'إرسال البريد غير مفعّل أو لم تكتمل إعداداته.',
      });
    }

    const transporter = nodemailer.createTransport({
      host: this.config.smtpHost,
      port: this.config.smtpPort,
      secure: true,
      auth: {
        user: this.config.smtpUsername,
        pass: this.config.smtpPassword,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      tls: { minVersion: 'TLSv1.2' },
    });

    const greeting = `مرحبًا ${message.customerName}،`;
    const instructions =
      'أرسل فريق ثنارة الشروط النهائية لطلب العيادة الموضح أدناه. يمكنك، إن رغبت، تسجيل موافقتك الاختيارية داخل حساب العميل في ثنارة: افتح الطلب واختر «أوافق على الشروط النهائية». عدم الموافقة لا يوقف تجهيز العيادة أو تفعيلها.';
    const subject = `الشروط النهائية لطلب العيادة · الإصدار ${message.termsVersion}`;
    const text = [
      greeting,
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
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;line-height:1.8;color:#183f32"><main style="max-width:680px;margin:24px auto;padding:24px;border:1px solid #dce4dc;border-radius:12px"><h1 style="font-size:22px">الشروط النهائية لطلب العيادة</h1><p>${escapeHtml(greeting)}</p><p>${escapeHtml(instructions)}</p><p><strong>رقم الطلب:</strong> ${escapeHtml(message.orderId)}<br><strong>إصدار الشروط:</strong> ${message.termsVersion}</p><h2 style="font-size:18px">الشروط النهائية</h2><div style="white-space:pre-wrap;border:1px solid #dce4dc;border-radius:8px;padding:16px">${escapeHtml(message.termsText)}</div><p>إذا لم تكن أنت من قدّم الطلب، تجاهل هذه الرسالة وتواصل مع ثنارة.</p></main></body></html>`;

    try {
      await transporter.sendMail({
        from: { name: this.config.smtpFromName, address: this.config.smtpUsername },
        to: message.to,
        subject,
        text,
        html,
        messageId: `<customer-final-terms-${message.orderId}-v${message.termsVersion}@thanarah.com>`,
      });
    } catch {
      throw new ServiceUnavailableException({
        code: 'CUSTOMER_EMAIL_TRANSPORT_FAILED',
        message: 'تعذر إرسال البريد الآن. أعد المحاولة بنفس الإجراء.',
      });
    } finally {
      transporter.close();
    }
  }
}
