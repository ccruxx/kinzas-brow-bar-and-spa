// Booking form handler for Kinza's Brow Bar & Spa.
// Vercel Node serverless function. No npm dependencies - uses global fetch (Node 18+).
//
// Required environment variable (set in Vercel > Settings > Environment Variables):
//   RESEND_API_KEY   - Resend key, restricted to the sending domain
// Optional overrides:
//   BOOKING_TO       - where notifications land   (default kbrowspa@gmail.com)
//   BOOKING_FROM     - verified Resend sender     (default kinza@mail.okcsite.com)

const TO_ADDRESS = process.env.BOOKING_TO || 'kbrowspa@gmail.com';
const FROM_ADDRESS =
  process.env.BOOKING_FROM || "Kinza's Brow Bar & Spa <kinza@mail.okcsite.com>";

const SHOP_PHONE = '(405) 473-3752';
const SHOP_NAME = "Kinza's Brow Bar & Spa";

const LIMITS = { name: 100, phone: 40, email: 200, service: 80, preferred: 120, message: 2000 };

// Escape for safe interpolation into the HTML email body.
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clean(value, max) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function looksLikeEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

async function sendEmail(apiKey, payload) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Resend responded ${res.status}: ${detail}`);
  }
  return res.json();
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('RESEND_API_KEY is not set');
    return res.status(500).json({ error: 'Email is not configured yet.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Could not read that request.' });
    }
  }
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Could not read that request.' });
  }

  // Honeypot: real people never see or fill this field. Bots do.
  // Return success so the bot has no signal that it was caught.
  //
  // The field MUST NOT be named anything a browser autofill profile recognises
  // (company, organization, address, etc). Chrome fills those even when the input
  // is off-screen with autocomplete="off", which silently discards real bookings.
  const trap = clean(body.hp_ref, 100);
  if (trap) {
    console.warn(`Honeypot triggered, no email sent. hp_ref=${JSON.stringify(trap)}`);
    return res.status(200).json({ ok: true });
  }

  const name = clean(body.name, LIMITS.name);
  const phone = clean(body.phone, LIMITS.phone);
  const email = clean(body.email, LIMITS.email);
  const service = clean(body.service, LIMITS.service) || 'Not specified';
  const preferred = clean(body.preferred, LIMITS.preferred) || 'No preference given';
  const message = clean(body.message, LIMITS.message);

  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (!phone) return res.status(400).json({ error: 'Please enter a phone number.' });
  if (!looksLikeEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const row = (label, value) =>
    `<tr>
       <td style="padding:6px 14px 6px 0;color:#8a7a71;font-size:13px;white-space:nowrap;vertical-align:top;">${esc(label)}</td>
       <td style="padding:6px 0;color:#201c1d;font-size:15px;font-weight:600;">${esc(value)}</td>
     </tr>`;

  const notification = {
    from: FROM_ADDRESS,
    to: [TO_ADDRESS],
    reply_to: email,
    subject: `New booking request - ${service} - ${name}`,
    html: `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:8px;">
        <h2 style="color:#9e1a5c;font-size:19px;margin:0 0 4px;">New booking request</h2>
        <p style="color:#8a7a71;font-size:13px;margin:0 0 18px;">Submitted from kinzasbrowbarspa.com</p>
        <table style="border-collapse:collapse;width:100%;">
          ${row('Name', name)}
          ${row('Phone', phone)}
          ${row('Email', email)}
          ${row('Service', service)}
          ${row('Preferred', preferred)}
        </table>
        ${
          message
            ? `<div style="margin-top:20px;padding:14px 16px;background:#fdf1f7;border-radius:10px;">
                 <div style="color:#8a7a71;font-size:13px;margin-bottom:6px;">Message</div>
                 <div style="color:#201c1d;font-size:15px;white-space:pre-wrap;">${esc(message)}</div>
               </div>`
            : ''
        }
        <p style="margin-top:22px;color:#8a7a71;font-size:13px;">
          Just hit reply to answer ${esc(name)} directly.
        </p>
      </div>`,
    text:
      `New booking request (kinzasbrowbarspa.com)\n\n` +
      `Name: ${name}\nPhone: ${phone}\nEmail: ${email}\n` +
      `Service: ${service}\nPreferred: ${preferred}\n\n` +
      `Message:\n${message || '(none)'}\n\nReply to this email to answer directly.`,
  };

  const confirmation = {
    from: FROM_ADDRESS,
    to: [email],
    reply_to: TO_ADDRESS,
    subject: `We got your request - ${SHOP_NAME}`,
    html: `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:8px;">
        <h2 style="color:#9e1a5c;font-size:20px;margin:0 0 14px;">Thanks, ${esc(name)}!</h2>
        <p style="color:#201c1d;font-size:15px;line-height:1.6;margin:0 0 16px;">
          We received your request for <strong>${esc(service)}</strong> and we'll reach out shortly to confirm your appointment.
        </p>
        <div style="padding:14px 16px;background:#fdf1f7;border-radius:10px;color:#201c1d;font-size:14px;line-height:1.7;">
          <strong>What you sent us</strong><br>
          Preferred time: ${esc(preferred)}<br>
          Phone: ${esc(phone)}
        </div>
        <p style="color:#201c1d;font-size:15px;line-height:1.6;margin:18px 0 0;">
          Need us sooner? Call or text <strong>${SHOP_PHONE}</strong> - walk-ins are always welcome.
        </p>
        <p style="color:#8a7a71;font-size:13px;margin-top:22px;">
          ${SHOP_NAME}<br>1108 W Main St #201, Norman, OK 73069
        </p>
      </div>`,
    text:
      `Thanks, ${name}!\n\n` +
      `We received your request for ${service} and we'll reach out shortly to confirm.\n\n` +
      `Preferred time: ${preferred}\nPhone: ${phone}\n\n` +
      `Need us sooner? Call or text ${SHOP_PHONE} - walk-ins always welcome.\n\n` +
      `${SHOP_NAME}\n1108 W Main St #201, Norman, OK 73069`,
  };

  try {
    // The notification is the one that must not fail - send it first and on its own.
    const sent = await sendEmail(apiKey, notification);
    console.log(`Booking notification sent to ${TO_ADDRESS}, resend id ${sent && sent.id}`);
  } catch (err) {
    console.error('Booking notification failed:', err.message);
    return res
      .status(502)
      .json({ error: "We couldn't send that just now. Please call or text us instead." });
  }

  try {
    await sendEmail(apiKey, confirmation);
  } catch (err) {
    // Kinza already has the lead. Don't fail the visitor's submission over the receipt.
    console.error('Booking confirmation failed (notification did send):', err.message);
  }

  return res.status(200).json({ ok: true });
};
