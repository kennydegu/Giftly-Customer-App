import type { Logger } from "pino";

const E164 = /^\+[1-9]\d{1,14}$/;

export function isE164(phone: string): boolean {
  return E164.test(phone);
}

export type SmsResult =
  | { sent: true; sid: string; status: number }
  | { sent: false; reason: string; status?: number; body?: string };

function isEnabled(): boolean {
  const flag = (process.env.TWILIO_ENABLED ?? "").toLowerCase();
  if (flag === "false" || flag === "0" || flag === "no") return false;
  if (flag === "true" || flag === "1" || flag === "yes") return true;
  return process.env.NODE_ENV === "production";
}

export async function sendSms(
  to: string,
  body: string,
  log?: Pick<Logger, "info" | "warn" | "error">,
): Promise<SmsResult> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;

  if (!accountSid || !authToken || !from) {
    log?.info({ to, bodyLength: body.length }, "SMS dry-run (Twilio env vars not configured)");
    return { sent: false, reason: "twilio_not_configured" };
  }

  if (!isEnabled()) {
    log?.info({ to, bodyLength: body.length }, "SMS dry-run (TWILIO_ENABLED is off)");
    return { sent: false, reason: "twilio_disabled" };
  }

  if (!isE164(to)) {
    log?.warn({ to }, "SMS skipped: recipient phone not in E.164 format");
    return { sent: false, reason: "invalid_phone" };
  }

  try {
    const credentials = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${credentials}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ From: from, To: to, Body: body }).toString(),
      },
    );

    const text = await response.text();

    if (!response.ok) {
      let twilioCode: number | string | undefined;
      let twilioMessage: string | undefined;
      try {
        const parsed = JSON.parse(text);
        twilioCode = parsed?.code;
        twilioMessage = parsed?.message;
      } catch {
        // non-JSON body
      }
      log?.error(
        { to, status: response.status, twilioCode, twilioMessage },
        "Twilio send failed",
      );
      return { sent: false, reason: "twilio_http_error", status: response.status, body: text };
    }

    let sid = "";
    try {
      sid = JSON.parse(text)?.sid ?? "";
    } catch {
      // ignore parse error
    }
    log?.info({ to, status: response.status, sid }, "SMS sent via Twilio");
    return { sent: true, sid, status: response.status };
  } catch (err) {
    log?.error({ err, to }, "Twilio send error");
    return { sent: false, reason: "twilio_exception" };
  }
}
