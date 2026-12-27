import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { log } from './log.js';

const transport = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;
export const mailEnabled = !!(transport || config.BREVO_API_KEY);
export const outbox: Array<{ to: string; subject: string; text: string }> = [];

export async function sendMail(to: string, subject: string, text: string) {
  if (config.NODE_ENV === 'test') { outbox.push({ to, subject, text }); return; }
  // HTTPS API first: some free hosts block the SMTP ports.
  if (config.BREVO_API_KEY) return sendViaBrevo(to, subject, text);
  if (!transport) {
    // Development convenience only; production refuses to log one-time links.
    if (config.NODE_ENV === 'development') log.info({ to, subject, text }, 'SMTP not configured, printing mail');
    else log.warn({ subject }, 'SMTP not configured, mail dropped');
    return;
  }
  await transport.sendMail({ from: config.MAIL_FROM, to, subject, text });
}

async function sendViaBrevo(to: string, subject: string, text: string) {
  const from = config.MAIL_FROM.match(/^(.*?)\s*<(.+)>$/);
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': config.BREVO_API_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({ sender: from ? { name: from[1], email: from[2] } : { email: config.MAIL_FROM }, to: [{ email: to }], subject, textContent: text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Email provider responded ${res.status}`);
}
