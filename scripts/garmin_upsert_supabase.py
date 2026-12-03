"""Upsert ./garmin_raw/ JSON into Supabase public.garmin_daily_raw (calendar_date, dataset, payload, fetched_at).

Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env. Range responses are split
into one row per calendar date. Prints row counts only; never prints keys.
"""
import json
import os
import sys
from pathlib import Path

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "garmin_raw"
load_dotenv(ROOT / ".env")
URL = os.environ.get("SUPABASE_URL")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
if not URL or not KEY:
    sys.exit("SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY missing from .env")

HEADERS = {"apikey": KEY, "Authorization": f"Bearer {KEY}",
           "Content-Type": "application/json",
           "Prefer": "resolution=merge-duplicates,return=minimal"}


def rows_from_daily_sleep():
    for p in sorted((RAW / "daily_sleep").glob("*.json")):
        raw = json.loads(p.read_text())
        fetched = raw.pop("_pulled_at", None)
        payload = None if raw.get("_no_data") else raw
        yield {"calendar_date": p.stem, "dataset": "sleep", "payload": payload,
               "fetched_at": fetched}


def rows_from_range(dirname, dataset):
    for p in sorted((RAW / dirname).glob("*.json")):
        wrapper = json.loads(p.read_text())
        fetched = wrapper.get("_pulled_at")
        data = wrapper.get("data")
        items = data if isinstance(data, list) else (
            next((v for v in (data or {}).values() if isinstance(v, list)), []) if isinstance(data, dict) else [])
        for item in items:
            cal = item.get("calendarDate") or item.get("date")
            if cal:
                yield {"calendar_date": cal[:10], "dataset": dataset, "payload": item,
                       "fetched_at": fetched}


def upsert(rows):
    rows = [r for r in rows]
    if not rows:
        return 0
    for i in range(0, len(rows), 50):
        batch = rows[i:i + 50]
        r = requests.post(f"{URL.rstrip('/')}/rest/v1/garmin_daily_raw?on_conflict=calendar_date,dataset",
                          headers=HEADERS, data=json.dumps(batch), timeout=60)
        if r.status_code >= 300:
            sys.exit(f"upsert failed: HTTP {r.status_code}: {r.text[:300]}")
    return len(rows)


if __name__ == "__main__":
    n1 = upsert(rows_from_daily_sleep())
    n2 = upsert(rows_from_range("sleep_summaries", "sleep_summaries"))
    n3 = upsert(rows_from_range("hrv_summaries", "hrv_summaries"))
    print(f"upserted: sleep={n1} sleep_summaries={n2} hrv_summaries={n3}")
