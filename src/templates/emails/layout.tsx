import React from 'react';

interface EmailLayoutProps {
  children: React.ReactNode;
  previewText: string;
}

/**
 * Base email layout component
 * Provides consistent styling and structure for all transactional emails
 */
export function EmailLayout({ children, previewText }: EmailLayoutProps) {
  return (
    <html>
      <head>
        <meta httpEquiv="Content-Type" content="text/html; charset=utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="x-apple-disable-message-reformatting" />
        <title>{previewText}</title>
        <style
          dangerouslySetInnerHTML={{
            __html: `
              * {
                box-sizing: border-box;
              }
              body {
                margin: 0;
                padding: 0;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
                font-size: 16px;
                line-height: 1.6;
                color: #333333;
                background-color: #f4f4f7;
                -webkit-font-smoothing: antialiased;
                -moz-osx-font-smoothing: grayscale;
              }
              .email-wrapper {
                max-width: 600px;
                margin: 0 auto;
                padding: 40px 20px;
              }
              .email-container {
                background-color: #ffffff;
                border-radius: 8px;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
                overflow: hidden;
              }
              .email-header {
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                padding: 30px;
                text-align: center;
              }
              .email-header h1 {
                margin: 0;
                color: #ffffff;
                font-size: 24px;
                font-weight: 600;
              }
              .email-content {
                padding: 40px 30px;
              }
              .email-footer {
                background-color: #f9f9f9;
                padding: 20px 30px;
                text-align: center;
                font-size: 12px;
                color: #666666;
              }
              .email-footer a {
                color: #667eea;
                text-decoration: none;
              }
              h2 {
                margin-top: 0;
                margin-bottom: 20px;
                font-size: 20px;
                font-weight: 600;
                color: #333333;
              }
              p {
                margin-bottom: 16px;
              }
              .button {
                display: inline-block;
                padding: 12px 24px;
                background-color: #667eea;
                color: #ffffff !important;
                text-decoration: none;
                border-radius: 6px;
                font-weight: 500;
                margin: 20px 0;
              }
              .button:hover {
                background-color: #5568d3;
              }
              .divider {
                height: 1px;
                background-color: #e5e7eb;
                margin: 24px 0;
              }
              .info-box {
                background-color: #f9fafb;
                border-left: 3px solid #667eea;
                padding: 16px;
                margin: 20px 0;
                border-radius: 4px;
              }
              .info-box p {
                margin: 0;
              }
              @media only screen and (max-width: 600px) {
                .email-wrapper {
                  padding: 20px 10px;
                }
                .email-content {
                  padding: 30px 20px;
                }
                .email-header {
                  padding: 20px;
                }
              }
            `,
          }}
        />
      </head>
      <body>
        <div className="email-wrapper">
          <div className="email-container">
            <div className="email-header">
              <h1>LemonPay</h1>
            </div>
            <div className="email-content">{children}</div>
            <div className="email-footer">
              <p>
                This email was sent by LemonPay. If you have questions, please contact our
                support team.
              </p>
              <p>
                <a href="{{unsubscribe_url}}">Unsubscribe from these emails</a>
              </p>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
