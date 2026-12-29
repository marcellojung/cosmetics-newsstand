"""Local daily editions. Only list metadata is retained, never article bodies."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
import json
import os
from pathlib import Path
import tempfile
import time
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

import sanctions
import notices
import press

KST = timezone(timedelta(hours=9))
ROOT = (Path(os.environ["LOCALAPPDATA"]) / "CosmeticsNewsstand" if os.name == "nt"
        else Path.home() / "Library/Application Support/CosmeticsNewsstand")
SOURCES = {**press.SOURCES, **notices.SOURCES}


def catalog():
    return {k: dict(name=n, url=u, notice=k in notices.SOURCES)
            for k, (n, u) in SOURCES.items()}


def clean(key, raw, today):
    title = " ".join(raw["title"].split())[:320]
    url = urlsplit(raw["url"].strip())
    domain = urlsplit(SOURCES[key][1]).hostname.removeprefix("www.")
    if (not title or url.scheme not in ("http", "https") or not url.hostname or
            not (url.hostname == domain or url.hostname.endswith("." + domain))):
        return None
    query = [(k, v) for k, v in parse_qsl(url.query, keep_blank_values=True)
             if not k.lower().startswith("utm_") and k.lower() not in ("fbclid", "gclid")]
    link = urlunsplit((url.scheme, url.netloc, url.path, urlencode(query), ""))
    try:
        d = date.fromisoformat(raw.get("date") or "")
        stamp = d.isoformat() if d.isoformat() <= today else ""
    except ValueError:
        stamp = ""
    return dict(title=title, url=link, source=key, date=stamp, seen=today,
                summary=" ".join((raw.get("summary") or "").split())[:220])


def fetch(key):
    return (notices if key in notices.SOURCES else press).collect(key)


def gather(keys=None):
    result = {}
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = {pool.submit(fetch, key): key for key in (keys or SOURCES)}
        for job in as_completed(jobs):
            try:
                result[jobs[job]] = job.result()
            except Exception as exc:
                result[jobs[job]] = type(exc).__name__
    return result


def merge(db, results, now):
    stamp = now.isoformat(timespec="seconds")
    today = stamp[:10]
    items = db.setdefault("items", {})
    editions = db.setdefault("editions", {})
    current = set(editions.get(today, []))
    statuses = db.setdefault("status", {})
    success = False
    for key in SOURCES:
        if results and key not in results and key in statuses and today in editions:
            continue
        rows = results.get(key, "NoResponse")
        valid = {}
        if isinstance(rows, list):
            for raw in rows:
                try:
                    article = clean(key, raw, today)
                except (KeyError, AttributeError, TypeError, ValueError):
                    continue
                if article:
                    valid[article["url"]] = article
        error = rows if isinstance(rows, str) else ""
        if not valid and not error and (rows or key in press.SOURCES):
            error = "EmptyList"
        prev = statuses.get(key, {})
        statuses[key] = dict(count=len(valid), error=error,
                             last=prev.get("last", "") if error else stamp)
        if error:
            continue
        success |= bool(valid)
        for link, item in valid.items():
            prior = items.get(link, {})
            if prior:
                item["seen"] = prior["seen"]
                item["date"] = item["date"] or prior["date"]
                item["summary"] = item["summary"] or prior["summary"]
            items[link] = item
            current.add(link)
    db.update(attempt=stamp, sources=catalog(), schema=3)
    if success:
        # Build a first archive from actual publication dates, without fabricating collection times.
        if not editions or (len(db.get("published", {})) == 1 and today in editions):
            for url, item in items.items():
                if item["date"] and item["date"] < today:
                    archive = editions.setdefault(item["date"], [])
                    if url not in archive:
                        archive.append(url)
        # On a partial outage keep recent headlines from the unavailable sources.
        for key, status in statuses.items():
            if status["error"]:
                recent = [u for u, a in items.items() if a["source"] == key]
                current.update(recent[-15:])
        editions[today] = sorted(current)
        db["updated"] = stamp
        db.setdefault("published", {})[today] = stamp
    return db


def due(db, now):
    if not db.get("attempt") or db.get("schema") != 3:
        return True
    attempt = datetime.fromisoformat(db["attempt"])
    scheduled = now.replace(hour=6, minute=0, second=0, microsecond=0)
    if scheduled > now:
        scheduled -= timedelta(days=1)
    if attempt < scheduled:
        return True
    return (not db.get("updated") or any(x["error"] for x in db.get("status", {}).values())) and (
        now - attempt >= timedelta(hours=1))


def lock_file(handle, blocking=True):
    """Lock until the caller closes the file. Both platforms support try-lock."""
    if os.name != "nt":
        import fcntl
        fcntl.flock(handle, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
        return
    import msvcrt
    import errno
    handle.seek(0)
    while True:
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            return
        except OSError as exc:
            if exc.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                raise
            if not blocking:
                raise BlockingIOError from exc
            time.sleep(0.1)


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8") as out:
        json.dump(data, out, ensure_ascii=False, separators=(",", ":"))
        out.flush()
        os.fsync(out.fileno())
    # A brief file read or antivirus scan can block a rename on Windows.
    try:
        for attempt in range(10):
            try:
                os.replace(out.name, path)
                break
            except PermissionError:
                if os.name != 'nt' or attempt == 9:
                    raise
                time.sleep(0.05)
    finally:
        Path(out.name).unlink(missing_ok=True)


def run(root, force=False, monitor_only=False):
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = root / "archive.json"
    with (root / "collect.lock").open("a") as lock:
        lock_file(lock)
        db = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        if force or monitor_only or sanctions.due(db.get("sanctions", {}), datetime.now(KST)):
            db["sanctions"] = sanctions.refresh(db.get("sanctions", {}), datetime.now(KST))
            if "items" in db:
                save(path, db)
        if not monitor_only and (force or due(db, datetime.now(KST))):
            now = datetime.now(KST)
            last = db.get("updated","")
            cutoff = now.replace(hour=6,minute=0,second=0,microsecond=0)
            retry = db.get("schema")==3 and not force and last and datetime.fromisoformat(last) >= cutoff
            failed = [key for key,s in db.get("status",{}).items() if s["error"]]
            results = gather(failed if retry and failed else None)
            save(path, merge(db, results, datetime.now(KST)))
        if monitor_only and "items" not in db:
            db.update(items={},editions={},sources=catalog(),status={})
            save(path,db)
        return db


def records(path):
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding='utf-8')).get('sanctions', {}).get('records', {})


def archive_detail(root, number):
    path = root / 'archive.json'
    row = records(path)[number]
    if not sanctions.needs_detail(row):
        return row['details'][-1]
    fields = sanctions.detail(number)
    entry = sanctions.snapshot(row, fields, datetime.now(KST).isoformat(timespec='seconds'))
    # The HTTP request runs outside the lock. Recheck the version before merging.
    with (root / 'collect.lock').open('a') as lock:
        lock_file(lock)
        db = json.loads(path.read_text(encoding='utf-8'))
        latest = db['sanctions']['records'][number]
        if latest['revision'] != row['revision']:
            raise ValueError('조회 중 목록 변경')
        if not sanctions.needs_detail(latest):
            return latest['details'][-1]
        latest.setdefault('details', []).append(entry)
        save(path, db)
    return entry


def backfill(root):
    # Both the app and the scheduled reader can start this job.
    with (root / 'details.lock').open('a') as lock:
        try:
            lock_file(lock, blocking=False)
        except BlockingIOError:
            return
        rows = records(root / 'archive.json').values()
        pending = sorted((r for r in rows if sanctions.needs_detail(r)),
                         key=lambda r: (not r.get('missing'), r['until']))
        failures = 0
        for i, row in enumerate(pending):
            if i:
                time.sleep(1)
            try:
                archive_detail(root, row['id'])
                failures = 0
            except ValueError:
                # Expired pages may no longer have a detail table.
                continue
            except Exception:
                failures += 1
                if failures >= 3:
                    break


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--monitor", action="store_true")
    parser.add_argument("--detail")
    parser.add_argument("--backfill", action="store_true")
    parser.add_argument("--foreground", action="store_true")
    args = parser.parse_args()
    if args.detail:
        print(json.dumps(archive_detail(args.root, args.detail), ensure_ascii=False))
        raise SystemExit
    if args.backfill:
        backfill(args.root)
        raise SystemExit
    result = run(args.root, args.force,args.monitor)
    if not args.foreground:
        backfill(args.root)
    for name, status in result["status"].items():
        print(name, status["error"] or status["count"])
