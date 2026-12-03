"""Analyze Garmin daily-sleep JSON in ./garmin_raw/daily_sleep/.

Usage: python3 scripts/garmin_sleep_analysis.py [--bedtime HH:MM] [--tz +HH:MM]
Defaults: bedtime = now in the watch's local offset (inferred from the data).
"""
import argparse
import json
import os
import statistics as st
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = Path(os.environ.get("GARMIN_RAW_DIR", ROOT / "garmin_raw")) / "daily_sleep"

LEVEL_NAMES = {0: "deep", 1: "light", 2: "rem", 3: "awake"}
MIN_REM_BOUT_MIN = 5       # ignore REM blips shorter than this
MERGE_REM_GAP_MIN = 15     # REM bouts separated by < this are one REM period
TYPICAL = {"light": (50, 60), "deep": (13, 23), "rem": (20, 25)}
SLEEPYTIME_CYCLE = 90
SLEEPYTIME_LATENCY = 14


# ---------- parsing helpers ----------
def find_key(obj, key):
    """Depth-first search for the first dict value under `key`."""
    if isinstance(obj, dict):
        if key in obj:
            return obj[key]
        for v in obj.values():
            r = find_key(v, key)
            if r is not None:
                return r
    elif isinstance(obj, list):
        for v in obj:
            r = find_key(v, key)
            if r is not None:
                return r
    return None


