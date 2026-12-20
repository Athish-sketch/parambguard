/**
 * Client-side Gmail format & temporary/disposable email verifier.
 * Mirrors backend rules so Enter-key verification works instantaneously offline & online.
 */

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '20minutemail.com',
  'anonbox.net',
  'burnermail.io',
  'crazymailing.com',
  'discard.email',
  'dispostable.com',
  'dropmail.me',
  'emailondeck.com',
  'fakeinbox.com',
  'fakemailgenerator.com',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'inboxkitten.com',
  'jetable.org',
  'mailcatch.com',
  'maildrop.cc',
  'mailexpire.com',
  'mailinator.com',
  'mailinator.net',
  'mailnesia.com',
  'mintemail.com',
  'moakt.com',
  'mohmal.com',
  'mytemp.email',
  'mytrashmail.com',
  'nada.email',
  'nowmymail.com',
  'pokemail.net',
  'sharklasers.com',
  'spam4.me',
  'spambox.us',
  'spamfree24.org',
  'spamgourmet.com',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempemail.co',
  'tempmail.com',
  'tempmail.dev',
  'tempmail.net',
  'tempmailaddress.com',
  'tempr.email',
  'throwawaymail.com',
  'tmail.ws',
  'tmpmail.net',
  'tmpmail.org',
  'trashmail.com',
  'trashmail.net',
  'trashmail.ws',
  'wegwerfmail.de',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]);

const TEMP_DOMAIN_KEYWORDS = [
  'tempmail',
  'temp-mail',
  'throwaway',
  '10minute',
  'guerrilla',
  'yopmail',
  'trashmail',
  'disposable',
  'fakeinbox',
  'mailinator',
  'burnermail',
];

const EMAIL_SYNTAX_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const GMAIL_LOCAL_RE = /^[a-z0-9.]+$/;

export function inspectGmailLocally(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !EMAIL_SYNTAX_RE.test(email)) {
    return {
      normalized_email: email,
      is_valid: false,
      is_gmail: false,
      is_temporary: false,
      status_label: 'Invalid Email',
      detail: 'Enter a valid Gmail address (e.g. yourname@gmail.com).',
    };
  }

  const [localPart, domain] = email.split('@');
  const isTemp =
    DISPOSABLE_EMAIL_DOMAINS.has(domain) ||
    TEMP_DOMAIN_KEYWORDS.some((kw) => domain.includes(kw));

  if (isTemp) {
    return {
      normalized_email: email,
      is_valid: false,
      is_gmail: false,
      is_temporary: true,
      status_label: 'Temporary Email Blocked',
      detail: `Temporary/disposable domain "@${domain}" is not allowed. Use your real Gmail.`,
    };
  }

  if (!GMAIL_DOMAINS.has(domain)) {
    return {
      normalized_email: email,
      is_valid: false,
      is_gmail: false,
      is_temporary: false,
      status_label: 'Gmail Required',
      detail: `Please sign in with a @gmail.com address (found @${domain}).`,
    };
  }

  const baseUser = localPart.split('+')[0];
  if (
    baseUser.length < 6 ||
    baseUser.length > 30 ||
    baseUser.startsWith('.') ||
    baseUser.endsWith('.') ||
    baseUser.includes('..') ||
    !GMAIL_LOCAL_RE.test(baseUser)
  ) {
    return {
      normalized_email: email,
      is_valid: false,
      is_gmail: true,
      is_temporary: false,
      status_label: 'Invalid Gmail Username',
      detail:
        'Gmail usernames must be 6–30 letters or numbers without consecutive or edge dots.',
    };
  }

  return {
    normalized_email: email,
    is_valid: true,
    is_gmail: true,
    is_temporary: false,
    status_label: 'Valid Real Gmail Format',
    detail: 'Gmail format verified and not a temporary email.',
  };
}
