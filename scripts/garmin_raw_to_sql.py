"""Emit upsert SQL files for public.garmin_daily_raw from ./garmin_raw/ (for running via the
Supabase connector when PostgREST keys aren't in .env). Output: scratch dir passed as argv[1].
Each file stays under ~1.5 MB."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "garmin_raw"
OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
LIMIT = 1_500_000


def q(s):  # SQL string literal
    return "'" + s.replace("'", "''") + "'"


def rows():
    for p in sorted((RAW / "daily_sleep").glob("*.json")):
        raw = json.loads(p.read_text()); fetched = raw.pop("_pulled_at", None)
        payload = None if raw.get("_no_data") or raw.get("sleepTimeSeconds") is None else raw
        yield p.stem, "sleep", payload, fetched
    for dirname, dataset in (("sleep_summaries", "sleep_summaries"), ("hrv_summaries", "hrv_summaries")):
        for p in sorted((RAW / dirname).glob("*.json")):
            w = json.loads(p.read_text()); fetched = w.get("_pulled_at"); data = w.get("data")
            items = data if isinstance(data, list) else (
                next((v for v in (data or {}).values() if isinstance(v, list)), []) if isinstance(data, dict) else [])
            for it in items:
                cal = it.get("calendarDate") or it.get("date")
                if cal:
                    yield cal[:10], dataset, it, fetched


def value(cal, ds, payload, fetched):
    pl = "NULL" if payload is None else q(json.dumps(payload, separators=(",", ":"))) + "::jsonb"
    ft = q(fetched) + "::timestamptz" if fetched else "now()"
    return f"({q(cal)}::date, {q(ds)}, {pl}, {ft})"


HEAD = "insert into public.garmin_daily_raw (calendar_date, dataset, payload, fetched_at) values\n"
TAIL = "\non conflict (calendar_date, dataset) do update set payload = excluded.payload, fetched_at = excluded.fetched_at;\n"
files, buf, size, n, total = 0, [], 0, 0, 0
seen = set()
for cal, ds, payload, fetched in rows():
    if (cal, ds) in seen:  # range chunks can overlap on boundaries; keep first
        continue
    seen.add((cal, ds))
    v = value(cal, ds, payload, fetched)
    if size + len(v) > LIMIT and buf:
        (OUT / f"upsert_{files:03d}.sql").write_text(HEAD + ",\n".join(buf) + TAIL); files += 1; buf, size = [], 0
    buf.append(v); size += len(v) + 2; total += 1
if buf:
    (OUT / f"upsert_{files:03d}.sql").write_text(HEAD + ",\n".join(buf) + TAIL); files += 1
print(f"{total} rows -> {files} SQL files in {OUT}")
