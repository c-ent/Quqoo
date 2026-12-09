import { getParsedMeters, type ParsedMeterItem, type ParsedQuotaResult } from "./parse";
import {
  computeRemainingPercent,
  parseTimestamp,
  type QuotaMeter,
  type QuotaType,
} from "./quota";

export interface ConfirmAccountCandidate<TMeter extends QuotaMeter = QuotaMeter> {
  id: string;
  provider: string;
  label: string;
  profile_hint?: string | null;
  quotas: readonly TMeter[];
}

export type AccountMatchReason =
  | "targeted"
  | "account_identifier"
  | "provider"
  | "single_account"
  | "none";

export interface AccountMatchResult<
  TAccount extends ConfirmAccountCandidate<QuotaMeter>,
> {
  account: TAccount | null;
  reason: AccountMatchReason;
}

export interface ParseErrorSummary {
  code?: string;
  error: string;
}

export interface ParsedConfidenceAssessment {
  editModeByDefault: boolean;
  reason: "parse_error" | "low_confidence" | "missing_values" | "ok";
  message: string | null;
}

export interface ConfirmDraftValues {
  remainingText: string;
  maxText: string;
  percentText: string;
  resetsAtIso: string | null;
}

export type ConfirmDraftValidationResult =
  | {
      ok: true;
      accountId: string;
      quotaId: string;
      remainingValue: number;
      maxValue: number;
      resetsAtIso: string | null;
    }
  | {
      ok: false;
      error: string;
    };

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatNumberInput(value: number): string {
  return String(round2(value));
}