def parse_ts(s):
    """Garmin timestamps: '2026-03-01T04:12:00.0' (GMT) or epoch millis."""
    if s is None:
        return None
    if isinstance(s, (int, float)):
        return datetime.fromtimestamp(s / 1000, tz=timezone.utc)
    s = str(s).replace("Z", "")
    for fmt in ("%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return None


def load_nights():
    nights = []
    missing = []
    for p in sorted(RAW.glob("*.json")):
        raw = json.loads(p.read_text())
        cal = p.stem
        dto = raw.get("dailySleepDTO") or raw
        if raw.get("_no_data") or not dto or dto.get("sleepTimeSeconds") in (None, 0):
            missing.append(cal)
            continue
        levels = raw.get("sleepLevels") or find_key(raw, "sleepLevels") or []
        segs = []
        for lv in levels:
            s, e = parse_ts(lv.get("startGMT")), parse_ts(lv.get("endGMT"))
            if s and e and e > s:
                segs.append((s, e, LEVEL_NAMES.get(int(lv.get("activityLevel", -1)), "unknown")))
        segs.sort()
        scores = dto.get("sleepScores") or {}
        overall = scores.get("overall", {}) if isinstance(scores, dict) else {}
        start_gmt = parse_ts(dto.get("sleepStartTimestampGMT"))
        end_gmt = parse_ts(dto.get("sleepEndTimestampGMT"))
        start_loc = parse_ts(dto.get("sleepStartTimestampLocal"))
        end_loc = parse_ts(dto.get("sleepEndTimestampLocal"))
        offset = (start_loc - start_gmt) if (start_loc and start_gmt) else None
        nights.append({
            "date": cal,
            "weekday": datetime.fromisoformat(cal).weekday(),  # wake-up day
            "total_min": (dto.get("sleepTimeSeconds") or 0) / 60,
            "deep_min": (dto.get("deepSleepSeconds") or 0) / 60,
            "light_min": (dto.get("lightSleepSeconds") or 0) / 60,
            "rem_min": (dto.get("remSleepSeconds") or 0) / 60,
            "awake_min": (dto.get("awakeSleepSeconds") or 0) / 60,
            "unmeasurable_min": (dto.get("unmeasurableSleepSeconds") or 0) / 60,
            "score": overall.get("value") if isinstance(overall, dict) else None,
            "start_gmt": start_gmt, "end_gmt": end_gmt,
            "start_loc": start_loc, "end_loc": end_loc,
            "offset": offset,
            "segs": segs,
            "resting_hr": raw.get("restingHeartRate"),
            "avg_hrv": raw.get("avgOvernightHrv"),
            "confirmed": dto.get("sleepWindowConfirmed"),
            "awake_count": dto.get("awakeCount"),
            "avg_stress": dto.get("avgSleepStress"),
            "avg_hr": dto.get("avgHeartRate"),
            "sleep_need_min": (dto.get("sleepNeed") or {}).get("actual"),
            "rem_pct_score": ((scores.get("remPercentage") or {}).get("value") if isinstance(scores, dict) else None),
        })
    return nights, missing


# ---------- cycle estimation ----------
def rem_periods(segs):
    """Merge REM segments into REM periods; return list of (onset, end)."""
    rem = [(s, e) for s, e, lvl in segs if lvl == "rem"]
    periods = []
    for s, e in rem:
        if periods and (s - periods[-1][1]) < timedelta(minutes=MERGE_REM_GAP_MIN):
            periods[-1] = (periods[-1][0], max(periods[-1][1], e))
        else:
            periods.append((s, e))
    return [(s, e) for s, e in periods if (e - s) >= timedelta(minutes=MIN_REM_BOUT_MIN)]


def first_sleep_onset(segs):
    for s, e, lvl in segs:
        if lvl in ("deep", "light", "rem"):
            return s
    return None


def leading_awake_minutes(segs):
    """Awake time recorded before the first sleep stage (a proxy for latency)."""
    total = 0.0
    for s, e, lvl in segs:
        if lvl == "awake":
            total += (e - s).total_seconds() / 60
        elif lvl in ("deep", "light", "rem"):
            break
    return total


def describe(xs, unit="min"):
    xs = [x for x in xs if x is not None]
    if not xs:
        return "n/a"
    mean, med = st.mean(xs), st.median(xs)
    sd = st.pstdev(xs) if len(xs) > 1 else 0.0
    q = sorted(xs)
    p25, p75 = q[len(q) // 4], q[(3 * len(q)) // 4]
    return f"mean {mean:.0f} / median {med:.0f} {unit} (sd {sd:.0f}, IQR {p25:.0f}-{p75:.0f}, n={len(xs)})"


def fmt_hm(m):
    return f"{int(m) // 60}h{int(m) % 60:02d}m"


def clock_stats(dts, label, anchor_hour=12):
    """Mean/median clock time for local datetimes. Times are measured from `anchor_hour`
    so bedtimes (anchor noon) and wake times (anchor 18:00) never wrap mid-distribution."""
    if not dts:
        return f"{label}: n/a"
    a = anchor_hour * 60
    mins = [((d.hour * 60 + d.minute) - a) % (24 * 60) for d in dts]
    def to_clock(m):
        m = (m + a) % (24 * 60)
        return f"{int(m) // 60:02d}:{int(m) % 60:02d}"
    sd = st.pstdev(mins) if len(mins) > 1 else 0
    return f"{label}: mean {to_clock(st.mean(mins))}, median {to_clock(st.median(mins))} (sd {sd:.0f} min)"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bedtime", help="HH:MM local, default now")
    ap.add_argument("--tz", help="UTC offset like -05:00; default inferred from data")
    args = ap.parse_args()

    nights, missing = load_nights()
    if not nights:
        print("No nights with sleep data found in", RAW)
        return
    all_dates = sorted(p.stem for p in RAW.glob("*.json"))
    print(f"=== Garmin sleep analysis: {all_dates[0]} .. {all_dates[-1]} ===")
    print(f"Nights with data: {len(nights)}   missing/no data: {len(missing)}"
          + (f" -> {', '.join(missing[:15])}{' ...' if len(missing) > 15 else ''}" if missing else ""))
    with_tl = [n for n in nights if n["segs"]]
    print(f"Nights with stage timeline: {len(with_tl)}\n")

    # ---- averages ----
    print("--- Duration & stages ---")
    for k, lab in (("total_min", "Total sleep"), ("deep_min", "Deep"), ("light_min", "Light"),
                   ("rem_min", "REM"), ("awake_min", "Awake (in bed)")):
        print(f"{lab:16s} {describe([n[k] for n in nights])}")
    print(f"{'Sleep score':16s} {describe([n['score'] for n in nights], unit='')}")
    print(f"{'Awakenings':16s} {describe([n['awake_count'] for n in nights], unit='per night')}")
    print(f"{'Sleep stress':16s} {describe([n['avg_stress'] for n in nights], unit='')}")
    print(f"{'Avg HR asleep':16s} {describe([n['avg_hr'] for n in nights], unit='bpm')}")
    print(f"{'Garmin sleep need':16s} {describe([n['sleep_need_min'] for n in nights])}")

    print("\n--- Stage % of total sleep (vs typical adult) ---")
    pct = defaultdict(list)
    for n in nights:
        asleep = n["deep_min"] + n["light_min"] + n["rem_min"]
        if asleep <= 0:
            continue
        for k in ("deep", "light", "rem"):
            pct[k].append(100 * n[f"{k}_min"] / asleep)
    for k in ("light", "deep", "rem"):
        lo, hi = TYPICAL[k]
        m = st.mean(pct[k]); med = st.median(pct[k])
        flag = "below" if m < lo else "above" if m > hi else "within"
        print(f"{k:6s} mean {m:4.1f}%  median {med:4.1f}%   typical {lo}-{hi}%  -> {flag} typical range")

    print("\n--- Bed / wake times (watch-local) ---")
    print(clock_stats([n["start_loc"] for n in nights if n["start_loc"]], "Bedtime (sleep start)"))
    print(clock_stats([n["end_loc"] for n in nights if n["end_loc"]], "Wake time (sleep end)", anchor_hour=18))

    # ---- cycles ----
    print("\n--- Sleep cycles from the REM timeline ---")
    if not with_tl:
        print("Garmin's Personal API returns per-night totals and scores only; the minute-by-minute "
              "stage timeline (sleepLevels) is not exposed, so REM-to-REM cycle length cannot be "
              "measured from this data. Wake-up times below fall back to the 90-minute standard.")
    gaps, first_rem, n_rem_periods, latencies = [], [], [], []
    for n in with_tl:
        onset = first_sleep_onset(n["segs"])
        periods = rem_periods(n["segs"])
        n_rem_periods.append(len(periods))
        if onset and periods:
            first_rem.append((periods[0][0] - onset).total_seconds() / 60)
        for a, b in zip(periods, periods[1:]):
            g = (b[0] - a[0]).total_seconds() / 60
            if 40 <= g <= 180:     # physiologic range; drops fragmented/merged artifacts
                gaps.append(g)
        latencies.append(leading_awake_minutes(n["segs"]))
    print(f"REM periods per night      {describe(n_rem_periods, unit='')}")
    print(f"REM onset -> next REM onset {describe(gaps)}")
    print(f"Sleep start -> first REM    {describe(first_rem)}")
    my_cycle = st.median(gaps) if gaps else None
    my_cycle_mean = st.mean(gaps) if gaps else None

    print("\n--- Sleep latency ---")
    nz = [x for x in latencies if x > 0]
    if not with_tl:
        print("Not measurable: the API gives sleep start (first detected sleep), not time into bed.")
        my_latency = None
    elif nz and len(nz) >= 0.3 * len(latencies):
        print(f"Awake time recorded before first sleep stage: {describe(latencies)}")
        print(f"  ({len(nz)}/{len(latencies)} nights had any awake time before sleep onset)")
        my_latency = st.median(latencies)
    else:
        print("Garmin's timeline starts at detected sleep onset on nearly every night "
              f"({len(nz)}/{len(latencies)} nights show awake time first), so the watch does not "
              "record when you got into bed. Latency can't be estimated reliably from this data.")
        my_latency = None

    # ---- Sleepytime comparison ----
    print("\n--- Versus Sleepytime assumptions ---")
    print(f"Sleepytime: {SLEEPYTIME_CYCLE}-min cycles, {SLEEPYTIME_LATENCY} min to fall asleep")
    if my_cycle:
        print(f"You:        ~{my_cycle:.0f}-min cycles (median; mean {my_cycle_mean:.0f}), "
              f"latency {'~%.0f min' % my_latency if my_latency is not None else 'unknown -> using 14'}")
    lat = my_latency if my_latency is not None else SLEEPYTIME_LATENCY
    awake_adj = 0.0
    if not with_tl:
        awake_adj = st.median([n["awake_min"] for n in nights])
        print(f"Your typical awake time during the night is {awake_adj:.0f} min (median), which Sleepytime "
              "ignores; 'YOUR numbers' below adds it so the alarm lands after a full set of cycles.")

    # ---- wake-up times for going to bed now ----
    offs = [n["offset"] for n in nights if n["offset"] is not None]
    if args.tz:
        sign = -1 if args.tz.startswith("-") else 1
        hh, mm = args.tz.lstrip("+-").split(":")
        tzinfo = timezone(sign * timedelta(hours=int(hh), minutes=int(mm)))
    else:
        tzinfo = timezone(offs[-1]) if offs else timezone.utc
    now = datetime.now(tzinfo)
    if args.bedtime:
        hh, mm = map(int, args.bedtime.split(":"))
        now = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    print(f"\n--- Wake-up times if you go to bed at {now:%H:%M} ({tzinfo}) ---")
    print(f"{'cycles':>6}  {'YOUR numbers':>14}  {'Sleepytime':>12}  {'sleep in cycles':>18}")
    for c in (4, 5, 6):
        mine = now + timedelta(minutes=lat + c * (my_cycle or SLEEPYTIME_CYCLE) + awake_adj)
        theirs = now + timedelta(minutes=SLEEPYTIME_LATENCY + c * SLEEPYTIME_CYCLE)
        print(f"{c:>6}  {mine.strftime('%H:%M'):>14}  {theirs.strftime('%H:%M'):>12}  {fmt_hm(c * (my_cycle or 90)):>18}")

    # ---- interesting bits ----
    print("\n--- Patterns ---")
    wk = [n for n in nights if n["weekday"] < 5]   # woke Mon-Fri
    we = [n for n in nights if n["weekday"] >= 5]  # woke Sat/Sun
    def avg(ns, k):
        xs = [n[k] for n in ns if n[k] is not None]
        return st.mean(xs) if xs else float("nan")
    print(f"Weeknights (wake Mon-Fri, n={len(wk)}): sleep {fmt_hm(avg(wk,'total_min'))}, score {avg(wk,'score'):.0f}, "
          f"deep {avg(wk,'deep_min'):.0f}m, REM {avg(wk,'rem_min'):.0f}m")
    print(f"Weekends   (wake Sat-Sun, n={len(we)}): sleep {fmt_hm(avg(we,'total_min'))}, score {avg(we,'score'):.0f}, "
          f"deep {avg(we,'deep_min'):.0f}m, REM {avg(we,'rem_min'):.0f}m")
    print(clock_stats([n["start_loc"] for n in wk if n["start_loc"]], "  weeknight bedtime"))
    print(clock_stats([n["start_loc"] for n in we if n["start_loc"]], "  weekend bedtime"))
    print(clock_stats([n["end_loc"] for n in wk if n["end_loc"]], "  weekday wake", anchor_hour=18))
    print(clock_stats([n["end_loc"] for n in we if n["end_loc"]], "  weekend wake", anchor_hour=18))
    short = sum(1 for n in nights if n["total_min"] < 6 * 60)
    long_ = sum(1 for n in nights if n["total_min"] >= 8 * 60)
    print(f"Nights under 6h: {short} ({100*short/len(nights):.0f}%)   nights 8h+: {long_} ({100*long_/len(nights):.0f}%)")
    scored = sorted([n for n in nights if n["score"] is not None], key=lambda n: -n["score"])
    print("Best-scoring nights:")
    for n in scored[:5]:
        print(f"  {n['date']}  score {n['score']}  sleep {fmt_hm(n['total_min'])}  "
              f"deep {n['deep_min']:.0f}m REM {n['rem_min']:.0f}m awake {n['awake_min']:.0f}m"
              + (f"  bed {n['start_loc']:%H:%M}" if n['start_loc'] else ""))
    print("Worst-scoring nights:")
    for n in scored[-3:]:
        print(f"  {n['date']}  score {n['score']}  sleep {fmt_hm(n['total_min'])}  awake {n['awake_min']:.0f}m")
    by_month = defaultdict(list)
    for n in nights:
        by_month[n["date"][:7]].append(n)
    print("By month (nights, avg sleep, avg score):")
    for m in sorted(by_month):
        ns = by_month[m]
        print(f"  {m}: {len(ns):3d} nights  {fmt_hm(avg(ns,'total_min'))}  score {avg(ns,'score'):.0f}")

    # ---- plain-language summary ----
    tot = st.mean([n["total_min"] for n in nights])
    sc = [n["score"] for n in nights if n["score"] is not None]
    print("\n=== Plain-language summary ===")
    print(f"Across {len(nights)} nights you averaged {fmt_hm(tot)} of sleep"
          + (f" with an average sleep score of {st.mean(sc):.0f}." if sc else "."))
    for k in ("deep", "rem", "light"):
        lo, hi = TYPICAL[k]; m = st.mean(pct[k])
        if m < lo:
            print(f"Your {k.upper() if k=='rem' else k} sleep ({m:.0f}%) is below the typical {lo}-{hi}% range.")
        elif m > hi:
            print(f"Your {k.upper() if k=='rem' else k} sleep ({m:.0f}%) is above the typical {lo}-{hi}% range.")
        else:
            print(f"Your {k.upper() if k=='rem' else k} sleep ({m:.0f}%) sits inside the typical {lo}-{hi}% range.")
    if not with_tl:
        print("Your cycle length can't be measured because Garmin's Personal API doesn't share the "
              "stage-by-stage timeline, so the wake-up times use the standard 90-minute cycle.")
    if my_cycle:
        d = my_cycle - SLEEPYTIME_CYCLE
        print(f"Your REM-to-REM cycle runs about {my_cycle:.0f} minutes, "
              f"{'%.0f min longer than' % d if d > 3 else '%.0f min shorter than' % -d if d < -3 else 'essentially the same as'} "
              f"Sleepytime's 90-minute assumption, and your first REM arrives about "
              f"{st.median(first_rem):.0f} minutes after falling asleep.")
    if my_latency is None:
        print("The watch can't tell when you got into bed, so the 14-minute fall-asleep figure is kept as-is.")
    else:
        print(f"Your recorded time to fall asleep is about {my_latency:.0f} minutes versus Sleepytime's 14.")


if __name__ == "__main__":
    main()
