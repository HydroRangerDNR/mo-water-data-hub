"""privacy: private words in the values file, the notes or any published file fail, and are never repeated."""

import json
import os
import shutil
import subprocess
import textwrap
import unittest

from . import helpers

REAL_PRIVACY = (helpers.REPO / "pipeline/drawdown_values/privacy.py").is_file()
# A made-up staff name. Never a real one: real names are never typed into this repository.
NAME = "Zebulon Quarterfield"

# A stand-in for pipeline/drawdown_values/privacy.py with a known staff name, to test the part of the
# check that uses the names (the real module takes them from the workbook, which tests never have).
FAKE_PRIVACY = textwrap.dedent(f"""\
    import json, re
    from dataclasses import dataclass, field

    @dataclass
    class Terms:
        staff: list = field(default_factory=lambda: ["{NAME}", "{NAME.split()[1]}"])
        internal: list = field(default_factory=list)
        sources: list = field(default_factory=lambda: ["made-up reviewer line"])

    def load_terms(workbook=None, use_env_workbook=False):
        return Terms()

    def _any_of(terms):
        return r"(?<![\\w])(?:" + "|".join(re.escape(t) for t in terms) + r")(?![\\w])"

    def scan_values_file(path, terms=None):
        return []

    def scan_json(path, terms=None):
        return []

    def problems_in_text(text, terms=None):
        return []
    """)


@unittest.skipUnless(REAL_PRIVACY, "pipeline/drawdown_values/privacy.py is not in this repository")
class PrivacyWithTheRealModule(helpers.CheckCase):

    def test_clean_copy_passes(self):
        self.assertAnswer("privacy", "PASS", contains=["staff names and internal terms not checked here"])

    def test_basecamp_in_the_values_file(self):
        data = json.loads(self.read("site/drawdown/data/values/county_values.json"))
        data["rows"][0]["basis"] = "From Basecamp file 1234."
        self.write("site/drawdown/data/values/county_values.json", json.dumps(data))
        self.assertAnswer("privacy", "FAIL", contains=["county_values.json: rows[0].basis: holds the word Basecamp"])

    def test_per_well_row_in_the_values_file(self):
        data = json.loads(self.read("site/drawdown/data/values/county_values.json"))
        data["rows"][0]["pump_tests"] = [{"T": 120}]
        self.write("site/drawdown/data/values/county_values.json", json.dumps(data))
        self.assertAnswer("privacy", "FAIL", contains=["has a per-well key 'pump_tests'"])

    def test_wl_number_in_the_notes(self):
        self.write("site/drawdown/data/notes/notes.json", json.dumps({"notes": [{"id": "a", "text": "See MGS WL 12345."}]}))
        self.assertAnswer("privacy", "FAIL", contains=["notes.json: notes[0].text: holds an MGS WL number"])

    def test_street_address_in_published_county_values(self):
        self.write("site/drawdown/data/county_workbook.json", json.dumps({"rows": [{"basis": "Well at 600 E. County Rd. tested."}]}))
        self.assertAnswer("privacy", "FAIL", contains=["county_workbook.json: rows[0].basis: holds a street address"])

    def test_wl_number_in_the_reproduction_record(self):
        self.write("site/drawdown/data/values/reproduction.md", "# Reproduction\n\nRow from MGS WL 12345.\n")
        self.assertAnswer("privacy", "FAIL", contains=["reproduction.md: "])

    def test_street_address_in_the_reproduction_json(self):
        self.write("site/drawdown/data/values/reproduction.json", json.dumps({"differ": [{"why": "Well at 600 E. County Rd. tested."}]}))
        self.assertAnswer("privacy", "FAIL", contains=["reproduction.json: differ[0].why: holds a street address"])

    def test_per_well_key_in_notes_figures_is_listed_for_review(self):
        self.write("site/drawdown/data/notes/fig/column.json", json.dumps({"wells": [{"lat": 38.1, "lon": -94.2, "depth": 900}]}))
        self.assertAnswer("privacy", "PASS", contains=["for review (not failed): site/drawdown/data/notes/fig/column.json"])

    def test_missing_values_file(self):
        (self.root / "site/drawdown/data/values/county_values.json").unlink()
        self.assertAnswer("privacy", "FAIL", contains=["county_values.json is missing"])

    def test_internal_term_from_the_private_list(self):
        self.private_terms.write_text("Bluewater Project\n", encoding="utf-8")
        self.write("site/js/views/about.js", "const label = window.HubDraft.SITE; // the bluewater project\n")
        output = self.assertAnswer("privacy", "FAIL", contains=["site/js/views/about.js: holds a staff name or an internal term"])
        self.assertNotIn("luewater", output.replace("about.js", ""))

    def test_internal_term_from_the_github_setting(self):
        self.write("docs/HOW_TO_RUN.md", "# How to run\n\n## Start here\n\nAsk the Bluewater Project.\n")
        env = self.env(INTERNAL_TERMS="Bluewater Project\n", INTERNAL_TERMS_FILE=None)
        output = self.assertAnswer("privacy", "FAIL", env=env, contains=["docs/HOW_TO_RUN.md: holds a staff name or an internal term"])
        self.assertNotIn("Bluewater", output)


