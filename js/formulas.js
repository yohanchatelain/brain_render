/**
 * Pure, DOM-free statistical logic: NPVR/NAVR noise-floor thresholds for four
 * statistic families (Cohen's d, two-sample t, ANCOVA F, partial correlation),
 * the paper's Beta-distribution significance-flip model, and detection of
 * precomputed retrospective flip probabilities.
 *
 * Every export here is a pure function (no DOM, no global state) so it can be
 * loaded identically by the browser (`<script type="module">`) and by Node's
 * built-in test runner (`node --test`, via `"type": "module"` in package.json).
 *
 * Formulas are from ~/Work/livingpark-numerical-variability-paper (methods.tex
 * Table 1 / main.tex). See README.md's "Statistical model" section for the
 * plain-language summary.
 */

// =============================================================================
// STATISTIC-TYPE DETECTION
// =============================================================================

export const STATISTIC_TYPES = Object.freeze({
  FLIP_PROBABILITY: 'flip_probability',
  COHEN_D: 'cohen_d',
  T: 't',
  F: 'F',
  PARTIAL_R: 'partial_r',
});

export const STATISTIC_LABELS = Object.freeze({
  [STATISTIC_TYPES.FLIP_PROBABILITY]: 'Significance-flip probability',
  [STATISTIC_TYPES.COHEN_D]: "Cohen's d",
  [STATISTIC_TYPES.T]: 'Two-sample t',
  [STATISTIC_TYPES.F]: 'ANCOVA F',
  [STATISTIC_TYPES.PARTIAL_R]: 'Partial correlation r',
});

const POPULATION_SIZE_THRESHOLD_TYPES = new Set([
  STATISTIC_TYPES.COHEN_D,
  STATISTIC_TYPES.PARTIAL_R,
]);

/** Whether this statistic's NPVR threshold formula requires population_size. */
export function thresholdRequiresPopulationSize(statisticType) {
  return POPULATION_SIZE_THRESHOLD_TYPES.has(statisticType);
}

// Column names recognized for each statistic type. Cohen's d columns are
// checked last: they're the historical fallback every existing dataset
// already matches, so a row that also carries a t/F/r column should detect
// as that more specific type instead.
export const STATISTIC_COLUMNS = Object.freeze({
  [STATISTIC_TYPES.FLIP_PROBABILITY]: ['flip_probability'],
  [STATISTIC_TYPES.T]: ['t', 't_value', 't_stat'],
  [STATISTIC_TYPES.F]: ['F', 'F_value', 'F_stat'],
  [STATISTIC_TYPES.PARTIAL_R]: ['partial_r', 'r_partial', 'pcorr'],
  [STATISTIC_TYPES.COHEN_D]: ['Cohen_d', 'd_icv', 'Cohen_d_thresholded', 'd_icv_thresholded'],
});

const DETECTION_PRIORITY = [
  STATISTIC_TYPES.FLIP_PROBABILITY,
  STATISTIC_TYPES.T,
  STATISTIC_TYPES.F,
  STATISTIC_TYPES.PARTIAL_R,
  STATISTIC_TYPES.COHEN_D,
];

/**
 * Detects which statistic family a CSV represents from its column names.
 * @param {Iterable<string>} columnNames
 * @returns {string|null} one of STATISTIC_TYPES, or null if none matched
 */
export function detectStatisticType(columnNames) {
  const cols = new Set(columnNames);
  for (const type of DETECTION_PRIORITY) {
    if (STATISTIC_COLUMNS[type].some((c) => cols.has(c))) return type;
  }
  return null;
}

/**
 * Extracts the primary statistic value from a CSV row for a given type.
 * @param {Object} row
 * @param {string} statisticType
 * @returns {number|null}
 */
export function extractStatisticValue(row, statisticType) {
  const cols = STATISTIC_COLUMNS[statisticType];
  if (!cols) return null;
  for (const c of cols) {
    if (Object.prototype.hasOwnProperty.call(row, c)) {
      const value = row[c];
      if (value === '' || value === null || value === undefined) continue;
      const num = Number(value);
      if (!Number.isNaN(num)) return num;
    }
  }
  return null;
}

// =============================================================================
// NOISE-FLOOR THRESHOLDS (Table 1)
// =============================================================================

