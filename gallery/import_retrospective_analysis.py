#!/usr/bin/env python3
"""Convert the paper's retrospective uncertainty tables into gallery datasets.

The source tables contain the probability that a result remains significant.
For visualization we convert that to the probability that its original binary
significance decision flips:

  significant result     -> 1 - P(significant)
  non-significant result -> P(significant)

Only rows that map to the Desikan cortical/subcortical atlas are emitted. When
a published value is bilateral, it is assigned to both hemispheres.
"""

import argparse
import csv
import hashlib
import json
import math
import re
from collections import defaultdict
from pathlib import Path


HERE = Path(__file__).resolve().parent
ATLAS_FILE = HERE.parent / "data" / "atlases" / "desikan.json"
DEFAULT_SOURCE = HERE / "parkinson"
CONTEXT_FIELDS = (
    "study",
    "analysis",
    "group",
    "comparison",
    "groups",
    "version",
    "clinical_measure",
    "score_name",
    "test",
)

ARTICLE_URLS = {
    "Chagas_2017": "https://www.sciencedirect.com/science/article/pii/S0022395616301881",
    "Garcia-Diaz_2014": "https://www.sciencedirect.com/science/article/pii/S1353802014003836",
    "Gerrits_2016": "https://pubmed.ncbi.nlm.nih.gov/26919667/",
    "Hanganu_2014": "https://pubmed.ncbi.nlm.nih.gov/24613932/",
    "Lewis_2015": "https://link.springer.com/article/10.1007/s00415-015-7929-7",
    "Li_2022": "https://www.nature.com/articles/s41531-022-00435-3",
    "Mak_2014": "https://pmc.ncbi.nlm.nih.gov/articles/PMC7965324/",
    "Pellicano_2015": "https://link.springer.com/article/10.1007/s00415-015-7892-3",
    "Radziunas_2018": "https://link.springer.com/article/10.1186/s12883-018-1092-6",
    "Sokolowski_2024_1": "https://www.biorxiv.org/content/10.1101/2024.11.11.623071v1",
    "Sokolowski_2024_2": "https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0295069",
    "Wilson_2018": "https://www.sciencedirect.com/science/article/pii/S0022510X19300206",
    "Yang_2024": "https://www.nature.com/articles/s41598-024-58187-4",
}


def slug(value):
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()
    if len(value) <= 96:
        return value or "all-results"
    digest = hashlib.sha1(value.encode()).hexdigest()[:8]
    return f"{value[:87].rstrip('-')}-{digest}"


def metric_name(value):
    normalized = value.strip().lower()
    if normalized.startswith("cortical "):
        normalized = normalized.removeprefix("cortical ")
    return {
        "thickness": "thickness",
        "area": "area",
        "volume": "volume",
        "subcortical volume": "subcortical_volume",
        "subcortical_volume": "subcortical_volume",
    }.get(normalized)


def optional_float(value, default=None):
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) else default
    except (TypeError, ValueError):
        return default


def optional_bool(value):
    if isinstance(value, bool):
        return value
    normalized = str(value).strip().lower()
    if normalized in {"true", "1", "yes"}:
        return True
    if normalized in {"false", "0", "no"}:
        return False
    return None


