import { normalizePagePath } from "@/lib/siteUrl";
import { getCloudflareBindings, randomHexBytes, validateRuntimeSecret } from "./env";

const EPHEMERAL_SECRET_SYMBOL = Symbol.for("__paper_sumo_ephemeral_action_secret_v1__");

const MAX_PAGE_TOKEN_LENGTH = 2048;
const CLOCK_SKEW_TOLERANCE_MS = 60_000;
const DEFAULT_PAGE_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

export interface PageActionTokenPayload {
  readonly v: 1;
  readonly kind: "page";
  readonly scope: string;
  readonly pagePath: string;
  readonly origin: string;
  readonly nonce: string;
  readonly iat: number;
  readonly exp: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const PAGE_HMAC_DOMAIN = "paper-sumo:page-token:hmac:v1";
const KEY_CACHE_ID_DOMAIN = "paper-sumo:key-cache-id:v1";
const MAX_CACHED_STRING_KEYS = 16;
const CANONICAL_BASE64URL_REM2_LAST = /^[AQgw]$/;
const CANONICAL_BASE64URL_REM3_LAST = /^[AEIMQUYcgkosw048]$/;

const stringSecretKeyCache = new Map<string, Promise<CryptoKey>>();
const ephemeralKeyCache = new WeakMap<Uint8Array, Map<string, Promise<CryptoKey>>>();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function getEphemeralSecretBytes(): Uint8Array {
  const store = globalThis as Record<symbol, Uint8Array | undefined>;
  let ephemeral = store[EPHEMERAL_SECRET_SYMBOL];
  if (!ephemeral) {
    ephemeral = new Uint8Array(32);
    crypto.getRandomValues(ephemeral);
    store[EPHEMERAL_SECRET_SYMBOL] = ephemeral;
  }
  return ephemeral;
}

async function resolveSecretMaterial(
  explicitSecret?: string,
): Promise<
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "ephemeral"; readonly bytes: Uint8Array }
> {
  const explicitTrimmed = explicitSecret?.trim();
  if (explicitTrimmed) {
    return { kind: "string", value: explicitTrimmed };
  }
  const bindings = await getCloudflareBindings();
  const rawEnvSecret = bindings.GAME_ACTION_SECRET ?? process.env.GAME_ACTION_SECRET;
  if (rawEnvSecret !== undefined && rawEnvSecret.length > 0) {
    return {
      kind: "string",
      value: validateRuntimeSecret("GAME_ACTION_SECRET", rawEnvSecret),
    };
  }
  return { kind: "ephemeral", bytes: getEphemeralSecretBytes() };
}

async function deriveDomainKeyMaterial(
  domain: string,
  secretBytes: Uint8Array,
): Promise<ArrayBuffer> {
  const domainBytes = textEncoder.encode(`${domain}:`);
  const combined = new Uint8Array(domainBytes.byteLength + secretBytes.byteLength);
  combined.set(domainBytes, 0);
  combined.set(secretBytes, domainBytes.byteLength);
  return crypto.subtle.digest("SHA-256", toArrayBuffer(combined));
}

function encodeBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64url");
  }
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string): Uint8Array | null {
  const rem = value.length % 4;
  if (!value || rem === 1 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }
  const lastChar = value[value.length - 1] ?? "";
  if (rem === 2 && !CANONICAL_BASE64URL_REM2_LAST.test(lastChar)) {
    return null;
  }
  if (rem === 3 && !CANONICAL_BASE64URL_REM3_LAST.test(lastChar)) {
    return null;
  }
  if (typeof Buffer !== "undefined") {
    const decoded = Buffer.from(value, "base64url");
    return new Uint8Array(decoded.buffer, decoded.byteOffset, decoded.byteLength);
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - rem) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function computeKeyCacheId(domain: string, secretBytes: Uint8Array): Promise<string> {
  const fingerprint = await deriveDomainKeyMaterial(
    `${KEY_CACHE_ID_DOMAIN}:${domain}`,
    secretBytes,
  );
  return `${domain}:${encodeBase64Url(new Uint8Array(fingerprint))}`;
}

function importHmacCryptoKey(material: ArrayBuffer): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

async function importPageHmacKey(explicitSecret?: string): Promise<CryptoKey> {
  const resolved = await resolveSecretMaterial(explicitSecret);
  const importer = importHmacCryptoKey;

  if (resolved.kind === "string") {
    const secretBytes = textEncoder.encode(resolved.value);
    const cacheKey = await computeKeyCacheId(PAGE_HMAC_DOMAIN, secretBytes);
    const cached = stringSecretKeyCache.get(cacheKey);
    if (cached) {
      stringSecretKeyCache.delete(cacheKey);
      stringSecretKeyCache.set(cacheKey, cached);
      return cached;
    }
    const created = deriveDomainKeyMaterial(PAGE_HMAC_DOMAIN, secretBytes)
      .then(importer)
      .catch((err: unknown) => {
        if (stringSecretKeyCache.get(cacheKey) === created) {
          stringSecretKeyCache.delete(cacheKey);
        }
        throw err;
      });
    if (stringSecretKeyCache.size >= MAX_CACHED_STRING_KEYS) {
      const oldestKey = stringSecretKeyCache.keys().next().value;
      if (oldestKey !== undefined) {
        stringSecretKeyCache.delete(oldestKey);
      }
    }
    stringSecretKeyCache.set(cacheKey, created);
    return created;
  }

  let domainMap = ephemeralKeyCache.get(resolved.bytes);
  if (!domainMap) {
    domainMap = new Map<string, Promise<CryptoKey>>();
    ephemeralKeyCache.set(resolved.bytes, domainMap);
  }
  const cached = domainMap.get(PAGE_HMAC_DOMAIN);
  if (cached) {
    return cached;
  }
  const targetMap = domainMap;
  const created = deriveDomainKeyMaterial(PAGE_HMAC_DOMAIN, resolved.bytes)
    .then(importer)
    .catch((err: unknown) => {
      if (targetMap.get(PAGE_HMAC_DOMAIN) === created) {
        targetMap.delete(PAGE_HMAC_DOMAIN);
      }
      throw err;
    });
  targetMap.set(PAGE_HMAC_DOMAIN, created);
  return created;
}

export async function issuePageActionToken(options: {
  readonly scope: string;
  readonly pagePath: string;
  readonly origin: string;
  readonly ttlMs?: number;
  readonly nowMs?: number;
  readonly secret?: string;
}): Promise<string> {
  const now = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_PAGE_TOKEN_TTL_MS;
  const payload: PageActionTokenPayload = {
    v: 1,
    kind: "page",
    scope: options.scope,
    pagePath: normalizePagePath(options.pagePath),
    origin: options.origin,
    nonce: randomHexBytes(16),
    iat: now,
    exp: now + ttlMs,
  };

  const payloadEncoded = encodeBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await importPageHmacKey(options.secret);
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    toArrayBuffer(textEncoder.encode(payloadEncoded)),
  );
  const sigEncoded = encodeBase64Url(new Uint8Array(sigBuf));
  return `${payloadEncoded}.${sigEncoded}`;
}

export async function verifyPageActionToken(options: {
  readonly token: string;
  readonly expectedScope: string;
  readonly expectedPagePath: string;
  readonly expectedOrigin: string;
  readonly nowMs?: number;
  readonly secret?: string;
}): Promise<PageActionTokenPayload | null> {
  const { token } = options;
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_PAGE_TOKEN_LENGTH) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [payloadEncoded, sigEncoded] = parts;
  if (!payloadEncoded || !sigEncoded) {
    return null;
  }

  const sigBytes = decodeBase64Url(sigEncoded);
  if (!sigBytes) {
    return null;
  }

  const key = await importPageHmacKey(options.secret);
  const validSig = await crypto.subtle.verify(
    "HMAC",
    key,
    toArrayBuffer(sigBytes),
    toArrayBuffer(textEncoder.encode(payloadEncoded)),
  );
  if (!validSig) {
    return null;
  }

  const payloadBytes = decodeBase64Url(payloadEncoded);
  if (!payloadBytes) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(textDecoder.decode(payloadBytes));
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (
    record.v !== 1 ||
    record.kind !== "page" ||
    typeof record.scope !== "string" ||
    typeof record.pagePath !== "string" ||
    typeof record.origin !== "string" ||
    typeof record.nonce !== "string" ||
    typeof record.iat !== "number" ||
    typeof record.exp !== "number"
  ) {
    return null;
  }

  const now = options.nowMs ?? Date.now();
  if (
    !Number.isFinite(record.iat) ||
    !Number.isFinite(record.exp) ||
    now > record.exp ||
    record.iat > now + CLOCK_SKEW_TOLERANCE_MS
  ) {
    return null;
  }

  const expectedPath = normalizePagePath(options.expectedPagePath);
  if (
    !expectedPath ||
    record.scope !== options.expectedScope ||
    normalizePagePath(record.pagePath) !== expectedPath ||
    record.origin !== options.expectedOrigin ||
    record.nonce.length < 16
  ) {
    return null;
  }

  return {
    v: 1,
    kind: "page",
    scope: record.scope,
    pagePath: record.pagePath,
    origin: record.origin,
    nonce: record.nonce,
    iat: record.iat,
    exp: record.exp,
  };
}
