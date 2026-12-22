import "dotenv/config";

const num = (v: string | undefined, d: number) => (v ? Number(v) : d);

export const env = {
  port: num(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL || "file:./twiggy.db",
  databaseToken: process.env.DATABASE_AUTH_TOKEN,
  // Any OpenAI-compatible chat-completions API (Gemini, Groq, OpenRouter).
  llmBaseUrl: process.env.LLM_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai",
  llmApiKey: process.env.LLM_API_KEY || "",
  llmModel: process.env.LLM_MODEL || "gemini-3.5-flash-lite",
  priceInPerM: num(process.env.LLM_PRICE_INPUT_PER_M, 0.3),
  priceOutPerM: num(process.env.LLM_PRICE_OUTPUT_PER_M, 2.5),
  // The dataset's is_open flag is always enforced. Opening hours are optional because
  // enforcing them would close almost every restaurant for anyone testing late at night.
  enforceOpenHours: process.env.ENFORCE_OPEN_HOURS === "true",
  simStepSeconds: num(process.env.SIM_STEP_SECONDS, 20),
  corsOrigin: process.env.CORS_ORIGIN || "*",
};
