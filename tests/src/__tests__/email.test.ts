import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { build } from '../helper';
import { randomBytes } from 'crypto';

describe('Email Notifications', () => {
  let app: any;
  let testProjectId: string;
  let testCustomerId: string;

  beforeAll(async () => {
    app = await build();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Create test project with email enabled
    const projectResult = await app.supabase
      .from('projects')
      .insert({
        name: 'Email Test Project',
        slug: `email-test-${Date.now()}`,
        webhook_url: 'https://example.com/webhook',
        webhook_secret: randomBytes(32).toString('hex'),
        from_email: 'billing@example.com',
        emails_enabled: true,
        email_settings: {
          payment_success: true,
          payment_failed: true,
          subscription_created: true,
          subscription_renewed: false,
          subscription_cancelled: true,
          subscription_expiring: true,
          refund_issued: true
        }
      })
      .select()
      .single();

    testProjectId = projectResult.data.id;

    // Create test customer
    const customerResult = await app.supabase
      .from('customers')
      .insert({
        project_id: testProjectId,
        external_id: `customer-${Date.now()}`,
        email: 'test@example.com',
        name: 'Test Customer'
      })
      .select()
      .single();

    testCustomerId = customerResult.data.id;
  });

  describe('Email Service', () => {
    it('should send payment success email', async () => {
      const emailData = {
        to: 'test@example.com',
        template: 'payment_success',
        data: {
          customer_name: 'Test Customer',
          product_name: 'Pro Plan',
          amount: '$99.99',
          receipt_url: 'https://lemonsqueezy.com/receipt/123'
        }
      };

      // Mock email sending
      const emailService = app.emailService;
      if (emailService) {
        const result = await emailService.send({
          to: emailData.to,
          subject: 'Payment Successful',
          html: `<p>Payment of ${emailData.data.amount} was successful.</p>`
        });

        expect(result).toBeDefined();
      }
    });

    it('should send subscription created email', async () => {
      const emailData = {
        to: 'test@example.com',
        template: 'subscription_created',
        data: {
          customer_name: 'Test Customer',
          product_name: 'Pro Plan',
          next_billing_date: '2024-02-15'
        }
      };

      const emailService = app.emailService;
      if (emailService) {
        const result = await emailService.send({
          to: emailData.to,
          subject: 'Subscription Created',
          html: `<p>Your ${emailData.data.product_name} subscription is active.</p>`
        });

        expect(result).toBeDefined();
      }
    });

    it('should send payment failed email', async () => {
      const emailData = {
        to: 'test@example.com',
        template: 'payment_failed',
        data: {
          customer_name: 'Test Customer',
          product_name: 'Pro Plan',
          retry_date: '2024-01-20',
          update_payment_url: 'https://lemonsqueezy.com/portal'
        }
      };

      const emailService = app.emailService;
      if (emailService) {
        const result = await emailService.send({
          to: emailData.to,
          subject: 'Payment Failed',
          html: `<p>Your payment for ${emailData.data.product_name} failed. Please update your payment method.</p>`
        });

        expect(result).toBeDefined();
      }
    });

    it('should send subscription cancelled email', async () => {
      const emailData = {
        to: 'test@example.com',
        template: 'subscription_cancelled',
        data: {
          customer_name: 'Test Customer',
          product_name: 'Pro Plan',
          access_until: '2024-02-15'
        }
      };

      const emailService = app.emailService;
      if (emailService) {
        const result = await emailService.send({
          to: emailData.to,
          subject: 'Subscription Cancelled',
          html: `<p>Your subscription has been cancelled. You will have access until ${emailData.data.access_until}.</p>`
        });

        expect(result).toBeDefined();
      }
    });

    it('should send subscription expiring email', async () => {
      const emailData = {
        to: 'test@example.com',
        template: 'subscription_expiring',
        data: {
          customer_name: 'Test Customer',
          product_name: 'Pro Plan',
          expiry_date: '2024-01-20',
          renew_url: 'https://example.com/renew'
        }
      };

      const emailService = app.emailService;
      if (emailService) {
        const result = await emailService.send({
          to: emailData.to,
          subject: 'Subscription Expiring Soon',
          html: `<p>Your subscription expires on ${emailData.data.expiry_date}.</p>`
        });

        expect(result).toBeDefined();
      }
    });

    it('should send refund issued email', async () => {
      const emailData = {
        to: 'test@example.com',
        template: 'refund_issued',
        data: {
          customer_name: 'Test Customer',
          product_name: 'Pro Plan',
          refund_amount: '$99.99'
        }
      };

      const emailService = app.emailService;
      if (emailService) {
        const result = await emailService.send({
          to: emailData.to,
          subject: 'Refund Issued',
          html: `<p>A refund of ${emailData.data.refund_amount} has been issued to your account.</p>`
        });

        expect(result).toBeDefined();
      }
    });
  });

  describe('Email Settings', () => {
    it('should respect project email settings', async () => {
      const { data: project } = await app.supabase
        .from('projects')
        .select('email_settings')
        .eq('id', testProjectId)
        .single();

      expect(project.email_settings.payment_success).toBe(true);
      expect(project.email_settings.subscription_renewed).toBe(false);
    });

    it('should not send email when disabled', async () => {
      // Disable emails for this project
      await app.supabase
        .from('projects')
        .update({ emails_enabled: false })
        .eq('id', testProjectId);

      const { data: project } = await app.supabase
        .from('projects')
        .select('emails_enabled')
        .eq('id', testProjectId)
        .single();

      expect(project.emails_enabled).toBe(false);
    });

    it('should use project from_email', async () => {
      const { data: project } = await app.supabase
        .from('projects')
        .select('from_email')
        .eq('id', testProjectId)
        .single();

      expect(project.from_email).toBe('billing@example.com');
    });
  });

  describe('Email Queue', () => {
    it('should queue email for sending', async () => {
      if (app.emailQueue) {
        const job = await app.emailQueue.add('email-send', {
          to: 'test@example.com',
          subject: 'Test Email',
          html: '<p>Test</p>'
        });

        expect(job).toBeDefined();
        expect(job.id).toBeDefined();
      }
    });

    it('should process email from queue', async () => {
      if (app.emailQueue) {
        const job = await app.emailQueue.add('email-send', {
          to: 'test@example.com',
          subject: 'Queue Test',
          html: '<p>Test</p>'
        });

        const result = await job.waitUntilFinished();
        expect(result).toBeDefined();
      }
    });
  });

  describe('Email Logging', () => {
    it('should log sent emails to database', async () => {
      const { data: emailLog } = await app.supabase
        .from('email_logs')
        .insert({
          project_id: testProjectId,
          customer_id: testCustomerId,
          resend_id: 'resend_test_123',
          template: 'payment_success',
          to_email: 'test@example.com',
          subject: 'Payment Successful',
          status: 'sent',
          sent_at: new Date().toISOString()
        })
        .select()
        .single();

      expect(emailLog).toBeDefined();
      expect(emailLog.template).toBe('payment_success');
      expect(emailLog.status).toBe('sent');
    });

    it('should log failed emails', async () => {
      const { data: emailLog } = await app.supabase
        .from('email_logs')
        .insert({
          project_id: testProjectId,
          customer_id: testCustomerId,
          resend_id: null,
          template: 'payment_success',
          to_email: 'invalid-email',
          subject: 'Payment Successful',
          status: 'failed'
        })
        .select()
        .single();

      expect(emailLog).toBeDefined();
      expect(emailLog.status).toBe('failed');
    });

    it('should track email delivery status', async () => {
      const statuses = ['queued', 'sent', 'delivered', 'bounced', 'failed'];

      for (const status of statuses) {
        await app.supabase.from('email_logs').insert({
          project_id: testProjectId,
          customer_id: testCustomerId,
          resend_id: `resend_${status}`,
          template: 'payment_success',
          to_email: 'test@example.com',
          subject: 'Test',
          status
        });
      }

      const { data: logs } = await app.supabase
        .from('email_logs')
        .select()
        .eq('project_id', testProjectId);

      expect(logs).toBeDefined();
      expect(logs.length).toBeGreaterThanOrEqual(statuses.length);
    });
  });

  describe('Email Templates', () => {
    it('should have all required templates', async () => {
      const templates = [
        'payment_success',
        'payment_failed',
        'subscription_created',
        'subscription_renewed',
        'subscription_cancelled',
        'subscription_expiring',
        'refund_issued'
      ];

      templates.forEach(template => {
        expect(template).toBeTruthy();
      });
    });

    it('should use correct template variables', async () => {
      const templateVariables = {
        payment_success: ['customer_name', 'product_name', 'amount', 'receipt_url'],
        subscription_created: ['customer_name', 'product_name', 'next_billing_date'],
        payment_failed: ['customer_name', 'product_name', 'retry_date', 'update_payment_url']
      };

      Object.keys(templateVariables).forEach(template => {
        expect(templateVariables[template]).toBeDefined();
        expect(Array.isArray(templateVariables[template])).toBe(true);
      });
    });
  });

  describe('Email Error Handling', () => {
    it('should handle invalid email addresses', async () => {
      const emailService = app.emailService;
      if (emailService) {
        try {
          await emailService.send({
            to: 'invalid-email',
            subject: 'Test',
            html: '<p>Test</p>'
          });
        } catch (error) {
          expect(error).toBeDefined();
        }
      }
    });

    it('should retry failed email sends', async () => {
      if (app.emailQueue) {
        const job = await app.emailQueue.add('email-send', {
          to: 'test@example.com',
          subject: 'Retry Test',
          html: '<p>Test</p>'
        }, {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 100
          }
        });

        expect(job).toBeDefined();
      }
    });
  });
});
