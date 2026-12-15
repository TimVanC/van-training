// Checks the security rules on a Neon copy by acting as different people.
//   node --env-file=.env.neon-rehearsal scripts/neon/checkRules.mjs
// Every check runs inside a transaction that is rolled back, so nothing is changed.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const adminEmail = /ADMIN_EMAIL = '([^']+)'/.exec(
  readFileSync(join(here, '../../src/pages/AdminPortal.tsx'), 'utf8'),
)?.[1];

const db = new pg.Client({ connectionString: process.env.NEON_DATABASE_URL });
await db.connect();

const owner = (await db.query(`select id, email from neon_auth."user" where email = $1`, [adminEmail])).rows[0];
const friend = (
  await db.query(
    `select u.id, u.email from neon_auth."user" u join public.sessions s on s.user_id = u.id
     where u.id <> $1 group by u.id, u.email order by count(*) desc limit 1`,
    [owner.id],
  )
).rows[0];
const totals = (
  await db.query(
    `select (select count(*) from sessions where user_id = $1)::int as owner_sessions,
            (select count(*) from sessions where user_id = $2)::int as friend_sessions,
            (select count(*) from sessions)::int as all_sessions,
            (select count(*) from lift_sets)::int as all_sets,
            (select count(*) from exercises)::int as exercises`,
    [owner.id, friend.id],
  )
).rows[0];

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

/** Run fn as a signed-in person (or logged out when who is null), then roll everything back. */
async function as(who, fn) {
  await db.query('begin');
  try {
    if (who) {
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: who.id, email: who.email, role: 'authenticated' }),
      ]);
      await db.query('set local role authenticated');
    } else {
      await db.query('set local role anonymous');
    }
    await fn();
  } finally {
    await db.query('rollback');
  }
}
const count = async (sql, params = []) => Number((await db.query(sql, params)).rows[0].n);
const denied = async (sql, params = []) => {
  await db.query('savepoint s');
  try {
    const r = await db.query(sql, params);
    await db.query('rollback to savepoint s');
    return r.rowCount === 0;
  } catch {
    await db.query('rollback to savepoint s');
    return true;
  }
};

await as(friend, async () => {
  check('friend sees only their own sessions', (await count('select count(*) n from sessions')) === totals.friend_sessions);
  check("friend sees none of the owner's sessions", (await count('select count(*) n from sessions where user_id = $1', [owner.id])) === 0);
  check("friend sees none of the owner's sets", (await count('select count(*) n from lift_sets l join sessions s on s.id = l.session_id where s.user_id = $1', [owner.id])) === 0);
  check("friend sees none of the owner's history", (await count('select count(*) n from historical_lift_sets where user_id = $1', [owner.id])) === 0);
  check('friend can read the exercise catalog', (await count('select count(*) n from exercises')) === totals.exercises);
  check('friend cannot edit the exercise catalog', await denied(`update exercises set name = name || ' x' where true`));
  check('friend cannot delete from the exercise catalog', await denied('delete from exercises where true'));
  check("friend cannot change the owner's sessions", await denied(`update sessions set notes = 'x' where user_id = $1`, [owner.id]));
  check('friend cannot add a session for the owner', await denied(`insert into sessions (user_id, workout_id, date) select $1, workout_id, now() from sessions limit 1`, [owner.id]));
  check('friend cannot create a global swap', await denied(`insert into exercise_swaps (user_id, base_exercise_name, swap_exercise_name, is_global) values ($1, 'A', 'B', true)`, [friend.id]));
  check('friend can create a personal swap', !(await denied(`insert into exercise_swaps (user_id, base_exercise_name, swap_exercise_name, is_global) values ($1, 'Rules check A', 'Rules check B', false)`, [friend.id])));
  check('friend cannot read AI usage counters', (await count('select count(*) n from ai_usage')) === 0);
  check('friend cannot read Garmin data', (await count('select count(*) n from garmin_daily_raw')) === 0);
  check('friend cannot call the AI rate-limit function', await denied(`select public.increment_ai_usage($1, array['x'])`, [friend.id]));
  check('friend cannot call admin exercise stats', await denied('select * from public.exercise_usage_stats((select id from exercises limit 1))'));
});

await as(owner, async () => {
  check('owner sees only their own sessions', (await count('select count(*) n from sessions')) === totals.owner_sessions);
  check('owner can edit the exercise catalog', !(await denied(`update exercises set is_archived = is_archived where id = (select id from exercises limit 1)`)));
  check('owner can call admin exercise stats', !(await denied('select * from public.exercise_usage_stats((select id from exercises limit 1))')));
  check('owner can create a global swap', !(await denied(`insert into exercise_swaps (user_id, base_exercise_name, swap_exercise_name, is_global) values ($1, 'Rules check A', 'Rules check B', true)`, [owner.id])));
});

await as(null, async () => {
  for (const t of ['sessions', 'lift_sets', 'splits', 'exercises', 'push_subscriptions']) {
    check(`logged-out visitor gets nothing from ${t}`, await denied(`select 1 from ${t} limit 1`));
  }
});

const left = await count(`select count(*) n from exercise_swaps where base_exercise_name = 'Rules check A'`);
check('nothing was left behind by the checks', left === 0);
check('session total is unchanged', (await count('select count(*) n from sessions')) === totals.all_sessions);

await db.end();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exitCode = failed ? 1 : 0;
