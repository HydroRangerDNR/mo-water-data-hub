"""
browser-tests: every browser test of the site, tests/ui/test_*.py.

    python3 tests/ui/test_router.py      (one of them, by hand)

Each file opens the site in Chromium, does what a visitor does and prints one
line per thing it checked, "PASS ..." or "FAIL ...". This check finds the
files itself, so a new tests/ui/test_*.py is run with no list to update, and
prints one line per file: PASS or FAIL, how many things it checked and how
long it took. A file fails when it ends with an error, prints a FAIL line, or
prints no PASS line at all (then nothing shows that it checked anything).

Time limit: a file that runs longer than LIMIT_S is stopped and fails.

One retry, for one reason: Chromium itself did not start, so nothing was
checked. A failed check, a crash later on or a file past its time limit is
never run again. The check says which file was retried.

SKIP, with the reason, when Playwright for Python or its Chromium is not
installed here, and on GitHub in the check-all job, which installs no browser
(a failed download there must not hold back a publish). GitHub's ui-tests job
runs this same script with --must-run: the same files, and there a missing
browser is a FAIL.

The Site survey runs the Python files of analysis/ in the browser, from
site/py/analysis/, which the publish step fills and Git ignores. This check
brings that folder up to date first, so the tests see the code being checked
and not an older copy.
"""

import argparse
import concurrent.futures
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

import checklib

FOLDER = "tests/ui"
LIMIT_S = 1500       # the slowest file takes about 10 minutes on a busy computer with 2 processors, and has taken 18; a file that hangs still ends
SHOWN_FAILURES = 12  # failed things named per file; the file itself prints them all
# Started before the others, in this order: the first writes site/py/analysis/ itself as it starts; the rest are the longest, and
# the whole check ends sooner when none of them is still to come at the end.
START_FIRST = ("test_survey_handoff.py", "test_v12_site3d.py", "test_v12_survey.py", "test_v12_wheel.py", "test_v12_answers.py",
               "test_v12_fresh.py", "test_v12_hub.py", "test_v12_overview.py")

# Asks Playwright to start its Chromium once. Exit code 3: Playwright is missing; 4: Chromium is; 5: it did not start.
PROBE = """
import sys
try:
    from playwright.sync_api import sync_playwright
except ImportError as error:
    print(error)
    sys.exit(3)
try:
    with sync_playwright() as p:
        p.chromium.launch().close()
except Exception as error:
    print(error)
    sys.exit(4 if "Executable doesn't exist" in str(error) else 5)
"""
INSTALL = 'python -m pip install playwright, then python -m playwright install chromium'

# The error a test file ends with when Chromium did not start ("playwright._impl._errors.Error: BrowserType.launch: ...").
NOT_STARTED = re.compile(r"^playwright\S*Error: BrowserType\.launch", re.M)

running = set()      # the test files running now, so they can be stopped if this check is


# ---------------------------------------------------------------- before the tests

def find_tests(root):
    """Every tests/ui/test_*.py, by name, with those of START_FIRST at the front."""
    place = {name: n for n, name in enumerate(START_FIRST)}
    return sorted((root / FOLDER).glob("test_*.py"), key=lambda path: (place.get(path.name, len(place)), path.name))


def browser_state(root):
    """("ready" | "missing" | "broken", why). Tries twice when Chromium is installed but does not start."""
    for _ in range(2):
        try:
            proc = subprocess.run([sys.executable, "-c", PROBE], cwd=root, capture_output=True, text=True, timeout=240)
        except subprocess.TimeoutExpired:
            why = "it did not answer in 4 minutes"
            continue
        why = " ".join(proc.stdout.split())[:300]
        if proc.returncode == 0:
            return "ready", ""
        if proc.returncode == 3:
            return "missing", f"Playwright for Python is not installed here ({why})"
        if proc.returncode == 4:
            return "missing", "Playwright's Chromium is not installed here"
        why = why or checklib.first_line(proc.stderr)
    return "broken", why


