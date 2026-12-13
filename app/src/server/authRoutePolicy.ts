export const AUTH_BASE_PATH = "/api/auth";

type AuthMethod = "GET" | "POST";

const ALLOWED_AUTH_ENDPOINTS: Readonly<Record<string, readonly AuthMethod[]>> = {
  "/get-session": ["GET"],
  "/sign-out": ["POST"],
  "/sign-in/social": ["POST"],
  "/callback/google": ["GET", "POST"],
  "/error": ["GET"],
};

type AuthRouteDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly status: 403 | 404 | 405 };

function toAuthEndpointPath(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\\") || decoded.split("/").some((seg) => seg === "." || seg === "..")) {
    return null;
  }
  const normalized = decoded.replace(/\/+/g, "/").replace(/\/+$/, "").toLowerCase();
  if (!normalized.startsWith(`${AUTH_BASE_PATH}/`)) {
    return null;
  }
  return normalized.slice(AUTH_BASE_PATH.length);
}

export function decideAuthRoute(method: string, pathname: string): AuthRouteDecision {
  const endpoint = toAuthEndpointPath(pathname);
  if (endpoint === null) {
    return { allowed: false, status: 403 };
  }
  if (endpoint === "/sign-in/anonymous") {
    return { allowed: false, status: 403 };
  }
  const methods = ALLOWED_AUTH_ENDPOINTS[endpoint];
  if (!Object.hasOwn(ALLOWED_AUTH_ENDPOINTS, endpoint) || !methods) {
    return { allowed: false, status: 404 };
  }
  if (!methods.includes(method.toUpperCase() as AuthMethod)) {
    return { allowed: false, status: 405 };
  }
  return { allowed: true };
}
