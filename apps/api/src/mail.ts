import { createTransport } from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export type Mailer = (m: Mail) => Promise<void>;

/** Sends over SMTP, Gmail by default. Undefined until an account is set. */
export function smtpMailer(env = process.env): Mailer | undefined {
  const { SMTP_USER: user, SMTP_PASS: pass } = env;
  if (!user || !pass) return undefined;
  const host = env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(env.SMTP_PORT || 465);
  const local = host === "localhost" || host === "127.0.0.1";
  const smtp = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: !local,
    // Google shows app passwords with spaces.
    auth: { user, pass: pass.replaceAll(" ", "") },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  const from = { name: "Stellar Trust", address: env.MAIL_FROM || user };
  return async (m) => {
    await smtp.sendMail({ from, ...m });
  };
}
