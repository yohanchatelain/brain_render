/**
 * Gallery Manager Module
 *
 * Handles browsing, selection, and loading of curated datasets from the
 * gallery: hierarchical selection (paper -> disease -> metric -> subgroup),
 * random dataset selection, and paper metadata display.
 */

import { state } from './app-state.js';
import { processCsvData } from './data-processing.js';
import { setView } from './mesh-loader.js';
import { createLogger, getElement } from './ui-utils.js';

const logDebug = createLogger('GALLERY');

const GALLERY_CONFIG = {
    INDEX_FILE: 'gallery/index.json',
    BASE_PATH: 'gallery/',
    SELECTORS: {
        PAPER: 'paperSelect',
        DISEASE: 'diseaseSelect',
        METRIC: 'metricSelect',
        SUBGROUP: 'subgroupSelect',
        METRIC_UPLOAD: 'metricSelectUpload'
    },
    ELEMENTS: {
        CONTAINER: 'galleryContainer',
        STATUS: 'galleryStatus',
        PAPER_INFO: 'paperInfo',
        LOAD_BTN: 'loadDatasetBtn',
        RANDOM_BTN: 'randomExampleBtn',
        REFRESH_BTN: 'refreshGalleryBtn'
    }
};

function updateStatus(message) {
    const statusElement = getElement(GALLERY_CONFIG.ELEMENTS.STATUS, 'GALLERY');
    if (statusElement) {
        statusElement.textContent = message;
    }
    logDebug(`Status: ${message}`);
}

const SUBGROUP_ACRONYMS = new Map([
    ['pd', 'PD'],
    ['hc', 'HC'],
    ['mci', 'MCI'],
    ['mmse', 'MMSE'],
    ['moca', 'MoCA'],
    ['updrs', 'UPDRS'],
    ['hamd', 'HAMD'],
    ['ledd', 'LEDD'],
    ['upsit', 'UPSIT'],
]);

