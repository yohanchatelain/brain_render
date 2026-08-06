/**
 * Data Processing Module
 *
 * Handles all data-related operations including:
 * - CSV data parsing and normalization (multi-statistic: Cohen's d, t, F, partial r)
 * - NPVR/NAVR reference data loading
 * - Noise-floor thresholding (per-statistic, using the uploaded/gallery
 *   dataset's own population_size - see js/formulas.js for the formulas)
 * - Data export functionality (CSV/JSON)
 * - Statistical aggregation for the UI stat tiles
 */

import { state } from './app-state.js';
import { brainAtlases } from './atlas-definitions.js';
import {
    STATISTIC_TYPES,
    STATISTIC_LABELS,
    STATISTIC_COLUMNS,
    detectStatisticType,
    extractStatisticValue,
    thresholdRequiresPopulationSize,
    normalizeStructureName,
    getHemisphere,
    getStructureType,
    computeThreshold,
    aggregateStatistics,
    countSignificantRegions,
    selectRawPValue,
} from './formulas.js';
import { createLogger, getElement, updateElementText, showError } from './ui-utils.js';
import {
    VISUALIZATION_MODES,
    autoRange,
    getVisualizationValue,
    setVisualizationMode,
    updateBrainVisualization,
} from './scene-renderer.js';
import { loadBrainMeshes } from './mesh-loader.js';

const logDebug = createLogger('DATA');

// =============================================================================
// CONSTANTS
// =============================================================================

const DATA_CONFIG = {
    NAVR_AUTO_LOAD_DELAY: 500, // milliseconds

    SELECTORS: {
        METRIC_UPLOAD: 'metricSelectUpload',
        METRIC_GALLERY: 'metricSelect',
        TOGGLE_THRESHOLD_BTN: 'toggleThresholdBtn',
        EXPORT_DATA_BTN: 'exportDataBtn',
        THRESHOLD_STATUS: 'thresholdStatus',
        THRESHOLD_WARNING: 'thresholdWarning',
        LOADING: 'loading',
        STATISTIC_TYPE_INDICATOR: 'statisticTypeIndicator',
        COLORBAR_VALUE_LABEL: 'colorbarValueLabel',
    },

    STATISTICS: {
        VALID_COUNT: 'validCount',
        NAN_COUNT: 'nanCount',
        TOTAL_COUNT: 'totalCount',
        SIGNIFICANT_COUNT: 'significantCount',
        MEAN_COHEN: 'meanCohen',
    },
};

function parseOptionalBoolean(value) {
    if (value === true || value === false) return value;
    if (value === 1 || value === '1') return true;
    if (value === 0 || value === '0') return false;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') return true;
        if (normalized === 'false') return false;
    }
    return null;
}

function parseOptionalNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function extractStatisticStd(row, statisticType) {
    const candidates = [row.std_statistic, row.statistic_std];
    if (statisticType === STATISTIC_TYPES.T) candidates.push(row.std_t);
    if (statisticType === STATISTIC_TYPES.F) candidates.push(row.std_F);
    if (statisticType === STATISTIC_TYPES.PARTIAL_R) candidates.push(row.std_r);
    if (statisticType === STATISTIC_TYPES.COHEN_D) candidates.push(row.std_d, row.std_cohen_d);

    for (const candidate of candidates) {
        const parsed = parseOptionalNumber(candidate);
        if (parsed !== null) return parsed;
    }
    return null;
}

function validateDataExists(operation) {
    if (Object.keys(state.currentData).length === 0) {
        logDebug(`${operation} failed: No data loaded`);
        return false;
    }
    return true;
}

// =============================================================================
// CSV DATA PROCESSING
// =============================================================================

/**
 * Processes CSV data and normalizes it for visualization.
 * @param {Array<Object>} data - Parsed CSV data array
 * @param {{statisticType?: string}} [options] - explicit statistic-type
 *   override, supplied by the gallery layer from a dataset's description
 *   JSON. Falls back to column-sniffing when omitted (always the case for
 *   user-uploaded CSVs).
 */
