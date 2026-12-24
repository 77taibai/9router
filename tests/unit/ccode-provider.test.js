import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import REGISTRY from "../../open-sse/providers/registry/index.js";
import { PROVIDERS } from "../../open-sse/providers/index.js";
import { DefaultExecutor } from "../../open-sse/executors/default.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import { injectCcodeSystemPrompt } from "../../open-sse/executors/ccode.js";
import { supportsLiveCatalog } from "../../src/shared/utils/selectableModels.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const mocks = vi.hoisted(() => ({
  getProviderConnectionById: vi.fn(),
  updateProviderConnection: vi.fn(),
  resolveConnectionProxyConfig: vi.fn(),
  testProxyUrl: vi.fn(),
}));

vi.mock("@/lib/localDb", () => ({
  getProviderConnectionById: mocks.getProviderConnectionById,
  updateProviderConnection: mocks.updateProviderConnection,
}));
vi.mock("@/lib/network/connectionProxy", () => ({
  resolveConnectionProxyConfig: mocks.resolveConnectionProxyConfig,
}));
vi.mock("@/lib/network/proxyTest", () => ({
  testProxyUrl: mocks.testProxyUrl,
}));

const { POST: validateProvider } = await import("../../src/app/api/providers/validate/route.js");
const { testSingleConnection } = await import("../../src/app/api/providers/[id]/test/testUtils.js");
const { discoverConnectionModels } = await import("../../src/lib/modelCatalog/discovery.js");

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn());
  mocks.resolveConnectionProxyConfig.mockResolvedValue({});
  mocks.updateProviderConnection.mockResolvedValue(undefined);
  mocks.getProviderConnectionById.mockResolvedValue({
    id: "ccode-connection",
    provider: "ccode",
    authType: "apikey",
    apiKey: "test-key",
    providerSpecificData: {},
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CCode provider", () => {
  const entry = REGISTRY.find((provider) => provider.id === "ccode");

  it("uses the OpenAI-compatible chat endpoint and required User-Agent", () => {
    expect(entry.category).toBe("apikey");
    expect(PROVIDERS.ccode.baseUrl).toBe("https://api.ccode.si/v1/chat/completions");
    expect(PROVIDERS.ccode.headers["User-Agent"]).toBe("Bun/1.4.2");
    expect(new DefaultExecutor("ccode").buildHeaders({ apiKey: "test-key" }, true)).toMatchObject({
      "User-Agent": "Bun/1.4.2",
      Authorization: "Bearer test-key",
    });
  });

  it("prepends the configured system message for CCode without mutating the input", () => {
    const body = {
      messages: [
        { role: "user", content: "hello" },
        { role: "system", content: "existing instruction" },
      ],
    };

    const transformed = injectCcodeSystemPrompt(body, "CCode instruction");

    expect(transformed.messages).toEqual([
      { role: "system", content: "CCode instruction" },
      ...body.messages,
    ]);
    expect(body.messages[0]).toEqual({ role: "user", content: "hello" });
    expect(getExecutor("ccode").getProvider()).toBe("ccode");
  });

  it("uses /v1/model for validation and doesn't expose an unauthenticated catalog fetcher", () => {
    expect(PROVIDERS.ccode.validateUrl).toBe("https://api.ccode.si/v1/models");
    expect(entry.modelsFetcher).toBeUndefined();
  });

  it("checks a new API key against /v1/model with the required User-Agent", async () => {
    fetch.mockResolvedValueOnce(Response.json({ data: [] }));

    const response = await validateProvider(new Request("http://localhost/api/providers/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "ccode", apiKey: "test-key" }),
    }));

    expect(await response.json()).toMatchObject({ valid: true });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.ccode.si/v1/models",
      expect.objectContaining({
        headers: {
          "User-Agent": "Bun/1.4.2",
          Authorization: "Bearer test-key",
        },
      }),
    );
  });

  it("tests a saved connection against /v1/model with the required User-Agent", async () => {
    fetch.mockResolvedValueOnce(Response.json({ data: [] }));

    const result = await testSingleConnection("ccode-connection");

    expect(result.valid).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.ccode.si/v1/models",
      expect.objectContaining({
        headers: {
          "User-Agent": "Bun/1.4.2",
          Authorization: "Bearer test-key",
        },
      }),
    );
    expect(mocks.updateProviderConnection).toHaveBeenCalledWith(
      "ccode-connection",
      expect.objectContaining({ testStatus: "active", lastError: null }),
    );
  });

  it("discovers authenticated models through the live catalog", async () => {
    fetch.mockResolvedValueOnce(Response.json({ data: [{ id: "ccode-model" }] }));

    expect(supportsLiveCatalog({ provider: "ccode" })).toBe(true);

    const result = await discoverConnectionModels({
      id: "ccode-connection",
      provider: "ccode",
      apiKey: "test-key",
      providerSpecificData: {},
    });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.ccode.si/v1/models",
      expect.objectContaining({
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Bun/1.4.2",
          Authorization: "Bearer test-key",
        },
      }),
    );
    expect(result.models).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "ccode-model" }),
    ]));
  });

  it("exposes model import and manual add in the provider page", () => {
    const providerPage = readFileSync(join(REPO_ROOT, "src/app/(dashboard)/dashboard/providers/[id]/page.js"), "utf8");

    expect(providerPage).toContain("const handleImportCcodeModels = async () =>");
    expect(providerPage).toContain('onClick={() => setShowAddCustomModel(true)}');
    expect(providerPage).toContain('Import from /v1/models');
  });
});