function formatSubgroupLabel(subgroup) {
    if (!subgroup) return '';

    const withoutTestSuffix = subgroup
        .replace(/^retrospective-/, '')
        .replace(/-(?:f|t|r)$/i, '');

    return withoutTestSuffix
        .replace(/cross-sectional/gi, 'cross_sectional')
        .replace(/group-differences/gi, 'group_differences')
        .replace(/partial-correlation/gi, 'partial_correlation')
        .split('-')
        .map((word) => {
            if (word === 'cross_sectional') return 'Cross-sectional';
            if (word === 'group_differences') return 'Group differences';
            if (word === 'partial_correlation') return 'Partial correlation';
            return SUBGROUP_ACRONYMS.get(word.toLowerCase())
                || `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
        })
        .join(' ');
}

function populateDropdown(selectId, items, placeholder = null, labelFormatter = (item) => item) {
    const select = getElement(selectId, 'GALLERY');
    if (!select) return;

    const defaultText = placeholder || `Select ${selectId.replace('Select', '')}...`;
    select.innerHTML = `<option value="">${defaultText}</option>`;

    items.forEach(item => {
        const option = document.createElement('option');
        option.value = item;
        option.textContent = labelFormatter(item);
        select.appendChild(option);
    });
}

function resetDropdowns(dropdownNames) {
    dropdownNames.forEach(name => {
        const select = getElement(`${name}Select`, 'GALLERY');
        if (select) {
            select.innerHTML = `<option value="">Select ${name}...</option>`;
        }
    });
}

function hideElements(elementIds) {
    elementIds.forEach(id => {
        const element = getElement(id, 'GALLERY');
        if (element) element.classList.add('hidden');
    });
}

function showElements(elementIds) {
    elementIds.forEach(id => {
        const element = getElement(id, 'GALLERY');
        if (element) element.classList.remove('hidden');
    });
}

// =============================================================================
// DROPDOWN EVENT HANDLERS
// =============================================================================

export async function onPaperChange() {
    const paperSelect = getElement(GALLERY_CONFIG.SELECTORS.PAPER, 'GALLERY');
    const selectedPaper = paperSelect?.value;

    resetDropdowns(['disease', 'metric', 'subgroup']);
    hideElements([
        GALLERY_CONFIG.SELECTORS.DISEASE,
        GALLERY_CONFIG.SELECTORS.METRIC,
        GALLERY_CONFIG.SELECTORS.SUBGROUP,
        GALLERY_CONFIG.ELEMENTS.PAPER_INFO,
        GALLERY_CONFIG.ELEMENTS.LOAD_BTN
    ]);

    if (!selectedPaper) {
        updateStatus('Please select a paper.');
        return;
    }

    state.selectedDataset = null;
    state.currentPaper = selectedPaper;
    state.currentDatasets = state.galleryData[selectedPaper] || [];

    if (state.currentDatasets.length === 0) {
        updateStatus('No datasets for this paper.');
        return;
    }

    await displayBasicPaperInfo(selectedPaper);
    showElements([GALLERY_CONFIG.ELEMENTS.PAPER_INFO]);

    const diseases = [...new Set(state.currentDatasets.map(d => d.disease))].sort();
    populateDropdown(GALLERY_CONFIG.SELECTORS.DISEASE, diseases);
    showElements([GALLERY_CONFIG.SELECTORS.DISEASE]);

    updateStatus(`Paper "${selectedPaper}" selected (${state.currentDatasets.length} datasets)`);
}

export function onDiseaseChange() {
    const diseaseSelect = getElement(GALLERY_CONFIG.SELECTORS.DISEASE, 'GALLERY');
    const disease = diseaseSelect?.value;

    resetDropdowns(['metric', 'subgroup']);
    hideElements([
        GALLERY_CONFIG.SELECTORS.METRIC,
        GALLERY_CONFIG.SELECTORS.SUBGROUP,
        GALLERY_CONFIG.ELEMENTS.LOAD_BTN
    ]);

    if (!disease) return;

    const filtered = state.currentDatasets.filter(d => d.disease === disease);
    const metrics = [...new Set(filtered.map(d => d.metric))].sort();

    populateDropdown(GALLERY_CONFIG.SELECTORS.METRIC, metrics);
    showElements([GALLERY_CONFIG.SELECTORS.METRIC]);

    updateStatus(`Disease "${disease}" (${filtered.length} datasets)`);
}

export function onMetricUploadChange() {
    const metricSelect = getElement(GALLERY_CONFIG.SELECTORS.METRIC_UPLOAD, 'GALLERY');
    const metric = metricSelect?.value;

    const csvFile = getElement('csvFile', 'GALLERY');
    const uploadWarning = getElement('uploadWarning', 'GALLERY');

    if (!metric) {
        if (csvFile) {
            csvFile.disabled = true;
            csvFile.setAttribute('disabled', 'disabled');
        }
        if (uploadWarning) uploadWarning.style.display = 'block';
    } else {
        if (csvFile) {
            csvFile.disabled = false;
            csvFile.removeAttribute('disabled');
        }
        if (uploadWarning) uploadWarning.style.display = 'none';
    }
}

export function onMetricChange() {
    const diseaseSelect = getElement(GALLERY_CONFIG.SELECTORS.DISEASE, 'GALLERY');
    const metricSelect = getElement(GALLERY_CONFIG.SELECTORS.METRIC, 'GALLERY');

    const disease = diseaseSelect?.value;
    const metric = metricSelect?.value;

    resetDropdowns(['subgroup']);
    hideElements([GALLERY_CONFIG.SELECTORS.SUBGROUP, GALLERY_CONFIG.ELEMENTS.LOAD_BTN]);

    if (!metric) return;

    const filtered = state.currentDatasets.filter(d => d.disease === disease && d.metric === metric);
    const subgroups = [...new Set(filtered.map(d => d.subgroup))].sort();

    populateDropdown(GALLERY_CONFIG.SELECTORS.SUBGROUP, subgroups, null, formatSubgroupLabel);
    showElements([GALLERY_CONFIG.SELECTORS.SUBGROUP]);

    updateStatus(`Metric "${metric}" (${filtered.length} datasets)`);
}

export async function onSubgroupChange() {
    const diseaseSelect = getElement(GALLERY_CONFIG.SELECTORS.DISEASE, 'GALLERY');
    const metricSelect = getElement(GALLERY_CONFIG.SELECTORS.METRIC, 'GALLERY');
    const subgroupSelect = getElement(GALLERY_CONFIG.SELECTORS.SUBGROUP, 'GALLERY');

    const disease = diseaseSelect?.value;
    const metric = metricSelect?.value;
    const subgroup = subgroupSelect?.value;

    hideElements([GALLERY_CONFIG.ELEMENTS.LOAD_BTN]);

    if (!subgroup) return;

    state.selectedDataset = state.currentDatasets.find(d =>
        d.disease === disease && d.metric === metric && d.subgroup === subgroup
    );

    if (state.selectedDataset) {
        showElements([GALLERY_CONFIG.ELEMENTS.LOAD_BTN]);
        updateStatus(`Dataset: ${disease} / ${metric} / ${subgroup}`);
        await loadPaperDescription(state.currentPaper, state.selectedDataset.description);
    } else {
        console.error('[GALLERY] Dataset not found for selection');
        updateStatus('Dataset not found.');
    }
}

// =============================================================================
// GALLERY LOADING AND MANAGEMENT
// =============================================================================

export async function loadGallery() {
    updateStatus('Loading...');

    try {
        const response = await fetch(GALLERY_CONFIG.INDEX_FILE);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: Failed to load gallery index`);
        }

        const files = await response.json();
        processGalleryFiles(files);
        populatePaperSelect();

        showElements([
            GALLERY_CONFIG.ELEMENTS.CONTAINER,
            GALLERY_CONFIG.ELEMENTS.RANDOM_BTN,
            GALLERY_CONFIG.ELEMENTS.REFRESH_BTN
        ]);

        updateStatus(`Loaded ${state.availablePapers.length} papers`);
    } catch (error) {
        console.error('[GALLERY] Error loading gallery:', error);
        updateStatus('Error loading gallery');
    }
}

