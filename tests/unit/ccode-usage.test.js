import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../open-sse/utils/proxyFetch.js", () => ({
  proxyAwareFetch: vi.fn(),
}));

import { proxyAwareFetch } from "../../open-sse/utils/proxyFetch.js";
import { PROVIDERS } from "../../open-sse/config/providers.js";
import { getUsageForProvider } from "../../open-sse/services/usage.js";
import {
  USAGE_APIKEY_PROVIDERS,
  USAGE_SUPPORTED_PROVIDERS,
} from "../../src/shared/constants/providers.js";
import { parseQuotaData } from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js";

const LIMITS_URL = "https://api.ccode.si/v1/limits";

const limitsResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("CCode quota tracking", () => {
  beforeEach(() => {
    vi.mocked(proxyAwareFetch).mockReset();
  });

  it("registers the authenticated usage endpoint for API-key quota tracking", () => {
    expect(PROVIDERS.ccode.usage.url).toBe(LIMITS_URL);
    expect(USAGE_SUPPORTED_PROVIDERS).toContain("ccode");
    expect(USAGE_APIKEY_PROVIDERS).toContain("ccode");
  });

  it("maps plan windows and omits top-up quotas", async () => {
    vi.mocked(proxyAwareFetch).mockResolvedValue(limitsResponse({
      plan: "free",
      windows: {
        five_hour: { used: 0.004392, limit: 2, remaining: 1.995608, percent: 0, resets_at: "2026-12-12T13:04:13.628Z" },
        weekly: { used: 0.004392, limit: 5, remaining: 4.995608, percent: 0, resets_at: "2026-12-19T08:04:13.628Z" },
        monthly: { used: 0.004392, limit: 10, remaining: 9.995608, percent: 0, resets_at: "2027-01-11T08:04:13.628Z" },
      },
      tiers: {
        topup: {
          windows: {
            five_hour: { used: 0, limit: null, remaining: null, resets_at: null },
            weekly: { used: 0, limit: 50, remaining: 50, resets_at: null },
            monthly: { used: 0, limit: null, remaining: null, resets_at: null },
          },
        },
      },
    }));

    const usage = await getUsageForProvider({ provider: "ccode", apiKey: "ccode-key" });
    const [url, options] = vi.mocked(proxyAwareFetch).mock.calls[0];

    expect(url).toBe(LIMITS_URL);
    expect(options.headers).toMatchObject({
      Authorization: "Bearer ccode-key",
      Accept: "application/json",
      "User-Agent": "Bun/1.4.2",
    });
    expect(usage.plan).toBe("free");
    expect(usage.quotas["5-hour"]).toMatchObject({
      used: 0.004392,
      total: 2,
      remainingPercentage: 99.7804,
      resetAt: "2026-12-12T13:04:13.628Z",
      unit: "USD",
    });
    expect(usage.quotas.Weekly).toMatchObject({ used: 0.004392, total: 5, unit: "USD" });
    expect(usage.quotas.Monthly).toMatchObject({ used: 0.004392, total: 10, unit: "USD" });
    expect(usage.quotas["Usage credits · Weekly"]).toBeUndefined();
    expect(Object.keys(usage.quotas)).toHaveLength(3);

    expect(parseQuotaData("ccode", usage)).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "5-hour", used: 0.004392, total: 2, unit: "USD" }),
    ]));
  });

  it("reports invalid credentials and missing quota data explicitly", async () => {
    vi.mocked(proxyAwareFetch).mockResolvedValueOnce(limitsResponse({}, 401));
    const unauthorized = await getUsageForProvider({ provider: "ccode", apiKey: "bad-key" });
    expect(unauthorized.message).toMatch(/authentication failed/i);

    vi.mocked(proxyAwareFetch).mockResolvedValueOnce(limitsResponse({ plan: "free", windows: {} }));
    const noQuotas = await getUsageForProvider({ provider: "ccode", apiKey: "valid-key" });
    expect(noQuotas.quotas).toEqual({});
    expect(noQuotas.message).toMatch(/no quota windows/i);
  });

  it("does not make a request when the connection has no API key", async () => {
    const result = await getUsageForProvider({ provider: "ccode" });
    expect(result.message).toMatch(/not available/i);
    expect(proxyAwareFetch).not.toHaveBeenCalled();
  });
});
