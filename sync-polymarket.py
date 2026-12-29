#!/usr/bin/env python3
"""Read-only Polymarket snapshots. Never alters either canonical risk dataset."""
import argparse
import concurrent.futures
import datetime as dt
import fcntl
import json
import math
import os
import pathlib
import re
import tempfile
import time
import urllib.parse
import urllib.request

GAMMA = "https://gamma-api.polymarket.com"
DATA = "https://data-api.polymarket.com"
WEEK = 7 * 86400
MIN_LIQUIDITY = 5000
MIN_VOLUME = 500
MAX_SPREAD = 0.10
MAX_PER_GROUP = 4
# Search by topic, then require both subject and qualifying concept in the
# market question itself (not merely a matching search result).
TOPICS = {
    "war": [
        ("European security", "Russia Ukraine ceasefire", r"\b(russia|russian|ukraine|ukrainian)\b", r"\b(ceasefire|peace|truce|agreement|negotiations?)\b"),
        ("Taiwan Strait", "China Taiwan", r"\b(taiwan|taiwanese)\b", r"\b(blockade|invasion|invade|military conflict|ceasefire|peace agreement)\b"),
        ("NATO relations", "NATO Russia conflict", r"\b(nato)\b", r"\b(russia|russian|conflict|war|withdraw|ceasefire)\b"),
        ("Middle East diplomacy", "Iran Israel ceasefire", r"\b(iran|iranian|israel|israeli)\b", r"\b(ceasefire|peace|truce|agreement|negotiations?|diplomatic)\b"),
        ("Global escalation", "world war", r"\b(world war|ww3|wwiii|world war iii)\b", r".+"),
    ],
    "ai": [
        ("AI sector", "AI bubble", r"\b(ai bubble|artificial intelligence bubble|ai crash|ai sector)\b", r"\b(bubble|crash|collapse|recession|decline|downturn)\b"),
        ("AI equities", "Nvidia stock", r"\b(nvidia|nvda)\b", r"\b(stock|price|shares|market cap|earnings|revenue)\b"),
        ("Technology leadership", "Nasdaq market", r"\b(nasdaq|qqq|tech stocks|technology stocks)\b", r"\b(index|close|price|fall|drop|decline|crash|reach|above|below|hit|market)\b"),
        ("Macro risk", "US recession", r"\b(recession)\b", r"\b(us|u\.s\.|united states|american|america)\b"),
        ("AI monetization", "OpenAI revenue", r"\b(openai|anthropic)\b", r"\b(revenue|profit|valuation|ipo|funding|bankrupt|bankruptcy)\b"),
    ],
}
# Neither violent-incident details nor sports/entertainment markets belong here.
EXCLUDE = re.compile(r"\b(casualt(?:y|ies)|death toll|killed|fatalities|assassinat\w*|mass shooting|weapon|ammunition|rocket|missile|bomb|strike|attack|murder|shooting|hostage|world cup|nba|nfl|soccer|football|movie|oscar|song|game|esports)\b", re.I)
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,299}$")
DIGITS = re.compile(r"^[0-9]{1,100}$")


def utc(ts):
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).isoformat().replace("+00:00", "Z")


def timestamp(value):
    try:
        x = dt.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if x.tzinfo is None:
            x = x.replace(tzinfo=dt.timezone.utc)
        return x.timestamp()
    except (TypeError, ValueError, OverflowError):
        return None


def number(value):
    if isinstance(value, bool):
        return None
    try:
        n = float(value)
        return n if math.isfinite(n) else None
    except (TypeError, ValueError, OverflowError):
        return None


def first(obj, *keys):
    return next((obj[k] for k in keys if k in obj and obj[k] is not None), None)


def array(value):
    try:
        v = json.loads(value) if isinstance(value, str) else value
        return v if isinstance(v, list) else []
    except ValueError:
        return []


def get_json(base, path, params=None):
    url = base + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "Risk-Monitor/2.0 (read-only public data)"})
    with urllib.request.urlopen(req, timeout=9) as resp:
        # API payloads are untrusted. Reject redirects to unexpected origins.
        if urllib.parse.urlsplit(resp.geturl()).netloc != urllib.parse.urlsplit(base).netloc:
            raise ValueError("Unexpected API origin")
        payload = resp.read(8_000_001)
        if len(payload) > 8_000_000:
            raise ValueError("API response too large")
        return json.loads(payload)


