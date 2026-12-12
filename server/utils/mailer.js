// server/utils/mailer.js
// SMTP transport + URL helpers for the automated emails (server/utils/emailCampaigns.js), shared by
// the cron process (plain node) and the Nitro API — so relative imports only, and .env is loaded here
// because neither entry point can be relied on to have done it before this module is used.
//
// SMTP is configured purely through env vars (see .env.template). Built for a Gmail account with an
// App Password, but any SMTP server works.
import 'dotenv/config'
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

/** Most automated emails sent in any rolling 24 hours (Gmail itself caps a normal account at ~500). */
export function dailyEmailLimit() {
  const n = parseInt(process.env.EMAIL_DAILY_LIMIT || '', 10)
  return Number.isFinite(n) && n > 0 ? n : 400
}

let cached = null
function getTransporter() {
  const cfg = getSmtpConfig()
  const key = `${cfg.host}|${cfg.port}|${cfg.secure}|${cfg.user}|${cfg.pass}`
  if (cached?.key !== key) {
    cached?.transporter.close?.()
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
export async function sendMail({ to, subject, html, text, headers }) {
  const cfg = getSmtpConfig()
  if (!cfg.configured) throw new Error('SMTP is not configured (set SMTP_USER and SMTP_PASS in .env).')
  return getTransporter().sendMail({
    from: { name: cfg.fromName, address: cfg.fromEmail },
    to,
    subject,
    html,
    text,
    headers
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
