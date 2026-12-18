import type { MailMessage, SmtpConfig } from "../../domain/mail.ts";
import nodemailer from "nodemailer";
import { readSmtpSettings } from "../../domain/mail.ts";

export function smtpFromEnvironment(env: NodeJS.ProcessEnv) {
  const fields = { host: env.SMTP_HOST, port: env.SMTP_PORT || 587, username: env.SMTP_USER,
    password: env.SMTP_PASSWORD, from: env.SMTP_FROM_EMAIL };
  if (![fields.host, fields.username, fields.password, fields.from].some(Boolean)) return null;
  const config = readSmtpSettings(fields);
  if (!config?.password) throw new Error("Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM_EMAIL");
  return { ...config, password: config.password };
}

export function createSmtpTransport(config: SmtpConfig, createTransport = nodemailer.createTransport) {
  const { host, port, username, password } = config;
  return createTransport({
    host, port, secure: port === 465, requireTLS: port !== 465, auth: { user: username, pass: password },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 5000,
  });
}

export async function sendSmtpEmail(config: SmtpConfig, message: MailMessage, createTransport?: typeof nodemailer.createTransport) {
  const transport = createSmtpTransport(config, createTransport);
  const { email, requestId, subject, text } = message;
  const { from } = config;
  const result = await transport.sendMail({
    from: { address: from, name: "Felix IdP" }, to: { address: email, name: "" },
    messageId: `<${requestId}@${from.split("@")[1]}>`, subject, text,
  });
  if (!result.accepted?.length) throw new Error("SMTP rejected email");
}