function processGalleryFiles(files) {
    state.galleryData = {};
    state.availablePapers = [];

    files.forEach(file => {
        const paper = file.paper;
        if (!state.galleryData[paper]) {
            state.galleryData[paper] = [];
        }

        state.galleryData[paper].push({
            ...file,
            csvPath: `${GALLERY_CONFIG.BASE_PATH}${file.file}`,
            description: file.description ? `${GALLERY_CONFIG.BASE_PATH}${file.description}` : null
        });
    });

    state.availablePapers = Object.keys(state.galleryData).sort();
}

function populatePaperSelect() {
    populateDropdown(GALLERY_CONFIG.SELECTORS.PAPER, state.availablePapers, 'Select a paper...');
}

export function refreshGallery() {
    state.galleryData = {};
    state.availablePapers = [];
    state.currentDatasets = [];
    state.selectedDataset = null;
    state.currentPaper = null;
    state.currentDatasetDescription = null;

    hideElements([
        GALLERY_CONFIG.ELEMENTS.CONTAINER,
        GALLERY_CONFIG.ELEMENTS.RANDOM_BTN,
        GALLERY_CONFIG.ELEMENTS.REFRESH_BTN
    ]);

    showElements(['loadGalleryBtn']);

    resetDropdowns(['paper', 'disease', 'metric', 'subgroup']);
    hideElements([
        GALLERY_CONFIG.SELECTORS.DISEASE,
        GALLERY_CONFIG.SELECTORS.METRIC,
        GALLERY_CONFIG.SELECTORS.SUBGROUP,
        GALLERY_CONFIG.ELEMENTS.PAPER_INFO,
        GALLERY_CONFIG.ELEMENTS.LOAD_BTN
    ]);

    updateStatus('Click "Browse Gallery" to explore available datasets');
}

// =============================================================================
// PAPER INFORMATION DISPLAY
// =============================================================================

async function loadPaperDescription(paper, descPath) {
    try {
        if (!descPath) {
            throw new Error('No description path provided');
        }

        const response = await fetch(descPath);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: Description not found`);
        }

        let data = await response.json();
        if (Array.isArray(data)) {
            data = data[0];
        }

        state.currentDatasetDescription = data;
        displayPaperInfo(data);
    } catch (error) {
        console.warn('[GALLERY] Failed to load paper description:', error);
        state.currentDatasetDescription = null;
        await displayBasicPaperInfo(paper);
    }
}

function displayPaperInfo(paperData) {
    const titleElement = getElement('paperTitle', 'GALLERY');
    const detailsElement = getElement('paperDetails', 'GALLERY');
    const urlElement = getElement('paperUrl', 'GALLERY');
    const bibtexElement = getElement('paperBibtex', 'GALLERY');
    const bibtexTextElement = getElement('paperBibtexText', 'GALLERY');

    if (titleElement) {
        titleElement.textContent = paperData.title || '';
    }

    if (detailsElement) {
        const excludeFields = ['url', 'doi', 'bibtex', 'title', 'paper', 'file', 'description', 'statistic_type'];
        const details = Object.entries(paperData)
            .filter(([key]) => !excludeFields.includes(key))
            .map(([key, value]) => `<p><strong>${key}:</strong> ${value}</p>`)
            .join('');
        const selectedDatasetDetails = state.selectedDataset
            ? `<p><strong>Dataset:</strong> ${formatSubgroupLabel(state.selectedDataset.subgroup)}</p>
               ${state.selectedDataset.statistical_test
                    ? `<p><strong>Statistical test:</strong> ${state.selectedDataset.statistical_test}</p>`
                    : ''}`
            : '';
        detailsElement.innerHTML = `${details}${selectedDatasetDetails}`;
    }

    if (urlElement) {
        const articleUrl = paperData.url
            || (paperData.doi
                ? `https://doi.org/${String(paperData.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '')}`
                : '');
        if (articleUrl) {
            urlElement.href = articleUrl;
            urlElement.style.display = 'inline';
        } else {
            urlElement.style.display = 'none';
        }
    }

    if (bibtexElement && bibtexTextElement) {
        if (paperData.bibtex) {
            bibtexTextElement.textContent = paperData.bibtex;
            bibtexElement.classList.remove('hidden');
        } else {
            bibtexTextElement.textContent = '';
            bibtexElement.classList.add('hidden');
        }
    }

    showElements([GALLERY_CONFIG.ELEMENTS.PAPER_INFO]);
}

