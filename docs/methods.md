# Methods

## Contents

- [NPVR](#npvr)
- [Noise-floor thresholds](#noise-floor-thresholds)
- [Significance-flip probability](#significance-flip-probability)
- [Reference values](#reference-values)
- [Limitations](#limitations)

## NPVR

The numerical-population variability ratio (NPVR) compares numerical variation
from the image-processing pipeline with variation between people:

`NPVR = numerical standard deviation / population standard deviation`

Earlier work called this quantity NAVR. Some internal file and column names
retain `navr` for compatibility.

NPVR supplies a region-specific numerical noise floor. An observed value below
that floor cannot be distinguished from variation introduced by the processing
pipeline under this model.

## Noise-floor thresholds

The threshold uses the reference NPVR for a region and the sample size of the
dataset being viewed.

| Statistic | Threshold |
| --- | --- |
| Cohen's d | `2 / sqrt(population_size) * NPVR` |
| Two-sample t | `NPVR` |
| ANCOVA F | `NPVR²` |
| Partial correlation r | `NPVR * sqrt((1 - r²) / (population_size - 1))` |

The partial-correlation expression is a lower-bound estimate. If a row has no
`population_size`, it is left unthresholded and a warning is shown.

## Significance-flip probability

When an uncorrected p-value is present, the region information estimates the
probability that numerical variation changes the result's significance status.
This can represent either a false positive or a false negative relative to the
reported decision.

The calculation models uncertainty in the p-value with a beta distribution. For
Cohen's d, the application first converts the effect size using the exact
two-sample relation:

`t = d / sqrt(1/n1 + 1/n2)`

Retrospective gallery datasets contain already-computed flip probabilities from
the analysis repository. The visualiser displays those values directly and does
not apply a second NPVR threshold to them.

## Reference values

Reference NPVR values are stored in `data/{atlas}/navr_*.csv`. They were derived
from the LivingPark/PPMI numerical-variability analysis. To refresh the Desikan
reference files from a newer analysis run, use:

```bash
python3 data/regenerate_navr_reference.py
```

## Limitations

- Reference NPVR maps are currently available for the Desikan-Killiany atlas;
  Destrieux and DKT views do not yet have equivalent reference files.
- Three-dimensional region selection is mouse-driven.
- The visualiser shows one dataset at a time and does not perform a new
  meta-analysis across gallery entries.

For derivations and research context, read the
[paper](https://yohanchatelain.github.io/livingpark-numerical-variabiliy-paper/paper-full.pdf).
