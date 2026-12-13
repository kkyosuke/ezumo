import { headers } from "next/headers";
import { isPlainRecord } from "@/lib/jsonGuards";
import { normalizePagePath } from "@/lib/siteUrl";
import { type PageActionTokenPayload, verifyPageActionToken } from "./actionToken";
import { type HeaderReader, resolveRequestOriginFromHeaders } from "./requestOrigin";

export { resolveRequestOriginFromHeaders };

export class ActionGuardError extends Error {
  constructor(message = "Forbidden: action can only be invoked from its authorized page") {
    super(message);
    this.name = "ActionGuardError";
  }
}

export function assertActionInputRecord(input: unknown): Readonly<Record<string, unknown>> {
  if (!isPlainRecord(input)) {
    throw new ActionGuardError();
  }
  return input;
}

interface HeaderGuardVerificationResult {
  readonly ok: true;
  readonly requestOrigin: string;
}

interface HeaderGuardFailureResult {
  readonly ok: false;
  readonly reason: string;
}

function verifySamePageHeadersCore(
  headerStore: HeaderReader,
  expectedPagePath: string,
  options: {
    readonly requireOrigin: boolean;
    readonly requireEmptyDest: boolean;
    readonly configuredSiteOrigin?: string;
  },
): HeaderGuardVerificationResult | HeaderGuardFailureResult {
  const expectedPath = normalizePagePath(expectedPagePath);
  if (!expectedPath) {
    return { ok: false, reason: "Invalid expectedPagePath" };
  }

  const requestOrigin = resolveRequestOriginFromHeaders(headerStore, options.configuredSiteOrigin);
  if (!requestOrigin) {
    return { ok: false, reason: "Missing or untrusted request host/origin" };
  }

  const rawOrigin = headerStore.get("origin")?.trim();
  if (options.requireOrigin) {
    if (!rawOrigin || rawOrigin !== requestOrigin) {
      return { ok: false, reason: "Missing or mismatched Origin header" };
    }
  } else if (rawOrigin && rawOrigin !== requestOrigin) {
    return { ok: false, reason: "Mismatched Origin header" };
  }

  const secFetchSite = headerStore.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin") {
    return { ok: false, reason: `Rejected Sec-Fetch-Site: ${secFetchSite}` };
  }

  const secFetchMode = headerStore.get("sec-fetch-mode")?.trim().toLowerCase();
  if (secFetchMode && secFetchMode !== "cors" && secFetchMode !== "same-origin") {
    return { ok: false, reason: `Rejected Sec-Fetch-Mode: ${secFetchMode}` };
  }

  if (options.requireEmptyDest) {
    const secFetchDest = headerStore.get("sec-fetch-dest")?.trim().toLowerCase();
    if (secFetchDest && secFetchDest !== "empty") {
      return { ok: false, reason: `Rejected Sec-Fetch-Dest: ${secFetchDest}` };
    }
  }

  const rawReferer = headerStore.get("referer")?.trim();
  if (!rawReferer) {
    return { ok: false, reason: "Missing Referer header" };
  }

  let refererUrl: URL;
  try {
    refererUrl = new URL(rawReferer);
  } catch {
    return { ok: false, reason: "Malformed Referer header" };
  }

  if (refererUrl.protocol !== "http:" && refererUrl.protocol !== "https:") {
    return { ok: false, reason: "Invalid Referer protocol" };
  }
  if (refererUrl.origin !== requestOrigin) {
    return { ok: false, reason: "Cross-origin Referer header" };
  }
  if (normalizePagePath(refererUrl.pathname) !== expectedPath) {
    return { ok: false, reason: "Referer path does not match authorized page" };
  }

  return { ok: true, requestOrigin };
}

export function verifySamePageRequestHeaders(
  headerStore: HeaderReader,
  expectedPagePath: string,
  options?: { readonly configuredSiteOrigin?: string },
): HeaderGuardVerificationResult | HeaderGuardFailureResult {
  return verifySamePageHeadersCore(headerStore, expectedPagePath, {
    requireOrigin: true,
    requireEmptyDest: false,
    configuredSiteOrigin: options?.configuredSiteOrigin,
  });
}

export function verifySamePageGetRequest(
  headerStore: HeaderReader,
  expectedPagePath: string,
  options?: { readonly configuredSiteOrigin?: string },
): HeaderGuardVerificationResult | HeaderGuardFailureResult {
  return verifySamePageHeadersCore(headerStore, expectedPagePath, {
    requireOrigin: false,
    requireEmptyDest: true,
    configuredSiteOrigin: options?.configuredSiteOrigin,
  });
}

export async function assertSamePageAction(options: {
  readonly pageToken: string;
  readonly expectedScope: string;
  readonly expectedPagePath: string;
  readonly headerStore?: HeaderReader;
  readonly configuredSiteOrigin?: string;
  readonly nowMs?: number;
  readonly secret?: string;
}): Promise<PageActionTokenPayload> {
  const headerStore = options.headerStore ?? (await headers());
  const headerCheck = verifySamePageRequestHeaders(headerStore, options.expectedPagePath, {
    configuredSiteOrigin: options.configuredSiteOrigin,
  });
  if (!headerCheck.ok) {
    throw new ActionGuardError();
  }

  const verified = await verifyPageActionToken({
    token: options.pageToken,
    expectedScope: options.expectedScope,
    expectedPagePath: options.expectedPagePath,
    expectedOrigin: headerCheck.requestOrigin,
    nowMs: options.nowMs,
    secret: options.secret,
  });

  if (!verified) {
    throw new ActionGuardError();
  }

  return verified;
}