def structure_mapper(atlas):
    cortical = set(atlas["cortical"])
    subcortical = set(atlas["subcortical"])
    cortical_by_suffix = defaultdict(list)
    subcortical_by_suffix = defaultdict(list)
    for name in cortical:
        cortical_by_suffix[name[3:].lower()].append(name)
    for name in subcortical:
        suffix = name.split("-", 1)[1].lower().replace("-proper", "")
        subcortical_by_suffix[suffix].append(name)

    def map_structure(row, metric):
        raw = str(row.get("region", "")).strip()
        if not raw:
            return []
        normalized = raw.replace("lh-", "lh_").replace("rh-", "rh_")
        normalized = normalized.replace("L_", "lh_").replace("R_", "rh_")
        if normalized in cortical or normalized in subcortical:
            return [normalized]

        hemi = str(row.get("hemisphere", "")).strip().lower()
        if metric == "subcortical_volume":
            key = raw.lower().replace("left-", "").replace("right-", "")
            key = key.replace("_", "-").replace("-proper", "")
            candidates = subcortical_by_suffix.get(key, [])
            if hemi in {"lh", "l", "left"}:
                candidates = [name for name in candidates if name.startswith("Left-")]
            elif hemi in {"rh", "r", "right"}:
                candidates = [name for name in candidates if name.startswith("Right-")]
            return sorted(candidates)

        key = raw.lower().replace("lh-", "").replace("rh-", "")
        key = key.replace("lh_", "").replace("rh_", "")
        key = re.sub(r"[ _-]+", "", key)
        candidates = []
        for suffix, names in cortical_by_suffix.items():
            if re.sub(r"[ _-]+", "", suffix) == key:
                candidates.extend(names)
        if hemi in {"lh", "l", "left"} or raw.lower().startswith(("lh-", "lh_")):
            candidates = [name for name in candidates if name.startswith("lh_")]
        elif hemi in {"rh", "r", "right"} or raw.lower().startswith(("rh-", "rh_")):
            candidates = [name for name in candidates if name.startswith("rh_")]
        return sorted(candidates)

    return map_structure


def context_for(row):
    parts = []
    for field in CONTEXT_FIELDS:
        value = str(row.get(field, "")).strip()
        if value:
            parts.append(value)
    return " - ".join(dict.fromkeys(parts)) or "all results"


def p_value_for(row):
    if str(row.get("version", "")).strip().lower() == "adjusted":
        return optional_float(row.get("adjusted_p_value"), optional_float(row.get("p_value")))
    return optional_float(row.get("p_value"), optional_float(row.get("p")))


def statistic_value_for(row):
    """Return the test statistic associated with the row's reported p-value."""
    direct = optional_float(row.get("statistic_value"))
    if direct is not None:
        return direct

    test = str(row.get("test", "")).strip().upper()
    version = str(row.get("version", "")).strip().lower()
    candidates = []
    if test == "F":
        if version:
            candidates.append(f"{version}_F")
        candidates.extend(["F", "adjusted_F", "univariate_F"])
    elif test == "T":
        candidates.append("t")
    elif test == "R":
        candidates.append("r")

    for column in candidates:
        value = optional_float(row.get(column))
        if value is not None:
            return value
    return None


def statistic_std_for(row):
    test = str(row.get("test", "")).strip().lower()
    test_columns = [f"std_{test}", f"std_{test.upper()}"] if test else []
    for column in ("std_statistic", *test_columns):
        value = optional_float(row.get(column)) if column else None
        if value is not None:
            return value
    return None


def convert_row(row, structures):
    probability_significant = optional_float(row.get("proba_significant"))
    if probability_significant is None:
        return None
    alpha = optional_float(row.get("alpha"), 0.05)
    p_value = p_value_for(row)
    significant = optional_bool(row.get("significant"))
    if significant is None and p_value is not None:
        significant = p_value <= alpha
    if significant is None:
        return None
    flip_probability = 1 - probability_significant if significant else probability_significant
    flip_probability = min(1.0, max(0.0, flip_probability))
    statistic_value = statistic_value_for(row)
    statistic_std = statistic_std_for(row)
    common = {
        "flip_probability": flip_probability,
        "p": "" if p_value is None else p_value,
        "statistic_value": "" if statistic_value is None else statistic_value,
        "alpha": alpha,
        "std_p": row.get("std_p", ""),
        "std_statistic": "" if statistic_std is None else statistic_std,
        "probability_significant": probability_significant,
        "originally_significant": significant,
        "population_size": row.get("sample_size", ""),
        "source_test": row.get("test", ""),
        "source_analysis": row.get("analysis", row.get("study", "")),
        "source_group": row.get("group", row.get("comparison", row.get("groups", ""))),
    }
    return [{"Structure": structure, **common} for structure in structures]


def partition_without_duplicate_structures(items):
    partitions = []
    for records in items:
        structures = {record["Structure"] for record in records}
        for partition in partitions:
            occupied = {record["Structure"] for group in partition for record in group}
            if structures.isdisjoint(occupied):
                partition.append(records)
                break
        else:
            partitions.append([records])
    return partitions