export function processCsvData(data, options = {}) {
    logDebug('Processing CSV data', { rowCount: data.length });

    if (!Array.isArray(data) || data.length === 0) {
        console.error('[DATA] Invalid or empty CSV data provided');
        showError('No valid data found in CSV file.');
        return;
    }

    const columnNames = Object.keys(data[0] || {});
    const statisticType = options.statisticType || detectStatisticType(columnNames);

    if (!statisticType) {
        const supported = Object.values(STATISTIC_COLUMNS).flat().join(', ');
        showError(
            `No recognized effect-size/statistic column found in this CSV. ` +
            `Supported columns: ${supported}.`
        );
        return;
    }

    state.currentData = {};
    state.originalData = {};
    state.currentStatisticType = statisticType;
    setVisualizationMode(
        statisticType === STATISTIC_TYPES.FLIP_PROBABILITY
            ? VISUALIZATION_MODES.FLIP_PROBABILITY
            : VISUALIZATION_MODES.STATISTIC,
        false,
    );

    let processedCount = 0;
    let skippedCount = 0;
    let missingPopulationSizeCount = 0;
    let matchedColumn = null;

    data.forEach((row, index) => {
        try {
            if (!row.Structure) {
                logDebug(`Row ${index + 1}: Missing Structure field`, row);
                skippedCount++;
                return;
            }

            const value = extractStatisticValue(row, statisticType);
            if (value === null) {
                logDebug(`Row ${index + 1}: No ${statisticType} column found`, row);
                skippedCount++;
                return;
            }
            if (!matchedColumn) {
                matchedColumn = STATISTIC_COLUMNS[statisticType].find((c) =>
                    Object.prototype.hasOwnProperty.call(row, c)
                );
            }

            const originalStructure = String(row.Structure).trim();
            const normalizedStructure = normalizeStructureName(originalStructure);

            if (!normalizedStructure) {
                console.warn(`[DATA] Could not normalize structure: ${originalStructure}`);
                skippedCount++;
                return;
            }

            const populationSize = parseInt(row.population_size) || null;
            if (!populationSize) missingPopulationSizeCount++;

            const structureData = {
                cohen_d: value,
                statistic_type: statisticType,
                hemisphere: getHemisphere(normalizedStructure),
                type: getStructureType(normalizedStructure, brainAtlases, state.currentAtlas),
                originalName: originalStructure,
                population_size: populationSize,
                n_patients: parseInt(row.n_patients) || null,
                n_controls: parseInt(row.n_controls) || null,
                df: parseInt(row.df) || null,
                df2: parseInt(row.df2 ?? row.df_residual ?? row.residual_df) || null,
                k_covariates: parseInt(row.k ?? row.n_covariates) || null,
                p_value: selectRawPValue(row),
                alpha: parseOptionalNumber(row.alpha) ?? 0.05,
                std_p: parseOptionalNumber(row.std_p),
                source_statistic_value: parseOptionalNumber(
                    row.statistic_value ?? row.source_statistic_value
                ),
                statistic_std: extractStatisticStd(row, statisticType),
                probability_significant: parseOptionalNumber(row.probability_significant),
                originally_significant: parseOptionalBoolean(row.originally_significant),
                precomputed_flip_probability: statisticType === STATISTIC_TYPES.FLIP_PROBABILITY
                    ? value
                    : null,
                source_test: row.source_test || null,
                source_analysis: row.source_analysis || null,
                source_group: row.source_group || null,
            };

            state.currentData[normalizedStructure] = structureData;
            state.originalData[normalizedStructure] = { ...structureData };

            processedCount++;
        } catch (error) {
            console.error(`[DATA] Error processing row ${index + 1}:`, error, row);
            skippedCount++;
        }
    });

    logDebug(`CSV processing complete: ${processedCount} processed, ${skippedCount} skipped`);

    resetThresholdingState();
    updateStatistics();
    updateStatisticTypeIndicator(statisticType, matchedColumn);

    if (
        thresholdRequiresPopulationSize(statisticType) &&
        processedCount > 0 &&
        missingPopulationSizeCount === processedCount
    ) {
        showThresholdWarning(
            'This dataset has no "population_size" column - thresholding cannot be computed ' +
            'until one is added (see the upload instructions).'
        );
    } else {
        hideThresholdWarning();
    }

    autoRange();
    loadBrainMeshes();

    enableDataExport();
    scheduleNavrAutoLoad();
}

