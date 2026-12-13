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

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.get("/api/health", (req, res) => res.json({ ok: true }));
app.use("/", authRouter);
app.use("/", workoutRouter);
app.use("/", habitRouter);
app.use("/", userRouter);
app.use("/api/agent", agentRouter);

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
