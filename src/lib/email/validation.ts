import { checkEmailDomainMx } from "./mx";

export type RecipientValidationResult =
  | { ok: true; source: "mx" | "abstractapi" }
  | { ok: false; source: "mx" | "abstractapi"; reason: string };

type AbstractApiResponse = {
  deliverability?: string;
  is_valid_format?: { value?: boolean };
};

// Throwaway inboxes pass the MX check but never reach a founder.
const DISPOSABLE_DOMAINS =
  /(^|\.)(boostmails\.com|mailinator\.com|guerrillamail\.(com|net|org)|sharklasers\.com|10minutemail\.(com|net)|temp-?mail\.(org|io|com)|tempmail\.(com|net|dev)|yopmail\.(com|fr|net)|trashmail\.(com|de)|getnada\.com|maildrop\.cc|dispostable\.com|throwawaymail\.com|fakeinbox\.com|mohmal\.com|emailondeck\.com|mintemail\.com)$/i;
const FREE_PROVIDERS = /^(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|aol|proton|protonmail)\.[a-z.]+$/i;
// Placeholder names that sites leave in templates ("maya@gmail.com").
const PLACEHOLDER_LOCALS = new Set([
  "john", "jane", "johndoe", "janedoe", "john.doe", "jane.doe", "maya", "alex", "example", "test",
  "you", "your", "yourname", "your.name", "name", "email", "youremail", "user", "username", "someone",
]);

/** Addresses not worth a send: throwaway inboxes and template placeholders. */
export function junkAddressReason(email: string): string | null {
  const [local = "", domain = ""] = email.toLowerCase().split("@");
  if (DISPOSABLE_DOMAINS.test(domain) || /^(tmp|temp)\./.test(domain)) return "disposable_domain";
  if (FREE_PROVIDERS.test(domain) && PLACEHOLDER_LOCALS.has(local)) return "placeholder_address";
  return null;
}

export async function validateRecipientEmail(email: string): Promise<RecipientValidationResult> {
  const junk = junkAddressReason(email);
  if (junk) return { ok: false, source: "mx", reason: junk };

  const mx = await checkEmailDomainMx(email);
  if (!mx.ok) return { ok: false, source: "mx", reason: mx.reason };

  const provider = process.env.EMAIL_VALIDATION_PROVIDER ?? "none";
  if (provider === "none") return { ok: true, source: "mx" };
  if (provider !== "abstractapi") return { ok: true, source: "mx" };

  const apiKey = process.env.ABSTRACT_API_EMAIL_VALIDATION_KEY;
  if (!apiKey) return { ok: true, source: "mx" };

  const url = new URL("https://emailvalidation.abstractapi.com/v1/");
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("email", email);

  const res = await fetch(url.toString(), { method: "GET" });
  if (!res.ok) return { ok: true, source: "mx" };

  const body = (await res.json()) as AbstractApiResponse;
  if (body.is_valid_format?.value === false) {
    return { ok: false, source: "abstractapi", reason: "invalid_email" };
  }
  if (String(body.deliverability ?? "").toUpperCase() === "UNDELIVERABLE") {
    return { ok: false, source: "abstractapi", reason: "mailbox_undeliverable" };
  }

  return { ok: true, source: "abstractapi" };
}