def yes_token(market):
    outcomes = market.get("outcomes")
    if isinstance(outcomes, dict):
        yes = outcomes.get("yes")
        no = outcomes.get("no")
        if not isinstance(yes, dict) or not isinstance(no, dict) or len(outcomes) != 2:
            return None
        token = first(yes, "token_id", "tokenId", "position_id", "positionId")
    else:
        names = array(outcomes)
        ids = array(first(market, "clobTokenIds", "clob_token_ids"))
        if len(names) != 2 or len(ids) != 2 or {str(x).lower() for x in names} != {"yes", "no"}:
            return None
        token = ids[[str(x).lower() for x in names].index("yes")]
    token = str(token)
    return token if DIGITS.fullmatch(token) else None


def candidate(m, event, topic, now):
    label, _, subject, concept = topic
    question = m.get("question")
    if not isinstance(question, str) or not question or len(question) > 300:
        return None
    if EXCLUDE.search(question) or not re.search(subject, question, re.I) or not re.search(concept, question, re.I):
        return None
    if m.get("closed") is True or m.get("active") is not True or m.get("acceptingOrders") is False:
        return None
    end = timestamp(first(m, "endDate", "endDateIso", "end_date"))
    if end is None or end <= now:
        return None
    slug = m.get("slug")
    event_slug = event.get("slug")
    if not isinstance(slug, str) or not SLUG.fullmatch(slug) or not isinstance(event_slug, str) or not SLUG.fullmatch(event_slug):
        return None
    token = yes_token(m)
    if not token:
        return None
    liq = number(first(m, "liquidityNum", "liquidity"))
    vol = number(first(m, "volume24hr", "volume24Hr", "volume_24hr"))
    bid, ask = number(m.get("bestBid")), number(m.get("bestAsk"))
    if liq is None or liq < MIN_LIQUIDITY or vol is None or vol < MIN_VOLUME:
        return None
    if bid is None or ask is None or not 0 <= bid <= ask <= 1 or ask-bid > MAX_SPREAD + 1e-9:
        return None
    # Gamma bestBid/Ask refer to the first outcome; only use the quote when
    # the first listed outcome is YES (structured yes/no is YES by definition).
    names = array(m.get("outcomes"))
    if names and str(names[0]).lower() != "yes":
        return None
    return {
        "topic": label, "question": question, "slug": slug, "eventSlug": event_slug,
        "url": "https://polymarket.com/event/" + event_slug + ("/" + slug if slug != event_slug else ""),
        "endDate": utc(end), "probability": round((bid+ask)*50, 4),
        "liquidity": round(liq, 2), "volume24h": round(vol, 2),
        "spread": round((ask-bid)*100, 4), "_token": token,
    }


def discover(topic, now, fetch):
    try:
        result = fetch(GAMMA, "/public-search", {"q": topic[1], "events_status": "active", "limit_per_type": 8})
        events = result.get("events")
        if not isinstance(events, list):
            raise ValueError("Missing event list")
    except Exception as e:
        return [], ["search: " + type(e).__name__]
    candidates, errors = [], []
    for event in events[:8]:
        if not isinstance(event, dict) or event.get("closed") is True:
            continue
        try:
            markets = event.get("markets")
            # Search may return only event summaries; retrieve each relevant
            # open event when it has no market records.
            if not isinstance(markets, list) or not markets or not any(isinstance(m, dict) and "bestBid" in m for m in markets):
                eid = str(event.get("id"))
                if not DIGITS.fullmatch(eid):
                    continue
                event = fetch(GAMMA, "/events/" + eid)
                markets = event.get("markets")
            if not isinstance(markets, list):
                raise ValueError("Missing markets")
            for m in markets[:100]:
                if isinstance(m, dict):
                    c = candidate(m, event, topic, now)
                    if c:
                        candidates.append(c)
        except Exception as e:
            errors.append("event: " + type(e).__name__)
    return sorted(candidates, key=lambda c: (-c["volume24h"], -c["liquidity"], c["slug"])), errors