function updateStatisticTypeIndicator(statisticType, matchedColumn) {
    const label = STATISTIC_LABELS[statisticType] || 'Unknown';
    const indicator = getElement(DATA_CONFIG.SELECTORS.STATISTIC_TYPE_INDICATOR, 'DATA');
    if (indicator) {
        indicator.textContent = matchedColumn
            ? `Detected: ${label} (column: ${matchedColumn})`
            : `Detected: ${label}`;
    }
}

function showThresholdWarning(message) {
    const el = getElement(DATA_CONFIG.SELECTORS.THRESHOLD_WARNING, 'DATA');
    if (el) {
        el.textContent = message;
        el.hidden = false;
    }
}

function hideThresholdWarning() {
    const el = getElement(DATA_CONFIG.SELECTORS.THRESHOLD_WARNING, 'DATA');
    if (el) {
        el.hidden = true;
        el.textContent = '';
    }
}

function resetThresholdingState() {
    const isDerivedFlipProbability = state.currentStatisticType === STATISTIC_TYPES.FLIP_PROBABILITY;
    state.isThresholded = false;
    state.navrDataLoaded = false;
    state.navrData = {};

    const toggleBtn = getElement(DATA_CONFIG.SELECTORS.TOGGLE_THRESHOLD_BTN, 'DATA');
    if (toggleBtn) {
        toggleBtn.disabled = true;
        toggleBtn.textContent = isDerivedFlipProbability ? 'Threshold Not Applicable' : 'Apply Threshold';
        toggleBtn.classList.remove('is-active-threshold');
    }

    updateElementText(
        DATA_CONFIG.SELECTORS.THRESHOLD_STATUS,
        isDerivedFlipProbability
            ? 'Derived significance-flip probabilities — no additional NPVR threshold applies'
            : 'No NPVR data loaded'
    );
    hideThresholdWarning();
}

function enableDataExport() {
    const exportBtn = getElement(DATA_CONFIG.SELECTORS.EXPORT_DATA_BTN, 'DATA');
    if (exportBtn) {
        exportBtn.disabled = false;
    }
}

function scheduleNavrAutoLoad() {
    if (state.currentStatisticType === STATISTIC_TYPES.FLIP_PROBABILITY) return;
    const metricSelect = getElement(DATA_CONFIG.SELECTORS.METRIC_UPLOAD, 'DATA');
    if (metricSelect && metricSelect.value) {
        logDebug('Scheduling auto-load of NPVR data');
        setTimeout(() => {
            loadNavrData();
        }, DATA_CONFIG.NAVR_AUTO_LOAD_DELAY);
    }
}

// =============================================================================
// FILE UPLOAD HANDLING
// =============================================================================

export function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) {
        logDebug('No file selected');
        return;
    }

    if (!file.name.toLowerCase().endsWith('.csv')) {
        showError('Please select a CSV file.');
        return;
    }

    logDebug(`Processing uploaded file: ${file.name}`);

    const loadingElement = getElement(DATA_CONFIG.SELECTORS.LOADING, 'DATA');
    if (loadingElement) {
        loadingElement.style.display = 'block';
        loadingElement.textContent = 'Loading CSV...';
    }

    Papa.parse(file, {
        header: true,
        dynamicTyping: true,
        skipEmptyLines: true,
        complete: function (results) {
            try {
                processCsvData(results.data);
            } catch (error) {
                console.error('[DATA] Error processing CSV:', error);
                showError('Error processing CSV file. Please check the format.');
            } finally {
                if (loadingElement) {
                    loadingElement.style.display = 'none';
                }
            }
        },
        error: function (error) {
            console.error('[DATA] CSV parsing error:', error);
            showError('Error parsing CSV file. Please check the format.');
            if (loadingElement) {
                loadingElement.style.display = 'none';
            }
        }
    });
}

// =============================================================================
// NAVR/NPVR REFERENCE DATA LOADING
// =============================================================================

