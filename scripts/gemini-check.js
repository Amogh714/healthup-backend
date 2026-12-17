// npm run gemini-check: one tiny real Gemini request using the same provider code and model
// as src/agent/model.js. Prints OK + the reply, or the exact error. Never prints the key.
require("dotenv").config({ quiet: true });
const { generateText } = require("ai");
const { getModel, MODEL_ID } = require("../src/agent/model");

(async () => {
  console.log(`GEMINI_API_KEY set: ${Boolean(process.env.GEMINI_API_KEY)}, model: ${MODEL_ID}`);
  const model = getModel();
  if (!model) {
    console.error("FAIL: GEMINI_API_KEY is not set");
    process.exit(1);
  }
  try {
    const { text } = await generateText({
      model,
      prompt: "Reply with the single word: pong",
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(15000),
    });
    console.log(`OK: ${text.trim()}`);
  } catch (err) {
    const reason = err.name === "TimeoutError" || err.name === "AbortError" ? "timed out after 15s" : err.message;
    console.error(`FAIL: status=${err.statusCode ?? "n/a"} reason=${reason}`);
    if (err.responseBody) console.error(String(err.responseBody).slice(0, 500));
    process.exit(1);
  }
})();
