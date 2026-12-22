"""
Refresh the fallback copy of the streamgage flow statistics.

After a good build of site/data/gage_statistics.json, run from the top
folder of the repository:
    python -m pipeline.save_reference_copies

It copies the published statistics into pipeline/reference/gage_statistics.json.
On a night when the USGS statistics service does not answer, each gage it
could not be asked about takes its entry from that copy (see
pipeline/sources/gage_statistics.py). Commit the refreshed copy.
"""

from pipeline.sources import gage_statistics

if __name__ == "__main__":
    gage_statistics.save_reference_copy()
