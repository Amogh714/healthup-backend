# Health Up — backend

## Run it

```bash
npm install
cp .env.example .env     # then fill in MONGODB_URI and the two JWT secrets
npm run dev              # http://localhost:7777/api/health -> {"ok":true}
```

## What's done and what's yours

| File | Status |
| --- | --- |
| `src/config/database.js` | Done: connects to MongoDB |
| `src/app.js` | Done: middleware, routers, starts the server after the DB connects |
| `src/utils/errors.js` | Done: `HttpError`, 404 handler, central error handler |
| `src/utils/validation.js` | Done: zod schemas (signup/login ones are ready for you) |
| `src/models/workout.js`, `habit.js`, `habitlog.js` | Done |
| `src/router/workoutrouter.js`, `habitrouter.js` | Done, but they need your `userAuth` |
| `src/models/user.js` | **Yours** |
| `src/middlewares/auth.js` | **Yours** (a placeholder answers 501 until then) |
| `src/router/authrouter.js` | **Yours** |

## API

All routes start with `/api`. Everything except auth needs a logged-in user (your `userAuth`).

| Method | Path | What it does |
| --- | --- | --- |
| POST | /signup, /login, /logout | **Yours** |
| GET | /workouts | Your recent workouts |
| GET | /workouts/active | Your unfinished workout, if any |
| GET | /workouts/previous?exercise=Bench%20press | Sets from the last time you did it |
| POST | /workouts | Start a workout |
| GET / PUT / DELETE | /workouts/:id | Read, save or delete a workout |
| GET | /habits?date=YYYY-MM-DD | Your habits, with `done` for that day |
| POST | /habits | Create a habit `{ name, days? }` |
| PATCH | /habits/:id | Rename, change days, or archive |
| DELETE | /habits/:id | Delete a habit and its history |
| POST | /habits/:id/toggle | Tick or untick a day `{ date }` |
