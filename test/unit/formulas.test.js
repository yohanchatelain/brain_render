import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    STATISTIC_TYPES,
    detectStatisticType,
    extractStatisticValue,
    thresholdRequiresPopulationSize,
    cohenDThreshold,
    tThreshold,
    ancovaFThreshold,
    ancovaFStdDev,
    partialCorrThreshold,
    computeThreshold,
    logGamma,
    regularizedIncompleteBeta,
    tPdf,
    fPdf,
    computeSigmaP,
    computeSignificanceFlip,
    implyTStatisticFromCohenD,
    selectRawPValue,
    normalizeStructureName,
    getHemisphere,
    getStructureType,
    aggregateStatistics,
    countSignificantRegions,
} from '../../js/formulas.js';

// =============================================================================
// Cohen's-d threshold (the core bug fix)
// =============================================================================

test('cohenDThreshold: matches the reference NAVR table value for L_bankssts/lh_bankssts', () => {
    // data/desikan/navr_cortical_thickness.csv: bankssts,lh,NAVR=0.16774996896996877
    const navr = 0.16774996896996877;
    const t = cohenDThreshold(navr, 1272); // gallery CSV's own population_size (n_patients+n_controls)
    assert.ok(Math.abs(t - 0.009406951144816298) < 1e-9);
});

test('cohenDThreshold: regression test for the population_size bug', () => {
    const navr = 0.16774996896996877;
    const buggyThreshold = cohenDThreshold(navr, 566); // old, wrong: reference cohort size
    const fixedThreshold = cohenDThreshold(navr, 1272); // new, correct: study's own size
    assert.notEqual(buggyThreshold, fixedThreshold);
    // Hettwer_2022 ADHD L_bankssts: Cohen_d = 0.01
    assert.ok(0.01 < buggyThreshold, 'bug: 0.01 was incorrectly thresholded');
    assert.ok(0.01 > fixedThreshold, 'fix: 0.01 is correctly retained');
});

test('cohenDThreshold: null (not 0/NaN) for missing/zero/negative population size', () => {
    assert.equal(cohenDThreshold(0.5, null), null);
    assert.equal(cohenDThreshold(0.5, 0), null);
    assert.equal(cohenDThreshold(0.5, -10), null);
    assert.equal(cohenDThreshold(0.5, undefined), null);
    assert.equal(cohenDThreshold(null, 100), null);
});

// =============================================================================
// Multi-statistic thresholds
// =============================================================================

test('thresholdRequiresPopulationSize: only d and partial r need population_size', () => {
    assert.equal(thresholdRequiresPopulationSize(STATISTIC_TYPES.COHEN_D), true);
    assert.equal(thresholdRequiresPopulationSize(STATISTIC_TYPES.PARTIAL_R), true);
    assert.equal(thresholdRequiresPopulationSize(STATISTIC_TYPES.T), false);
    assert.equal(thresholdRequiresPopulationSize(STATISTIC_TYPES.F), false);
    assert.equal(thresholdRequiresPopulationSize(STATISTIC_TYPES.FLIP_PROBABILITY), false);
});

test('tThreshold: equals |navr|, no n-dependence', () => {
    assert.equal(tThreshold(0.15), 0.15);
    assert.equal(tThreshold(-0.15), 0.15);
    assert.equal(tThreshold(null), null);
});

test('ancovaFThreshold: equals tThreshold(navr)^2 (F=t^2 decision consistency)', () => {
    for (const navr of [0.05, 0.1, 0.2, 0.5]) {
        assert.ok(Math.abs(ancovaFThreshold(navr) - tThreshold(navr) ** 2) < 1e-12);
    }
    assert.equal(ancovaFThreshold(null), null);
});

test('ancovaFStdDev: 2*sqrt(F)*navr', () => {
    assert.ok(Math.abs(ancovaFStdDev(0.1, 4) - 0.4) < 1e-12);
    assert.equal(ancovaFStdDev(0.1, -1), null);
    assert.equal(ancovaFStdDev(null, 4), null);
});

