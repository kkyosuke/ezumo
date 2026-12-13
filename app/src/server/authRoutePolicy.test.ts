import { describe, expect, test } from "bun:test";
import { decideAuthRoute } from "./authRoutePolicy";

describe("authRoutePolicy", () => {
  test("allows only expected Better Auth endpoints and methods", () => {
    expect(decideAuthRoute("GET", "/api/auth/get-session")).toEqual({ allowed: true });
    expect(decideAuthRoute("POST", "/api/auth/sign-out")).toEqual({ allowed: true });
    expect(decideAuthRoute("POST", "/api/auth/sign-in/social")).toEqual({ allowed: true });
    expect(decideAuthRoute("GET", "/api/auth/callback/google")).toEqual({ allowed: true });
    expect(decideAuthRoute("POST", "/api/auth/callback/google")).toEqual({ allowed: true });
    expect(decideAuthRoute("GET", "/api/auth/error")).toEqual({ allowed: true });
  });

  test("rejects direct anonymous sign-in with 403", () => {
    expect(decideAuthRoute("POST", "/api/auth/sign-in/anonymous")).toEqual({
      allowed: false,
      status: 403,
    });
    expect(decideAuthRoute("POST", "/api/auth/sign-in/%61nonymous/")).toEqual({
      allowed: false,
      status: 403,
    });
  });

  test("rejects unlisted endpoints with 404, wrong methods with 405, and traversal with 403", () => {
    expect(decideAuthRoute("POST", "/api/auth/sign-up/email")).toEqual({
      allowed: false,
      status: 404,
    });
    expect(decideAuthRoute("POST", "/api/auth/get-session")).toEqual({
      allowed: false,
      status: 405,
    });
    expect(decideAuthRoute("GET", "/api/auth/../admin")).toEqual({
      allowed: false,
      status: 403,
    });
  });
});