function normalizeMatchText(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function scoreProviderMatch(accountProvider: string, parsedProvider: string): number {
  const acc = normalizeMatchText(accountProvider);
  const target = normalizeMatchText(parsedProvider);
  if (!acc || !target) {
    return 0;
  }
  if (acc === target) {
    return 30;
  }
  if (acc.includes(target) || target.includes(acc)) {
    return 15;
  }
  return 0;
}

function scoreIdentifierMatch(
  account: Pick<ConfirmAccountCandidate, "label" | "profile_hint">,
  identifier: string,
): number {
  const target = normalizeMatchText(identifier);
  if (!target) {
    return 0;
  }

  const label = normalizeMatchText(account.label);
  const hint = normalizeMatchText(account.profile_hint);

  if ((label && label === target) || (hint && hint === target)) {
    return 100;
  }

  if (
    (label && (label.includes(target) || target.includes(label))) ||
    (hint && (hint.includes(target) || target.includes(hint)))
  ) {
    return 50;
  }

  return 0;
}

/**
 * Matches the best default account for a parsed screenshot:
 * 1. Explicit targeted/focused card
 * 2. Matched `account_identifier` against label or `profile_hint` (with provider tie-breaker)
 * 3. Unambiguous provider match
 * 4. Single configured account fallback
 */
export function matchAccountForParsedQuota<
  TAccount extends ConfirmAccountCandidate<QuotaMeter>,
>(options: {
  accounts: readonly TAccount[];
  targetedAccountId: string | null;
  parsed: ParsedQuotaResult | null;
}): AccountMatchResult<TAccount> {
  const { accounts, targetedAccountId, parsed } = options;

  if (accounts.length === 0) {
    return { account: null, reason: "none" };
  }

  if (targetedAccountId) {
    const targeted = accounts.find((acc) => acc.id === targetedAccountId);
    if (targeted) {
      return { account: targeted, reason: "targeted" };
    }
  }

  const identifier = normalizeMatchText(parsed?.account_identifier);
  const provider = normalizeMatchText(parsed?.provider);

  if (identifier) {
    let bestAccount: TAccount | null = null;
    let bestScore = 0;

    for (const account of accounts) {
      const idScore = scoreIdentifierMatch(account, identifier);
      if (idScore <= 0) {
        continue;
      }
      const providerScore = provider ? scoreProviderMatch(account.provider, provider) : 0;
      const total = idScore + providerScore;
      if (total > bestScore) {
        bestScore = total;
        bestAccount = account;
      }
    }

    if (bestAccount) {
      return { account: bestAccount, reason: "account_identifier" };
    }
  }

  if (provider) {
    const exactProviderMatches = accounts.filter(
      (acc) => normalizeMatchText(acc.provider) === provider,
    );
    if (exactProviderMatches.length === 1) {
      return { account: exactProviderMatches[0], reason: "provider" };
    }

    if (exactProviderMatches.length === 0) {
      const partialProviderMatches = accounts.filter(
        (acc) => scoreProviderMatch(acc.provider, provider) > 0,
      );
      if (partialProviderMatches.length === 1) {
        return { account: partialProviderMatches[0], reason: "provider" };
      }
    }
  }

  if (accounts.length === 1) {
    return { account: accounts[0], reason: "single_account" };
  }

  return { account: null, reason: "none" };
}

/**
 * Selects the best default meter on an account for a parsed screenshot.
 */
export function matchMeterForParsedQuota<TMeter extends QuotaMeter>(options: {
  quotas: readonly TMeter[];
  parsed: ParsedQuotaResult | null;
}): TMeter | null {
  const { quotas, parsed } = options;
  if (quotas.length === 0) {
    return null;
  }
  if (quotas.length === 1) {
    return quotas[0];
  }

  if (parsed?.meter_type) {
    const typeMatches = quotas.filter((meter) => meter.type === parsed.meter_type);
    if (typeMatches.length === 1) {
      return typeMatches[0];
    }
    if (typeMatches.length > 1) {
      if (parsed.max_value !== null) {
        const capacityMatch = typeMatches.find(
          (meter) => meter.max_value === parsed.max_value,
        );
        if (capacityMatch) {
          return capacityMatch;
        }
      }
      return typeMatches[0];
    }
  }

  return quotas[0];
}

export const CREATE_NEW_METER_TARGET = "__create__";

export interface MeterPlanDraft {
  key: string;
  selected: boolean;
  targetQuotaId: string;
  name: string;
  meterType: QuotaType;
  remainingText: string;
  maxText: string;
  percentText: string;
  resetsAtIso: string | null;
  relativeResetText: string | null;
}

export type ValidatedMeterPlanItem =
  | {
      mode: "update";
      quotaId: string;
      remainingValue: number;
      maxValue: number;
      resetsAtIso: string | null;
    }
  | {
      mode: "create";
      name: string;
      meterType: QuotaType;
      remainingValue: number;
      maxValue: number;
      resetsAtIso: string | null;
    };

export type MultiMeterValidationResult =
  | {
      ok: true;
      accountId: string;
      items: ValidatedMeterPlanItem[];
    }
  | {
      ok: false;
      error: string;
    };

const METER_NAME_STOPWORDS = new Set([
  "limit",
  "limits",
  "quota",
  "quotas",
  "model",
  "models",
  "usage",
  "left",
  "remaining",
  "window",
  "cap",
  "and",
  "the",
  "for",
]);

const FAMILY_GROUP_TOKENS = new Set([
  "gemini",
  "claude",
  "gpt",
  "openai",
  "codex",
  "copilot",
  "cursor",
  "antigravity",
]);

const WINDOW_GROUP_TOKENS = new Set([
  "5h",
  "weekly",
  "monthly",
  "daily",
  "credits",
]);

const TOKEN_ALIASES: Record<string, string> = {
  week: "weekly",
  month: "monthly",
  day: "daily",
};

function tokenizeMeterName(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((token) => {
      const trimmed = token.trim();
      return TOKEN_ALIASES[trimmed] ?? trimmed;
    })
    .filter((token) => token.length > 0 && !METER_NAME_STOPWORDS.has(token));
}

function defaultMeterNameForParsed(
  provider: string | null | undefined,
  meterType: QuotaType,
): string {
  const prefix = provider?.trim() ? `${provider.trim()} ` : "";
  if (meterType === "rolling") {
    return `${prefix}5h limit`;
  }
  if (meterType === "weekly") {
    return `${prefix}Weekly limit`;
  }
  return `${prefix}Credits`;
}

/**
 * Matches a single detected meter from a multi-meter screenshot to an existing meter
 * on the account, avoiding collisions with already-assigned meter IDs.
 */
export function matchMeterForParsedItem<TMeter extends QuotaMeter>(options: {
  quotas: readonly TMeter[];
  item: ParsedMeterItem;
  excludeQuotaIds?: ReadonlySet<string>;
}): TMeter | null {
  const candidates = options.excludeQuotaIds
    ? options.quotas.filter((meter) => !options.excludeQuotaIds!.has(meter.id))
    : options.quotas;

  if (candidates.length === 0) {
    return null;
  }

  const normalizedItemName = normalizeMatchText(options.item.name);
  if (!normalizedItemName) {
    return matchMeterForParsedQuota({
      quotas: candidates,
      parsed: {
        provider: null,
        account_identifier: null,
        meter_type: options.item.meter_type,
        remaining_value: options.item.remaining_value,
        max_value: options.item.max_value,
        quota_percent_remaining: options.item.quota_percent_remaining,
        resets_at: options.item.resets_at,
        relative_reset_text: options.item.relative_reset_text,
        confidence: "high",
        notes: null,
        captured_at: "",
      },
    });
  }

  const itemTokens = tokenizeMeterName(options.item.name);
  const itemTokenSet = new Set(itemTokens);
  const itemFamilyTokens = itemTokens.filter((t) => FAMILY_GROUP_TOKENS.has(t));
  const itemWindowTokens = itemTokens.filter((t) => WINDOW_GROUP_TOKENS.has(t));

  let bestMeter: TMeter | null = null;
  let bestScore = 0;

  for (const candidate of candidates) {
    const normalizedCandidateName = normalizeMatchText(candidate.name);
    if (normalizedCandidateName === normalizedItemName) {
      return candidate;
    }

    const candidateTokens = tokenizeMeterName(candidate.name);
    const candidateTokenSet = new Set(candidateTokens);

    let sharedTokens = 0;
    for (const token of itemTokenSet) {
      if (candidateTokenSet.has(token)) {
        sharedTokens += 1;
      }
    }

    if (sharedTokens === 0) {
      continue;
    }

    const candidateFamily = candidateTokens.filter((t) => FAMILY_GROUP_TOKENS.has(t));
    const hasFamilyConflict =
      itemFamilyTokens.length > 0 &&
      candidateFamily.length > 0 &&
      (itemFamilyTokens.some((token) => !candidateTokenSet.has(token)) ||
        candidateFamily.some((token) => !itemTokenSet.has(token)));
    if (hasFamilyConflict) {
      continue;
    }

    const candidateWindow = candidateTokens.filter((t) => WINDOW_GROUP_TOKENS.has(t));
    const hasWindowConflict =
      itemWindowTokens.length > 0 &&
      candidateWindow.length > 0 &&
      itemWindowTokens.some(
        (token) => !candidateTokenSet.has(token) && candidateWindow.some((c) => c !== token),
      );
    if (hasWindowConflict) {
      continue;
    }

    const typeBonus =
      options.item.meter_type && candidate.type === options.item.meter_type ? 10 : 0;
    const score = sharedTokens * 15 + typeBonus;
    if (score > bestScore) {
      bestScore = score;
      bestMeter = candidate;
    }
  }

  return bestMeter;
}

/**
 * Builds editable confirmation plans for all detected meters (supporting both existing-meter
 * updates and auto-creating missing meters on the selected account).
 */
export function buildInitialMeterPlans(options: {
  account: ConfirmAccountCandidate<QuotaMeter> | null;
  parsed: ParsedQuotaResult | null;
  now: Date;
}): MeterPlanDraft[] {
  const { account, parsed, now } = options;
  const quotas = account?.quotas ?? [];
  const parsedMeters = getParsedMeters(parsed);

  if (parsedMeters.length === 0) {
    const matched = account
      ? matchMeterForParsedQuota({ quotas, parsed })
      : null;
    const derived = deriveInitialConfirmValues({ parsed, meter: matched, now });
    const meterType: QuotaType = matched?.type ?? parsed?.meter_type ?? "rolling";
    return [
      {
        key: "meter-0",
        selected: true,
        targetQuotaId: matched?.id ?? CREATE_NEW_METER_TARGET,
        name: matched?.name ?? defaultMeterNameForParsed(parsed?.provider, meterType),
        meterType,
        remainingText: derived.remainingText,
        maxText: derived.maxText,
        percentText: derived.percentText,
        resetsAtIso: derived.resetsAtIso,
        relativeResetText: parsed?.relative_reset_text ?? null,
      },
    ];
  }

  const usedQuotaIds = new Set<string>();
  return parsedMeters.map((item, index) => {
    const matched =
      account && quotas.length > 0
        ? matchMeterForParsedItem({
            quotas,
            item,
            excludeQuotaIds: usedQuotaIds,
          })
        : null;

    if (matched) {
      usedQuotaIds.add(matched.id);
    }

    const itemAsParsed: ParsedQuotaResult = {
      provider: parsed?.provider ?? null,
      account_identifier: parsed?.account_identifier ?? null,
      meter_type: item.meter_type,
      remaining_value: item.remaining_value,
      max_value: item.max_value,
      quota_percent_remaining: item.quota_percent_remaining,
      resets_at: item.resets_at,
      relative_reset_text: item.relative_reset_text,
      confidence: parsed?.confidence ?? "high",
      notes: parsed?.notes ?? null,
      captured_at: parsed?.captured_at ?? now.toISOString(),
    };

    const derived = deriveInitialConfirmValues({
      parsed: itemAsParsed,
      meter: matched,
      now,
    });
    const meterType: QuotaType = matched?.type ?? item.meter_type ?? "rolling";

    return {
      key: `meter-${index}`,
      selected: true,
      targetQuotaId: matched?.id ?? CREATE_NEW_METER_TARGET,
      name:
        item.name ??
        matched?.name ??
        defaultMeterNameForParsed(parsed?.provider, meterType),
      meterType,
      remainingText: derived.remainingText,
      maxText: derived.maxText,
      percentText: derived.percentText,
      resetsAtIso: derived.resetsAtIso,
      relativeResetText: item.relative_reset_text,
    };
  });
}

/**
 * Validates a list of meter plan drafts before creating/updating quota meters.
 */
export function validateMultiMeterPlans(input: {
  accountId: string;
  plans: readonly MeterPlanDraft[];
}): MultiMeterValidationResult {
  const accountId = input.accountId.trim();
  if (!accountId) {
    return { ok: false, error: "Select an account before confirming." };
  }

  const selected = input.plans.filter((plan) => plan.selected);
  if (selected.length === 0) {
    return { ok: false, error: "Select at least one meter to save." };
  }

  const seenQuotaIds = new Set<string>();
  const items: ValidatedMeterPlanItem[] = [];

  for (const plan of selected) {
    const label = plan.name.trim() || "Selected meter";

    if (!plan.remainingText.trim()) {
      return { ok: false, error: `${label}: remaining value is required.` };
    }
    const remainingValue = Number(plan.remainingText);
    if (!Number.isFinite(remainingValue) || remainingValue < 0) {
      return { ok: false, error: `${label}: remaining value must be 0 or greater.` };
    }

    if (!plan.maxText.trim()) {
      return { ok: false, error: `${label}: max capacity is required.` };
    }
    const maxValue = Number(plan.maxText);
    if (!Number.isFinite(maxValue) || maxValue <= 0) {
      return { ok: false, error: `${label}: max capacity must be greater than 0.` };
    }

    let normalizedResetIso: string | null = null;
    if (plan.resetsAtIso !== null && plan.resetsAtIso !== "") {
      const parsedReset = parseTimestamp(plan.resetsAtIso);
      if (!parsedReset) {
        return { ok: false, error: `${label}: reset timestamp must be valid.` };
      }
      normalizedResetIso = parsedReset.toISOString();
    }

    if (plan.targetQuotaId === CREATE_NEW_METER_TARGET) {
      const trimmedName = plan.name.trim();
      if (!trimmedName || !/[a-z0-9]/i.test(trimmedName)) {
        return { ok: false, error: "Enter a descriptive name for every new meter you create." };
      }
      items.push({
        mode: "create",
        name: trimmedName,
        meterType: plan.meterType,
        remainingValue,
        maxValue,
        resetsAtIso: normalizedResetIso,
      });
    } else {
      const quotaId = plan.targetQuotaId.trim();
      if (!quotaId) {
        return { ok: false, error: `${label}: choose a target meter or Create new.` };
      }
      if (seenQuotaIds.has(quotaId)) {
        return {
          ok: false,
          error: "Each existing meter can only be updated once per confirmation.",
        };
      }
      seenQuotaIds.add(quotaId);
      items.push({
        mode: "update",
        quotaId,
        remainingValue,
        maxValue,
        resetsAtIso: normalizedResetIso,
      });
    }
  }

  return {
    ok: true,
    accountId,
    items,
  };
}

/**
 * Determines whether the confirmation toast should automatically open in edit mode with an error/warning banner.
 */
export function assessParsedQuotaConfidence(
  parsed: ParsedQuotaResult | null,
  parseError?: ParseErrorSummary | null,
): ParsedConfidenceAssessment {
  if (parseError) {
    return {
      editModeByDefault: true,
      reason: "parse_error",
      message: parseError.error,
    };
  }

  if (!parsed) {
    return {
      editModeByDefault: true,
      reason: "parse_error",
      message: "Usage extractor returned no data. Enter quota values manually.",
    };
  }

  if (parsed.confidence === "low") {
    return {
      editModeByDefault: true,
      reason: "low_confidence",
      message:
        parsed.notes ??
        "Text extractor had low confidence for this input. Review or edit values before confirming.",
    };
  }

  if (parsed.remaining_value === null && parsed.quota_percent_remaining === null) {
    return {
      editModeByDefault: true,
      reason: "missing_values",
      message:
        parsed.notes ??
        "No remaining quota value or percentage was detected. Enter values manually before confirming.",
    };
  }

  return {
    editModeByDefault: false,
    reason: "ok",
    message: null,
  };
}

/**
 * Computes initial editable confirmation draft fields from parsed output and the selected target meter.
 */
export function deriveInitialConfirmValues(options: {
  parsed: ParsedQuotaResult | null;
  meter: QuotaMeter | null;
  now: Date;
}): ConfirmDraftValues {
  const { parsed, meter, now } = options;

  const meterMax = meter && Number.isFinite(meter.max_value) && meter.max_value > 0
    ? meter.max_value
    : null;
  const parsedMax =
    parsed?.max_value !== null &&
    parsed?.max_value !== undefined &&
    Number.isFinite(parsed.max_value) &&
    parsed.max_value > 0
      ? parsed.max_value
      : null;

  const resolvedMax = parsedMax ?? meterMax ?? 100;

  let remainingNumber: number | null = null;
  if (
    parsed?.remaining_value !== null &&
    parsed?.remaining_value !== undefined &&
    Number.isFinite(parsed.remaining_value) &&
    parsed.remaining_value >= 0
  ) {
    remainingNumber = parsed.remaining_value;
  } else if (
    parsed?.quota_percent_remaining !== null &&
    parsed?.quota_percent_remaining !== undefined &&
    Number.isFinite(parsed.quota_percent_remaining)
  ) {
    const clampedPct = Math.min(100, Math.max(0, parsed.quota_percent_remaining));
    remainingNumber = round2((clampedPct / 100) * resolvedMax);
  }

  let percentNumber: number | null = null;
  if (
    parsed?.quota_percent_remaining !== null &&
    parsed?.quota_percent_remaining !== undefined &&
    Number.isFinite(parsed.quota_percent_remaining)
  ) {
    percentNumber = round2(Math.min(100, Math.max(0, parsed.quota_percent_remaining)));
  } else if (remainingNumber !== null) {
    percentNumber = round2(computeRemainingPercent(remainingNumber, resolvedMax));
  }

  let resetsAtIso: string | null = null;
  const parsedReset = parseTimestamp(parsed?.resets_at);
  if (parsedReset) {
    resetsAtIso = parsedReset.toISOString();
  } else {
    const existingReset = parseTimestamp(meter?.resets_at);
    if (existingReset && existingReset.getTime() > now.getTime()) {
      resetsAtIso = existingReset.toISOString();
    }
  }

  return {
    remainingText: remainingNumber !== null ? formatNumberInput(remainingNumber) : "",
    maxText: formatNumberInput(resolvedMax),
    percentText: percentNumber !== null ? formatNumberInput(percentNumber) : "",
    resetsAtIso,
  };
}

/**
 * Recomputes the percentage string when remaining or max value is edited inline.
 */
export function computeSyncedPercentText(remainingText: string, maxText: string): string {
  const remaining = Number(remainingText);
  const max = Number(maxText);
  if (!remainingText.trim() || !Number.isFinite(remaining) || remaining < 0) {
    return "";
  }
  if (!maxText.trim() || !Number.isFinite(max) || max <= 0) {
    return "";
  }
  return formatNumberInput(computeRemainingPercent(remaining, max));
}

/**
 * Recomputes the remaining value string when percentage remaining is edited inline.
 */
export function computeSyncedRemainingText(percentText: string, maxText: string): string {
  const percent = Number(percentText);
  const max = Number(maxText);
  if (!percentText.trim() || !Number.isFinite(percent)) {
    return "";
  }
  if (!maxText.trim() || !Number.isFinite(max) || max <= 0) {
    return "";
  }
  const clamped = Math.min(100, Math.max(0, percent));
  return formatNumberInput((clamped / 100) * max);
}

/**
 * Validates confirmation draft values before sending them to the persistence endpoint.
 */
export function validateConfirmDraft(input: {
  accountId: string;
  quotaId: string;
  remainingText: string;
  maxText: string;
  resetsAtIso: string | null;
}): ConfirmDraftValidationResult {
  const accountId = input.accountId.trim();
  if (!accountId) {
    return { ok: false, error: "Select an account before confirming." };
  }

  const quotaId = input.quotaId.trim();
  if (!quotaId) {
    return { ok: false, error: "Select a target quota meter before confirming." };
  }

  if (!input.remainingText.trim()) {
    return { ok: false, error: "Remaining value is required." };
  }
  const remainingValue = Number(input.remainingText);
  if (!Number.isFinite(remainingValue) || remainingValue < 0) {
    return { ok: false, error: "Remaining value must be a non-negative number." };
  }

  if (!input.maxText.trim()) {
    return { ok: false, error: "Max capacity is required." };
  }
  const maxValue = Number(input.maxText);
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { ok: false, error: "Max capacity must be greater than 0." };
  }

  let normalizedResetIso: string | null = null;
  if (input.resetsAtIso !== null && input.resetsAtIso !== "") {
    const parsedReset = parseTimestamp(input.resetsAtIso);
    if (!parsedReset) {
      return { ok: false, error: "Reset timestamp must be a valid date and time." };
    }
    normalizedResetIso = parsedReset.toISOString();
  }

  return {
    ok: true,
    accountId,
    quotaId,
    remainingValue,
    maxValue,
    resetsAtIso: normalizedResetIso,
  };
}