test('partialCorrThreshold: navr*sqrt((1-r^2)/(n-1))', () => {
    const t = partialCorrThreshold(0.2, 101, 0.3);
    assert.ok(Math.abs(t - 0.019078784028338916) < 1e-12);
    assert.equal(partialCorrThreshold(0.2, 1, 0.3), null); // n-1 <= 0
    assert.equal(partialCorrThreshold(0.2, 101, 1.5), null); // |r| > 1
    assert.equal(partialCorrThreshold(0.2, null, 0.3), null);
});

test('computeThreshold: dispatches to the correct formula per statistic type', () => {
    assert.equal(computeThreshold(STATISTIC_TYPES.FLIP_PROBABILITY, 0.2, {}), null);
    assert.equal(computeThreshold(STATISTIC_TYPES.COHEN_D, 0.2, { n: 100 }), cohenDThreshold(0.2, 100));
    assert.equal(computeThreshold(STATISTIC_TYPES.T, 0.2, {}), tThreshold(0.2));
    assert.equal(computeThreshold(STATISTIC_TYPES.F, 0.2, {}), ancovaFThreshold(0.2));
    assert.equal(
        computeThreshold(STATISTIC_TYPES.PARTIAL_R, 0.2, { n: 101, r: 0.3 }),
        partialCorrThreshold(0.2, 101, 0.3)
    );
    assert.equal(computeThreshold('unknown_type', 0.2, {}), null);
    assert.equal(computeThreshold(STATISTIC_TYPES.COHEN_D, 0.2, {}), null); // missing n
});

// =============================================================================
// Statistic-type detection / extraction
// =============================================================================

test('detectStatisticType: recognizes each column family', () => {
    assert.equal(
        detectStatisticType(['Structure', 'flip_probability', 'p']),
        STATISTIC_TYPES.FLIP_PROBABILITY
    );
    assert.equal(detectStatisticType(['Structure', 'Cohen_d', 'n_patients']), STATISTIC_TYPES.COHEN_D);
    assert.equal(detectStatisticType(['Structure', 'd_icv']), STATISTIC_TYPES.COHEN_D);
    assert.equal(detectStatisticType(['Structure', 't_value', 'df']), STATISTIC_TYPES.T);
    assert.equal(detectStatisticType(['Structure', 'F', 'df2']), STATISTIC_TYPES.F);
    assert.equal(detectStatisticType(['Structure', 'partial_r']), STATISTIC_TYPES.PARTIAL_R);
    assert.equal(detectStatisticType(['Structure', 'random_col']), null);
});

test('detectStatisticType: t/F/partial_r take priority over Cohen_d when both present', () => {
    assert.equal(detectStatisticType(['Structure', 't', 'Cohen_d']), STATISTIC_TYPES.T);
});

test('detectStatisticType: retrospective flip probability takes highest priority', () => {
    assert.equal(
        detectStatisticType(['Structure', 'flip_probability', 'F']),
        STATISTIC_TYPES.FLIP_PROBABILITY
    );
});

test('extractStatisticValue: reads first matching, valid column', () => {
    assert.equal(extractStatisticValue({ Cohen_d: 0.5, d_icv: 0.9 }, STATISTIC_TYPES.COHEN_D), 0.5);
    assert.equal(extractStatisticValue({ d_icv: 0.9 }, STATISTIC_TYPES.COHEN_D), 0.9);
    assert.equal(extractStatisticValue({ Cohen_d: '' }, STATISTIC_TYPES.COHEN_D), null);
    assert.equal(extractStatisticValue({ foo: 1 }, STATISTIC_TYPES.COHEN_D), null);
    assert.equal(extractStatisticValue({ t: 2.5 }, STATISTIC_TYPES.T), 2.5);
    assert.equal(
        extractStatisticValue({ flip_probability: 0.42 }, STATISTIC_TYPES.FLIP_PROBABILITY),
        0.42
    );
});

// =============================================================================
// Special functions (significance-flip building blocks)
// =============================================================================

test('logGamma: known values', () => {
    assert.ok(Math.abs(logGamma(1) - 0) < 1e-8);
    assert.ok(Math.abs(logGamma(2) - 0) < 1e-8);
    assert.ok(Math.abs(logGamma(5) - Math.log(24)) < 1e-8);
    assert.ok(Math.abs(logGamma(0.5) - 0.5 * Math.log(Math.PI)) < 1e-8);
});

