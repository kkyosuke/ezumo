import type { D1Database } from "@cloudflare/workers-types";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { normalizeHttpOrigin } from "@/lib/siteUrl";

const EPHEMERAL_AUTH_SECRET_SYMBOL = Symbol.for("__paper_sumo_ephemeral_better_auth_secret_v1__");
const MIN_RUNTIME_SECRET_LENGTH = 32;

interface CloudflareWorkerBindings {
  readonly DB?: D1Database;
  readonly GAME_ACTION_SECRET?: string;
  readonly BETTER_AUTH_SECRET?: string;
  readonly BETTER_AUTH_URL?: string;
  readonly NEXT_PUBLIC_SITE_URL?: string;
  readonly GOOGLE_CLIENT_ID?: string;
  readonly GOOGLE_CLIENT_SECRET?: string;
}

export interface ServerRuntimeEnv {
  readonly db: D1Database | null;
  readonly betterAuthSecret: string;
  readonly betterAuthUrl: string | null;
  readonly googleClientId: string | null;
  readonly googleClientSecret: string | null;
  readonly googleLinkEnabled: boolean;
}

function readOptionalNonEmpty(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function randomHexBytes(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function validateRuntimeSecret(secretName: string, rawSecret: string): string {
  if (/\s/.test(rawSecret) || rawSecret.length < MIN_RUNTIME_SECRET_LENGTH) {
    throw new Error(
      `${secretName} must be at least ${MIN_RUNTIME_SECRET_LENGTH} non-whitespace characters`,
    );
  }
  return rawSecret;
}

function getEphemeralBetterAuthSecret(): string {
  const store = globalThis as Record<symbol, string | undefined>;
  let secret = store[EPHEMERAL_AUTH_SECRET_SYMBOL];
  if (!secret) {
    secret = randomHexBytes(32);
    store[EPHEMERAL_AUTH_SECRET_SYMBOL] = secret;
  }
  return secret;
}

export function resolveBetterAuthSecret(rawSecret: string | null | undefined): string {
  if (rawSecret !== undefined && rawSecret !== null && rawSecret.length > 0) {
    return validateRuntimeSecret("BETTER_AUTH_SECRET", rawSecret);
  }
  return getEphemeralBetterAuthSecret();
}

export function resolveGoogleOAuthCredentials(
  rawClientId: unknown,
  rawClientSecret: unknown,
): {
  readonly clientId: string | null;
  readonly clientSecret: string | null;
  readonly enabled: boolean;
} {
  const clientId = readOptionalNonEmpty(rawClientId);
  const clientSecret = readOptionalNonEmpty(rawClientSecret);
  if (clientId && clientSecret && !/\s/.test(clientId) && !/\s/.test(clientSecret)) {
    return { clientId, clientSecret, enabled: true };
  }
  return { clientId: null, clientSecret: null, enabled: false };
}

export async function getCloudflareBindings(): Promise<CloudflareWorkerBindings> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    if (ctx && typeof ctx === "object" && "env" in ctx && ctx.env) {
      return ctx.env as CloudflareWorkerBindings;
    }
  } catch {
    // Expected during next build / unit tests outside workerd
  }
  return {};
}

export function resolveServerRuntimeEnvFromBindings(
  bindings: CloudflareWorkerBindings,
  processEnv: Readonly<Record<string, string | undefined>> = process.env,
): ServerRuntimeEnv {
  const db = bindings.DB ?? null;
  const rawSecret = bindings.BETTER_AUTH_SECRET ?? processEnv.BETTER_AUTH_SECRET ?? null;
  const betterAuthSecret = resolveBetterAuthSecret(rawSecret);

  const rawUrl =
    readOptionalNonEmpty(bindings.BETTER_AUTH_URL) ??
    readOptionalNonEmpty(processEnv.BETTER_AUTH_URL) ??
    readOptionalNonEmpty(bindings.NEXT_PUBLIC_SITE_URL) ??
    readOptionalNonEmpty(processEnv.NEXT_PUBLIC_SITE_URL);
  const betterAuthUrl = rawUrl ? (normalizeHttpOrigin(rawUrl) ?? null) : null;

  const google = resolveGoogleOAuthCredentials(
    bindings.GOOGLE_CLIENT_ID ?? processEnv.GOOGLE_CLIENT_ID,
    bindings.GOOGLE_CLIENT_SECRET ?? processEnv.GOOGLE_CLIENT_SECRET,
  );

  return {
    db,
    betterAuthSecret,
    betterAuthUrl,
    googleClientId: google.clientId,
    googleClientSecret: google.clientSecret,
    googleLinkEnabled: google.enabled,
  };
}

export async function getServerRuntimeEnv(): Promise<ServerRuntimeEnv> {
  const bindings = await getCloudflareBindings();
  return resolveServerRuntimeEnvFromBindings(bindings);
}