export interface ToastKeyTargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

export type ToastShortcutAction = "confirm" | "cancel" | "none";

const BLOCKED_ENTER_TAG_NAMES = new Set(["TEXTAREA", "SELECT", "BUTTON", "A"]);

/**
 * Determines whether a keydown event while `ParseConfirmToast` is open should confirm, cancel, or pass through
 * without interfering with dropdowns, multiline textareas, buttons, or IME composition.
 */
export function resolveParseConfirmKeyAction(options: {
  key: string;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  busy?: boolean;
  hasModalOpen?: boolean;
  target: ToastKeyTargetLike | null;
  isInsideToast: boolean;
}): ToastShortcutAction {
  if (
    options.defaultPrevented ||
    options.isComposing ||
    options.busy ||
    options.hasModalOpen
  ) {
    return "none";
  }

  if (options.key === "Escape") {
    return "cancel";
  }

  if (
    options.key !== "Enter" ||
    options.ctrlKey ||
    options.metaKey ||
    options.altKey ||
    options.shiftKey
  ) {
    return "none";
  }

  const target = options.target;
  if (!target) {
    return "confirm";
  }

  const tagName = typeof target.tagName === "string" ? target.tagName.toUpperCase() : "";
  if (BLOCKED_ENTER_TAG_NAMES.has(tagName)) {
    return "none";
  }

  if (target.isContentEditable) {
    return "none";
  }

  const role = target.getAttribute?.("role")?.toLowerCase();
  if (role === "listbox" || role === "option" || role === "combobox" || role === "button") {
    return "none";
  }

  if (
    typeof target.closest === "function" &&
    target.closest("textarea, select, button, a, [contenteditable='true'], [role='listbox']")
  ) {
    return "none";
  }

  if (tagName === "INPUT") {
    if (!options.isInsideToast) {
      return "none";
    }
    const inputType = typeof target.type === "string" ? target.type.toLowerCase() : "text";
    if (
      inputType === "button" ||
      inputType === "submit" ||
      inputType === "reset" ||
      inputType === "checkbox" ||
      inputType === "radio"
    ) {
      return "none";
    }
    return "confirm";
  }

  return "confirm";
}