test('regularizedIncompleteBeta: I_x(1,1) = x (Beta(1,1) = Uniform[0,1])', () => {
    for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        assert.ok(Math.abs(regularizedIncompleteBeta(x, 1, 1) - x) < 1e-9);
    }
});

test('regularizedIncompleteBeta: symmetric Beta(a,a) has median 0.5', () => {
    assert.ok(Math.abs(regularizedIncompleteBeta(0.5, 3, 3) - 0.5) < 1e-9);
    assert.ok(Math.abs(regularizedIncompleteBeta(0.5, 4, 4) - 0.5) < 1e-9);
});

test('regularizedIncompleteBeta: matches the integer-(a,b) binomial relation', () => {
    // I_x(2,3) = P(Binomial(4, x) >= 2) = sum_{j=2}^{4} C(4,j) x^j (1-x)^(4-j)
    const x = 0.3;
    const comb = (n, k) => {
        let r = 1;
        for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
        return r;
    };
    let expected = 0;
    for (let j = 2; j <= 4; j++) {
        expected += comb(4, j) * x ** j * (1 - x) ** (4 - j);
    }
    assert.ok(Math.abs(regularizedIncompleteBeta(x, 2, 3) - expected) < 1e-4);
});

test('tPdf: Cauchy special case (df=1) at x=0 equals 1/pi', () => {
    assert.ok(Math.abs(tPdf(0, 1) - 1 / Math.PI) < 1e-9);
});

test('tPdf: converges to the standard normal PDF for large df', () => {
    const normalPdf0 = 1 / Math.sqrt(2 * Math.PI);
    assert.ok(Math.abs(tPdf(0, 10000) - normalPdf0) < 1e-3);
});

test('fPdf: change-of-variables identity f_F(x;1,df2) = f_t(sqrt(x),df2)/sqrt(x)', () => {
    for (const [x, df2] of [[1, 20], [2.5, 30], [0.5, 100]]) {
        const viaF = fPdf(x, 1, df2);
        const viaT = tPdf(Math.sqrt(x), df2) / Math.sqrt(x);
        assert.ok(Math.abs(viaF - viaT) < 1e-9, `mismatch at x=${x}, df2=${df2}: ${viaF} vs ${viaT}`);
    }
});

// =============================================================================
// Significance-flip model
// =============================================================================

test('computeSignificanceFlip: invalid when sigma_p is too large relative to p0(1-p0)', () => {
    const result = computeSignificanceFlip(0.05, 10);
    assert.equal(result.type, 'invalid');
    assert.equal(result.reason, 'beta_params_undefined');
});

test('computeSignificanceFlip: false_negative branch (p0 > alpha)', () => {
    const result = computeSignificanceFlip(0.3, 0.02, 0.05);
    assert.equal(result.type, 'false_negative');
    assert.ok(Math.abs(result.probability - regularizedIncompleteBeta(0.05, result.a, result.b)) < 1e-12);
});

test('computeSignificanceFlip: false_positive branch (p0 <= alpha)', () => {
    const result = computeSignificanceFlip(0.02, 0.005, 0.05);
    assert.equal(result.type, 'false_positive');
    assert.ok(Math.abs(result.probability - (1 - regularizedIncompleteBeta(0.05, result.a, result.b))) < 1e-12);
});

test('computeSignificanceFlip: cross-checked against an independent Simpson-rule integration', () => {
    const p0 = 0.03;
    const sigmaP = 0.01;
    const alpha = 0.05;
    const result = computeSignificanceFlip(p0, sigmaP, alpha);
    assert.equal(result.type, 'false_positive');

    // Independent numerical integration of the Beta(a,b) PDF from 0 to alpha,
    // using a different method (Simpson's rule) than the continued-fraction
    // regularizedIncompleteBeta implementation under test.
    const { a, b } = result;
    const betaPdf = (x) => {
        if (x <= 0 || x >= 1) return 0;
        const logC = logGamma(a + b) - logGamma(a) - logGamma(b);
        return Math.exp(logC + (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x));
    };
    const n = 2000; // even, for Simpson's rule
    const h = alpha / n;
    let sum = betaPdf(1e-9) + betaPdf(alpha - 1e-9);
    for (let i = 1; i < n; i++) {
        const x = i * h;
        sum += (i % 2 === 0 ? 2 : 4) * betaPdf(x);
    }
    const cdfAlpha = (h / 3) * sum;
    const expectedProbability = 1 - cdfAlpha;

    assert.ok(
        Math.abs(result.probability - expectedProbability) < 1e-3,
        `${result.probability} vs ${expectedProbability}`
    );
});