def read_history(token, now, fetch):
    # Data API v2 replaces legacy CLOB price history.
    data = fetch(DATA, "/v2/prices-history", {"token_id": token, "start": now-WEEK, "end": now, "bucket_seconds": 21600})
    points = data.get("data")
    if isinstance(points, dict):
        points = first(points, "items", "history", "prices")
    if not isinstance(points, list):
        raise ValueError("Missing price history")
    valid = {}
    for point in points:
        if not isinstance(point, dict):
            continue
        t = number(first(point, "timestamp", "t"))
        p = number(first(point, "price", "p"))
        if t is not None and p is not None and now-WEEK <= t <= now and 0 <= p <= 1:
            valid[int(t)] = round(p*100, 4)
    history = [{"t": t, "p": p} for t, p in sorted(valid.items())]
    # No fabricated seven-day change for recent listings or stale prices.
    change = None
    if len(history) >= 2 and history[0]["t"] <= now-WEEK+43200 and history[-1]["t"] >= now-43200:
        change = round(history[-1]["p"]-history[0]["p"], 4)
    return history, change


def attach_history(c, now, fetch):
    token = c.pop("_token")
    try:
        c["history"], c["change7d"] = read_history(token, now, fetch)
        c["historyStatus"] = "available" if c["change7d"] is not None else "insufficient"
    except Exception:
        c.update(history=[], change7d=None, historyStatus="unavailable")
    return c


def collect(now, fetch=get_json, previous=None):
    groups = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        jobs = {k: [pool.submit(discover, t, now, fetch) for t in topics] for k,topics in TOPICS.items()}
        for k, tasks in jobs.items():
            discovered = [job.result() for job in tasks]
            errors = sum(bool(e) for _,e in discovered)
            if errors == len(tasks) and not any(cs for cs, _ in discovered):
                # If every topic reported an upstream error, retain the last
                # successful group only when it has not gone past contract end.
                old = (previous or {}).get("groups", {}).get(k)
                if isinstance(old, dict):
                    safe = [m for m in old.get("markets", []) if (timestamp(m.get("endDate")) or 0)>now]
                    groups[k] = {**old, "markets": safe, "status": "stale", "failedTopics": errors}
                    continue
                groups[k] = {"status":"unavailable","asOf":None,"failedTopics":errors,"markets":[]}
                continue
            # Max one contract per topic, event and question. Sort by recent
            # activity so selection is reproducible, not based on odds.
            chosen = []
            seen = set()
            for cs, _ in sorted(discovered, key=lambda item: -(item[0][0]["volume24h"] if item[0] else 0)):
                for c in cs:
                    if c["eventSlug"] not in seen and c["slug"] not in seen:
                        chosen.append(c); seen.update((c["eventSlug"],c["slug"])); break
                if len(chosen) >= MAX_PER_GROUP:
                    break
            chosen = list(pool.map(lambda c: attach_history(c, now, fetch), chosen))
            groups[k] = {"status":"partial" if errors else "ok","asOf":utc(now),"failedTopics":errors,"markets":chosen}
    return {"schemaVersion":1,"source":"Polymarket","checkedAt":utc(now),"groups":groups}


def atomic_write(path, snapshot):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, prefix=".polymarket-", delete=False) as f:
        tmp = pathlib.Path(f.name)
        try:
            json.dump(snapshot, f, ensure_ascii=False, allow_nan=False, separators=(",",":"))
            f.write("\n"); f.flush(); os.fsync(f.fileno()); os.fchmod(f.fileno(), 0o644)
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=pathlib.Path, required=True)
    args = parser.parse_args()
    path = args.output
    # Lock outside the public site directory (only the JSON is exposed).
    lock = path.parent.parent.parent / ".polymarket.lock"
    with open(lock, "a") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Polymarket update already in progress."); return
        previous = None
        try:
            previous = json.loads(path.read_text())
            if previous.get("schemaVersion") != 1: previous = None
        except (OSError, ValueError, AttributeError):
            pass
        snapshot = collect(int(time.time()), previous=previous)
        if all(g["status"] in {"stale","unavailable"} for g in snapshot["groups"].values()):
            # Never overwrite a last valid snapshot with a failed fetch.
            raise SystemExit("Polymarket discovery unavailable for both groups; retained previous snapshot.")
        atomic_write(path, snapshot)
        print("Polymarket:", ", ".join(f"{k} {len(g['markets'])} markets ({g['status']})" for k,g in snapshot["groups"].items()))


if __name__ == "__main__":
    main()
