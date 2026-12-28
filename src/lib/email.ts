import { getTempStyle } from "@/lib/temperature";

const RESEND_API_URL = "https://api.resend.com/emails";
const EMAIL_FROM = "YT-tutka <ilmoitukset@yt-tutka.fi>";
const EMAIL_REPLY_TO = "info@yt-tutka.fi";
const SITE_URL = "https://yt-tutka.fi";

export interface SendEmailResult {
  ok: boolean;
  id?: string;
  skipped?: boolean;
  error?: string;
}

interface ResendPayload {
  from: string;
  to: string[];
  reply_to: string;
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendResendEmail(payload: ResendPayload): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    console.warn(
      "[email] RESEND_API_KEY puuttuu — sähköpostia ei lähetetty:",
      payload.subject
    );
    return {
      ok: false,
      skipped: true,
      error: "RESEND_API_KEY puuttuu.",
    };
  }

  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => "");
      console.error(
        `[email] Resend-lähetys epäonnistui (HTTP ${res.status}):`,
        errorText.slice(0, 500)
      );
      return {
        ok: false,
        error: `HTTP ${res.status}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return {
      ok: true,
      id: data.id,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[email] Verkkovirhe Resend-kutsussa:", message);
    return {
      ok: false,
      error: message,
    };
  }
}

export interface VerificationEmailParams {
  to: string;
  companyName: string;
  verifyToken: string;
}

export async function sendVerificationEmail({
  to,
  companyName,
  verifyToken,
}: VerificationEmailParams): Promise<SendEmailResult> {
  const verifyUrl = `${SITE_URL}/ilmoitukset/vahvista?token=${encodeURIComponent(verifyToken)}`;
  const safeCompany = escapeHtml(companyName);
  const safeUrl = escapeHtml(verifyUrl);
  const subject = `Vahvista YT-tutkan seuranta: ${companyName}`;

  const html = `<!doctype html>
<html lang="fi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8FAFC;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px;border-bottom:1px solid #E2E8F0;background-color:#0B1120;">
                <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#F8FAFC;">YT-tutka<span style="color:#10B981;">.fi</span></span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 8px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:#059669;">
                  Sähköpostihälytyksen vahvistus
                </p>
                <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:700;color:#0F172A;">
                  Vahvista seuranta: ${safeCompany}
                </h1>
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">
                  Pyysit sähköposti-ilmoituksia työnantajasta <strong>${safeCompany}</strong>. Vahvistettuasi tilauksen saat viestin heti, kun YT-tutka havaitsee uuden merkittävän muutosneuvottelu-, lomautus- tai riskisignaalin.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;">
                  <tr>
                    <td style="border-radius:10px;background-color:#059669;">
                      <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                        Vahvista seuranta
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#64748B;">
                  Jos painike ei toimi, kopioi alla oleva osoite selaimeesi:
                </p>
                <p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;color:#475569;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:10px 12px;">
                  ${safeUrl}
                </p>
                <p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">
                  Jos et pyytänyt tätä ilmoitusta, voit jättää viestin huomiotta. Sähköpostiosoitettasi ei aktivoida ilman vahvistusta.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;border-top:1px solid #E2E8F0;background-color:#F8FAFC;font-size:12px;line-height:1.5;color:#64748B;">
                YT-tutka.fi · Riippumaton työmarkkinoiden seurantapalvelu ·
                <a href="${SITE_URL}/tietosuoja" style="color:#475569;text-decoration:underline;">Tietosuoja</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `Vahvista YT-tutkan seuranta: ${companyName}`,
    "",
    `Pyysit sähköposti-ilmoituksia työnantajasta ${companyName}.`,
    "Vahvistettuasi tilauksen saat viestin heti, kun YT-tutka havaitsee uuden merkittävän muutosneuvottelu-, lomautus- tai riskisignaalin.",
    "",
    "Vahvista seuranta tästä linkistä:",
    verifyUrl,
    "",
    "Jos et pyytänyt tätä ilmoitusta, voit jättää viestin huomiotta. Sähköpostiosoitettasi ei aktivoida ilman vahvistusta.",
    "",
    `YT-tutka.fi — Tietosuoja: ${SITE_URL}/tietosuoja`,
  ].join("\n");

  return sendResendEmail({
    from: EMAIL_FROM,
    to: [to],
    reply_to: EMAIL_REPLY_TO,
    subject,
    html,
    text,
  });
}