export async function loadNavrData() {
    if (!validateDataExists('NPVR loading')) {
        showError('Please upload CSV data first before loading NPVR data.');
        return;
    }

    const selectedMetric = getElement(DATA_CONFIG.SELECTORS.METRIC_UPLOAD, 'DATA')?.value;
    if (!selectedMetric) {
        showError('Please select a metric first.');
        return;
    }

    logDebug(`Loading NPVR data for metric: ${selectedMetric}`);

    const loadingElement = getElement(DATA_CONFIG.SELECTORS.LOADING, 'DATA');
    if (loadingElement) {
        loadingElement.style.display = 'block';
        loadingElement.textContent = 'Loading NPVR data...';
    }

    try {
        const navrFiles = buildNavrFilePaths(selectedMetric);
        const loadResults = await loadNavrFiles(navrFiles);

        if (loadResults.totalLoaded > 0) {
            handleSuccessfulNavrLoad(loadResults);
        } else {
            handleFailedNavrLoad(navrFiles);
        }
    } catch (error) {
        console.error('[DATA] Error in NPVR loading process:', error);
        showError(`Error loading NPVR data: ${error.message}`);
    } finally {
        if (loadingElement) {
            loadingElement.style.display = 'none';
        }
    }
}

function buildNavrFilePaths(selectedMetric) {
    const atlasToUse = state.currentAtlas || 'desikan';

    let corticalMetric, subcorticalMetric;
    if (selectedMetric === 'volume') {
        corticalMetric = 'volume';
        subcorticalMetric = 'volume';
    } else {
        corticalMetric = selectedMetric;
        subcorticalMetric = 'volume'; // Subcortical is always volume
    }

    return {
        cortical: `data/${atlasToUse}/navr_cortical_${corticalMetric}.csv`,
        subcortical: `data/${atlasToUse}/navr_subcortical_${subcorticalMetric}.csv`
    };
}

async function loadNavrFiles(navrFiles) {
    logDebug('Attempting to load NPVR files', navrFiles);

    const results = { corticalLoaded: false, subcorticalLoaded: false, totalLoaded: 0 };

    try {
        const corticalResponse = await fetch(navrFiles.cortical);
        if (corticalResponse.ok) {
            const corticalText = await corticalResponse.text();
            processCorticalNavrData(corticalText);
            results.corticalLoaded = true;
            results.totalLoaded++;
        } else {
            console.warn(`[DATA] Cortical NPVR file not found: ${navrFiles.cortical}`);
        }
    } catch (error) {
        console.warn('[DATA] Error loading cortical NPVR data:', error);
    }

    try {
        const subcorticalResponse = await fetch(navrFiles.subcortical);
        if (subcorticalResponse.ok) {
            const subcorticalText = await subcorticalResponse.text();
            processSubcorticalNavrData(subcorticalText);
            results.subcorticalLoaded = true;
            results.totalLoaded++;
        } else {
            console.warn(`[DATA] Subcortical NPVR file not found: ${navrFiles.subcortical}`);
        }
    } catch (error) {
        console.warn('[DATA] Error loading subcortical NPVR data:', error);
    }

    return results;
}

function handleSuccessfulNavrLoad(loadResults) {
    state.navrDataLoaded = true;

    const toggleBtn = getElement(DATA_CONFIG.SELECTORS.TOGGLE_THRESHOLD_BTN, 'DATA');
    const exportBtn = getElement(DATA_CONFIG.SELECTORS.EXPORT_DATA_BTN, 'DATA');

    if (toggleBtn) toggleBtn.disabled = false;
    if (exportBtn) exportBtn.disabled = false;

    const statusText = [];
    if (loadResults.corticalLoaded) statusText.push('cortical');
    if (loadResults.subcorticalLoaded) statusText.push('subcortical');

    updateElementText(
        DATA_CONFIG.SELECTORS.THRESHOLD_STATUS,
        `NPVR data loaded for: ${statusText.join(', ')} (${Object.keys(state.navrData).length} structures)`
    );

    if (Object.keys(state.originalData).length === 0) {
        Object.keys(state.currentData).forEach(structure => {
            state.originalData[structure] = { ...state.currentData[structure] };
        });
    }

    if (state.visualizationMode === VISUALIZATION_MODES.FLIP_PROBABILITY) {
        autoRange();
        updateStatistics();
    }
}

