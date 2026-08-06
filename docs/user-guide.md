# User guide

## Contents

- [Load a gallery dataset](#load-a-gallery-dataset)
- [Upload a CSV](#upload-a-csv)
- [Choose what the colours represent](#choose-what-the-colours-represent)
- [Inspect and filter regions](#inspect-and-filter-regions)
- [Navigate the brain](#navigate-the-brain)
- [Export results](#export-results)

## Load a gallery dataset

Open **Gallery**, then select a paper, disease, brain measure, and subgroup. The
information card identifies the statistical test and links to the original
article when its URL or DOI is known. Select **Load dataset** to display it.

The random-example control is useful when you only want to explore the
interface. Gallery datasets configure the relevant atlas, measure, and
statistical value automatically.

## Upload a CSV

Select the brain measure represented by the file, choose the CSV, and load it.
The application recognizes several common names for Cohen's d, t, F, and partial
correlation columns. See [Data format](data-format.md) for the complete list.

For thresholding, every row should contain the sample size in
`population_size`. Rows without it remain visible and produce a warning; the
application does not guess a value.

## Choose what the colours represent

Retrospective datasets can be viewed in five modes:

1. p-value
2. statistical test value
3. p-value uncertainty (standard deviation)
4. statistical test value uncertainty (standard deviation)
5. probability of a significance flip

Use the colour controls to select a palette or set custom endpoint colours.
Adjust the displayed range when you need the same scale across several views.

## Inspect and filter regions

Select a brain region to see its name, value, threshold status, and available
uncertainty information. The data summary reports how many regions are present
and how many are significant.

Datasets that report only a few regions still show the complete brain. Regions
without a reported value use the missing-data appearance rather than
disappearing.

The NPVR control masks values below the estimated numerical noise floor. It is
applied to uploaded effect sizes and test statistics, not to retrospective
significance-flip probabilities that have already been derived.

## Navigate the brain

Switch between cortical and subcortical views as needed. Orbit, trackball, fly,
and map controls are available, along with light and dark themes. A WebGL-capable
modern browser is required.

## Export results

Processed values can be downloaded as CSV or JSON. Exports include the selected
atlas, measure, statistic, and threshold state.