class PrivacyStaffNames(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("pipeline/drawdown_values/privacy.py", FAKE_PRIVACY)

    def test_clean_copy_passes(self):
        self.assertAnswer("privacy", "PASS", contains=["staff names and internal terms checked in"])

    def test_full_name_in_a_page(self):
        self.replace("site/report.html", "Back</a>", f"Back</a> <p>Reviewed by {NAME}</p>")
        output = self.assertAnswer("privacy", "FAIL", contains=["site/report.html: holds a staff name"])
        self.assertNotIn("Quarterfield", output)

    def test_surname_in_the_projects_own_text(self):
        self.write("site/drawdown/js/notes/notes.js", "export const credit = 'Values from Quarterfield';\n")
        self.assertAnswer("privacy", "FAIL", contains=["site/drawdown/js/notes/notes.js: holds a staff name"])

    def test_full_name_in_source_data_fails(self):
        self.write("site/data/dams.geojson", json.dumps({"features": [{"properties": {"owner": NAME}}]}))
        self.assertAnswer("privacy", "FAIL", contains=["site/data/dams.geojson: holds a staff name or an internal term"])

    def test_surname_alone_in_source_data_is_counted(self):
        self.write("site/data/dams.geojson", json.dumps({"features": [{"properties": {"name": "Quarterfield Lake Dam"}}]}))
        self.assertAnswer("privacy", "PASS", contains=["1 public source data files hold a word that is also a staff surname"])


# A made-up Missouri DNR state reference number (MO and eight digits), built here so this file never holds one whole.
REFERENCE = "MO" + "00" + "123456"
WELLS = "site/drawdown/data/wells/"
KINDS = ["domestic", "high_yield", "multi_family", "public_supply", "observation", "other"]
SOURCES = ["Missouri DNR certified wells", "Missouri DNR public drinking water wells", "Iowa DNR all wells"]
HUB = "site/data/water_wells/"


def hub_cell(*rows):
    """A made-up cell of the hub's well layer: rows of lat, lon, type, depth, water level, yield, year."""
    return json.dumps({"rows": [list(r) for r in rows]}, separators=(",", ":"))


def square(ids, lats, lons, kinds, names=None):
    """A made-up well square in the shipped column layout (data/wells/<row>_<col>.json)."""
    n = len(ids)
    return json.dumps({"id": ids, "lat": lats, "lon": lons, "kind": kinds, "depth_ft": [200] * n, "water_ft": [50] * n,
                       "yield_gpm": [10] * n, "casing_ft": [None] * n, "year": [2001] * n, "source": [0] * n,
                       "loc": [0] * n, "name": names or {}, "unit": [11] * n, "unit_how": [2] * n}, separators=(",", ":"))


class PrivacyPrivateWells(helpers.CheckCase):
    """No private well's state reference number, and no private well place finer than 3 decimals, in site/ or docs/."""

    def setUp(self):
        super().setUp()
        self.write("pipeline/drawdown_values/privacy.py", FAKE_PRIVACY)
        self.write(WELLS + "index.json", json.dumps({"kinds": KINDS, "sources": SOURCES}, indent=1))
        # A public supply well and an observation well keep their ids and full places; the home well is unkeyed and rounded.
        self.write(WELLS + "9_6.json", square(["PW10001", "USGS-380545094213501", "w9_6_1"], [38.01234, 38.0567, 38.012],
                                              [-94.29876, -94.2501, -94.299], [3, 4, 0], {"0": "Town PWS, well 1"}))

    def test_public_wells_kept_and_private_wells_unkeyed_pass(self):
        self.assertAnswer("privacy", "PASS", contains=["private well records checked in 1 well squares"])

    def test_reference_number_in_a_well_square(self):
        self.write(WELLS + "9_6.json", square(["PW10001", REFERENCE], [38.01234, 38.012], [-94.29876, -94.299], [3, 0]))
        output = self.assertAnswer("privacy", "FAIL", contains=[
            f"{WELLS}9_6.json: holds 1 Missouri DNR state well reference number",
            f"{WELLS}9_6.json: 1 private well record(s) keep a record id instead of an opaque id"])
        self.assertNotIn(REFERENCE, output)

    def test_private_well_place_with_four_decimals(self):
        self.write(WELLS + "9_6.json", square(["w9_6_1"], [38.0123], [-94.299], [0]))
        self.assertAnswer("privacy", "FAIL", contains=[f"{WELLS}9_6.json: 1 private well record(s) give a place with more "
                                                       "than 3 decimals"])

    def test_certified_copy_of_a_public_supply_well_is_private(self):
        # Kind public_supply with a certified-well id: the id is the owner key, so it must be unkeyed and rounded too.
        self.write(WELLS + "9_6.json", square(["IL121234567890"], [38.0123], [-94.2991], [3]))
        self.assertAnswer("privacy", "FAIL", contains=["keep a record id instead of an opaque id",
                                                       "give a place with more than 3 decimals"])

    def test_reference_number_in_a_recorded_case(self):
        self.write("site/drawdown/engine/tests/golden/cases.json",
                   json.dumps({"cases": [{"drought": {"wells": [{"id": REFERENCE, "label": "Home well, 0.3 mi E"}]}}]}))
        output = self.assertAnswer("privacy", "FAIL", contains=[
            "site/drawdown/engine/tests/golden/cases.json: holds 1 Missouri DNR state well reference number"])
        self.assertNotIn(REFERENCE, output)

    def test_reference_number_in_a_doc(self):
        self.write("docs/HOW_TO_RUN.md", f"# How to run\n\n## Start here\n\nThe well {REFERENCE} is near.\n")
        self.assertAnswer("privacy", "FAIL", contains=["docs/HOW_TO_RUN.md: holds 1 Missouri DNR state well reference number"])

    def test_private_well_record_with_a_fine_place_in_other_json(self):
        self.write("site/drawdown/data/notes/fig/near.json",
                   json.dumps({"wells": [{"id": "w9_6_1", "kind": "domestic", "lat": 38.0123, "lon": -94.2991, "depth_ft": 200}]}))
        self.assertAnswer("privacy", "FAIL", contains=["site/drawdown/data/notes/fig/near.json: 1 private well record(s) give "
                                                       "a place with more than 3 decimals (first at $.wells[0])"])

    def plant_hub(self, *rows):
        self.write(HUB + "index.json", json.dumps({"cell_degrees": 0.25}))
        self.write(HUB + "152_-380.json", hub_cell(*rows))

    def test_same_place_as_the_hub_layer_passes(self):
        # The square's home well (38.012, -94.299; 200 ft, water 50 ft, 10 gpm, 2001) is in the hub's layer at the same place.
        self.plant_hub((38.012, -94.299, "Domestic", 200, 50, 10, 2001))
        self.assertAnswer("privacy", "PASS", contains=["1 Plate 8 records match a well in the hub's well layer"])

    def test_place_that_differs_from_the_hub_layer_fails(self):
        # The same well, rounded the other way by the hub: side by side the two places pin it to a 0.00005 degree band.
        self.plant_hub((38.013, -94.299, "Domestic", 200, 50, 10, 2001))
        output = self.assertAnswer("privacy", "FAIL", contains=[
            f"{WELLS}9_6.json: 1 private well record(s) match one well in the hub's well layer ({HUB}) but give a "
            "different place", "make_public_wells.py"])
        self.assertNotIn("38.013", output)

    def test_hub_twins_at_one_place_count_as_one_well(self):
        # Two identical hub rows at one place say the same thing as one: the Plate 8 place must still be that place.
        self.plant_hub((38.013, -94.299, "Domestic", 200, 50, 10, 2001), (38.013, -94.299, "Domestic", 200, 50, 10, 2001))
        self.assertAnswer("privacy", "FAIL", contains=["but give a different place"])

    def test_no_single_match_in_the_hub_layer_passes(self):
        # Two hub wells with these measurements at two places (no one well to match), and one with other measurements.
        self.plant_hub((38.013, -94.299, "Domestic", 200, 50, 10, 2001), (38.011, -94.298, "Domestic", 200, 50, 10, 2001),
                       (38.012, -94.300, "Domestic", 210, 50, 10, 2001))
        self.assertAnswer("privacy", "PASS", contains=["0 Plate 8 records match a well in the hub's well layer"])

    def test_other_states_records_are_not_matched_to_the_hub_layer(self):
        # An Iowa record is not in the hub's Missouri layer, whatever its measurements.
        self.write(WELLS + "9_6.json", json.dumps({**json.loads(self.read(WELLS + "9_6.json")), "source": [1, 0, 2]}))
        self.plant_hub((38.013, -94.299, "Domestic", 200, 50, 10, 2001))
        self.assertAnswer("privacy", "PASS")

    def test_public_and_proposed_wells_with_fine_places_in_other_json_pass(self):
        self.write("site/drawdown/data/pumping/9_6.json",
                   json.dumps([{"id": "PW10001", "label": "Town PWS, well 1", "lat": 38.01234, "lon": -94.29876, "depth_ft": 900}]))
        self.write("site/drawdown/data/normal/index.json",
                   json.dumps({"wells": [{"id": "MO005-380545094213501", "lat": 38.0959, "lon": -94.3597, "depth_ft": 400}]}))
        self.write("site/drawdown/engine/tests/sites.json",
                   json.dumps({"sites": [{"id": "vernon", "lat": 38.0191, "lon": -94.2937, "depth_ft": 1050, "rate_gpd": 1000000}]}))
        self.assertAnswer("privacy", "PASS")


@unittest.skipUnless(shutil.which("git"), "git is not installed here")
class PrivacyInCommitsNotYetPushed(helpers.CheckCase):
    """A name removed in a later commit is still published by a push of the branch."""

    def setUp(self):
        super().setUp()
        self.write("pipeline/drawdown_values/privacy.py", FAKE_PRIVACY)
        self.genv = {**os.environ, "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "t@example.test",
                     "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "t@example.test"}
        self.git("init", "-q")
        # The stand-in module holds the made-up name (the real one never does), so it is kept out of the commits.
        (self.root / ".git/info/exclude").write_text("pipeline/drawdown_values/privacy.py\n", encoding="utf-8")
        self.commit("start")

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, check=True, capture_output=True, text=True, env=self.genv).stdout

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", message)

    def test_clean_history_passes(self):
        self.assertAnswer("privacy", "PASS", contains=["file versions and the messages of commits not yet on GitHub"])

    def test_name_removed_in_a_later_commit_still_fails(self):
        self.replace("site/report.html", "Back</a>", f"Back</a> <p>Reviewed by {NAME}</p>")
        self.commit("credit")
        self.replace("site/report.html", f"Back</a> <p>Reviewed by {NAME}</p>", "Back</a>")
        self.commit("take the credit out")
        output = self.assertAnswer("privacy", "FAIL", contains=["site/report.html (a version in a commit not yet on GitHub)",
                                                                "squash or rewrite those commits"])
        self.assertNotIn("Quarterfield", output)

    def test_name_in_a_developer_tool_that_is_not_published_on_the_site(self):
        self.write("site/drawdown/tools/sweep_notes.md", f"# Sweep notes\n\nAsked by {NAME}.\n")
        self.commit("notes")
        self.write("site/drawdown/tools/sweep_notes.md", "# Sweep notes\n")
        self.commit("notes without the name")
        self.assertAnswer("privacy", "FAIL", contains=["site/drawdown/tools/sweep_notes.md (a version in a commit"])

    def test_surname_alone_in_the_survey_tests_copy_of_source_data_passes(self):
        copy = "analysis/tests/fixtures/site/data/power_plants.geojson"
        self.write(copy, json.dumps({"features": [{"properties": {"name": "Quarterfield Energy Center"}}]}))
        self.commit("a saved copy of public data")
        self.assertAnswer("privacy", "PASS")
        self.write(copy, json.dumps({"features": [{"properties": {"name": NAME}}]}))
        self.commit("a full name in it")
        self.assertAnswer("privacy", "FAIL", contains=[copy, "holds a staff name or an internal term"])
        self.write("analysis/tests/fixtures/made_up.json", json.dumps({"note": "from Quarterfield"}))
        self.commit("a surname in a fixture that is not public data")
        self.assertAnswer("privacy", "FAIL", contains=["analysis/tests/fixtures/made_up.json"])

    def test_name_in_a_commit_message(self):
        self.commit(f"values from {NAME}'s workbook")
        output = self.assertAnswer("privacy", "FAIL", contains=["the message of commit", "reword it before pushing"])
        self.assertNotIn("Quarterfield", output)

    def test_private_well_records_removed_in_a_later_commit_still_fail(self):
        # A square with a reference number and a 4-decimal place, committed and then made public in a later commit.
        self.write(WELLS + "index.json", json.dumps({"kinds": KINDS, "sources": SOURCES}, indent=1))
        self.write(WELLS + "9_6.json", square([REFERENCE], [38.0123], [-94.2991], [0]))
        self.commit("well squares from the source")
        self.write(WELLS + "9_6.json", square(["w9_6_1"], [38.012], [-94.299], [0]))
        self.commit("well squares made public")
        output = self.assertAnswer("privacy", "FAIL", contains=[
            f"{WELLS}9_6.json (a version in a commit not yet on GitHub): 1 Missouri DNR state well reference number(s); "
            "1 private well record(s) keep a record id instead of an opaque id; 1 private well record(s) give a place "
            "with more than 3 decimals.", "squash or rewrite those commits first"])
        self.assertNotIn(REFERENCE, output)
        self.assertNotIn("38.0123", output)

    def test_reference_number_in_an_earlier_version_of_a_tool_fails_without_any_private_list(self):
        # Part 6 needs no names list: it runs even when the staff-name parts cannot.
        (self.root / "pipeline/drawdown_values/privacy.py").write_text(FAKE_PRIVACY.replace(
            f'["{NAME}", "{NAME.split()[1]}"]', "[]").replace('["made-up reviewer line"]', "[]"), encoding="utf-8")
        self.write("site/drawdown/tools/near.py", f"WELL = '{REFERENCE}'\n")
        self.commit("tool")
        self.write("site/drawdown/tools/near.py", "WELL = None\n")
        self.commit("tool without the number")
        output = self.assertAnswer("privacy", "FAIL", contains=[
            "site/drawdown/tools/near.py (a version in a commit not yet on GitHub): 1 Missouri DNR state well reference",
            "staff names and internal terms not checked here"])
        self.assertNotIn(REFERENCE, output)

    def test_squashed_history_passes(self):
        # The same two steps squashed into one commit: only the public squares are pushed.
        self.write(WELLS + "index.json", json.dumps({"kinds": KINDS, "sources": SOURCES}, indent=1))
        self.write(WELLS + "9_6.json", square(["w9_6_1"], [38.012], [-94.299], [0]))
        self.commit("well squares made public")
        self.assertAnswer("privacy", "PASS", contains=["well squares in"])

    def test_commits_already_on_a_remote_are_not_scanned_again(self):
        self.replace("site/report.html", "Back</a>", f"Back</a> <p>Reviewed by {NAME}</p>")
        self.commit("credit")
        self.replace("site/report.html", f"Back</a> <p>Reviewed by {NAME}</p>", "Back</a>")
        self.commit("take the credit out")
        remote = self.root.parent / (self.root.name + "-remote.git")
        self.addCleanup(shutil.rmtree, remote, True)
        subprocess.run(["git", "init", "-q", "--bare", str(remote)], check=True, capture_output=True)
        self.git("remote", "add", "origin", str(remote))
        self.git("push", "-q", "origin", "HEAD:refs/heads/main")
        self.git("fetch", "-q", "origin")
        self.assertAnswer("privacy", "PASS")
