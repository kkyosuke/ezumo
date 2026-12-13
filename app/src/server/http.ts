export const PRIVATE_NO_STORE_CACHE_CONTROL = "private, no-store, max-age=0";

export const NO_STORE_API_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
};

export const COOKIE_API_HEADERS: Readonly<Record<string, string>> = {
  ...NO_STORE_API_HEADERS,
  Vary: "Cookie",
};