def refresh_analysis_copy(report, root):
    """Copies analysis/*.py to site/py/analysis/, as the publish step does, where the copy is missing or differs."""
    target = root / "site/py/analysis"
    changed = [source for source in sorted((root / "analysis").glob("*.py"))
               if not (target / source.name).is_file() or (target / source.name).read_bytes() != source.read_bytes()]
    if changed:
        target.mkdir(parents=True, exist_ok=True)
        for source in changed:
            shutil.copyfile(source, target / source.name)
        report.note(f"copied {len(changed)} files of analysis/ to site/py/analysis/ (missing there, or older).")


# ---------------------------------------------------------------- running one file

def stop(proc):
    """Ends a test file and what it started (Playwright's helper; Chromium closes when its helper is gone)."""
    for how in ("SIGTERM", "SIGKILL"):
        try:
            if os.name == "posix":
                os.killpg(proc.pid, getattr(signal, how))   # the file runs in a process group of its own
            else:
                proc.kill()
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            continue
        except (ProcessLookupError, PermissionError):
            return


def run_once(root, path, limit):
    """(exit code, or None past the time limit; everything the file printed)."""
    # The output goes to a file, not a pipe: a browser left behind could hold a pipe open and hang this check.
    with tempfile.TemporaryFile("w+", encoding="utf-8", errors="replace") as out:
        proc = subprocess.Popen([sys.executable, str(path)], cwd=root, stdin=subprocess.DEVNULL, stdout=out,
                                stderr=subprocess.STDOUT, start_new_session=True,
                                env={**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"})
        running.add(proc)
        try:
            code = proc.wait(timeout=limit)
        except subprocess.TimeoutExpired:
            code = None
            stop(proc)
        finally:
            running.discard(proc)
        out.seek(0)
        return code, out.read()


def read_lines(text):
    """(how many PASS lines, the FAIL lines with their details, the SKIP lines) in a test file's output."""
    passed, failed, skipped = 0, [], []
    lines = text.splitlines()
    for index, line in enumerate(lines):
        if re.match(r"PASS\b", line):
            passed += 1
        elif re.match(r"SKIP\b", line):
            skipped.append(line[4:].strip())
        elif re.match(r"FAIL\b", line):
            details = []
            for follow in lines[index + 1: index + 4]:      # a detail is indented under its FAIL line
                if not follow.startswith("    "):
                    break
                details.append(follow.strip())
            name, detail = line[4:].strip(), " ".join(details)
            failed.append(": ".join(part for part in (name, detail) if part)[:400])
    return passed, failed, skipped


def run_file(root, path, limit):
    """Runs one test file, again only if Chromium did not start, and says what happened, as a dict."""
    start = time.monotonic()
    retried = False
    while True:
        code, text = run_once(root, path, limit)
        passed, failed, skipped = read_lines(text)
        if code in (0, None) or failed or retried or not NOT_STARTED.search(text):
            break
        retried = True
    problems = list(failed)
    if code is None:
        problems.append(f"stopped at the time limit of {limit:g} seconds, after {passed + len(failed)} checks.")
    elif code != 0 and not failed:
        problems.append(f"ended with an error (exit code {code}): {last_error(text)}")
    elif code == 0 and not failed and not passed:
        problems.append("printed no PASS line, so nothing shows that it checked anything.")
    return {"problems": problems, "passed": passed, "failed": len(failed), "skipped": skipped, "retried": retried,
            "seconds": round(time.monotonic() - start), "text": text}


def last_error(text):
    """The error line of the last traceback, or the last line printed."""
    errors = re.findall(r"^[\w.]*(?:Error|Exception|Interrupt|Exit)\b.*$", text, re.M)
    return errors[-1][:300] if errors else checklib.first_line(text, 300)


def show(name, result):
    """The file's one line, such as "PASS tests/ui/test_router.py: 17 checks passed (58s)"."""
    total = result["passed"] + result["failed"]
    if not result["problems"]:
        words = f"{total} checks passed"
    elif result["failed"]:
        words = f"{result['failed']} of {total} checks failed"
    else:
        words = f"did not finish, {total} checks passed before that"
    if result["skipped"]:
        words += f", {len(result['skipped'])} skipped"
    print(f"{'FAIL' if result['problems'] else 'PASS'} {name}: {words} ({result['seconds']}s)", flush=True)


# ---------------------------------------------------------------- the check

def default_at_once():
    """How many files run side by side: BROWSER_TESTS_AT_ONCE, else 2 (they mostly wait for pages), or 1 on one processor."""
    asked = os.environ.get("BROWSER_TESTS_AT_ONCE", "")
    if asked.isdigit() and int(asked) > 0:
        return int(asked)
    return min(2, os.cpu_count() or 1)


def more_options(parser):
    parser.add_argument("--must-run", action="store_true",
                        help="run even on GitHub, and FAIL when the browser is missing (the ui-tests job)")
    parser.add_argument("--limit", type=float, default=LIMIT_S, help=f"seconds one file may take (default {LIMIT_S})")
    parser.add_argument("--at-once", type=int, default=default_at_once(), help=argparse.SUPPRESS)


def run_all(report, root, tests, options):
    """Runs the files, a few side by side, and reports each as it ends. Returns how many things they checked."""
    checked = 0
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=max(1, options.at_once))
    try:
        jobs = {pool.submit(run_file, root, path, options.limit): path for path in tests}
        for job in concurrent.futures.as_completed(jobs):
            name, result = jobs[job].relative_to(root).as_posix(), job.result()
            checked += result["passed"] + result["failed"]
            show(name, result)
            for problem in result["problems"][:SHOWN_FAILURES]:
                report.fail(f"{name}: {problem}")
            if len(result["problems"]) > SHOWN_FAILURES:
                report.fail(f"{name}: and {len(result['problems']) - SHOWN_FAILURES} more (run: python3 {name}).")
            if result["retried"]:
                report.note(f"{name}: Chromium did not start the first time, so the file was run once more.")
            for reason in result["skipped"]:
                report.note(f"{name}: skipped {reason}")
            if result["problems"] and checklib.on_ci():
                print(f"::group::Everything {name} printed\n{result['text']}\n::endgroup::", flush=True)
    finally:   # also when this check is stopped (Ctrl+C): start no more files, and end the ones running
        pool.shutdown(wait=False, cancel_futures=True)
        for proc in list(running):
            stop(proc)
    return checked


def main():
    options = checklib.options(__doc__.strip().splitlines()[0], more_options)
    report = checklib.Report("browser-tests")
    root = options.root
    tests = find_tests(root)
    if not tests:
        report.fail(f"{FOLDER}/ is missing or holds no test files (test_*.py).")
        report.finish("")
    if checklib.on_ci() and not options.must_run:
        report.finish("", skip=f"this GitHub job has no browser; the ui-tests job runs the {len(tests)} files of {FOLDER}/.")
    state, why = browser_state(root)
    if state == "missing" and not options.must_run:
        report.finish("", skip=f"{why}, so the {len(tests)} files of {FOLDER}/ did not run. To install it: {INSTALL}.")
    if state != "ready":
        report.fail(f"{why}." if state == "missing" else f"Chromium is installed but did not start, twice: {why}")
        report.finish(f"{len(tests)} files of {FOLDER}/ could not run.")
    refresh_analysis_copy(report, root)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))   # so that being stopped also ends the browsers
    checked = run_all(report, root, tests, options)
    report.finish(f"{len(tests)} files in {FOLDER}/ opened the site in Chromium and checked {checked} things.", ok="All passed.")


if __name__ == "__main__":
    main()
