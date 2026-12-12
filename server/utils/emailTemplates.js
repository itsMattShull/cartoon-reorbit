// server/utils/emailTemplates.js
// HTML + plain-text bodies for the three automated emails (see emailCampaignRules.js for what each
// is). One table-based, inline-styled single column (max 600px) so it renders in Gmail, Outlook and
// Apple Mail and reflows on phones, with the site logo centred at the top and big tap-friendly
// buttons. Pure functions: everything a message needs is passed in.

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const FONT = 'Arial,Helvetica,sans-serif'

function formatDate(d) {
  return new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function button(href, label, { fill = '#2563eb', color = '#ffffff', border = null } = {}) {
  return `<a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;background-color:${fill};color:${color};font-family:${FONT};font-size:17px;line-height:22px;font-weight:700;text-decoration:none;padding:14px 32px;border-radius:8px;${border ? `border:2px solid ${border};` : ''}">${escapeHtml(label)}</a>`
}

function row(inner, { top = 0, size = 16, color = '#4b5563', line = 24 } = {}) {
  return `<tr><td align="center" class="px" style="padding:${top}px 32px 0 32px;font-family:${FONT};font-size:${size}px;line-height:${line}px;color:${color};">${inner}</td></tr>`
}

function codeBox(code) {
  return `<tr>
          <td align="center" class="px" style="padding:24px 32px 0 32px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;">
              <tr>
                <td align="center" style="background-color:#f3f4f6;border:2px dashed #9ca3af;border-radius:10px;padding:16px 12px;">
                  <div style="font-family:${FONT};font-size:12px;line-height:16px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;">Your one-time code</div>
                  <div class="code" style="margin-top:6px;font-family:'Courier New',Courier,monospace;font-size:26px;line-height:32px;font-weight:700;color:#111827;letter-spacing:2px;word-break:break-all;">${escapeHtml(code)}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>`
}

/** The copy that differs per campaign. `name` is already HTML-escaped. */
function content(type, { name, rawName, hasDiscord }) {
  switch (type) {
    case 'WELCOME':
      return {
        subject: 'Welcome to Cartoon ReOrbit!',
        preheader: 'A welcome gift is waiting for you.',
        heading: `Welcome to Cartoon ReOrbit, ${name}!`,
        intro: 'We&#8217;re so glad you&#8217;re here. To kick off your adventure, here&#8217;s a one-time code just for you.',
        introText: 'We\'re so glad you\'re here. To kick off your adventure, here\'s a one-time code just for you.',
        cta: 'Redeem Your Code',
        discordLead: 'Haven&#8217;t joined our Discord yet?',
        discordLeadText: 'Haven\'t joined our Discord yet?',
        discordSub: 'Our community lives there &#8212; jump in to play with everyone.',
        discordSubText: 'Our community lives there - jump in to play with everyone.',
        discordCta: 'Join our Discord'
      }
    case 'DISCORD_REMINDER':
      return {
        subject: 'Your Cartoon ReOrbit gift is waiting',
        preheader: 'Join our Discord, then redeem your one-time code.',
        heading: `${name}, your gift is waiting`,
        intro: 'You&#8217;ve created your Cartoon ReOrbit account, but you haven&#8217;t joined our Discord server yet &#8212; and joining is how you unlock the game. We&#8217;ve saved a one-time code just for you.',
        introText: 'You\'ve created your Cartoon ReOrbit account, but you haven\'t joined our Discord server yet - and joining is how you unlock the game. We\'ve saved a one-time code just for you.',
        cta: 'Redeem Your Code',
        discordCta: 'Join our Discord'
      }
    case 'WINBACK':
      return {
        subject: 'We miss you at Cartoon ReOrbit!',
        preheader: 'Come back and claim a one-time gift.',
        heading: `We miss you, ${name}!`,
        intro: 'It&#8217;s been a while since your last visit, and there&#8217;s plenty new to explore. Come back and see &#8212; here&#8217;s a one-time code just for you.',
        introText: 'It\'s been a while since your last visit, and there\'s plenty new to explore. Come back and see - here\'s a one-time code just for you.',
        cta: 'Come Back &amp; Redeem'
      }
    default:
      throw new Error(`Unknown email type: ${type}`)
  }
}

/**
 * @param {'WELCOME'|'DISCORD_REMINDER'|'WINBACK'} type
 * @param {{username?:string, code:string, logoUrl:string, redeemUrl:string, discordUrl?:string,
 *   unsubscribeUrl?:string, rewardSummary?:string, expiresAt?:Date|string}} d
 * @returns {{subject:string, html:string, text:string}}
 */
export function buildCampaignEmail(type, d) {
  const name = escapeHtml(d.username || 'there')
  const hasDiscord = Boolean(d.discordUrl) && type !== 'WINBACK'
  const c = content(type, { name, hasDiscord })

  const rewardLine = d.rewardSummary
    ? row(`<strong style="color:#111827;">Your gift:</strong> ${escapeHtml(d.rewardSummary)}`, { top: 14, size: 15, color: '#374151', line: 22 })
    : ''
  const expiryLine = d.expiresAt
    ? row(`Valid until ${escapeHtml(formatDate(d.expiresAt))}`, { top: 6, size: 13, color: '#6b7280', line: 20 })
    : ''

  let ctaBlock
  if (type === 'DISCORD_REMINDER' && hasDiscord) {
    // Not in the server yet, so the order matters: join first, then redeem.
    ctaBlock = `${row('<strong style="color:#111827;">Step 1:</strong> Join the Discord server', { top: 24, size: 15, color: '#374151', line: 22 })}
        <tr><td align="center" class="px btn" style="padding:10px 32px 0 32px;">${button(d.discordUrl, c.discordCta, { fill: '#5865f2' })}</td></tr>
        ${row('<strong style="color:#111827;">Step 2:</strong> Redeem your code', { top: 22, size: 15, color: '#374151', line: 22 })}
        <tr><td align="center" class="px btn" style="padding:10px 32px 0 32px;">${button(d.redeemUrl, c.cta)}</td></tr>`
  } else {
    ctaBlock = `<tr><td align="center" class="px btn" style="padding:24px 32px 0 32px;">${button(d.redeemUrl, c.cta)}</td></tr>`
    if (type === 'WELCOME' && hasDiscord) {
      ctaBlock += `
        <tr><td class="px" style="padding:28px 32px 0 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid #e5e7eb;font-size:0;line-height:0;">&nbsp;</td></tr></table></td></tr>
        ${row(`<strong style="color:#111827;">${c.discordLead}</strong><br>${c.discordSub}`, { top: 20, size: 15, color: '#4b5563', line: 22 })}
        <tr><td align="center" class="px btn" style="padding:14px 32px 0 32px;">${button(d.discordUrl, c.discordCta, { fill: '#ffffff', color: '#5865f2', border: '#5865f2' })}</td></tr>`
    }
  }

  const unsubscribe = d.unsubscribeUrl
    ? ` <a href="${escapeHtml(d.unsubscribeUrl)}" style="color:#6b7280;text-decoration:underline;">Unsubscribe</a>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(c.subject)}</title>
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
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef1f7;">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;">
        <tr>
          <td align="center" class="px" style="padding:28px 32px 8px 32px;">
            <img src="${escapeHtml(d.logoUrl)}" alt="Cartoon ReOrbit" width="220" style="display:block;margin:0 auto;width:220px;max-width:100%;height:auto;">
          </td>
        </tr>
        <tr>
          <td align="center" class="px" style="padding:16px 32px 0 32px;font-family:${FONT};">
            <h1 class="h1" style="margin:0;font-size:28px;line-height:34px;color:#1f2937;font-weight:700;">${c.heading}</h1>
          </td>
        </tr>
        ${row(c.intro, { top: 14 })}
        ${codeBox(d.code)}
        ${rewardLine}
        ${expiryLine}
        ${ctaBlock}
        <tr>
          <td class="px" style="padding:28px 32px 28px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr><td style="border-top:1px solid #e5e7eb;font-size:0;line-height:0;">&nbsp;</td></tr>
              <tr>
                <td align="center" style="padding-top:12px;font-family:${FONT};font-size:12px;line-height:18px;color:#9ca3af;">
                  You&#8217;re receiving this because you have an account on Cartoon ReOrbit.${unsubscribe}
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

  const lines = [c.heading.replace(/&amp;/g, '&').replace(name, d.username || 'there'), '', c.introText, '', `Your one-time code: ${d.code}`]
  if (d.rewardSummary) lines.push(`Your gift: ${d.rewardSummary}`)
  if (d.expiresAt) lines.push(`Valid until ${formatDate(d.expiresAt)}`)
  lines.push('')
  if (type === 'DISCORD_REMINDER' && hasDiscord) {
    lines.push(`Step 1 - Join the Discord server: ${d.discordUrl}`, `Step 2 - Redeem your code: ${d.redeemUrl}`)
  } else {
    lines.push(`Redeem it here: ${d.redeemUrl}`)
    if (type === 'WELCOME' && hasDiscord) lines.push('', `${c.discordLeadText} ${c.discordSubText}`, `Join our Discord: ${d.discordUrl}`)
  }
  if (d.unsubscribeUrl) lines.push('', `Unsubscribe: ${d.unsubscribeUrl}`)

  return { subject: c.subject, html, text: lines.join('\n') }
}
