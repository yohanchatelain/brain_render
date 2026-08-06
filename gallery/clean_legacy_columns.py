#!/usr/bin/env python3
"""
Strip legacy NAVR_II / NAVR_corrected_II / population_size_livingpark columns
from gallery *_thresholded.csv files.

These columns' generating formula could not be found in either the paper
repo (livingpark-numerical-variability-paper) or the data repo
(livingpark-numerical-variability) - not in git history, not in any
notebook/script in either. brain_render never reads them (only
Structure/effect-size-column/population_size/n_patients/n_controls are
parsed - see js/data-processing.js), so this is a cosmetic cleanup, not a
functional change. NAVR/NAVR_corrected/correction/population_size (the
study's own) are kept: they're harmless provenance/audit columns computed
with the documented, primary formula.

Usage:
  python3 gallery/clean_legacy_columns.py
"""
import csv
import glob
import os

DROP_COLUMNS = {"NAVR_II", "NAVR_corrected_II", "population_size_livingpark"}
GALLERY_DIR = os.path.dirname(__file__)


def clean_file(path):
    with open(path, newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = [c for c in reader.fieldnames if c not in DROP_COLUMNS]
        dropped = [c for c in reader.fieldnames if c in DROP_COLUMNS]
        rows = list(reader)

    if not dropped:
        return False

    with open(path, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    return True


def main():
    pattern = os.path.join(GALLERY_DIR, "**", "*_thresholded.csv")
    changed = 0
    total = 0
    for path in sorted(glob.glob(pattern, recursive=True)):
        total += 1
        if clean_file(path):
            changed += 1
    print(f"Cleaned {changed}/{total} gallery CSV files")


if __name__ == "__main__":
    main()
