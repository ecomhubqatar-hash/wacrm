import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";

// --- Scenario knobs the mock reads -----------------------------------------
// `mockUser`         — what getUser() resolves to (a refreshed session ⇒ user,
//                      or null for the logged-out path).
// `refreshedCookies` — cookies Supabase writes via setAll() during getUser(),
//                      i.e. the freshly *rotated* auth token. The whole point
//                      of the test is that these must survive onto whatever
//                      response the middleware returns — including redirects.
let mockUser: { id: string } | null = null;
// What login_state() answers for this session, or the error it fails with.
let loginState: { email: boolean; app: boolean } = { email: false, app: false };
let loginStateError: { code: string; message: string } | null = null;
const loginStateCalls = vi.fn();
const ACCESS_TOKEN = `h.${Buffer.from('{"session_id":"session-1"}').toString("base64url")}.s`;
let refreshedCookies: Array<{
  name: string;
  value: string;
  options: Record<string, unknown>;
}> = [];

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: {
      cookies: { setAll: (c: typeof refreshedCookies) => void };
    },
  ) => ({
    auth: {
      // Mirrors real auth-js: an expired access token is transparently
      // refreshed inside getUser(), which rotates the refresh token and
      // pushes the new cookies through setAll() before resolving.
      getUser: async () => {
        if (refreshedCookies.length) opts.cookies.setAll(refreshedCookies);
        return { data: { user: mockUser } };
      },
      getSession: async () => ({
        data: { session: mockUser ? { access_token: ACCESS_TOKEN } : null },
      }),
    },
    rpc: async (name: string) => {
      loginStateCalls(name);
      return loginStateError
        ? { data: null, error: loginStateError }
        : { data: loginState, error: null };
    },
  }),
}));

// Imported after the mock is registered.
const { config, middleware } = await import("./middleware");

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  mockUser = null;
  refreshedCookies = [];
  loginState = { email: false, app: false };
  loginStateError = null;
});

afterEach(() => vi.clearAllMocks());

const ROTATED = {
  name: "sb-test-auth-token",
  value: "rotated-refresh-token",
  options: { path: "/", httpOnly: true },
};

