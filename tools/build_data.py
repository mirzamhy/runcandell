"""Validate raw M1 Parquet files and build the timeframe pyramid for the web app.

Input:  data/raw/<NAME>/M1_YYYY-MM.parquet, data/raw/<NAME>/symbol.json
Output: data/build/
          symbols.json                       instruments with data: name, label, digits, range
          <NAME>/M1/YYYY-MM.parquet          one file per month
          <NAME>/M5|M15|M30|H1/YYYY.parquet  one file per year
          <NAME>/H4|D1/all.parquet           single file
          <NAME>/manifest.json               file list + ranges + schema

Higher timeframes are aggregated from M1 on UTC boundaries (H4 at 00/04/08.. UTC).
D1 uses the broker trading day 17:00 New York to 17:00 New York (DST aware); crypto uses 00:00 UTC.
The browser loads only the files it needs: zoomed-out charts use H4/D1 without touching M1.
Replay/duel must NOT use these prebuilt higher-TF files for the forming candle at the cut;
they rebuild it from M1 up to the cut so future high/low never leaks.

Usage: python tools/build_data.py [--strict] [--only NAME,NAME]
  --strict  exit with code 1 if validation finds errors
"""
import argparse
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from candles_io import SCHEMA, read_candles, write_candles
from symbols import SYMBOLS

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
BUILD = ROOT / "data" / "build"

# timeframe -> (seconds, file grouping)
PYRAMID = {
    "M5": (300, "year"),
    "M15": (900, "year"),
    "M30": (1800, "year"),
    "H1": (3600, "year"),
    "H4": (14400, "all"),
    "D1": (86400, "all"),
}


def is_expected_gap(t0, t1):
    """Gold CFD closes daily ~21:00-23:00 UTC (DST dependent) and from Friday close to Sunday open."""
    a = datetime.fromtimestamp(t0, timezone.utc)
    b = datetime.fromtimestamp(t1, timezone.utc)
    if a.weekday() == 4 and b.weekday() == 6:  # weekend
        return True
    if 20 <= a.hour <= 22 and (t1 - t0) <= 3 * 3600:  # daily break
        return True
    return False


def validate(df, tag, always_open=False):
    issues, errors = [], 0
    dup = int(df["time"].duplicated().sum())
    if dup:
        issues.append(f"{dup} duplicate timestamps")
        errors += dup
    if not df["time"].is_monotonic_increasing:
        issues.append("timestamps not sorted")
        errors += 1
    if (df["time"] % 60 != 0).any():
        issues.append("timestamps not aligned to minute")
        errors += 1
    oc_max = df[["open", "close"]].max(axis=1)
    oc_min = df[["open", "close"]].min(axis=1)
    bad_hl = (df["high"] < oc_max) | (df["low"] > oc_min)
    if bad_hl.any():
        issues.append(f"{int(bad_hl.sum())} bars with high/low outside open/close")
        errors += int(bad_hl.sum())
    if (df[["open", "high", "low", "close"]] <= 0).any().any():
        issues.append("non-positive prices")
        errors += 1

    # warnings: data still usable
    t = df["time"].astype("int64").to_numpy()
    gaps = pd.Series(t[1:] - t[:-1])
    unexpected = [
        (int(t[i]), int(t[i + 1]))
        for i in gaps[gaps > 300].index
        if always_open or not is_expected_gap(int(t[i]), int(t[i + 1]))
    ]
    if unexpected:
        issues.append(f"warn: {len(unexpected)} unexpected gaps > 5 min")
        for t0, t1 in unexpected[:5]:
            a = datetime.fromtimestamp(t0, timezone.utc)
            issues.append(f"warn:   {a:%Y-%m-%d %a %H:%M} UTC  +{(t1 - t0) // 60} min")
    zero_vol = int((df["tick_volume"] == 0).sum())
    if zero_vol:
        issues.append(f"warn: {zero_vol} bars with tick_volume 0")
    spikes = int((df["close"].astype("int64").pct_change().abs() > (0.03 if always_open else 0.01)).sum())
    if spikes:
        issues.append(f"warn: {spikes} bars with |close change| > 1%")

    print(f"  {tag}: {len(df)} bars, errors={errors}")
    for s in issues:
        print(f"    {s}")
    return errors


