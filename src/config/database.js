const mongoose = require("mongoose");

// Connects to MongoDB Atlas using the URI from .env.
// app.js waits for this before starting the server.
const connectDB = async () => {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing. Copy .env.example to .env and fill it in.");
  }
  await mongoose.connect(process.env.MONGODB_URI);
};

module.exports = connectDB;