async function displayBasicPaperInfo(paper) {
    const titleElement = getElement('paperTitle', 'GALLERY');
    const detailsElement = getElement('paperDetails', 'GALLERY');
    const urlElement = getElement('paperUrl', 'GALLERY');
    const bibtexElement = getElement('paperBibtex', 'GALLERY');

    if (titleElement) titleElement.textContent = paper;
    if (detailsElement) detailsElement.innerHTML = '<p><em>No detailed information available</em></p>';
    if (urlElement) urlElement.style.display = 'none';
    if (bibtexElement) bibtexElement.classList.add('hidden');

    showElements([GALLERY_CONFIG.ELEMENTS.PAPER_INFO]);
}

// =============================================================================
// DATASET LOADING
// =============================================================================

export async function loadSelectedDataset() {
    if (!state.selectedDataset) {
        console.error('[GALLERY] No dataset selected');
        updateStatus('No dataset selected');
        return;
    }

    try {
        // Force Desikan atlas for Gallery datasets
        state.currentAtlas = 'desikan';
        const atlasSelect = document.getElementById('atlasSelect');
        if (atlasSelect) atlasSelect.value = 'desikan';

        setViewAndMetricFromDataset(state.selectedDataset);

        const response = await fetch(state.selectedDataset.csvPath);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: Failed to load CSV`);
        }

        const text = await response.text();

        Papa.parse(text, {
            header: true,
            dynamicTyping: true,
            skipEmptyLines: true,
            complete: (results) => {
                processCsvData(results.data, {
                    statisticType: state.currentDatasetDescription?.statistic_type,
                });
            },
            error: (error) => {
                console.error('[GALLERY] CSV parsing error:', error);
                updateStatus('Error parsing CSV data');
            }
        });
    } catch (error) {
        console.error('[GALLERY] Error loading dataset:', error);
        updateStatus(`Failed to load dataset: ${error.message}`);
    }
}

function setViewAndMetricFromDataset(dataset) {
    if (dataset.metric === 'subcortical_volume') {
        setView('subcortical');
    } else if (dataset.metric === 'thickness' || dataset.metric === 'area') {
        setView('cortical');
    }

    const metricSelectUpload = getElement(GALLERY_CONFIG.SELECTORS.METRIC_UPLOAD, 'GALLERY');
    if (metricSelectUpload) {
        let metricValue;
        switch (dataset.metric) {
            case 'thickness': metricValue = 'thickness'; break;
            case 'area': metricValue = 'area'; break;
            case 'subcortical_volume': metricValue = 'volume'; break;
            default:
                console.warn(`[GALLERY] Unknown metric: ${dataset.metric}`);
                metricValue = dataset.metric;
        }

        metricSelectUpload.value = metricValue;
        metricSelectUpload.dispatchEvent(new Event('change'));
    }
}

// =============================================================================
// RANDOM DATASET SELECTION
// =============================================================================

export async function loadRandomExample() {
    if (!state.galleryData || Object.keys(state.galleryData).length === 0) {
        updateStatus('Please load the gallery first');
        return;
    }

    try {
        state.currentAtlas = 'desikan';
        const atlasSelect = document.getElementById('atlasSelect');
        if (atlasSelect) atlasSelect.value = 'desikan';

        const allDatasets = [];
        Object.keys(state.galleryData).forEach(paper => {
            state.galleryData[paper].forEach(dataset => {
                allDatasets.push({ paper, ...dataset });
            });
        });

        if (allDatasets.length === 0) {
            updateStatus('No datasets available in gallery');
            return;
        }

        const randomIndex = Math.floor(Math.random() * allDatasets.length);
        const randomDataset = allDatasets[randomIndex];

        updateStatus(`Loading random example: ${randomDataset.paper} - ${randomDataset.disease} - ${randomDataset.metric}`);

        state.selectedDataset = randomDataset;
        state.currentPaper = randomDataset.paper;

        await loadPaperDescription(randomDataset.paper, randomDataset.description);
        await loadSelectedDataset();

        updateStatus(`Random example loaded: ${randomDataset.paper} - ${randomDataset.disease} - ${randomDataset.metric}`);
    } catch (error) {
        console.error('[GALLERY] Error loading random example:', error);
        updateStatus(`Failed to load random example: ${error.message}`);
    }
}
