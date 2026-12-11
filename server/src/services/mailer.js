import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

/*
 * With SMTP_URL set (e.g. Mailtrap, Brevo, SES), real emails are sent.
 * Without it, emails are rendered and logged, which is enough for local development.
 */
const transport = env.email.smtpUrl
  ? nodemailer.createTransport(env.email.smtpUrl, { connectionTimeout: 10000 })
  : nodemailer.createTransport({ jsonTransport: true });

export async function sendMail({ to, subject, html, text }) {
  const info = await transport.sendMail({ from: env.email.from, to, subject, html, text });
  if (!env.email.smtpUrl) {
    console.log(`[dev email] to=${to} subject="${subject}"`);
  }
  return info;
}
