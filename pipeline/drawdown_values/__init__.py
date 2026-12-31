"""
The drawdown values pipeline: reads the DNR county workbook (reviewed by
Missouri Geological Survey staff), applies rules A to I, and writes the
versioned values file site/drawdown/data/values/county_values.json with the
source cell of every number. See ARCHITECTURE.md and docs/METHODS_DRAWDOWN.md.

The workbook itself is never committed. Give its path with the
MGS_WORKBOOK environment variable or the --workbook option.
"""