describe("middleware — refreshed auth cookies survive redirects", () => {
  it("carries the rotated token when redirecting a signed-in user off /login", async () => {
    mockUser = { id: "user-1" };
    refreshedCookies = [ROTATED];

    const res = await middleware(
      new NextRequest("https://app.test/login"),
    );

    // Redirect to /dashboard…
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/dashboard");
    // …and the rotated cookie MUST ride along, otherwise the browser keeps
    // replaying the now-consumed refresh token and the session wedges until
    // the user manually clears cookies.
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it("carries the rotated token when redirecting an unauth user to /login", async () => {
    mockUser = null;
    // Even on the logged-out path getUser() may emit cookie writes (e.g.
    // clearing a dead session); those must not be dropped on the redirect.
    refreshedCookies = [{ ...ROTATED, value: "cleared" }];

    const res = await middleware(
      new NextRequest("https://app.test/dashboard"),
    );

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
    expect(res.cookies.get(ROTATED.name)?.value).toBe("cleared");
  });

  it("redirects a signed-in user with an invite token to /join/<token>", async () => {
    mockUser = { id: "user-1" };
    refreshedCookies = [ROTATED];

    const res = await middleware(
      new NextRequest("https://app.test/login?invite=abc123"),
    );

    expect(res.headers.get("location")).toContain("/join/abc123");
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it("passes through (no redirect) for a signed-in user on a protected page", async () => {
    mockUser = { id: "user-1" };
    refreshedCookies = [ROTATED];

    const res = await middleware(
      new NextRequest("https://app.test/dashboard"),
    );

    // No redirect — the normal NextResponse.next() already carries cookies.
    expect(res.headers.get("location")).toBeNull();
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });
});

describe("middleware — every dashboard route requires a session", () => {
  // Read the route group rather than hard-coding a list, so a new page added
  // under src/app/(dashboard)/ fails here until it is added to
  // protectedPaths. /flows, /agents and /notifications were missed that way
  // and rendered a broken page to signed-out visitors instead of redirecting.
  const dashboardRoutes = readdirSync(join(__dirname, "app", "(dashboard)"), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `/${entry.name}`);

  it("finds the dashboard route group", () => {
    expect(dashboardRoutes).toContain("/dashboard");
  });

  it("brings someone who connects Claude back after logging in", async () => {
    const asked = "/connect-claude?state=a%26b&client_id=claude";
    const res = await middleware(new NextRequest(`https://app.test${asked}`));
    const to = new URL(res.headers.get("location")!);
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("next")).toBe(asked);
  });

  it.each(dashboardRoutes)("redirects a signed-out visitor from %s to /login", async (route) => {
    mockUser = null;

    const res = await middleware(new NextRequest(`https://app.test${route}`));

    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });
});

describe("middleware — an unfinished login only reaches /verify", () => {
  const go = (path: string, cookie?: string) =>
    middleware(
      new NextRequest(`https://app.test${path}`, cookie ? { headers: { cookie } } : undefined),
    );
  const locationOf = (res: Response) => {
    const url = new URL(res.headers.get("location")!);
    return url.pathname + url.search;
  };

  beforeEach(() => {
    mockUser = { id: "user-1" };
  });

  it.each([
    ["/inbox?chat=1", "/verify?next=%2Finbox%3Fchat%3D1"],
    ["/login", "/verify?next=%2Fdashboard"],
    ["/login?invite=abc", "/verify?next=%2Fjoin%2Fabc"],
    ["/reset-password", "/verify?next=%2Freset-password"],
  ])("sends %s to %s", async (path, expected) => {
    loginState = { email: true, app: false };
    refreshedCookies = [ROTATED];
    const res = await go(path);
    expect(locationOf(res)).toBe(expected);
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
    expect(res.cookies.get("login-pass")).toBeUndefined();
  });

  it("holds for an authenticator app too", async () => {
    loginState = { email: false, app: true };
    expect(locationOf(await go("/dashboard"))).toBe("/verify?next=%2Fdashboard");
  });

  it("refuses API routes, except the ones that finish the login", async () => {
    loginState = { email: true, app: false };
    expect((await go("/api/platform/clients")).status).toBe(403);
    expect((await go("/api/login/settings")).status).toBe(403);
    expect((await go("/api/login/send")).status).toBe(200);
    expect((await go("/api/login/verify")).status).toBe(200);
    expect((await go("/verify")).status).toBe(200);
  });

  it("covers API paths that end like a picture", () => {
    const covered = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
    expect(covered("/api/platform/clients/a.png")).toBe(true);
    expect(covered("/dashboard")).toBe(true);
    expect(covered("/logo.png")).toBe(false);
    expect(covered("/_next/static/a.js")).toBe(false);
  });

  it("remembers a finished login instead of asking on every request", async () => {
    const pass = (await go("/dashboard")).cookies.get("login-pass")!.value;
    expect(loginStateCalls).toHaveBeenCalledTimes(1);
    expect((await go("/inbox", `login-pass=${pass}`)).status).toBe(200);
    expect(loginStateCalls).toHaveBeenCalledTimes(1);
  });

  it("does not trust a made-up pass", async () => {
    loginState = { email: true, app: false };
    const res = await go("/inbox", `login-pass=99999999999999.${"0".repeat(64)}`);
    expect(locationOf(res)).toContain("/verify");
  });

  it("works before migration 069 has been run", async () => {
    loginStateError = { code: "PGRST202", message: "no such function" };
    expect((await go("/dashboard")).status).toBe(200);
  });

  it("leaves /verify once nothing is owed", async () => {
    expect(locationOf(await go("/verify"))).toBe("/dashboard");
  });
});
