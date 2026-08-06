# Numerical variability Visualiser

[![Open visualiser](https://img.shields.io/badge/Website-Open_visualiser-1769aa)](https://yohanchatelain.github.io/brain_render/)
[![Read the paper](https://img.shields.io/badge/Paper-Read_PDF-b31b1b)](https://yohanchatelain.github.io/livingpark-numerical-variabiliy-paper/paper-full.pdf)
[![Data and analysis](https://img.shields.io/badge/Data_and_analysis-GitHub-24292f?logo=github)](https://github.com/yohanchatelain/livingpark-numerical-variability)

Explore how numerical variability affects reported neuroimaging results. The
visualiser maps values onto cortical and subcortical brain regions and includes
the retrospective analyses from the LivingPark numerical variability study.

[Open the visualiser](https://yohanchatelain.github.io/brain_render/)

## What you can inspect

- p-values and statistical test values
- uncertainty in either value
- the probability that numerical variability changes a significance decision
- Cohen's d, t, F, and partial-correlation results
- cortical and subcortical regions in an interactive 3D view

The gallery provides ready-to-use examples from published studies, with a link
to the original article when one is available. You can also upload a CSV, change
the colour map, inspect individual regions, apply the NPVR noise-floor filter,
and export the processed values.

## Use your own data

A minimal Cohen's d file looks like this:

```csv
Structure,Cohen_d,population_size
lh_bankssts,1.5,100
rh_bankssts,-0.8,100
Left-Hippocampus,-1.8,100
```

`population_size` is required for NPVR thresholding. Other supported statistics
and optional uncertainty fields are described in the
[data format guide](docs/data-format.md).

## Run locally

This is a static site; it has no build step.

```bash
git clone https://github.com/yohanchatelain/brain_render.git
cd brain_render
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Documentation

The [documentation index](docs/README.md) covers:

- [using the visualiser](docs/user-guide.md)
- [CSV fields and gallery data](docs/data-format.md)
- [NPVR thresholding and significance-flip probability](docs/methods.md)
- [development, testing, and deployment](docs/development.md)

## Related work

- [Paper and manuscript source](https://github.com/yohanchatelain/livingpark-numerical-variabiliy-paper)
- [Data and analysis code](https://github.com/yohanchatelain/livingpark-numerical-variability)
- [Archived release (DOI: 10.5281/zenodo.18028947)](https://doi.org/10.5281/zenodo.18028947)
