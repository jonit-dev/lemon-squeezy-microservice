/**
 * Email System Test Script
 * Tests the email notification system end-to-end
 */

import { render } from '@react-email/components';
import {
  PaymentSuccessEmail,
  PaymentFailedEmail,
  SubscriptionCreatedEmail,
  SubscriptionCancelledEmail,
  SubscriptionExpiringEmail,
  RefundIssuedEmail,
} from '../src/templates/emails/index.js';
import { addEmailJob } from '../src/queue/email.queue.js';
import { isValidEmail, hashEmail } from '../src/services/email.js';
import { writeFileSync } from 'fs';
import { join } from 'path';

/**
 * Test email validation
 */
function testEmailValidation() {
  console.log('\n=== Testing Email Validation ===');

  const validEmails = [
    'test@example.com',
    'user.name@example.com',
    'user+tag@example.co.uk',
  ];

  const invalidEmails = [
    'invalid',
    '@example.com',
    'test@',
    'test @example.com',
  ];

  console.log('\nValid emails:');
  validEmails.forEach((email) => {
    const isValid = isValidEmail(email);
    console.log(`  ${email}: ${isValid ? '✓' : '✗'}`);
  });

  console.log('\nInvalid emails:');
  invalidEmails.forEach((email) => {
    const isValid = isValidEmail(email);
    console.log(`  ${email}: ${isValid ? '✓' : '✗'}`);
  });
}

/**
 * Test email hashing (PII protection)
 */
function testEmailHashing() {
  console.log('\n=== Testing Email Hashing ===');

  const emails = [
    'john.doe@example.com',
    'jane.smith@example.com',
    'invalid-email',
  ];

  emails.forEach((email) => {
    const hashed = hashEmail(email);
    console.log(`  ${email} → ${hashed}`);
  });
}

/**
 * Test template rendering
 */
async function testTemplateRendering() {
  console.log('\n=== Testing Template Rendering ===');

  const templates = [
    {
      name: 'Payment Success',
      component: PaymentSuccessEmail({
        customerName: 'John Doe',
        productName: 'Pro Plan',
        amount: '29.00',
        currency: 'USD',
        receiptUrl: 'https://example.com/receipt/123',
        orderDate: 'January 7, 2024',
      }),
      filename: 'payment-success.html',
    },
    {
      name: 'Payment Failed',
      component: PaymentFailedEmail({
        customerName: 'Jane Smith',
        productName: 'Premium Plan',
        retryDate: 'January 10, 2024',
        updatePaymentUrl: 'https://example.com/billing/update',
        errorMessage: 'Insufficient funds',
      }),
      filename: 'payment-failed.html',
    },
    {
      name: 'Subscription Created',
      component: SubscriptionCreatedEmail({
        customerName: 'Bob Johnson',
        productName: 'Enterprise Plan',
        nextBillingDate: 'February 7, 2024',
        amount: '99.00',
        currency: 'USD',
        manageUrl: 'https://example.com/billing/manage',
      }),
      filename: 'subscription-created.html',
    },
    {
      name: 'Subscription Cancelled',
      component: SubscriptionCancelledEmail({
        customerName: 'Alice Williams',
        productName: 'Basic Plan',
        accessUntil: 'February 7, 2024',
        cancelledAt: 'January 7, 2024',
        reason: 'Downgrading to free plan',
      }),
      filename: 'subscription-cancelled.html',
    },
    {
      name: 'Subscription Expiring',
      component: SubscriptionExpiringEmail({
        customerName: 'Charlie Brown',
        productName: 'Pro Plan',
        expiryDate: 'January 10, 2024',
        daysUntilExpiry: 3,
        renewUrl: 'https://example.com/billing/renew',
      }),
      filename: 'subscription-expiring.html',
    },
    {
      name: 'Refund Issued',
      component: RefundIssuedEmail({
        customerName: 'Diana Prince',
        productName: 'Starter Plan',
        refundAmount: '19.00',
        currency: 'USD',
        refundDate: 'January 7, 2024',
        expectedTimeline: '5-10 business days',
      }),
      filename: 'refund-issued.html',
    },
  ];

  const outputDir = join(process.cwd(), 'test-emails');

  for (const template of templates) {
    try {
      const html = await render(template.component);
      const outputPath = join(outputDir, template.filename);
      writeFileSync(outputPath, html);
      console.log(`  ✓ ${template.name}: ${outputPath}`);
    } catch (error) {
      console.log(`  ✗ ${template.name}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  console.log(`\n  Generated ${templates.length} templates in ${outputDir}`);
}

/**
 * Test email queue
 */
async function testEmailQueue() {
  console.log('\n=== Testing Email Queue ===');

  const testJob = {
    template: 'payment_success',
    to: 'test@example.com',
    variables: {
      customerName: 'Test User',
      productName: 'Test Product',
      amount: '10.00',
      currency: 'USD',
      receiptUrl: 'https://example.com/receipt/test',
    },
  };

  try {
    await addEmailJob(testJob);
    console.log('  ✓ Test email job added to queue');
    console.log('    Check Redis queue for job processing');
  } catch (error) {
    console.log(`  ✗ Failed to add job: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Run all tests
 */
async function runTests() {
  console.log('═══════════════════════════════════════');
  console.log('  LemonPay Email System Test Suite');
  console.log('═══════════════════════════════════════');

  try {
    testEmailValidation();
    testEmailHashing();
    await testTemplateRendering();
    await testEmailQueue();

    console.log('\n═══════════════════════════════════════');
    console.log('  All tests completed!');
    console.log('═══════════════════════════════════════\n');
  } catch (error) {
    console.error('\n✗ Test suite failed:', error);
    process.exit(1);
  }
}

// Run tests if executed directly
if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  runTests();
}
