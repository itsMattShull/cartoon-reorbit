# Testing (read before running any test)

Use `scripts/test.sh`. It starts Postgres and Redis itself when needed, applies the migrations, has timeouts and
prints only the summary and failures. Do not set up databases by hand or run `npm test` directly.

1. While working, run only what your change touches:

   ```bash
   scripts/test.sh related server/utils/gamePoints.js server/utils/cmoon.js
   ```

   or name the files: `scripts/test.sh tests/dailyStreak.test.js`
2. Run everything (`scripts/test.sh`) at most once, just before pushing, and only when the change is broad
   (shared utils, schema, many files). Start it in the background and wait for the notification; do not poll.
3. If something fails, rerun only that file. Read the full log (path printed at the end) only for the failing test.
4. To check whether a failure was already there, run that one file on a clean checkout of the base commit.

Notes:

- `*.db.test.js` files are skipped silently without a database, so check the `skipped` count.
- `related` matches by file name. It can miss tests, or pick extra ones.
- Schema changes need a migration in `prisma/migrations`; the script applies them with `prisma migrate deploy`.
- Known failure as of 2026-12-22: 5 tests in `tests/notifications.test.js` (official-account cases) fail on a
  clean checkout too. Delete this line once they are fixed.
