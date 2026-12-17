require("dotenv").config({ quiet: true });
const http = require("http");
const express = require("express");
const { initSocket } = require("./socket");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const connectDB = require("./config/database");
const { notFound, errorHandler } = require("./utils/errors");

const authRouter = require("./router/authrouter");
const workoutRouter = require("./router/workoutrouter");
const habitRouter = require("./router/habitrouter");
const userRouter = require("./router/userrouter");
const agentRouter = require("./router/agentrouter");
const { goalRouter, planRouter } = require("./router/goalrouter");

const app = express();

// Render (and most hosts) put a proxy in front of the app. Trusting one hop makes
// req.ip and req.protocol describe the real client instead of the proxy.
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

// The browser sends the origin without a trailing slash, so strip one from the env value.
const clientOrigin = process.env.CLIENT_URL?.replace(/\/+$/, "");
app.use(cors({ origin: clientOrigin, credentials: true }));
app.use(express.json());
app.use(cookieParser());

// For the host's health check and uptime pings. No auth, no database.
const health = (req, res) => res.json({ ok: true });
app.get("/health", health);
app.get("/api/health", health);
app.use("/", authRouter);
app.use("/", workoutRouter);
app.use("/", habitRouter);
app.use("/", userRouter);
app.use("/api/agent", agentRouter);
app.use("/api/goal", goalRouter);
app.use("/api/plan", planRouter);

// These two must stay last: unknown URLs, then every error.
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 7777;

// Tests import `app` without starting a server; only `node src/app.js` listens.
if (require.main === module) connectDB()
  .then(() => {
    console.log("Database connected");
    // Socket.IO needs the raw http server, so app.listen is replaced by this.
    const server = http.createServer(app);
    initSocket(server);
    server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("Database connection failed:", err.message);
    process.exit(1);
  });

module.exports = app;
