import {afterEach, expect, it, vi} from "vitest";
import {ownerQuote} from "./ownerAudio";

afterEach(() => {vi.unstubAllGlobals();});

it("keeps the server-only offer private and rejects changed terms", async () => {
  const destination = "+2348031234567";
  const result = {currency:"USD", transport:"owner-media", max_seconds:30,
    max_charge_amount:"0.50", rate_per_minute_amount:"0.50", destination_e164:destination};
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(result))
    .mockResolvedValueOnce(Response.json({...result, max_seconds:60}));
  vi.stubGlobal("fetch",fetcher);
  vi.stubGlobal("location",{hostname:"damdam.tel"});
  expect(await ownerQuote("example",destination,"USD")).toBeNull();
  vi.stubGlobal("location",{hostname:"app.damdam.tel"});
  expect(await ownerQuote("example",destination,"NGN")).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  expect(await ownerQuote("example",destination,"USD")).toEqual(result);
  await expect(ownerQuote("example",destination,"USD")).rejects.toThrow();
});