test('implyTStatisticFromCohenD: exact identity t = d/sqrt(1/n1+1/n2)', () => {
    const t = implyTStatisticFromCohenD(0.5, 60, 60);
    assert.ok(Math.abs(t - 2.7386127875258306) < 1e-9);
    assert.equal(implyTStatisticFromCohenD(0.5, null, 60), null);
    assert.equal(implyTStatisticFromCohenD(0.5, 0, 60), null);
});

test('computeSigmaP: t branch uses the implied df and navr', () => {
    const sigmaP = computeSigmaP(STATISTIC_TYPES.T, 0.1, { t: 2.0, df: 118 });
    assert.ok(sigmaP > 0);
    assert.equal(computeSigmaP(STATISTIC_TYPES.T, 0.1, { t: 2.0, df: null }), null);
    assert.equal(computeSigmaP(STATISTIC_TYPES.COHEN_D, 0.1, {}), null); // no sigma_p formula for d
});

test('selectRawPValue: prefers raw p columns, never fdr_p', () => {
    assert.equal(selectRawPValue({ pobs: 0.02, fdr_p: 0.5 }), 0.02);
    assert.equal(selectRawPValue({ p: 0.1 }), 0.1);
    assert.equal(selectRawPValue({ fdr_p: 0.5 }), null);
    assert.equal(selectRawPValue({}), null);
});

// =============================================================================
// Structure-name / misc helpers
// =============================================================================

test('normalizeStructureName: ENIGMA -> FreeSurfer conventions', () => {
    assert.equal(normalizeStructureName('L_bankssts'), 'lh_bankssts');
    assert.equal(normalizeStructureName('R_bankssts'), 'rh_bankssts');
    assert.equal(normalizeStructureName('Laccumb'), 'Left-Accumbens-area');
    assert.equal(normalizeStructureName('unknown_structure'), 'unknown_structure');
    assert.equal(normalizeStructureName(''), '');
    assert.equal(normalizeStructureName(null), null);
});

test('getHemisphere: lh_/rh_/L_/R_/Left-/Right- conventions', () => {
    assert.equal(getHemisphere('lh_bankssts'), 'left');
    assert.equal(getHemisphere('Right-Thalamus'), 'right');
    assert.equal(getHemisphere('R_bankssts'), 'right');
    assert.equal(getHemisphere('unknown_structure'), 'unknown');
});

test('getStructureType: subcortical vs cortical from atlas definitions', () => {
    const brainAtlases = { desikan: { cortical: ['lh_bankssts'], subcortical: ['Left-Hippocampus'] } };
    assert.equal(getStructureType('Left-Hippocampus', brainAtlases, 'desikan'), 'subcortical');
    assert.equal(getStructureType('lh_bankssts', brainAtlases, 'desikan'), 'cortical');
    assert.equal(getStructureType('lh_bankssts', null, null), 'cortical');
});

test('aggregateStatistics: valid/NaN/mean counting', () => {
    const r = aggregateStatistics([0.5, NaN, -0.3, null, 0.2]);
    assert.equal(r.validCount, 3);
    assert.equal(r.nanCount, 2);
    assert.equal(r.totalCount, 5);
    assert.ok(Math.abs(r.mean - (0.5 - 0.3 + 0.2) / 3) < 1e-9);
});

test('aggregateStatistics: empty input', () => {
    assert.deepEqual(aggregateStatistics([]), { validCount: 0, nanCount: 0, totalCount: 0, mean: 0 });
});

test('countSignificantRegions: prefers source flags and falls back to p <= alpha', () => {
    assert.equal(countSignificantRegions([
        { originally_significant: true, p_value: 0.8 },
        { originally_significant: false, p_value: 0.001 },
        { p_value: 0.04, alpha: 0.05 },
        { p_value: 0.06, alpha: 0.05 },
        { p_value: null },
    ]), 2);
});
