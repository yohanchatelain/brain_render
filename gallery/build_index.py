import os
import csv
import json
import re
from pathlib import Path


STATISTICAL_TEST_LABELS = {
    "F": "F-test",
    "T": "t-test",
    "R": "Correlation (r)",
}


def read_statistical_test(csv_path):
    """Read retrospective test metadata embedded in a generated CSV."""
    try:
        with open(csv_path, newline="", encoding="utf-8") as csv_file:
            first_row = next(csv.DictReader(csv_file), None)
    except (OSError, csv.Error):
        return None

    if not first_row:
        return None

    source_test = str(first_row.get("source_test", "")).strip()
    return STATISTICAL_TEST_LABELS.get(source_test.upper(), source_test or None)

GALLERY_DIR = os.path.join(os.path.dirname(__file__), '.')
INDEX_FILE = os.path.join(GALLERY_DIR, 'index.json')

def assert_is_metric(metric):
    valid_metrics = ['thickness', 'volume', 'area', 'subcortical_volume']
    if metric not in valid_metrics:
        raise ValueError(f"Invalid metric: {metric}. Valid metrics are: {valid_metrics}")
    return metric

def scan_gallery(directory):
  pattern = re.compile(
    r'^(?P<disease>[^_]+)_(?P<metric>thickness|area|volume|subcortical_volume)_(?P<subgroup>.+)_thresholded\.csv$'
  )
  index = []
  for root, dirs, files in os.walk(directory):
    for file in files:
      if file.endswith('.csv'):
        match = pattern.match(file)
        if match:
          rel_dir = os.path.relpath(root, GALLERY_DIR)
          rel_file = os.path.join(rel_dir, file) if rel_dir != '.' else file
          desc_file = rel_file.replace('.csv', '.json').replace('_thresholded', '')
          paper_metadata = os.path.join(root, 'paper.json')
          is_retrospective = os.path.isfile(paper_metadata)
          entry = {
            "paper": os.path.basename(root) if is_retrospective else rel_file.split(os.sep)[0],
            "file": Path(rel_file).as_posix(),
            "description": Path(os.path.relpath(paper_metadata, GALLERY_DIR)).as_posix()
              if is_retrospective else Path(desc_file).as_posix(),
            "disease": match.group("disease"),
            "metric": assert_is_metric(match.group("metric")),
            "subgroup": match.group("subgroup")
          }
          if is_retrospective:
            statistical_test = read_statistical_test(os.path.join(root, file))
            if statistical_test:
              entry["statistical_test"] = statistical_test
          index.append(entry)
  return sorted(index, key=lambda x: x["file"])

if __name__ == "__main__":
  images = scan_gallery(GALLERY_DIR)
  with open(INDEX_FILE, 'w') as f:
    json.dump(images, f, indent=2)
  print(f"Indexed {len(images)} images to {INDEX_FILE}")
