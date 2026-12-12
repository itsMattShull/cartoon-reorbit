// server/utils/unsubscribePage.js
// The tiny standalone page behind the emails' Unsubscribe link (no site layout, no login).
const SHELL = (body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cartoon ReOrbit emails</title></head>
<body style="margin:0;background:#eef1f7;font-family:Arial,Helvetica,sans-serif;">
<div style="max-width:440px;margin:48px auto;padding:28px 24px;background:#fff;border-radius:12px;text-align:center;color:#374151;">
${body}
</div></body></html>`

/** @param {'confirm'|'done'} state  @param {string} token must already be a validated 48-char hex id */
export function unsubscribePage(state, token) {
  if (state === 'done') {
    return SHELL('<h1 style="font-size:22px;margin:0 0 12px;color:#111827;">You\'re unsubscribed</h1><p style="margin:0;line-height:1.5;">We won\'t send you any more automated emails from Cartoon ReOrbit.</p>')
  }
  const safe = /^[a-f0-9]{48}$/.test(token) ? token : ''
  return SHELL(`<h1 style="font-size:22px;margin:0 0 12px;color:#111827;">Unsubscribe from Cartoon ReOrbit emails?</h1>
<p style="margin:0 0 20px;line-height:1.5;">You'll stop getting automated emails (welcome gifts, reminders and come-back offers). This doesn't affect your account.</p>
<form method="POST" action="/api/email/unsubscribe/${safe}"><button type="submit" style="background:#2563eb;color:#fff;border:0;border-radius:8px;padding:12px 28px;font-size:16px;font-weight:700;cursor:pointer;">Unsubscribe</button></form>`)
}
