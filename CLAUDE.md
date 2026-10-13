# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install
npm run dev      # nodemon, http://localhost:7777
npm start        # plain node
```

There is no test suite, linter or build step. To check a change, start the server and call the routes (for example with curl and a cookie jar). The server connects to the real MongoDB Atlas database from `.env`, so delete any test users or documents you create.

`.env` needs `PORT`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and `CLIENT_URL` (the React app's origin, used for CORS with credentials). `.env.example` lists them with blank values.

## Who writes what

This is a learning project. The README's "What's done and what's yours" table splits the code in two:

- **Scaffold (provided):** `app.js`, `config/`, `utils/errors.js`, the zod schemas in `utils/validation.js`, the workout and habit models and routers.
- **The user's own work:** `models/user.js`, `middlewares/auth.js`, `router/authrouter.js`, `router/userrouter.js` (profile routes, created as empty stubs for the user to fill in), and `validationatsignup` in `utils/validation.js`.

The user's files have their own style (lowercase names such as `userauth`, `emailId`, `ispasswordright`, compact spacing). Keep that style when editing them, and prefer explaining and reviewing over rewriting unless asked to change the code. When names conflict between the two halves, the user's choices win: the scaffold was renamed to `userauth`, and the zod auth schemas were renamed to the user model's field names.

## Architecture

Express 5 + Mongoose, CommonJS, all under `src/`. `app.js` loads env, applies CORS, JSON and cookie parsing, mounts the four routers, then `notFound` and `errorHandler` last. It only starts listening after `connectDB()` resolves.

**Mount path.** The routers are currently mounted at `/`, so routes are `/signup`, `/workouts`, `/habits`. The README and the comments in the routers still say `/api/...`; only `/api/health` is really under `/api`.

**Errors.** Because this is Express 5, errors thrown in async handlers reach `errorHandler` without `try/catch`. Handlers throw `new HttpError(status, message)` from `utils/errors.js`. The handler also maps Mongoose `CastError` to 400 and duplicate-key errors (code 11000) to 409, and hides the message of anything that ends up as a 500. Responses from the scaffold are JSON (`{ message }`, `{ workout }`, `{ habits }`); the auth middleware and logout send plain text.

**Validation.** `validate(schema)` in `utils/validation.js` is route middleware: it runs a zod schema over `req.body`, throws a 400 on failure, and replaces `req.body` with the parsed data (trimmed, unknown keys dropped). Workout and habit routes use it. Signup instead calls `validationatsignup(req)`, a hand-written check using `validator` that requires a strong password; `signupSchema` and `loginSchema` exist but are not wired to any route.

**Auth contract.** `userauth` must put the user document on `req.user` and call `next()`. Every workout and habit query filters by `user: req.user._id`, which is the only thing stopping one user from reading another's data; the `findOwnWorkout` and `findOwnHabit` helpers do this for `:id` routes.

**Tokens.** Signup and login both set two `httpOnly`, `secure` cookies: `accesstoken` (1h, signed with `JWT_ACCESS_SECRET`) and `refreshtoken` (7d, signed with `JWT_REFRESH_SECRET`). Only the SHA-256 hash of the refresh token is stored, in `user.refreshtoken`. `userauth` reads and verifies `accesstoken`. Logout requires `userauth`, clears the stored hash and both cookies. There is no refresh route yet, so nothing reads the stored hash and a session ends when the access token expires after an hour.

**User model.** Exported as `{ User }` (a named export, unlike the other models, which export the model directly). The `password` field holds the bcrypt hash, so the schema's `minlength` and `isStrongPassword` validators run against the hash, not the plain password; real password rules live in `validationatsignup`. Never send `password` or `refreshtoken` to the client: `safeUser` in `authrouter.js` strips both.

**Workouts.** Exercises and sets are embedded in the workout document and saved as a whole list by `PUT /workouts/:id`. A user has at most one unfinished workout (`finishedAt: null`). `closeStaleWorkouts` runs when a user fetches the active workout or starts a new one: workouts untouched for 3 hours are closed with `finishedAt = updatedAt` and `autoClosed: true`, or deleted if no set was done. `/workouts/previous` must stay defined before `/workouts/:id`.

**Habits.** A `HabitLog` document means "this habit was done on this day"; toggling creates or deletes it, and a unique index on `{ habit, date }` prevents duplicates. The day is stored as a `YYYY-MM-DD` string in the user's own timezone, never as a `Date`, so late-evening ticks don't slide into the next day in UTC and the strings sort in date order. `GET /habits/heatmap?from=&to=` relies on that ordering to range over the strings and returns a tick count per day, omitting days with none. It validates `req.query` inside the handler, because `validate()` only covers `req.body`.
