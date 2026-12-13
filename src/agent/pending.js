const crypto = require("crypto");

// Proposed plans wait here until the user approves them. propose_plan only writes
// to this map, never to the database, so the model cannot save anything by itself.
// In memory is enough for a single server; a restart just means "propose again".
const TTL_MS = 30 * 60 * 1000;
const pending = new Map(); // planId -> { userId, plan, expires }

const add = (userId, plan) => {
  const now = Date.now();
  for (const [id, p] of pending) if (p.expires < now) pending.delete(id); // sweep old ones

  const planId = crypto.randomUUID();
  pending.set(planId, { userId: String(userId), plan, expires: now + TTL_MS });
  return planId;
};

// Returns the plan once and forgets it, so approving twice can't save it twice.
// A plan only matches for the user it was proposed to.
const take = (userId, planId) => {
  const p = pending.get(planId);
  if (!p || p.userId !== String(userId) || p.expires < Date.now()) return null;
  pending.delete(planId);
  return p.plan;
};

module.exports = { add, take };
