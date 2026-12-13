// Plain-English coaching from Gemini. The numbers are worked out by our own code
// (Epley + regression); Gemini only explains them, so it can't invent the maths.
// Returns null when there is no API key or the call fails, so the endpoint still
// answers with the numbers.

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const coachingFor = async (exercise, sessions, projection) => {
  if (!process.env.GEMINI_API_KEY) return null;

  const history = sessions
    .map((s) => `${s.date.toISOString().slice(0, 10)}: ${s.e1rm.toFixed(1)} kg`)
    .join("\n");

  const prompt =
    `You are a friendly strength coach. A lifter's estimated one-rep max (Epley formula) for "${exercise}" ` +
    `over their recent sessions:\n${history}\n\n` +
    `A linear trend predicts ${projection.projected1RM} kg in ${projection.daysAhead} days ` +
    `(${projection.changePerWeek} kg per week). ` +
    `In 3 short sentences of plain English, say how they are progressing and give one practical tip. ` +
    `No markdown, no medical advice.`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
  } catch (err) {
    return null;
  }
};

module.exports = { coachingFor };
