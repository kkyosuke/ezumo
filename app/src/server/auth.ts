import type { D1Database } from "@cloudflare/workers-types";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { anonymous } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { BRAND_NAME } from "@/lib/brand";
import { normalizeHttpOrigin } from "@/lib/siteUrl";
import { AUTH_BASE_PATH } from "./authRoutePolicy";
import { type AppDatabase, authSchema, createAppDatabase } from "./db";
import { matches, rikishi } from "./db/schema/sumo";
import { getServerRuntimeEnv, type ServerRuntimeEnv } from "./env";
import { type HeaderReader, resolveRequestOriginFromHeaders } from "./requestOrigin";

export const ANONYMOUS_EMAIL_DOMAIN = "anon.paper-sumo.local";

interface CreateAuthOptions {
  readonly db: D1Database;
  readonly secret: string;
  readonly baseURL: string;
  readonly trustedOrigins?: readonly string[];
  readonly googleClientId?: string | null;
  readonly googleClientSecret?: string | null;
  readonly includeNextCookiesPlugin?: boolean;
}

export async function mergeAnonymousSumoData(
  appDb: AppDatabase,
  anonymousUserId: string,
  targetUserId: string,
): Promise<void> {
  if (!anonymousUserId || !targetUserId || anonymousUserId === targetUserId) {
    return;
  }
  await appDb.batch([
    appDb.update(rikishi).set({ userId: targetUserId }).where(eq(rikishi.userId, anonymousUserId)),
    appDb
      .update(matches)
      .set({ challengerUserId: targetUserId })
      .where(eq(matches.challengerUserId, anonymousUserId)),
    appDb
      .update(matches)
      .set({ defenderUserId: targetUserId })
      .where(eq(matches.defenderUserId, anonymousUserId)),
  ]);
}

export function createAuth(options: CreateAuthOptions) {
  const appDb = createAppDatabase(options.db);
  const normalizedBaseUrl = normalizeHttpOrigin(options.baseURL) ?? options.baseURL;
  const isSecureOrigin = normalizedBaseUrl.startsWith("https://");
  const trustedOrigins = Array.from(
    new Set(
      [normalizedBaseUrl, ...(options.trustedOrigins ?? [])].filter(
        (origin): origin is string => typeof origin === "string" && origin.length > 0,
      ),
    ),
  );
  const googleConfigured = Boolean(options.googleClientId && options.googleClientSecret);

  const anonymousPlugin = anonymous({
    emailDomainName: ANONYMOUS_EMAIL_DOMAIN,
    generateName: () => "名無しの親方",
    onLinkAccount: async ({ anonymousUser, newUser }) => {
      await mergeAnonymousSumoData(appDb, anonymousUser.user.id, newUser.user.id);
    },
  });

  return betterAuth({
    appName: BRAND_NAME,
    baseURL: normalizedBaseUrl,
    basePath: AUTH_BASE_PATH,
    secret: options.secret,
    trustedOrigins,
    database: drizzleAdapter(appDb, {
      provider: "sqlite",
      schema: authSchema,
      transaction: false,
    }),
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
      },
    },
    ...(googleConfigured
      ? {
          socialProviders: {
            google: {
              clientId: options.googleClientId!,
              clientSecret: options.googleClientSecret!,
              prompt: "select_account",
            },
          },
        }
      : {}),
    advanced: {
      useSecureCookies: isSecureOrigin,
    },
    plugins:
      options.includeNextCookiesPlugin === false
        ? [anonymousPlugin]
        : [anonymousPlugin, nextCookies()],
  });
}

type AppAuth = ReturnType<typeof createAuth>;

const MAX_CACHED_AUTH_CONFIGS = 4;
const authInstanceCache = new WeakMap<D1Database, Map<string, AppAuth>>();

export function getOrCreateAuth(options: CreateAuthOptions): AppAuth {
  const cacheKey = JSON.stringify([
    options.secret,
    options.baseURL,
    options.trustedOrigins ?? [],
    options.googleClientId ?? null,
    options.googleClientSecret ?? null,
    options.includeNextCookiesPlugin ?? true,
  ]);
  let byConfig = authInstanceCache.get(options.db);
  if (!byConfig) {
    byConfig = new Map();
    authInstanceCache.set(options.db, byConfig);
  }
  const cached = byConfig.get(cacheKey);
  if (cached) {
    return cached;
  }
  const created = createAuth(options);
  if (byConfig.size >= MAX_CACHED_AUTH_CONFIGS) {
    const oldestKey = byConfig.keys().next().value;
    if (oldestKey !== undefined) {
      byConfig.delete(oldestKey);
    }
  }
  byConfig.set(cacheKey, created);
  return created;
}

interface ResolvedRequestAuthContext {
  readonly auth: AppAuth;
  readonly db: AppDatabase;
  readonly env: ServerRuntimeEnv;
}