def write_dataset(path, partition):
    fieldnames = [
        "Structure", "flip_probability", "p", "statistic_value", "alpha", "std_p", "std_statistic",
        "probability_significant", "originally_significant", "population_size",
        "source_test", "source_analysis", "source_group",
    ]
    with path.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        for records in partition:
            writer.writerows(records)


def import_study(study_dir, mapper):
    source = study_dir / "uncertainty.csv"
    if not source.exists() or study_dir.name == "Current":
        return None

    metadata_file = study_dir / "paper.json"
    if metadata_file.exists():
        metadata = json.loads(metadata_file.read_text())
        metadata.update({
            "value": "Significance-flip probability",
            "statistic_type": "flip_probability",
            "analysis": "Retrospective analysis from livingpark-numerical-variability-paper",
        })
        if not metadata.get("url"):
            metadata["url"] = ARTICLE_URLS.get(study_dir.name, "")
        metadata_file.write_text(json.dumps(metadata, indent=2) + "\n")

    with source.open(newline="") as stream:
        rows = list(csv.DictReader(stream))

    grouped = defaultdict(list)
    skipped = []
    for index, row in enumerate(rows, start=2):
        metric = metric_name(row.get("metric", ""))
        if not metric:
            skipped.append({"line": index, "reason": "unsupported metric", "region": row.get("region", "")})
            continue
        structures = mapper(row, metric)
        if not structures:
            skipped.append({"line": index, "reason": "region not in Desikan atlas", "region": row.get("region", "")})
            continue
        converted = convert_row(row, structures)
        if not converted:
            skipped.append({"line": index, "reason": "missing probability/significance", "region": row.get("region", "")})
            continue
        grouped[(metric, context_for(row))].append(converted)

    output_files = []
    mapped_source_rows = 0
    emitted_atlas_values = 0
    for (metric, context), items in sorted(grouped.items()):
        mapped_source_rows += len(items)
        partitions = partition_without_duplicate_structures(items)
        for number, partition in enumerate(partitions, start=1):
            suffix = f"{context} - set {number}" if len(partitions) > 1 else context
            filename = f"parkinson_{metric}_retrospective-{slug(suffix)}_thresholded.csv"
            write_dataset(study_dir / filename, partition)
            output_files.append(filename)
            emitted_atlas_values += sum(len(records) for records in partition)

    return {
        "study": study_dir.name,
        "source_rows": len(rows),
        "mapped_source_rows": mapped_source_rows,
        "emitted_atlas_values": emitted_atlas_values,
        "skipped_rows": len(skipped),
        "datasets": len(output_files),
        "files": output_files,
        "skipped": skipped,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--manifest", type=Path, default=HERE / "retrospective_manifest.json")
    args = parser.parse_args()

    atlas = json.loads(ATLAS_FILE.read_text())
    mapper = structure_mapper(atlas)
    results = []
    for study_dir in sorted(path for path in args.source.iterdir() if path.is_dir()):
        result = import_study(study_dir, mapper)
        if result:
            results.append(result)

    manifest = {
        "source": "livingpark-numerical-variability/freesurfer-fuzzy/notebooks/papers_data/parkinson",
        "definition": "flip_probability = 1-P(significant) for originally significant results, otherwise P(significant)",
        "studies": results,
        "totals": {
            "studies": len(results),
            "source_rows": sum(result["source_rows"] for result in results),
            "mapped_source_rows": sum(result["mapped_source_rows"] for result in results),
            "emitted_atlas_values": sum(result["emitted_atlas_values"] for result in results),
            "skipped_rows": sum(result["skipped_rows"] for result in results),
            "datasets": sum(result["datasets"] for result in results),
        },
    }
    args.manifest.write_text(json.dumps(manifest, indent=2) + "\n")
    totals = manifest["totals"]
    print(
        f"Imported {totals['mapped_source_rows']}/{totals['source_rows']} rows "
        f"from {totals['studies']} studies as {totals['emitted_atlas_values']} atlas values "
        f"in {totals['datasets']} gallery datasets"
    )


if __name__ == "__main__":
    main()
