import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { resolve } from 'node:path';
import { ConfigService } from '../config/config.service';
import {
  buildCustomerFinalTermsEmail,
  THANARAH_EMAIL_LOGO_CID,
  THANARAH_EMAIL_HERO_CID,
  THANARAH_EMAIL_FOOTER_CID,
} from './customer-final-terms.template';
import { brandedMessage } from './branded-message.template';

export interface CustomerFinalTermsEmail {
  to: string;
  customerName: string;
  orderId: string;
  termsVersion: number;
  termsText: string;
}

@Injectable()
export class SmtpEmailService {
  constructor(private readonly config: ConfigService) {}

  private transport() {
    if (!this.config.smtpEnabled || !this.config.smtpPassword.trim()) {
      throw new ServiceUnavailableException({
        code: 'CUSTOMER_EMAIL_NOT_CONFIGURED',
        message: 'إرسال البريد غير مفعّل أو لم تكتمل إعداداته.',
      });
    }

    return nodemailer.createTransport({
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
  }
  accountOrigin() {
    const url = new URL(this.config.thanarahPublicAppUrl);
    if (url.protocol !== 'https:' || url.username || url.password)
      throw new ServiceUnavailableException({
        code: 'CUSTOMER_EMAIL_ORIGIN',
        message: 'يلزم إعداد رابط التطبيق العام الآمن HTTPS.',
      });
    this.transport().close();
    return url.origin;
  }

  async sendCustomerVerification(to: string, code: string): Promise<void> {
    const transporter = this.transport();
    try {
      await transporter.sendMail({
        from: { name: this.config.smtpFromName, address: this.config.smtpUsername },
        to,
        subject: 'تأكيد بريد حساب ثنارة',
        ...brandedMessage('تأكيد بريد حساب ثنارة', `رمز تأكيد بريد حساب ثنارة صالح لعشر دقائق. لا تشاركه مع أحد.\n${code}\nإذا لم تطلب الرمز فتجاهل الرسالة.`),
      });
    } catch {
      throw new ServiceUnavailableException({
        code: 'CUSTOMER_EMAIL_TRANSPORT_FAILED',
        message: 'تعذر إرسال رمز التأكيد. أعد المحاولة بعد دقيقة.',
      });
    } finally {
      transporter.close();
    }
  }

  async sendMembershipVerification(to: string, token: string): Promise<void> {
    const link = new URL('/membership-verification/', this.config.thanarahPublicAppUrl);
    if (link.protocol !== 'https:')
      throw new ServiceUnavailableException({
        code: 'MEMBERSHIP_EMAIL_FAILED',
        message: 'يجب ضبط رابط التطبيق الآمن HTTPS لإرسال التحقق.',
      });
    link.hash = token;
    const transporter = this.transport();
    try {
      const info = await transporter.sendMail({
        from: { name: this.config.smtpFromName, address: this.config.smtpUsername },
        to,
        subject: 'ثنارة — تحقق من بريدك قبل إضافة عضوية العيادة',
        ...brandedMessage('تحقق من بريدك', `طلب مسؤول المنصة التحقق من بريدك لإضافة عضوية عيادة. استخدم الرابط خلال 30 دقيقة لتعيين كلمة مرور جديدة وإنهاء الجلسات السابقة. لا تشارك الرابط. إذا لم تتوقع هذه الدعوة فتجاهل الرسالة.\n${link.href}`),
      });
      if (!info.accepted.length) throw new Error('Delivery rejected');
    } catch {
      throw new ServiceUnavailableException({
        code: 'MEMBERSHIP_EMAIL_FAILED',
        message: 'تعذر إرسال رابط التحقق. لم تتم إضافة العضوية.',
      });
    } finally {
      transporter.close();
    }
  }
  async sendSecurityMessage(to: string, subject: string, text: string) {
    const transporter = this.transport();
    try {
      const result = await transporter.sendMail({
        from: { name: this.config.smtpFromName, address: this.config.smtpUsername },
        to: { address: to, name: '' },
        subject,
        ...brandedMessage(subject, text),
      });
      if (!result.accepted.length) throw new Error();
    } catch {
      throw new ServiceUnavailableException({
        code: 'CUSTOMER_EMAIL_TRANSPORT_FAILED',
        message: 'تعذّر إرسال بريد التحقق. تحقق من إعدادات البريد وأعد المحاولة.',
      });
    } finally {
      transporter.close();
    }
  }
  async sendCustomerFinalTerms(message: CustomerFinalTermsEmail): Promise<void> {
    const transporter = this.transport();
    const content = buildCustomerFinalTermsEmail({
      ...message,
      customerPortalUrl: this.config.thanarahPublicAppUrl,
    });

    try {
      await transporter.sendMail({
        from: { name: this.config.smtpFromName, address: this.config.smtpUsername },
        to: message.to,
        ...content,
        attachments: [
          {
            filename: 'thanarah-logo.png',
            path: resolve(process.cwd(), 'public/assets/logo-mark.png'),
            cid: THANARAH_EMAIL_LOGO_CID,
            contentDisposition: 'inline',
            contentType: 'image/png',
          },
          {
            filename: 'thanarah-customer-journey.jpg',
            path: resolve(process.cwd(), 'public/assets/email-header.jpg'),
            cid: THANARAH_EMAIL_HERO_CID,
            contentDisposition: 'inline',
            contentType: 'image/jpeg',
          },
          {
            filename: 'thanarah-clinic-space.jpg',
            path: resolve(process.cwd(), 'public/assets/email-footer.jpg'),
            cid: THANARAH_EMAIL_FOOTER_CID,
            contentDisposition: 'inline',
            contentType: 'image/jpeg',
          },
        ],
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
