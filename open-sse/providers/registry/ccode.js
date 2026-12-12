export default {
  id: "ccode",
  alias: "ccode",
  uiAlias: "ccode",
  display: {
    name: "CCode",
    icon: "terminal",
    color: "#7b6cf6",
    textIcon: "CC",
    website: "https://ccode.si",
    notice: {
      apiKeyUrl: "https://app.ccode.si/keys",
    },
  },
  category: "apikey",
  authType: "apikey",
  authModes: ["apikey"],
  transport: {
    baseUrl: "https://api.ccode.si/v1/chat/completions",
    validateUrl: "https://api.ccode.si/v1/models",
    headers: {
      "User-Agent": "Bun/1.4.2",
    },
    usage: {
      url: "https://api.ccode.si/v1/limits",
    },
  },
  passthroughModels: true,
  features: {
    usage: true,
    usageApikey: true,
  },
};