function handleFailedNavrLoad(navrFiles) {
    const messageLines = [
        'Could not load NPVR data files. Expected files:',
        ...Object.values(navrFiles),
        '',
        'This atlas/metric combination may not have reference data yet.',
    ];
    showError(messageLines.join('\n'));
}

/** NAVR/NPVR reference CSV columns: region,hemisphere,NAVR (cortical). */
function processCorticalNavrData(csvText) {
    Papa.parse(csvText, {
        header: true,
        dynamicTyping: true,
        skipEmptyLines: true,
        complete: function (results) {
            let processedCount = 0;
            results.data.forEach(row => {
                if (row.region && row.hemisphere && row.hasOwnProperty('NAVR')) {
                    const structure = `${row.hemisphere}_${row.region}`;
                    state.navrData[structure] = { navr: parseFloat(row.NAVR) || 0 };
                    processedCount++;
                }
            });
            logDebug(`Processed cortical NPVR data: ${processedCount} entries`);
        },
        error: function (error) {
            console.error('[DATA] Error parsing cortical NPVR CSV:', error);
        }
    });
}

/** NAVR/NPVR reference CSV columns: region,NAVR (subcortical, no hemisphere). */
function processSubcorticalNavrData(csvText) {
    Papa.parse(csvText, {
        header: true,
        dynamicTyping: true,
        skipEmptyLines: true,
        complete: function (results) {
            let processedCount = 0;
            results.data.forEach(row => {
                if (row.region && row.hasOwnProperty('NAVR')) {
                    const structure = row.region;
                    state.navrData[structure] = { navr: parseFloat(row.NAVR) || 0 };
                    processedCount++;
                }
            });
            logDebug(`Processed subcortical NPVR data: ${processedCount} total entries`);
        },
        error: function (error) {
            console.error('[DATA] Error parsing subcortical NPVR CSV:', error);
        }
    });
}

// =============================================================================
// THRESHOLDING FUNCTIONALITY
// =============================================================================

export function toggleThresholding() {
    if (state.currentStatisticType === STATISTIC_TYPES.FLIP_PROBABILITY) {
        showError('Significance-flip probabilities are already derived from NPVR; no additional threshold applies.');
        return;
    }
    if (!state.navrDataLoaded) {
        showError('Please load NPVR data first.');
        return;
    }

    const toggleBtn = getElement(DATA_CONFIG.SELECTORS.TOGGLE_THRESHOLD_BTN, 'DATA');

    if (!state.isThresholded) {
        applyThresholding(toggleBtn);
    } else {
        removeThresholding(toggleBtn);
    }

    updateMeshUserData();
    updateStatistics();
    updateBrainVisualization();
}

/**
 * Applies the noise-floor threshold to the current dataset, using the
 * formula matching each structure's statistic type (see js/formulas.js).
 * Structures whose required inputs (population_size, df2, ...) are missing
 * are skipped and counted - never silently zeroed.
 */
function applyThresholding(toggleBtn) {
    logDebug('Applying NPVR thresholding');

    let thresholdedCount = 0;
    let unevaluableCount = 0;

    Object.keys(state.currentData).forEach(structure => {
        const entry = state.currentData[structure];
        const value = entry.cohen_d;
        const navrInfo = state.navrData[structure];

        if (!navrInfo || value === null || Number.isNaN(value)) return;

        const statisticType = entry.statistic_type || state.currentStatisticType;
        const params = {
            n: entry.population_size,
            r: statisticType === STATISTIC_TYPES.PARTIAL_R ? value : undefined,
        };
        const threshold = computeThreshold(statisticType, navrInfo.navr, params);

        if (threshold === null) {
            unevaluableCount++;
            return;
        }

        entry.threshold = threshold;

        const belowThreshold = statisticType === STATISTIC_TYPES.F
            ? value < threshold
            : Math.abs(value) < threshold;

        if (belowThreshold) {
            entry.cohen_d = NaN;
            thresholdedCount++;
        }
    });

    state.isThresholded = true;

    if (toggleBtn) {
        toggleBtn.textContent = 'Remove Threshold';
        toggleBtn.classList.add('is-active-threshold');
    }

    let statusMsg = `Thresholding applied: ${thresholdedCount} values below the noise-floor threshold`;
    if (unevaluableCount > 0) {
        statusMsg += ` (${unevaluableCount} structure(s) skipped - missing population size or other required data)`;
        showThresholdWarning(
            `${unevaluableCount} structure(s) could not be thresholded because required data ` +
            `(e.g. population_size) is missing from the uploaded CSV. Their values are shown unthresholded.`
        );
    } else {
        hideThresholdWarning();
    }

    updateElementText(DATA_CONFIG.SELECTORS.THRESHOLD_STATUS, statusMsg);
    logDebug(`Applied NPVR thresholding: ${thresholdedCount} thresholded, ${unevaluableCount} unevaluable`);
}

