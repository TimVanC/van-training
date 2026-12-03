"""Pull Garmin sleep + HRV data into ./garmin_raw/ (idempotent; never re-pulls saved days).

Usage: python3 scripts/garmin_pull.py [START=2026-02-23] [END=today]
"""
import json
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from garmin_personal_api import HttpError

sys.path.insert(0, str(Path(__file__).resolve().parent))
from garmin_auth import ROOT, get_client  # noqa: E402

RAW = ROOT / "garmin_raw"
DELAY = 0.4            # seconds between calls
RANGE_CHUNK_DAYS = 28  # range endpoints are chunked to stay well under any limit


def call_with_backoff(fn, *args):
    wait = 5
    for attempt in range(6):
        try:
            return fn(*args)
        except HttpError as e:
            if e.status_code == 429 and attempt < 5:
                print(f"  429 rate-limited; sleeping {wait}s", flush=True)
                time.sleep(wait)
                wait = min(wait * 2, 120)
                continue
            if e.status_code == 404:
                return None  # no data for that day
            raise
    raise RuntimeError("gave up after repeated 429s")


def save(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, indent=1))
    tmp.replace(path)


def daterange(start: date, end: date):
    d = start
    while d <= end:
        yield d
        d += timedelta(days=1)


def chunks(start: date, end: date, n: int):
    s = start
    while s <= end:
        e = min(s + timedelta(days=n - 1), end)
        yield s, e
        s = e + timedelta(days=1)


def main() -> None:
    start = date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else date(2026, 2, 23)
    end = date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else date.today()
    client = get_client()
    print(f"Pulling {start} .. {end}")

    # 1) per-night daily sleep (stage timeline + score)
    pulled = skipped = empty = 0
    for d in daterange(start, end):
        out = RAW / "daily_sleep" / f"{d.isoformat()}.json"
        if out.exists():
            skipped += 1
            continue
        data = call_with_backoff(client.get_daily_sleep, d)
        if data is None:
            data = {"_no_data": True, "calendarDate": d.isoformat()}
            empty += 1
        data["_pulled_at"] = datetime.now(timezone.utc).isoformat()
        save(out, data)
        pulled += 1
        if pulled % 20 == 0:
            print(f"  daily_sleep: {pulled} pulled so far (through {d})", flush=True)
        time.sleep(DELAY)
    print(f"daily_sleep: pulled={pulled} skipped(existing)={skipped} no-data={empty}")

    # 2) range endpoints, chunked
    for name, fn in (("sleep_summaries", client.get_daily_sleep_summaries),
                     ("hrv_summaries", client.get_daily_hrv_summaries)):
        for s, e in chunks(start, end, RANGE_CHUNK_DAYS):
            out = RAW / name / f"{s.isoformat()}_{e.isoformat()}.json"
            # always re-pull the chunk that contains today (it keeps growing)
            if out.exists() and e < end:
                continue
            data = call_with_backoff(fn, s, e)
            save(out, {"_range": [s.isoformat(), e.isoformat()],
                       "_pulled_at": datetime.now(timezone.utc).isoformat(),
                       "data": data})
            print(f"  {name}: {s}..{e} saved", flush=True)
            time.sleep(DELAY)
    print("done.")


if __name__ == "__main__":
    main()
