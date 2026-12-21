"""Small shared checks used by every source's test file."""

import json
from datetime import datetime, timezone

from pipeline.common import DATA_DIR


def load(filename):
    """Open a data file from site/data/."""
    with open(DATA_DIR / filename, encoding="utf-8") as f:
        return json.load(f)


def age_days(document):
    """Days since the file's own metadata says it was retrieved."""
    retrieved = datetime.strptime(document["metadata"]["retrieved_utc"], "%Y-%m-%dT%H:%M:%SZ")
    return (datetime.now(timezone.utc) - retrieved.replace(tzinfo=timezone.utc)).total_seconds() / 86400


# Words that must never appear as a field name in published well or
# facility data (owner names, addresses, contacts).
FORBIDDEN_FIELD_WORDS = ("owner", "addr", "street", "zip", "phone", "email", "contact",
                         "driller", "business", "first", "last", "fn", "ln")