function toStandardHeaders(headerStore: HeaderReader): Headers {
  if (headerStore instanceof Headers) {
    return new Headers(headerStore);
  }
  const cloned = new Headers();
  for (const name of [
    "cookie",
    "host",
    "origin",
    "referer",
    "user-agent",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-forwarded-for",
    "cf-connecting-ip",
    "sec-fetch-site",
    "sec-fetch-mode",
    "rsc",
    "next-action",
  ]) {
    const val = headerStore.get(name);
    if (val !== null) {
      cloned.set(name, val);
    }
  }
  return cloned;
}

export function resolveAuthBaseUrlForRequest(
  headerStore: HeaderReader,
  configuredAuthUrl: string | null,
): string | null {
  if (configuredAuthUrl) {
    return configuredAuthUrl;
  }
  return resolveRequestOriginFromHeaders(headerStore, undefined);
}

function resolveAuthContextFromEnv(
  headerStore: HeaderReader,
  env: ServerRuntimeEnv,
): ResolvedRequestAuthContext | null {
  if (!env.db) {
    return null;
  }
  const baseURL = resolveAuthBaseUrlForRequest(headerStore, env.betterAuthUrl);
  if (!baseURL) {
    return null;
  }
  const auth = getOrCreateAuth({
    db: env.db,
    secret: env.betterAuthSecret,
    baseURL,
    trustedOrigins: [baseURL],
    googleClientId: env.googleClientId,
    googleClientSecret: env.googleClientSecret,
  });
  return {
    auth,
    db: createAppDatabase(env.db),
    env,
  };
}

export async function resolveAuthForRequest(
  headerStore: HeaderReader,
): Promise<ResolvedRequestAuthContext | null> {
  const env = await getServerRuntimeEnv();
  return resolveAuthContextFromEnv(headerStore, env);
}

export interface ActivePlayerSession {
  readonly userId: string;
  readonly isAnonymous: boolean;
  readonly email: string | null;
  readonly db: AppDatabase;
  readonly googleLinkEnabled: boolean;
}

export interface ActiveSessionLookupResult {
  readonly session: ActivePlayerSession | null;
  readonly googleLinkEnabled: boolean;
  readonly lookupFailed: boolean;
}

interface BetterAuthUserLike {
  readonly id: string;
  readonly email?: string | null;
  readonly isAnonymous?: boolean | null;
}

function toActivePlayerSession(
  user: BetterAuthUserLike,
  db: AppDatabase,
  googleLinkEnabled: boolean,
  forceAnonymous?: boolean,
): ActivePlayerSession {
  return {
    userId: user.id,
    isAnonymous: forceAnonymous ?? Boolean(user.isAnonymous),
    email: typeof user.email === "string" ? user.email : null,
    db,
    googleLinkEnabled,
  };
}

export async function getActiveSessionFromHeaders(
  headerStore: HeaderReader,
): Promise<ActiveSessionLookupResult> {
  const env = await getServerRuntimeEnv();
  const ctx = resolveAuthContextFromEnv(headerStore, env);
  if (!ctx) {
    return {
      session: null,
      googleLinkEnabled: env.googleLinkEnabled,
      lookupFailed: false,
    };
  }

  try {
    const result = await ctx.auth.api.getSession({
      headers: toStandardHeaders(headerStore),
    });
    if (!result?.user?.id) {
      return {
        session: null,
        googleLinkEnabled: ctx.env.googleLinkEnabled,
        lookupFailed: false,
      };
    }
    return {
      session: toActivePlayerSession(
        result.user as BetterAuthUserLike,
        ctx.db,
        ctx.env.googleLinkEnabled,
      ),
      googleLinkEnabled: ctx.env.googleLinkEnabled,
      lookupFailed: false,
    };
  } catch {
    return {
      session: null,
      googleLinkEnabled: ctx.env.googleLinkEnabled,
      lookupFailed: true,
    };
  }
}

export async function ensurePlayerSessionForAction(
  headerStore: HeaderReader,
): Promise<ActivePlayerSession | null> {
  const ctx = await resolveAuthForRequest(headerStore);
  if (!ctx) {
    return null;
  }
  const reqHeaders = toStandardHeaders(headerStore);

  const existing = await ctx.auth.api.getSession({ headers: reqHeaders });
  if (existing?.user?.id) {
    return toActivePlayerSession(
      existing.user as BetterAuthUserLike,
      ctx.db,
      ctx.env.googleLinkEnabled,
    );
  }

  const created = await ctx.auth.api.signInAnonymous({ headers: reqHeaders });
  if (!created?.user?.id) {
    return null;
  }

  return toActivePlayerSession(
    created.user as BetterAuthUserLike,
    ctx.db,
    ctx.env.googleLinkEnabled,
    true,
  );
}
