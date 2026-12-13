const { Server } = require("socket.io");
const { parseCookie } = require("cookie");
const jwt = require("jsonwebtoken");

let io = null;

// Every user gets a private room named after their id. A socket joins the room
// on connect, so emitting to the room reaches all of that user's open devices.
const roomOf = (userId) => `user:${userId}`;

const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_URL, credentials: true },
  });

  // Runs once per connection, before "connection". The browser sends the httpOnly
  // cookies on the handshake, so the access token is verified the same way userauth does.
  io.use((socket, next) => {
    try {
      const cookies = parseCookie(socket.handshake.headers.cookie || "");
      const decoded = jwt.verify(cookies.accesstoken, process.env.JWT_ACCESS_SECRET);
      socket.data.userId = decoded._id;
      next();
    } catch (err) {
      next(new Error("unauthorized")); // the client sees this as a connect_error
    }
  });

  io.on("connection", (socket) => {
    socket.join(roomOf(socket.data.userId));
  });

  return io;
};

// Called by the routers after a write. Does nothing if sockets aren't running.
const emitToUser = (userId, event, payload) => {
  if (io) io.to(roomOf(userId)).emit(event, payload);
};

module.exports = { initSocket, emitToUser };