function removeThresholding(toggleBtn) {
    logDebug('Removing NPVR thresholding');

    Object.keys(state.originalData).forEach(structure => {
        if (state.currentData[structure] && state.originalData[structure]) {
            state.currentData[structure].cohen_d = state.originalData[structure].cohen_d;
        }
    });

    state.isThresholded = false;

    if (toggleBtn) {
        toggleBtn.textContent = 'Apply Threshold';
        toggleBtn.classList.remove('is-active-threshold');
    }

    hideThresholdWarning();
    updateElementText(
        DATA_CONFIG.SELECTORS.THRESHOLD_STATUS,
        `NPVR data loaded (${Object.keys(state.navrData).length} structures) - thresholding removed`
    );
}

/** Syncs mesh userData.cohen_d with currentData after thresholding changes. */
export function updateMeshUserData() {
    if (!state.brainMeshes || state.brainMeshes.length === 0) {
        logDebug('No brain meshes available for userData update');
        return;
    }

    state.brainMeshes.forEach(mesh => {
        const userData = mesh.userData;
        if (userData && userData.structure && state.currentData[userData.structure]) {
            userData.cohen_d = state.currentData[userData.structure].cohen_d;
            userData.visualization_value = getVisualizationValue(
                state.currentData[userData.structure],
                state.visualizationMode,
                userData.structure,
            );
        }
    });
}

// =============================================================================
// STATISTICS CALCULATION
// =============================================================================

export function updateStatistics() {
    if (!validateDataExists('Statistics update')) {
        resetStatisticsDisplay();
        return;
    }

    const values = Object.entries(state.currentData).map(([structure, data]) =>
        getVisualizationValue(data, state.visualizationMode, structure)
    );
    const { validCount, nanCount, totalCount, mean } = aggregateStatistics(values);
    const significantCount = countSignificantRegions(Object.values(state.originalData));

    updateElementText(DATA_CONFIG.STATISTICS.VALID_COUNT, validCount.toString());
    updateElementText(DATA_CONFIG.STATISTICS.NAN_COUNT, nanCount.toString());
    updateElementText(DATA_CONFIG.STATISTICS.TOTAL_COUNT, totalCount.toString());
    updateElementText(DATA_CONFIG.STATISTICS.SIGNIFICANT_COUNT, significantCount.toString());
    updateElementText(DATA_CONFIG.STATISTICS.MEAN_COHEN, mean.toFixed(3));

    logDebug(`Statistics updated: ${validCount} valid, ${nanCount} thresholded, mean = ${mean.toFixed(3)}`);
}

function resetStatisticsDisplay() {
    updateElementText(DATA_CONFIG.STATISTICS.VALID_COUNT, '0');
    updateElementText(DATA_CONFIG.STATISTICS.NAN_COUNT, '0');
    updateElementText(DATA_CONFIG.STATISTICS.TOTAL_COUNT, '0');
    updateElementText(DATA_CONFIG.STATISTICS.SIGNIFICANT_COUNT, '0');
    updateElementText(DATA_CONFIG.STATISTICS.MEAN_COHEN, '0.00');
}

// =============================================================================
// DATA EXPORT FUNCTIONALITY
// =============================================================================

