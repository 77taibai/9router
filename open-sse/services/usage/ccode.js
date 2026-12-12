/**
 * CCode quota usage — GET https://api.ccode.si/v1/limits
 * Auth: Bearer <apiKey>
 */

import { fetchWithTimeout, parseResetTime, toFiniteNumber, U } from "./shared.js";

const LIMITS_URL = U("ccode").url;
const WINDOW_NAMES = {
  five_hour: "5-hour",
  weekly: "Weekly",
  monthly: "Monthly",
};

function makeQuota(window) {
  if (!window || typeof window !== "object" || Array.isArray(window)) return null;

  const total = toFiniteNumber(window.limit, 0);
  if (total <= 0) return null;

  const used = Math.max(0, toFiniteNumber(window.used, 0));
  const remaining = Math.max(0, toFiniteNumber(window.remaining, total - used));
  return {
    used,
    total,
    remainingPercentage: Math.max(0, Math.min(100, (remaining / total) * 100)),
    resetAt: parseResetTime(window.resets_at),
    unlimited: false,
    unit: "USD",
  };
}

function collectWindows(quotas, windows) {
  if (!windows || typeof windows !== "object" || Array.isArray(windows)) return;

  for (const [key, name] of Object.entries(WINDOW_NAMES)) {
    const quota = makeQuota(windows[key]);
    if (quota) quotas[name] = quota;
  }
}

export async function getCcodeUsage(apiKey, proxyOptions = null) {
  if (!apiKey || typeof apiKey !== "string" || !apiKey.trim()) {
    return { message: "CCode API key not available. Add a key to view usage." };
  }

  try {
    const response = await fetchWithTimeout(
      LIMITS_URL,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          Accept: "application/json",
          "User-Agent": "Bun/1.4.2",
        },
      },
      10000,
      proxyOptions,
    );

    if (response.status === 401 || response.status === 403) {
      return { plan: "CCode", message: "CCode authentication failed. Check the API key." };
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      return {
        plan: "CCode",
        message: `CCode limits API error (${response.status})${errorText ? `: ${errorText.slice(0, 120)}` : ""}`,
      };
    }

    const data = await response.json().catch(() => null);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { plan: "CCode", message: "CCode limits response was not valid JSON." };
    }

    const quotas = {};
    const activeTier = typeof data.plan === "string" ? data.tiers?.[data.plan] : null;
    collectWindows(quotas, data.windows || activeTier?.windows);

    if (Object.keys(quotas).length === 0) {
      return {
        plan: data.plan || "CCode",
        message: "CCode connected. No quota windows with a spending limit were reported.",
        quotas: {},
      };
    }

    return { plan: data.plan || "CCode", quotas };
  } catch (error) {
    return { plan: "CCode", message: `CCode limits error: ${error.message}` };
  }
}

export { LIMITS_URL };
