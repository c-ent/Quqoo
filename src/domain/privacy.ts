const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SINGLE_EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

export interface AccountPrivacyInput {
  label: string;
  profile_hint?: string | null;
  notes?: string | null;
}

export interface ResolvedAccountDisplay {
  primary: string;
  secondary: string | null;
  notes: string | null;
  inlineLabel: string;
}

export const HIDDEN_EMAIL_FALLBACK = "Email hidden";
export const EMAIL_BLUR_CLASSES = "blur-[5px] select-none transition-[filter]";

/**
 * Returns true when `hideEmails` is enabled and `value` contains an email address.
 */
export function shouldBlurEmailText(
  value: string | null | undefined,
  hideEmails: boolean,
): boolean {
  return hideEmails && containsEmail(value);
}

/**
 * Returns true if the given string contains an email address.
 */
export function containsEmail(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }
  return SINGLE_EMAIL_REGEX.test(value);
}

function cleanupAfterEmailRemoval(text: string): string {
  let cleaned = text
    .replace(/\(\s*\)/g, " ")
    .replace(/\[\s*\]/g, " ")
    .replace(/<\s*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Strip dangling separators left at boundaries or collapsed in the middle.
  cleaned = cleaned
    .replace(/(?:\s*[·•|:\-/–—,]+\s*){2,}/g, " · ")
    .replace(/^[\s·•|:\-/–—,;]+/, "")
    .replace(/[\s·•|:\-/–—,;]+$/, "")
    .trim();

  return cleaned;
}

/**
 * Removes all email addresses from a string and cleans dangling punctuation.
 */
export function stripEmails(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  const withoutEmails = value.replace(EMAIL_REGEX, " ");
  return cleanupAfterEmailRemoval(withoutEmails);
}

/**
 * Resolves how an account's name/email, alias/profile hint, and notes should be displayed,
 * hiding all email addresses and promoting non-email aliases when `hideEmails` is enabled.
 */
export function resolveAccountDisplay(
  account: AccountPrivacyInput,
  hideEmails: boolean,
): ResolvedAccountDisplay {
  const rawLabel = account.label.trim();
  const rawHint = account.profile_hint?.trim() ?? "";
  const rawNotes = account.notes?.trim() ?? "";

  if (!hideEmails) {
    const primary = rawLabel || account.label;
    return {
      primary,
      secondary: rawHint || null,
      notes: rawNotes || null,
      inlineLabel: primary,
    };
  }

  const cleanedLabel = stripEmails(rawLabel);
  const cleanedHint = stripEmails(rawHint);
  const cleanedNotes = stripEmails(rawNotes);

  let primary: string;
  let secondary: string | null;

  if (cleanedLabel) {
    primary = cleanedLabel;
    secondary = cleanedHint || null;
  } else if (cleanedHint) {
    // Email was in the primary field and a non-email alias is in profile_hint: promote the alias.
    primary = cleanedHint;
    secondary = null;
  } else {
    primary = HIDDEN_EMAIL_FALLBACK;
    secondary = null;
  }

  return {
    primary,
    secondary,
    notes: cleanedNotes || null,
    inlineLabel: primary,
  };
}

/**
 * Redacts email addresses from arbitrary text when `hideEmails` is enabled.
 */
export function redactEmailText(
  value: string | null | undefined,
  hideEmails: boolean,
  fallback = HIDDEN_EMAIL_FALLBACK,
): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  if (!hideEmails || !containsEmail(trimmed)) {
    return trimmed;
  }
  const stripped = stripEmails(trimmed);
  return stripped || fallback;
}