/** sigma_d ~= navr * 2/sqrt(n) (methods.tex Table 1, row 1). */
export function cohenDThreshold(navr, n) {
  if (navr == null || Number.isNaN(navr)) return null;
  if (!n || n <= 0) return null;
  return Math.abs(navr) * (2 / Math.sqrt(n));
}

/** sigma_t ~= navr (methods.tex Table 1, row 2; simplified, no n-dependence). */
export function tThreshold(navr) {
  if (navr == null || Number.isNaN(navr)) return null;
  return Math.abs(navr);
}

/**
 * Non-self-referential noise floor for ANCOVA F. The paper's literal
 * sigma_F ~= 2*sqrt(F)*navr depends on the very F value being tested, which
 * doesn't translate into a "distinguishable from zero" mask the way the
 * signed statistics do (F >= 0 always). Since F = t^2 for df1=1
 * (methods.tex), the t-based mask |t| < navr is equivalent to F < navr^2 -
 * non-self-referential and decision-consistent with the t case.
 */
export function ancovaFThreshold(navr) {
  const t = tThreshold(navr);
  return t == null ? null : t * t;
}

/**
 * The paper's literal sigma_F ~= 2*sqrt(F)*navr - the numerical standard
 * deviation of the reported F value itself. NOT used for masking (see
 * ancovaFThreshold); used as an input to the F p-value noise (computeSigmaP).
 */
export function ancovaFStdDev(navr, F) {
  if (navr == null || F == null || Number.isNaN(F) || F < 0) return null;
  return 2 * Math.sqrt(F) * Math.abs(navr);
}

/**
 * sigma_r >= navr * sqrt((1-r^2)/(n-1)) (methods.tex Table 1, row 3).
 * The paper states this as a lower bound; used here as a practical point
 * estimate, consistent with how the d/F "~=" approximations are used
 * elsewhere. A region "above threshold" could still have higher real noise
 * than this estimate implies.
 */
export function partialCorrThreshold(navr, n, r) {
  if (navr == null || Number.isNaN(navr)) return null;
  if (!n || n <= 1) return null;
  if (r == null || Number.isNaN(r) || Math.abs(r) > 1) return null;
  return Math.abs(navr) * Math.sqrt((1 - r * r) / (n - 1));
}

/**
 * Dispatches to the correct noise-floor formula for a given statistic type.
 * @param {string} statisticType one of STATISTIC_TYPES
 * @param {number} navr reference NAVR/NPVR value for the structure
 * @param {{n?: number, r?: number}} params
 * @returns {number|null} threshold, or null when required inputs are missing
 */
export function computeThreshold(statisticType, navr, params = {}) {
  switch (statisticType) {
    case STATISTIC_TYPES.COHEN_D:
      return cohenDThreshold(navr, params.n);
    case STATISTIC_TYPES.T:
      return tThreshold(navr);
    case STATISTIC_TYPES.F:
      return ancovaFThreshold(navr);
    case STATISTIC_TYPES.PARTIAL_R:
      return partialCorrThreshold(navr, params.n, params.r);
    default:
      return null;
  }
}

// =============================================================================
// SPECIAL FUNCTIONS (for the significance-flip model)
// =============================================================================

const LANCZOS_COEF = [
  76.18009172947146, -86.50532032941677, 24.01409824083091,
  -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5,
];

/**
 * log(Gamma(x)) for x > 0, via the Lanczos approximation (g=5, n=6).
 * Relative error < 2e-10 for the sample-size ranges used here.
 */