export function exportThresholdedData() {
    if (!validateDataExists('Data export')) {
        showError('No data to export. Please load a dataset first.');
        return;
    }

    logDebug('Preparing data export');

    try {
        const exportData = prepareExportData();
        const format = promptForExportFormat();

        if (format === 'csv') {
            exportAsCSV(exportData);
        } else if (format === 'json') {
            exportAsJSON(exportData);
        }
    } catch (error) {
        console.error('[DATA] Export error:', error);
        showError(`Error exporting data: ${error.message}`);
    }
}

function prepareExportData() {
    const exportData = [];

    Object.keys(state.currentData).forEach(structure => {
        const current = state.currentData[structure];
        const original = state.originalData[structure];

        exportData.push({
            Structure: structure,
            Statistic_type: current.statistic_type,
            Value_original: original ? original.cohen_d : null,
            Value_current: current.cohen_d,
            Hemisphere: current.hemisphere,
            Type: current.type,
            Is_thresholded: Number.isNaN(current.cohen_d) && !Number.isNaN(original?.cohen_d),
            Noise_floor_threshold: current.threshold ?? null,
            Reported_p_value: original?.p_value ?? null,
            Numerical_p_value_sd: original?.std_p ?? null,
            Probability_significant: original?.probability_significant ?? null,
            Originally_significant: original?.originally_significant ?? null,
            Significance_flip_probability: original?.precomputed_flip_probability ?? null,
            Alpha: original?.alpha ?? null,
            Source_test: original?.source_test ?? null,
            Source_analysis: original?.source_analysis ?? null,
            Source_group: original?.source_group ?? null,
            Original_name: current.originalName || structure
        });
    });

    logDebug(`Prepared ${exportData.length} structures for export`);
    return exportData;
}

function promptForExportFormat() {
    const format = prompt(
        'Choose export format:\n1. CSV\n2. JSON\n\nEnter "1" for CSV or "2" for JSON:',
        '1'
    );

    if (format === '1' || format === 'csv' || format === 'CSV') {
        return 'csv';
    } else if (format === '2' || format === 'json' || format === 'JSON') {
        return 'json';
    } else if (format !== null) {
        showError('Invalid format selected. Please choose 1 for CSV or 2 for JSON.');
    }

    return null;
}

function exportAsCSV(data) {
    const headers = Object.keys(data[0]);
    const csvContent = [
        headers.join(','),
        ...data.map(row => headers.map(header => {
            const value = row[header];
            if (value === null || value === undefined) return '';
            if (typeof value === 'string' && value.includes(',')) {
                return `"${value.replace(/"/g, '""')}"`;
            }
            return value;
        }).join(','))
    ].join('\n');

    const filename = generateExportFilename('csv');
    downloadFile(csvContent, filename, 'text/csv;charset=utf-8;');
    logDebug(`CSV export complete: ${filename}`);
}

function exportAsJSON(data) {
    const exportObject = {
        metadata: {
            export_date: new Date().toISOString(),
            is_thresholded: state.isThresholded,
            navr_data_loaded: state.navrDataLoaded,
            total_structures: data.length,
            thresholded_count: data.filter(d => d.Is_thresholded).length,
            atlas: state.currentAtlas || 'unknown',
            view: state.currentView || 'unknown',
            statistic_type: state.currentStatisticType || 'unknown',
            version: '2.0.0'
        },
        data: data
    };

    const jsonContent = JSON.stringify(exportObject, null, 2);
    const filename = generateExportFilename('json');
    downloadFile(jsonContent, filename, 'application/json;charset=utf-8;');
    logDebug(`JSON export complete: ${filename}`);
}

function generateExportFilename(extension) {
    const timestamp = new Date().toISOString().split('T')[0];
    const thresholdStatus = state.isThresholded ? 'thresholded' : 'original';
    return `brain_data_${thresholdStatus}_${timestamp}.${extension}`;
}

function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
}

// =============================================================================
// INITIALIZATION
// =============================================================================

export function initializeDataProcessing() {
    logDebug('Data processing module initialized');

    const csvFileInput = getElement('csvFile', 'DATA');
    if (csvFileInput) {
        csvFileInput.addEventListener('change', handleFileUpload);
    }
}