export interface SignalAlertEmailParams {
  to: string;
  companyName: string;
  companySlug: string;
  title: string;
  summary: string;
  temperature: number;
  sourceName?: string | null;
  unsubscribeToken: string;
}

export async function sendSignalAlertEmail({
  to,
  companyName,
  companySlug,
  title,
  summary,
  temperature,
  sourceName,
  unsubscribeToken,
}: SignalAlertEmailParams): Promise<SendEmailResult> {
  const clampedTemp = Math.max(0, Math.min(100, Math.round(temperature)));
  const tempStyle = getTempStyle(clampedTemp);
  const companyUrl = `${SITE_URL}/yritys/${encodeURIComponent(companySlug)}`;
  const unsubscribeUrl = `${SITE_URL}/ilmoitukset/peruuta?token=${encodeURIComponent(unsubscribeToken)}`;

  const safeCompany = escapeHtml(companyName);
  const safeTitle = escapeHtml(title);
  const safeSummary = escapeHtml(summary);
  const safeSource = sourceName?.trim() ? escapeHtml(sourceName.trim()) : "";
  const safeCompanyUrl = escapeHtml(companyUrl);
  const safeUnsubscribeUrl = escapeHtml(unsubscribeUrl);

  const subject = `YT-tutka: Uusi signaali – ${companyName}`;

  const html = `<!doctype html>
<html lang="fi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8FAFC;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px;border-bottom:1px solid #E2E8F0;background-color:#0B1120;">
                <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#F8FAFC;">YT-tutka<span style="color:#10B981;">.fi</span></span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 8px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:${tempStyle.hex};">
                  Uusi signaali havaittu
                </p>
                <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:700;color:#0F172A;">
                  ${safeCompany}
                </h1>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;border:1px solid #E2E8F0;border-radius:12px;background-color:#F8FAFC;">
                  <tr>
                    <td style="padding:14px 16px;">
                      <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:#64748B;">
                        YT-lämpötila nyt
                      </div>
                      <div style="margin-top:4px;font-size:24px;font-weight:700;color:${tempStyle.hex};">
                        ${clampedTemp}° <span style="font-size:14px;font-weight:600;color:#334155;">· ${escapeHtml(tempStyle.shortLabel)}</span>
                      </div>
                    </td>
                  </tr>
                </table>

                <div style="margin:0 0 20px;padding:16px;border-left:3px solid ${tempStyle.hex};background-color:#F8FAFC;border-radius:0 10px 10px 0;">
                  <p style="margin:0 0 8px;font-size:15px;line-height:1.45;font-weight:600;color:#0F172A;">
                    ${safeTitle}
                  </p>
                  <p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">
                    ${safeSummary}
                  </p>
                  ${
                    safeSource
                      ? `<p style="margin:10px 0 0;font-size:12px;color:#64748B;">Lähde: ${safeSource}</p>`
                      : ""
                  }
                </div>

                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0 8px;">
                  <tr>
                    <td style="border-radius:10px;background-color:#0F172A;">
                      <a href="${safeCompanyUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 22px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                        Avaa yrityssivu YT-tutkassa
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;border-top:1px solid #E2E8F0;background-color:#F8FAFC;font-size:12px;line-height:1.6;color:#64748B;">
                Saat tämän viestin, koska seuraat työnantajaa ${safeCompany} YT-tutka.fi-palvelussa.<br />
                <a href="${safeUnsubscribeUrl}" style="color:#475569;text-decoration:underline;">Peruuta ilmoitukset tästä</a>
                ·
                <a href="${SITE_URL}/tietosuoja" style="color:#475569;text-decoration:underline;">Tietosuoja</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `YT-tutka: Uusi signaali – ${companyName}`,
    "",
    `YT-lämpötila nyt: ${clampedTemp}° (${tempStyle.shortLabel})`,
    "",
    title,
    summary,
    ...(sourceName?.trim() ? [`Lähde: ${sourceName.trim()}`] : []),
    "",
    `Avaa yrityssivu: ${companyUrl}`,
    "",
    "---",
    `Saat tämän viestin, koska seuraat työnantajaa ${companyName} YT-tutka.fi-palvelussa.`,
    `Peruuta ilmoitukset: ${unsubscribeUrl}`,
    `Tietosuoja: ${SITE_URL}/tietosuoja`,
  ].join("\n");

  return sendResendEmail({
    from: EMAIL_FROM,
    to: [to],
    reply_to: EMAIL_REPLY_TO,
    subject,
    html,
    text,
  });
}
