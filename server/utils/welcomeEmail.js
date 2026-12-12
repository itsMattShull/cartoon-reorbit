// server/utils/welcomeEmail.js
// SMTP transport + the "Welcome to Cartoon ReOrbit" email template, used by
// server/api/admin/users/[id]/welcome-email.post.js.
//
// SMTP is configured purely through env vars (see .env.template). Built for a Gmail account with
// an App Password, but any SMTP server works.
import nodemailer from 'nodemailer'

const DEFAULT_LOGO_PATH = '/images/newlogo.gif'

/** SMTP settings from the environment; `configured` is false until a user + password are set. */
export function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim()
  const port = parseInt(process.env.SMTP_PORT || '465', 10) || 465
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase()
  const secure = secureEnv ? ['1', 'true', 'yes'].includes(secureEnv) : port === 465
  const user = (process.env.SMTP_USER || '').trim()
  // Gmail shows App Passwords as four space-separated groups; the spaces aren't part of it.
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '')
  const fromName = (process.env.SMTP_FROM_NAME || 'Cartoon ReOrbit').replace(/["\r\n]/g, '').trim()
  const fromEmail = (process.env.SMTP_FROM_EMAIL || user).trim()
  return { host, port, secure, user, pass, fromName, fromEmail, configured: Boolean(user && pass) }
}

let cached = null
function getTransporter() {
  const cfg = getSmtpConfig()
  const key = `${cfg.host}|${cfg.port}|${cfg.secure}|${cfg.user}|${cfg.pass}`
  if (cached?.key !== key) {
    cached = {
      key,
      transporter: nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: { user: cfg.user, pass: cfg.pass },
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000
      })
    }
  }
  return cached.transporter
}

/** Sends one email. Throws if SMTP isn't configured or the server rejects the message. */
export async function sendMail({ to, subject, html, text }) {
  const cfg = getSmtpConfig()
  if (!cfg.configured) throw new Error('SMTP is not configured (set SMTP_USER and SMTP_PASS in .env).')
  return getTransporter().sendMail({
    from: { name: cfg.fromName, address: cfg.fromEmail },
    to,
    subject,
    html,
    text
  })
}

/**
 * Public origin used for absolute links/images inside an email (mail clients can't resolve
 * relative URLs). PUBLIC_BASE_URL wins, then the production domain, then the request's own origin.
 */
export function publicBaseUrl(fallbackOrigin = '') {
  const env = (process.env.PUBLIC_BASE_URL || '').trim()
  if (env) return env.replace(/\/+$/, '')
  if (process.env.NODE_ENV === 'production') return 'https://www.cartoonreorbit.com'
  return (fallbackOrigin || `http://localhost:${process.env.NUXT_PORT || 3000}`).replace(/\/+$/, '')
}

/** Absolute URL for the site logo (the admin-uploaded one, else the bundled default). */
export function absoluteLogoUrl(logoPath, baseUrl) {
  const p = logoPath || DEFAULT_LOGO_PATH
  if (/^https?:\/\//i.test(p)) return p
  return `${baseUrl}${p.startsWith('/') ? '' : '/'}${p}`
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * The welcome email. Table-based layout with inline styles so it renders in Gmail, Outlook and
 * Apple Mail; a single fluid column (max 600px) that reflows on phones, with the logo centred at
 * the top and a big tap-friendly button.
 */
export function buildWelcomeEmail({ username, code, logoUrl, buttonUrl }) {
  const name = escapeHtml(username || 'there')
  const safeCode = escapeHtml(code)
  const subject = 'Welcome to Cartoon ReOrbit!'

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${subject}</title>
<style>
  body { margin:0; padding:0; width:100% !important; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  img { border:0; outline:none; text-decoration:none; -ms-interpolation-mode:bicubic; }
  @media only screen and (max-width: 480px) {
    .container { width:100% !important; }
    .px { padding-left:20px !important; padding-right:20px !important; }
    .h1 { font-size:24px !important; line-height:30px !important; }
    .code { font-size:22px !important; letter-spacing:1px !important; }
    .btn a { display:block !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef1f7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Your Cartoon ReOrbit welcome code is inside.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef1f7;">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;">
        <tr>
          <td align="center" class="px" style="padding:28px 32px 8px 32px;">
            <img src="${escapeHtml(logoUrl)}" alt="Cartoon ReOrbit" width="220" style="display:block;margin:0 auto;width:220px;max-width:100%;height:auto;">
          </td>
        </tr>
        <tr>
          <td align="center" class="px" style="padding:16px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;">
            <h1 class="h1" style="margin:0;font-size:28px;line-height:34px;color:#1f2937;font-weight:700;">Welcome to Cartoon ReOrbit, ${name}!</h1>
          </td>
        </tr>
        <tr>
          <td align="center" class="px" style="padding:14px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#4b5563;">
            We&#8217;re so glad you&#8217;re here. To kick off your adventure, here&#8217;s a code you can redeem for a welcome gift.
          </td>
        </tr>
        <tr>
          <td align="center" class="px" style="padding:24px 32px 0 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;">
              <tr>
                <td align="center" style="background-color:#f3f4f6;border:2px dashed #9ca3af;border-radius:10px;padding:16px 12px;">
                  <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:16px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;">Your code</div>
                  <div class="code" style="margin-top:6px;font-family:'Courier New',Courier,monospace;font-size:26px;line-height:32px;font-weight:700;color:#111827;letter-spacing:2px;word-break:break-all;">${safeCode}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" class="px btn" style="padding:24px 32px 0 32px;">
            <a href="${escapeHtml(buttonUrl)}" target="_blank" style="display:inline-block;background-color:#2563eb;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:22px;font-weight:700;text-decoration:none;padding:14px 32px;border-radius:8px;">Redeem Your Code</a>
          </td>
        </tr>
        <tr>
          <td align="center" class="px" style="padding:20px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#6b7280;">
            Button not working? Sign in at Cartoon ReOrbit, open the <strong>Redeem</strong> page and enter the code above.
          </td>
        </tr>
        <tr>
          <td class="px" style="padding:28px 32px 28px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr><td style="border-top:1px solid #e5e7eb;font-size:0;line-height:0;">&nbsp;</td></tr>
              <tr>
                <td align="center" style="padding-top:12px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#9ca3af;">
                  You&#8217;re receiving this because you have an account on Cartoon ReOrbit.
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`

  const text = [
    `Welcome to Cartoon ReOrbit, ${username || 'there'}!`,
    '',
    'We\'re so glad you\'re here. To kick off your adventure, here\'s a code you can redeem for a welcome gift.',
    '',
    `Your code: ${code}`,
    '',
    `Redeem it here: ${buttonUrl}`,
    '',
    'Button not working? Sign in at Cartoon ReOrbit, open the Redeem page and enter the code above.'
  ].join('\n')

  return { subject, html, text }
}
