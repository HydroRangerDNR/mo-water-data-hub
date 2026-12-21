"""
Small tools shared by the streamgage, groundwater well, Corps reservoir and
drought source scripts. They add three things the basic helpers in
common.py do not do:

  1. fetch_json_polite: download JSON the way busy public servers prefer,
     compressed (so less data crosses the Internet) and with a pause when a
     server says "too many requests". Every pause is counted, so the nightly
     log shows whether we ever came close to a server's limit.
  2. add_data_date: write the date the data describe (for example the date
     of a drought map) into a saved file's metadata, next to the source and
     retrieval date that common.py already writes.
  3. central_today: today's date in Missouri (Central time), because the
     nightly job runs on computers that keep time in UTC.

Python's built-in standard library only; nothing extra to install.
"""

import gzip
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from pipeline.common import USER_AGENT

# How many times a server has told us to slow down during this run.
RATE_LIMIT_PAUSES = {"count": 0}

# The longest we will wait when a server asks us to slow down, in seconds.
LONGEST_PAUSE_SECONDS = 120


def build_url(base_url, params=None):
    """
    Join a web address and its settings. params may be a dictionary, or a
    list of (name, value) pairs when the same name must appear more than
    once (some services want monitoring_location_id=A&monitoring_location_id=B).
    """
    if not params:
        return base_url
    return base_url + "?" + urllib.parse.urlencode(params, doseq=True)


def fetch_json_polite(base_url, params=None, headers=None, tries=3, wait_seconds=10,
                      timeout=120):
    """
    Download a web address and return its JSON content as Python data.

    Asks for a compressed reply, which is often 5 to 10 times smaller. If the
    server answers 429 ("too many requests") we wait as long as it asks (up
    to two minutes) and try again; those waits do not use up a try.
    Returns None for 404 ("not found") or an empty reply, so a caller can
    treat a missing item as missing rather than as a broken run.
    """
    url = build_url(base_url, params)
    request_headers = {"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"}
    request_headers.update(headers or {})

    last_error = None
    attempt = 0
    pauses_this_call = 0
    while attempt < tries:
        attempt += 1
        try:
            request = urllib.request.Request(url, headers=request_headers)
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = response.read()
                if response.headers.get("Content-Encoding", "").lower() == "gzip":
                    body = gzip.decompress(body)
                if not body.strip():
                    return None  # an empty reply (such as "204 No Content") means nothing there
                return json.loads(body.decode("utf-8"))
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if error.code == 429 and pauses_this_call < 5:
                # The server asked us to slow down. Wait, then ask again.
                RATE_LIMIT_PAUSES["count"] += 1
                pauses_this_call += 1
                attempt -= 1
                pause = _retry_after_seconds(error, default=30)
                print(f"  server asked us to slow down (429); waiting {pause} seconds")
                time.sleep(pause)
                continue
            last_error = f"HTTP {error.code} {error.reason}"
        except Exception as error:  # any network or format problem
            last_error = error
        print(f"  try {attempt} of {tries} failed: {last_error}")
        if attempt < tries:
            time.sleep(wait_seconds)
    raise RuntimeError(f"Could not download {base_url}: {last_error}")


def _retry_after_seconds(error, default):
    """Read the server's 'Retry-After' advice, if it gave any."""
    try:
        seconds = int(error.headers.get("Retry-After", default))
    except (TypeError, ValueError):
        seconds = default
    return max(1, min(seconds, LONGEST_PAUSE_SECONDS))


def add_data_date(path, data_date):
    """
    Add data_date (YYYY-MM-DD, the date the data describe) to the metadata
    block of a file that common.py has just saved. Leaves everything else
    in the file as it was.
    """
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))


def central_now():
    """The current date and time in Missouri (U.S. Central time)."""
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo("America/Chicago"))
    except Exception:
        # Computers without time zone tables: use Central Standard Time.
        return datetime.now(timezone(timedelta(hours=-6)))


def central_today():
    """Today's date in Missouri (U.S. Central time)."""
    return central_now().date()


def to_central_date(moment):
    """The Missouri calendar date of a time-zone-aware moment."""
    try:
        from zoneinfo import ZoneInfo
        return moment.astimezone(ZoneInfo("America/Chicago")).date()
    except Exception:
        return moment.astimezone(timezone(timedelta(hours=-6))).date()
