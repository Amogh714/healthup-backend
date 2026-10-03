require("dotenv").config({ quiet: true });
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const connectDB = require("./config/database");
const { notFound, errorHandler } = require("./utils/errors");

const authRouter = require("./router/authrouter");
const workoutRouter = require("./router/workoutrouter");
const habitRouter = require("./router/habitrouter");

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.get("/api/health", (req, res) => res.json({ ok: true }));
app.use("/api", authRouter);
app.use("/api", workoutRouter);
app.use("/api", habitRouter);

// These two must stay last: unknown URLs, then every error.
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 7777;

connectDB()
  .then(() => {
    console.log("Database connected");
    app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("Database connection failed:", err.message);
    process.exit(1);
  });