def trading_day_bucket(times):
    """Gold trading day starts 17:00 New York (handles DST), so Sunday's open joins Monday."""
    ny = pd.to_datetime(times.astype("int64"), unit="s", utc=True).dt.tz_convert("America/New_York")
    start = (ny + pd.Timedelta(hours=7)).dt.floor("D") - pd.Timedelta(hours=7)
    # floor("D") on tz-aware values can land on an ambiguous/nonexistent local time; 17:00 never does
    return (start.dt.tz_convert("UTC").astype("int64") // 10**9).to_numpy()


def resample(m1, seconds, d1="ny17"):
    df = m1.copy()
    if seconds == 86400 and d1 == "ny17":
        df["bucket"] = trading_day_bucket(df["time"])
    else:
        df["bucket"] = (df["time"].astype("int64") // seconds) * seconds
    g = df.groupby("bucket", sort=True)
    out = pd.DataFrame({
        "time": g["bucket"].first(),
        "open": g["open"].first(),
        "high": g["high"].max(),
        "low": g["low"].min(),
        "close": g["close"].last(),
        "tick_volume": g["tick_volume"].sum(),
        "spread": g["spread"].min(),
    })
    return out.reset_index(drop=True)


def entry(path, df, base):
    return {
        "file": path.relative_to(base).as_posix(),
        "bars": int(len(df)),
        "from": int(df["time"].iloc[0]),
        "to": int(df["time"].iloc[-1]),
        "bytes": path.stat().st_size,
    }


def spread_fills(raw_months):
    """Spread to put on bars where the broker recorded 0 (old history, e.g. gold before 2010-11).

    A spread of 0 would make old trades free, so use the month's median of real spreads, or for a
    month with none the nearest later month's. 0 means leave the month alone.
    """
    meds = {}
    for tag, df in raw_months:
        s = df["spread"]
        meds[tag] = int(s[s > 0].median()) if (s > 0).any() else 0
    fills, later = {}, 0
    for tag, df in reversed(raw_months):
        if meds[tag]:
            later = meds[tag]
        has_zero = bool((df["spread"] == 0).any())
        fills[tag] = (meds[tag] or later) if has_zero else 0
    return fills


def build_one(name, strict):
    raw = RAW / name
    out_dir = BUILD / name
    meta = json.loads((raw / "symbol.json").read_text())
    files = sorted(raw.glob("M1_*.parquet"))
    if not files:
        print(f"{name}: no raw files, skipped")
        return None, 0
    d1 = SYMBOLS[name]["d1"]

    if out_dir.exists():
        shutil.rmtree(out_dir)
    timeframes = {"M1": []}
    total_errors = 0
    months = []

    print(f"{name}: validate")
    raw_months = [(f.stem.split("_")[-1], read_candles(f)) for f in files]
    fill = spread_fills(raw_months)
    for tag, df in raw_months:
        total_errors += validate(df, tag, d1 == "utc")
        df = df.drop_duplicates("time").sort_values("time").reset_index(drop=True)
        if fill[tag]:
            zero = df["spread"] == 0
            df.loc[zero, "spread"] = fill[tag]
            print(f"  {tag}: spread 0 on {zero.sum()} bars -> {fill[tag]} points")
        out = out_dir / "M1" / f"{tag}.parquet"
        write_candles(df, out)
        timeframes["M1"].append(entry(out, df, out_dir))
        months.append(df)

    m1 = pd.concat(months, ignore_index=True)
    years = pd.to_datetime(m1["time"].astype("int64"), unit="s", utc=True).dt.year

    print(f"{name}: pyramid")
    for tf, (sec, group) in PYRAMID.items():
        timeframes[tf] = []
        if group == "year":
            for y in sorted(years.unique()):
                part = resample(m1[years == y], sec, d1)
                out = out_dir / tf / f"{y}.parquet"
                write_candles(part, out)
                timeframes[tf].append(entry(out, part, out_dir))
        else:
            part = resample(m1, sec, d1)
            out = out_dir / tf / "all.parquet"
            write_candles(part, out)
            timeframes[tf].append(entry(out, part, out_dir))
        n = sum(e["bars"] for e in timeframes[tf])
        kb = sum(e["bytes"] for e in timeframes[tf]) / 1024
        print(f"  {tf:>3}: {n:>7} bars  {kb:8.1f} KB")

    manifest = {
        "symbol": name,
        "label": SYMBOLS[name]["label"],
        "source_symbol": meta["symbol"],
        "digits": meta["digits"],
        "point": meta["point"],
        "price_encoding": "integer points: price = value * point",
        "time": "unix seconds UTC, bar open time",
        "d1_session": "D1 bar = trading day from 17:00 America/New_York; its time is that start, "
                      "so the calendar date shown to users is the next day"
        if d1 == "ny17" else "D1 bar = UTC calendar day",
        "d1": d1,
        "columns": [{"name": f.name, "type": str(f.type)} for f in SCHEMA],
        "timeframes": timeframes,
        "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2))
    size = sum(e["bytes"] for tf in timeframes.values() for e in tf)
    print(f"{name}: {len(m1)} M1 bars, files {size / 1e6:.2f} MB")
    info = {
        "symbol": name,
        "label": SYMBOLS[name]["label"],
        "digits": meta["digits"],
        "from": int(m1["time"].iloc[0]),
        "to": int(m1["time"].iloc[-1]),
    }
    return info, total_errors


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--only", help="comma separated instrument names, default every folder in data/raw")
    args = ap.parse_args()

    names = args.only.split(",") if args.only else [n for n in SYMBOLS if (RAW / n / "symbol.json").exists()]
    if not names:
        raise SystemExit("no raw data, run tools/export_mt5.py first")
    BUILD.mkdir(parents=True, exist_ok=True)
    # instruments built earlier and not rebuilt now stay in the list
    index_path = BUILD / "symbols.json"
    index = {x["symbol"]: x for x in json.loads(index_path.read_text())} if index_path.exists() else {}
    errors = 0
    for name in names:
        info, e = build_one(name, args.strict)
        errors += e
        if info:
            index[name] = info
    ordered = [index[n] for n in SYMBOLS if n in index]
    index_path.write_text(json.dumps(ordered, indent=2))
    print(f"symbols.json: {', '.join(x['symbol'] for x in ordered)}")
    if args.strict and errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
