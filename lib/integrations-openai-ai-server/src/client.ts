import OpenAI from "openai";

let client: OpenAI | undefined;

function getClient(): OpenAI {
  if (client) return client;

  // The AI_INTEGRATIONS_* names are the former Replit-managed variables.
  const apiKey =
    process.env.OPENAI_API_KEY ?? process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY must be set to use AI features.");
  }

  client = new OpenAI({
    apiKey,
    baseURL:
      process.env.OPENAI_BASE_URL ?? process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  });
  return client;
}

// Created on first use so the server can start without AI credentials;
// AI routes then fail individually with the error above.
export const openai = new Proxy({} as OpenAI, {
  get(_target, property) {
    const instance = getClient();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
