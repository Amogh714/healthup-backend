const { createGoogle } = require("@ai-sdk/google");

// "-latest" is Google's alias for the current Flash model, so a retired model id
// can't break the demo. Set GEMINI_MODEL to pin a specific one.
const MODEL_ID = process.env.GEMINI_MODEL || "gemini-flash-latest";

let override = null; // tests swap in a mock model so no real API call is made
const setModelForTests = (m) => {
  override = m;
};

const getModel = () => {
  if (override) return override;
  if (!process.env.GEMINI_API_KEY) return null;
  return createGoogle({ apiKey: process.env.GEMINI_API_KEY })(MODEL_ID);
};

module.exports = { getModel, setModelForTests, MODEL_ID };
