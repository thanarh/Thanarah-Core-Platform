import { ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import { SmtpEmailService } from '../src/email/smtp-email.service';
import {
  THANARAH_EMAIL_FOOTER_CID,
  THANARAH_EMAIL_HERO_CID,
  THANARAH_EMAIL_LOGO_CID,
} from '../src/email/customer-final-terms.template';

vi.mock('nodemailer', () => ({
  createTransport: vi.fn(),
}));

describe('SMTP customer email delivery', () => {
  const sendMail = vi.fn().mockResolvedValue({});
  const close = vi.fn();
  const config = {
    smtpEnabled: true,
    smtpHost: 'thanarah.com',
    smtpPort: 465,
    smtpUsername: 'noreply@thanarah.com',
    smtpPassword: 'synthetic-secret-not-used-for-network',
    smtpFromName: 'ثنارة',
    thanarahPublicAppUrl: 'https://thanarah.com',
  } as ConfigService;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(nodemailer.createTransport).mockReturnValue({
      sendMail,
      close,
    } as unknown as ReturnType<typeof nodemailer.createTransport>);
  });

  it('delivers the email challenge to the account and reports unavailable SMTP', async () => {
    const email = new SmtpEmailService(config);
    await email.sendCustomerVerification('customer@example.test', '1234567890abcdef');
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'customer@example.test',
        text: expect.stringContaining('1234567890abcdef'),
      }),
    );
    await expect(
      new SmtpEmailService({
        ...config,
        smtpEnabled: false,
      } as ConfigService).sendCustomerVerification('customer@example.test', '1234567890abcdef'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
  it('sends the approved terms with implicit TLS and escaped HTML', async () => {
    const email = new SmtpEmailService(config);

    await email.sendCustomerFinalTerms({
      to: 'customer@example.test',
      customerName: 'Synthetic customer',
      orderId: 'd3cc2cd2-a0bc-4798-8cc5-a95e1d490978',
      termsVersion: 2,
      termsText: 'Synthetic terms <script>alert(1)</script>',
    });

    expect(nodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'thanarah.com',
        port: 465,
        secure: true,
        auth: {
          user: 'noreply@thanarah.com',
          pass: 'synthetic-secret-not-used-for-network',
        },
        tls: { minVersion: 'TLSv1.2' },
      }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'customer@example.test',
        subject: expect.stringContaining('الإصدار 2'),
        text: expect.stringContaining('Synthetic terms <script>alert(1)</script>'),
      }),
    );
    const sentMessage = sendMail.mock.calls[0]?.[0] as nodemailer.SendMailOptions | undefined;
    expect(sentMessage?.html).toContain(`src="cid:${THANARAH_EMAIL_LOGO_CID}"`);
    expect(sentMessage?.html).toContain(`src="cid:${THANARAH_EMAIL_HERO_CID}"`);
    expect(sentMessage?.html).toContain(`src="cid:${THANARAH_EMAIL_FOOTER_CID}"`);
    expect(sentMessage?.html).toContain('href="https://thanarah.com/customer/"');
    expect(sentMessage?.html).toContain('Synthetic terms &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(sentMessage?.attachments).toEqual([
      expect.objectContaining({
        filename: 'thanarah-logo.png',
        cid: THANARAH_EMAIL_LOGO_CID,
        contentDisposition: 'inline',
        contentType: 'image/png',
      }),
      expect.objectContaining({
        filename: 'thanarah-customer-journey.jpg',
        cid: THANARAH_EMAIL_HERO_CID,
        contentDisposition: 'inline',
        contentType: 'image/jpeg',
      }),
      expect.objectContaining({
        filename: 'thanarah-clinic-space.jpg',
        cid: THANARAH_EMAIL_FOOTER_CID,
        contentDisposition: 'inline',
        contentType: 'image/jpeg',
      }),
    ]);
    expect(close).toHaveBeenCalledOnce();
  });

  it('does not create a transport while SMTP is disabled', async () => {
    const email = new SmtpEmailService({ ...config, smtpEnabled: false } as ConfigService);

    await expect(
      email.sendCustomerFinalTerms({
        to: 'customer@example.test',
        customerName: 'Synthetic customer',
        orderId: 'd3cc2cd2-a0bc-4798-8cc5-a95e1d490978',
        termsVersion: 1,
        termsText: 'Synthetic terms, no real customer data.',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(nodemailer.createTransport).not.toHaveBeenCalled();
  });

  it('converts provider errors to a safe retryable error and closes the transport', async () => {
    sendMail.mockRejectedValueOnce(new Error('synthetic provider failure'));
    const email = new SmtpEmailService(config);

    await expect(
      email.sendCustomerFinalTerms({
        to: 'customer@example.test',
        customerName: 'Synthetic customer',
        orderId: 'd3cc2cd2-a0bc-4798-8cc5-a95e1d490978',
        termsVersion: 1,
        termsText: 'Synthetic terms, no real customer data.',
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'CUSTOMER_EMAIL_TRANSPORT_FAILED',
      },
    });

    expect(close).toHaveBeenCalledOnce();
  });
});
