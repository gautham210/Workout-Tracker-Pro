# CSV import rollout runbook

This runbook is for a separately authorized, disposable Supabase environment.
It is not a production deployment procedure and must not be used against an
unidentified or production database.

## Preconditions

- Record the Supabase project name, reference ID, organization, region, and owner
  confirmation that the target is disposable and may contain temporary test data.
- Confirm the target has no user data that must be retained, and record the
  database backup/restore point required by the normal release process.
- Confirm the canonical migration ledger through `20260922000000` is present and
  that the target schema contains `workout_sessions`, `session_exercises`,
  `sets`, `exercises`, and `sync_workout_graph(jsonb)`.
- Use two ordinary authenticated test users. Do not use service-role credentials
  for client-bound tests. Keep credentials out of logs and reports.
- Confirm the target is not the linked production project. A dry run or migration
  list is evidence about schema state, not proof that a project is disposable.

## Apply and verify

1. Review `supabase/proposed/20261022000000_insert_only_workout_import.sql`.
2. Apply it through the normal migration mechanism to the disposable target only.
3. Verify the function has `SECURITY DEFINER`, pinned
   `search_path = pg_catalog, public, auth`, and execute granted to
   `authenticated` only. Verify `anon` and `public` cannot execute it.
4. Run the local embedded regression suite:

   ```bash
   npm run test:logic -- --test-name-pattern="isolated PostgreSQL"
   ```

5. At the real authenticated PostgREST boundary, verify all of the following:

   - User A imports a synthetic Strong/Hevy graph successfully.
   - User A retries the exact graph and receives `skipped` without changes.
   - Two concurrent identical requests produce one `imported` and one `skipped`.
   - An invalid child rejects the whole graph and leaves no parent reservation.
   - User B cannot claim, read, modify, or retry User A's graph.
   - Anonymous and unauthenticated calls are rejected.
   - History, Progress analytics, export, and authenticated Coach context read the
     imported graph with the expected completed sets and null RPE/RIR values.
   - A simulated lost acknowledgement can retry the same preview safely.
   - Reapplying the approved migration follows the environment's migration policy
     and does not create duplicate grants or incompatible function signatures.

6. Perform a browser smoke test with `VITE_ENABLE_CSV_IMPORT=true`: parse a
   synthetic fixture, review mappings, confirm, stop between graphs, retry, and
   inspect the success/failure summary. Do not use real customer exports in the
   first run.
7. Capture only counts, statuses, and schema identifiers. Do not record workout
   names, notes, tokens, access headers, or private row contents.

## Rollback and disablement

- If the RPC is defective, immediately set `VITE_ENABLE_CSV_IMPORT=false` and
  redeploy the web client through the authorized release process.
- Do not assume dropping the function or reversing the migration removes imported
  workouts. Imported rows are user data and may already be referenced by history,
  analytics, and Coach context.
- For a disposable environment, destroy and recreate the environment only under
  its approved data-disposal procedure. For a retained environment, prefer a
  forward-fix migration and an explicit incident/data-recovery plan.
- Never run a bulk delete or destructive rollback against production as a shortcut.

## Post-enable monitoring

Monitor RPC success, `skipped`, rejected, uncertain/timeout, and authorization
failures separately. Alert on unexpected `42501`, `22023`, `PGRST202`, elevated
timeouts, or any cross-user authorization signal. Keep the import flag disabled
while acknowledgement state is uncertain or the target schema drifts.
