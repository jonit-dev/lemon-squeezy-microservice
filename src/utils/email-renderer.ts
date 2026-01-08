/**
 * Email rendering utilities
 * Helper functions for rendering React Email templates to HTML
 */

import { render } from '@react-email/components';

/**
 * Render a React Email component to HTML string
 */
export async function renderEmailTemplate(
  component: React.ReactElement
): Promise<string> {
  try {
    const html = await render(component);
    return html;
  } catch (error) {
    console.error('Failed to render email template:', error);
    throw new Error(`Email template rendering failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Validate email HTML content
 */
export function validateEmailHtml(html: string): boolean {
  // Basic HTML validation
  if (!html || html.length === 0) {
    return false;
  }

  // Check for required HTML structure
  const hasHtmlTag = html.includes('<html');
  const hasBodyTag = html.includes('<body');
  const hasDoctype = html.toLowerCase().includes('<!doctype');

  // Email should have basic structure
  return hasHtmlTag && hasBodyTag;
}

/**
 * Extract plain text from HTML (for fallback)
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<head[^>]*>.*?<\/head>/gi, '')
    .replace(/<style[^>]*>.*?<\/style>/gi, '')
    .replace(/<script[^>]*>.*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sanitize email HTML to prevent XSS
 * Note: Resend handles this server-side, but this provides an extra layer
 */
export function sanitizeEmailHtml(html: string): string {
  // Remove potentially dangerous scripts and event handlers
  return html
    .replace(/on\w+="[^"]*"/gi, '') // Remove event handlers like onclick
    .replace(/<script[^>]*>.*?<\/script>/gi, '') // Remove script tags
    .replace(/javascript:/gi, '') // Remove javascript: protocol
    .replace(/<iframe[^>]*>/gi, ''); // Remove iframes
}