export function logGamma(x) {
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) {
    y += 1;
    ser += LANCZOS_COEF[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

export function logBeta(a, b) {
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

function betacf(x, a, b) {
  const MAXIT = 200;
  const EPS = 3e-9;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/**
 * Regularized incomplete beta function I_x(a,b) - the Beta(a,b) CDF at x.
 * Standard Lentz's continued-fraction method (Numerical-Recipes-style).
 * @param {number} x in [0,1]
 * @param {number} a > 0
 * @param {number} b > 0
 */
export function regularizedIncompleteBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const logBt =
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x);
  const bt = Math.exp(logBt);
  return x < (a + 1) / (a + b + 2)
    ? (bt * betacf(x, a, b)) / a
    : 1 - (bt * betacf(1 - x, b, a)) / b;
}

/** Student's-t PDF, closed form via logGamma. */
export function tPdf(x, df) {
  if (!df || df <= 0) return null;
  const logCoef = logGamma((df + 1) / 2) - logGamma(df / 2) - 0.5 * Math.log(df * Math.PI);
  return Math.exp(logCoef - ((df + 1) / 2) * Math.log(1 + (x * x) / df));
}

/** F-distribution PDF, closed form via logBeta, computed in log-space. */
export function fPdf(x, df1, df2) {
  if (x <= 0 || !df1 || df1 <= 0 || !df2 || df2 <= 0) return 0;
  const logN = df1 * Math.log(df1 * x) + df2 * Math.log(df2) - (df1 + df2) * Math.log(df1 * x + df2);
  const logF = 0.5 * logN - Math.log(x) - logBeta(df1 / 2, df2 / 2);
  return Math.exp(logF);
}

// =============================================================================
// SIGNIFICANCE-FLIP MODEL
// =============================================================================

/**
 * sigma_p noise for a statistic's p-value (Table 1, right column).
 * No sigma_p formula exists for Cohen's d in the paper - callers should
 * route Cohen's-d data through implyTStatisticFromCohenD() and call this
 * with statisticType='t' instead (see README's significance-flip section).
 * @param {string} statisticType one of STATISTIC_TYPES
 * @param {number} navr
 * @param {{t?: number, df?: number, F?: number, df2?: number, r?: number, n?: number, k?: number}} params
 */
export function computeSigmaP(statisticType, navr, params = {}) {
  if (navr == null || Number.isNaN(navr)) return null;
  switch (statisticType) {
    case STATISTIC_TYPES.T: {
      const { t, df } = params;
      if (t == null || df == null || df <= 0) return null;
      const pdf = tPdf(Math.abs(t), df);
      return pdf == null ? null : 2 * pdf * Math.abs(navr);
    }
    case STATISTIC_TYPES.F: {
      const { F, df2 } = params;
      if (F == null || F < 0 || df2 == null || df2 <= 0) return null;
      return 2 * Math.sqrt(F) * fPdf(F, 1, df2) * Math.abs(navr);
    }
    case STATISTIC_TYPES.PARTIAL_R: {
      const { r, n, k = 2 } = params;
      if (r == null || Math.abs(r) >= 1 || n == null) return null;
      const df = n - k - 2;
      if (df <= 0) return null;
      const t = (r * Math.sqrt(df)) / Math.sqrt(1 - r * r);
      const pdf = tPdf(Math.abs(t), df);
      if (pdf == null) return null;
      return ((2 * pdf * Math.sqrt(df / (n - 1))) / (1 - r * r)) * Math.abs(navr);
    }
    default:
      return null;
  }
}

/**
 * Beta-distribution significance-flip model (methods.tex ~751-882).
 * Models the reported p-value as p ~ Beta(a,b) with mean mu_p (the study's
 * own reported p) and variance sigma_p^2 (from computeSigmaP), and returns
 * the probability that numerical noise flipped the significance decision.
 * @param {number} p0 the study's reported/nominal p-value, in (0,1)
 * @param {number} sigmaP numerical std dev of the p-value
 * @param {number} [alpha=0.05] significance threshold
 */
export function computeSignificanceFlip(p0, sigmaP, alpha = 0.05) {
  if (
    p0 == null || sigmaP == null || Number.isNaN(p0) || Number.isNaN(sigmaP) ||
    p0 <= 0 || p0 >= 1 || sigmaP <= 0
  ) {
    return { type: 'invalid', reason: 'missing_or_out_of_range_input', probability: null, a: null, b: null };
  }
  const varMax = p0 * (1 - p0);
  const sigmaP2 = sigmaP * sigmaP;
  if (!(sigmaP2 < varMax)) {
    return { type: 'invalid', reason: 'beta_params_undefined', probability: null, a: null, b: null };
  }
  const k = varMax / sigmaP2 - 1;
  const a = p0 * k;
  const b = (1 - p0) * k;
  const cdfAlpha = regularizedIncompleteBeta(alpha, a, b);

  return p0 > alpha
    ? { type: 'false_negative', probability: cdfAlpha, a, b }
    : { type: 'false_positive', probability: 1 - cdfAlpha, a, b };
}

/**
 * Exact identity t = d / sqrt(1/n1 + 1/n2) (methods.tex), bridging Cohen's-d
 * datasets (no sigma_p formula in the paper) to the t-statistic sigma_p
 * formula, using the same two-sample design d is already derived from.
 */
export function implyTStatisticFromCohenD(d, n1, n2) {
  if (d == null || !n1 || !n2 || n1 <= 0 || n2 <= 0) return null;
  return d / Math.sqrt(1 / n1 + 1 / n2);
}

// Raw (uncorrected) p-value columns only - never an FDR/multiple-comparison
// corrected column ('fdr_p' etc.), since the delta-method sigma_p derivation
// applies to a smooth per-region p(X), not a rank-dependent BH transform.
const RAW_PVALUE_COLUMNS = ['pobs', 'p'];

export function selectRawPValue(row) {
  for (const c of RAW_PVALUE_COLUMNS) {
    if (Object.prototype.hasOwnProperty.call(row, c) && row[c] !== '' && row[c] != null) {
      const num = Number(row[c]);
      if (!Number.isNaN(num)) return num;
    }
  }
  return null;
}

// =============================================================================
// STRUCTURE-NAME / MISC PURE HELPERS
// (moved here from data-processing.js as part of the ES-module migration -
// already pure, no DOM/global access)
// =============================================================================

const STRUCTURE_NAME_MAPPING = Object.freeze({
  L_bankssts: 'lh_bankssts', R_bankssts: 'rh_bankssts',
  L_caudalanteriorcingulate: 'lh_caudalanteriorcingulate', R_caudalanteriorcingulate: 'rh_caudalanteriorcingulate',
  L_caudalmiddlefrontal: 'lh_caudalmiddlefrontal', R_caudalmiddlefrontal: 'rh_caudalmiddlefrontal',
  L_cuneus: 'lh_cuneus', R_cuneus: 'rh_cuneus',
  L_entorhinal: 'lh_entorhinal', R_entorhinal: 'rh_entorhinal',
  L_fusiform: 'lh_fusiform', R_fusiform: 'rh_fusiform',
  L_inferiorparietal: 'lh_inferiorparietal', R_inferiorparietal: 'rh_inferiorparietal',
  L_inferiortemporal: 'lh_inferiortemporal', R_inferiortemporal: 'rh_inferiortemporal',
  L_isthmuscingulate: 'lh_isthmuscingulate', R_isthmuscingulate: 'rh_isthmuscingulate',
  L_lateraloccipital: 'lh_lateraloccipital', R_lateraloccipital: 'rh_lateraloccipital',
  L_lateralorbitofrontal: 'lh_lateralorbitofrontal', R_lateralorbitofrontal: 'rh_lateralorbitofrontal',
  L_lingual: 'lh_lingual', R_lingual: 'rh_lingual',
  L_medialorbitofrontal: 'lh_medialorbitofrontal', R_medialorbitofrontal: 'rh_medialorbitofrontal',
  L_middletemporal: 'lh_middletemporal', R_middletemporal: 'rh_middletemporal',
  L_parahippocampal: 'lh_parahippocampal', R_parahippocampal: 'rh_parahippocampal',
  L_paracentral: 'lh_paracentral', R_paracentral: 'rh_paracentral',
  L_parsopercularis: 'lh_parsopercularis', R_parsopercularis: 'rh_parsopercularis',
  L_parsorbitalis: 'lh_parsorbitalis', R_parsorbitalis: 'rh_parsorbitalis',
  L_parstriangularis: 'lh_parstriangularis', R_parstriangularis: 'rh_parstriangularis',
  L_pericalcarine: 'lh_pericalcarine', R_pericalcarine: 'rh_pericalcarine',
  L_postcentral: 'lh_postcentral', R_postcentral: 'rh_postcentral',
  L_posteriorcingulate: 'lh_posteriorcingulate', R_posteriorcingulate: 'rh_posteriorcingulate',
  L_precentral: 'lh_precentral', R_precentral: 'rh_precentral',
  L_precuneus: 'lh_precuneus', R_precuneus: 'rh_precuneus',
  L_rostralanteriorcingulate: 'lh_rostralanteriorcingulate', R_rostralanteriorcingulate: 'rh_rostralanteriorcingulate',
  L_rostralmiddlefrontal: 'lh_rostralmiddlefrontal', R_rostralmiddlefrontal: 'rh_rostralmiddlefrontal',
  L_superiorfrontal: 'lh_superiorfrontal', R_superiorfrontal: 'rh_superiorfrontal',
  L_superiorparietal: 'lh_superiorparietal', R_superiorparietal: 'rh_superiorparietal',
  L_superiortemporal: 'lh_superiortemporal', R_superiortemporal: 'rh_superiortemporal',
  L_supramarginal: 'lh_supramarginal', R_supramarginal: 'rh_supramarginal',
  L_frontalpole: 'lh_frontalpole', R_frontalpole: 'rh_frontalpole',
  L_temporalpole: 'lh_temporalpole', R_temporalpole: 'rh_temporalpole',
  L_transversetemporal: 'lh_transversetemporal', R_transversetemporal: 'rh_transversetemporal',
  L_insula: 'lh_insula', R_insula: 'rh_insula',
  Laccumb: 'Left-Accumbens-area', Raccumb: 'Right-Accumbens-area',
  Lamyg: 'Left-Amygdala', Ramyg: 'Right-Amygdala',
  Lcaud: 'Left-Caudate', Rcaud: 'Right-Caudate',
  Lhippo: 'Left-Hippocampus', Rhippo: 'Right-Hippocampus',
  Lpal: 'Left-Pallidum', Rpal: 'Right-Pallidum',
  Lput: 'Left-Putamen', Rput: 'Right-Putamen',
  Lthal: 'Left-Thalamus', Rthal: 'Right-Thalamus',
  LLatVent: 'Left-Lateral-Ventricle', RLatVent: 'Right-Lateral-Ventricle',
});

/**
 * Normalizes brain structure names from ENIGMA/other conventions to the
 * FreeSurfer-style names used by the mesh files.
 */
export function normalizeStructureName(structure) {
  if (!structure || typeof structure !== 'string') return structure;
  if (STRUCTURE_NAME_MAPPING[structure]) return STRUCTURE_NAME_MAPPING[structure];
  if (structure.startsWith('L_')) return structure.replace('L_', 'lh_');
  if (structure.startsWith('R_')) return structure.replace('R_', 'rh_');
  return structure;
}

/** Determines hemisphere from a structure name. */
export function getHemisphere(structure) {
  if (!structure) return 'unknown';
  if (structure.startsWith('lh_') || structure.includes('Left-') || structure.startsWith('L_')) {
    return 'left';
  }
  if (structure.startsWith('rh_') || structure.includes('Right-') || structure.startsWith('R_')) {
    return 'right';
  }
  return 'unknown';
}

/**
 * Determines structure type ('cortical'|'subcortical') from atlas definitions.
 * @param {string} structure normalized structure name
 * @param {Object} brainAtlases atlas definitions object (see atlas-definitions.js)
 * @param {string} currentAtlas active atlas key (e.g. 'desikan')
 */
export function getStructureType(structure, brainAtlases, currentAtlas) {
  const atlas = brainAtlases && currentAtlas ? brainAtlases[currentAtlas] : null;
  if (atlas && atlas.subcortical && atlas.subcortical.includes(structure)) {
    return 'subcortical';
  }
  return 'cortical';
}

/**
 * Aggregates valid/thresholded counts and mean from a list of statistic
 * values (NaN/null entries count as thresholded/missing).
 */
export function aggregateStatistics(values) {
  const validValues = values.filter((v) => v !== null && v !== undefined && !Number.isNaN(v));
  const nanCount = values.length - validValues.length;
  const mean = validValues.length > 0 ? validValues.reduce((sum, v) => sum + v, 0) / validValues.length : 0;
  return { validCount: validValues.length, nanCount, totalCount: values.length, mean };
}

/** Count regions reported as significant, preferring an explicit source flag. */
export function countSignificantRegions(entries) {
  if (!Array.isArray(entries)) return 0;

  return entries.filter((entry) => {
    if (entry?.originally_significant === true) return true;
    if (entry?.originally_significant === false) return false;

    if (entry?.p_value == null || entry.p_value === '') return false;
    const pValue = Number(entry.p_value);
    const alpha = entry?.alpha == null ? 0.05 : Number(entry.alpha);
    return Number.isFinite(pValue) && Number.isFinite(alpha) && pValue <= alpha;
  }).length;
}
