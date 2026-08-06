#!/usr/bin/env python3
"""
Regenerate data/desikan/navr_*.csv from the authoritative NPVR reference
tables in the livingpark-numerical-variability data repo.

The old NAVR_corrected/correction/population_size columns in these files
were derived from the fixed PPMI/LivingPark reference-cohort size and are no
longer used: brain_render now computes the noise-floor threshold live, using
each uploaded/gallery dataset's own population_size (see js/formulas.js).
The regenerated files carry only the reference NAVR/NPVR ratio itself.

Usage:
  python3 data/regenerate_navr_reference.py \
      --source ~/Work/livingpark-numerical-variability/freesurfer-fuzzy/results/npvr/csv_all \
      --out data/desikan
"""
import argparse
import csv
import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ATLAS_JSON = REPO_ROOT / "data" / "atlases" / "desikan.json"

METRIC_SOURCE_FILES = {
    "thickness": "npvr_hc-pd_baseline_thickness.csv",
    "area": "npvr_hc-pd_baseline_area.csv",
    "volume": "npvr_hc-pd_baseline_volume.csv",
}
SUBCORTICAL_SOURCE_FILE = "npvr_hc-pd_baseline_subcortical_volume.csv"


def load_atlas_regions():
    """Bare region names (no lh_/rh_ prefix) allowed for cortical/subcortical."""
    with open(ATLAS_JSON) as f:
        atlas = json.load(f)
    cortical = sorted({
        name.split("_", 1)[1] for name in atlas["cortical"]
    })
    subcortical = sorted(set(atlas["subcortical"]))
    return cortical, subcortical


def regenerate_cortical(source_dir, metric, cortical_regions, out_path):
    src = source_dir / METRIC_SOURCE_FILES[metric]
    with open(src, newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["region"] in cortical_regions]

    rows.sort(key=lambda r: (r["region"], r["hemisphere"]))
    with open(out_path, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["region", "hemisphere", "NAVR"])
        writer.writeheader()
        for r in rows:
            writer.writerow({
                "region": r["region"],
                "hemisphere": r["hemisphere"],
                "NAVR": r["NPVR"],
            })
    return len(rows)


def regenerate_subcortical(source_dir, subcortical_regions, out_path):
    src = source_dir / SUBCORTICAL_SOURCE_FILE
    with open(src, newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["region"] in subcortical_regions]

    rows.sort(key=lambda r: r["region"])
    with open(out_path, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["region", "NAVR"])
        writer.writeheader()
        for r in rows:
            writer.writerow({"region": r["region"], "NAVR": r["NPVR"]})
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source", required=True,
        help="Path to the livingpark-numerical-variability results/npvr/csv_all directory",
    )
    parser.add_argument(
        "--out", default=str(REPO_ROOT / "data" / "desikan"),
        help="Output directory (default: data/desikan)",
    )
    args = parser.parse_args()

    source_dir = Path(args.source).expanduser()
    out_dir = Path(args.out).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)

    cortical_regions, subcortical_regions = load_atlas_regions()

    for metric in METRIC_SOURCE_FILES:
        out_path = out_dir / f"navr_cortical_{metric}.csv"
        n = regenerate_cortical(source_dir, metric, cortical_regions, out_path)
        expected = len(cortical_regions) * 2
        print(f"{out_path}: {n} rows (expected {expected})")
        if n != expected:
            print(f"  WARNING: row count mismatch for {metric}", file=sys.stderr)

    out_path = out_dir / "navr_subcortical_volume.csv"
    n = regenerate_subcortical(source_dir, subcortical_regions, out_path)
    expected = len(subcortical_regions)
    print(f"{out_path}: {n} rows (expected {expected})")
    if n != expected:
        print("  WARNING: row count mismatch for subcortical_volume", file=sys.stderr)


if __name__ == "__main__":
    main()
