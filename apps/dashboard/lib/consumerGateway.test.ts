import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each(["/v1", "https://api.example.test/v1"])(
  "keeps gateway cookies on the same origin only and requires a consumer token for calls (%s)",
  async (base) => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", base);
    const { requestConsumerSignIn, confirmConsumerSignIn } = await import("./consumerAuth");
    const { listCalls } = await import("./callingClient");
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ message: "Check your email" }))
      .mockResolvedValueOnce(Response.json({ access_token: "example", user: { id: "test" } }))
      .mockResolvedValueOnce(Response.json({ attempts: [] }));
    vi.stubGlobal("fetch", request);

    await expect(listCalls()).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await requestConsumerSignIn("pilot@example.test", "en");
    await confirmConsumerSignIn("test-only");
    await listCalls(20, "NGN");

    expect(request.mock.calls.map(([url]) => url)).toEqual([
      base + "/auth/email/login/request",
      base + "/auth/email/login/confirm",
      base + "/calls?limit=20&balance_currency=NGN",
    ]);
    for (const [, options] of request.mock.calls) {
      expect(options?.credentials).toBe("same-origin");
      expect(options?.redirect).toBe("error");
    }
    expect(request.mock.calls[2][1]?.headers).toMatchObject({ Authorization: "Bearer example" });
  },
);
