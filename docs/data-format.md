# Data format and gallery data

## Contents

- [Required fields](#required-fields)
- [Recognized statistic columns](#recognized-statistic-columns)
- [Optional fields](#optional-fields)
- [Region names](#region-names)
- [Add a gallery dataset](#add-a-gallery-dataset)
- [Import the retrospective analysis](#import-the-retrospective-analysis)
- [Brain meshes](#brain-meshes)

## Required fields

Each CSV row needs a `Structure` and a supported statistic column.
`population_size` is also required when NPVR thresholding will be used.

```csv
Structure,Cohen_d,population_size
lh_bankssts,1.5,100
rh_bankssts,-0.8,100
Left-Hippocampus,-1.8,100
```

## Recognized statistic columns

| Statistic | Column names |
| --- | --- |
| Significance-flip probability | `flip_probability` |
| Cohen's d | `Cohen_d`, `d_icv`, `Cohen_d_thresholded`, `d_icv_thresholded` |
| Two-sample t | `t`, `t_value`, `t_stat` |
| ANCOVA F | `F`, `F_value`, `F_stat` |
| Partial correlation | `partial_r`, `r_partial`, `pcorr` |

A gallery metadata file may set `statistic_type` to `flip_probability`,
`cohen_d`, `t`, `F`, or `partial_r` instead of relying on column detection.

## Optional fields

- `n_patients` and `n_controls`: sample-size breakdown
- `df` and `df2`: degrees of freedom used by t/F significance calculations
- `pobs` or `p`: uncorrected p-value
- `statistic_value`: original test value in retrospective datasets
- `std_p`: numerical standard deviation of the p-value
- `std_statistic`: numerical standard deviation of the test value
- `alpha`: significance level
- `source_test`, `source_analysis`, `source_group`: provenance shown in the UI

The significance-flip model expects an uncorrected p-value. Do not substitute an
FDR or other multiple-comparison-corrected value.

## Region names

FreeSurfer and common ENIGMA forms are normalized automatically. Examples:

| Input | Normalized region |
| --- | --- |
| `L_bankssts` | `lh_bankssts` |
| `R_bankssts` | `rh_bankssts` |
| `Laccumb` | `Left-Accumbens-area` |
| `Rhippo` | `Right-Hippocampus` |

Cortical names can use `lh_`, `rh_`, `L_`, or `R_`. Subcortical names can use
`Left-`, `Right-`, or the supported abbreviated ENIGMA names.

## Add a gallery dataset

Add an entry to `gallery/index.json`:

```json
{
  "paper": "Smith_2024",
  "disease": "Depression",
  "metric": "thickness",
  "subgroup": "adults",
  "file": "Smith_2024/depression_thickness_adults.csv",
  "description": "Smith_2024/depression_thickness_adults.json"
}
```

The description is optional. It supplies readable paper information and a link
or citation:

```json
{
  "title": "Cortical thickness in major depression",
  "authors": "Smith et al.",
  "year": "2024",
  "journal": "NeuroImage",
  "url": "https://doi.org/10.xxxx/example",
  "doi": "10.xxxx/example",
  "bibtex": "@article{smith2024, ...}",
  "statistic_type": "cohen_d"
}
```

Run `python3 gallery/build_index.py` after adding or removing gallery files.

## Import the retrospective analysis

The gallery contains the retrospective article analysis produced in
`livingpark-numerical-variability`. It retains the reported p-value and test
value, their numerical standard deviations when available, alpha, sample size,
test name, and analysis group.

Regenerate these entries with:

```bash
python3 gallery/import_retrospective_analysis.py
```

Mapping coverage and excluded rows are recorded in
`gallery/retrospective_manifest.json`.

## Brain meshes

The checked-in OBJ meshes come from
[Brain for Blender](https://brainder.org/research/brain-for-blender/). Cortical
meshes are grouped by atlas under `meshes/cortical/`; shared subcortical meshes
are under `meshes/subcortical/`.

OBJ is the best-supported format. PLY loading is available but may be less
reliable across browser and WebGL implementations.
