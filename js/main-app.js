// Main application entry point: initialization, event wiring, orchestration.
import { state } from './app-state.js';
import {
    setupScene,
    setupControls,
    animate,
    handleResize,
    toggleTheme,
    toggleShowThresholded,
    updateThresholdedColor,
    updateBackgroundColor,
    resetSceneColors,
    toggleWireframe,
    resetView,
    toggleInfo,
    debugMeshes,
    updateColorMapping,
    updateColorMap,
    updateCustomColorMap,
    setVisualizationMode,
    autoRange,
    updateColorbar,
    updateBrainVisualization,
} from './scene-renderer.js';
import { loadBrainMeshes, setView } from './mesh-loader.js';
import {
    loadNavrData,
    toggleThresholding,
    exportThresholdedData,
    initializeDataProcessing,
    updateMeshUserData,
    updateStatistics,
} from './data-processing.js';
import {
    loadGallery,
    onPaperChange,
    onDiseaseChange,
    onMetricChange,
    onSubgroupChange,
    onMetricUploadChange,
    loadSelectedDataset,
    loadRandomExample,
    refreshGallery,
} from './gallery-manager.js';

function addEventListenerSafe(elementId, event, handler) {
    const element = document.getElementById(elementId);
    if (element) {
        element.addEventListener(event, handler);
    } else {
        console.warn(`[APP] Element not found: ${elementId}`);
    }
}

function handleAtlasChange() {
    const newAtlas = document.getElementById('atlasSelect').value;
    if (newAtlas === state.currentAtlas) return;

    state.currentAtlas = newAtlas;

    // Reset NPVR data when atlas changes - reference tables are atlas-specific
    state.navrData = {};
    state.navrDataLoaded = false;
    state.isThresholded = false;

    const toggleBtn = document.getElementById('toggleThresholdBtn');
    if (toggleBtn) {
        toggleBtn.disabled = true;
        toggleBtn.textContent = 'Apply Threshold';
        toggleBtn.classList.remove('is-active-threshold');
    }
    const statusEl = document.getElementById('thresholdStatus');
    if (statusEl) statusEl.textContent = 'No NPVR data loaded';

    // Restore original (unthresholded) data since the threshold no longer applies
    if (Object.keys(state.originalData).length > 0) {
        state.currentData = {};
        Object.keys(state.originalData).forEach(structure => {
            state.currentData[structure] = { ...state.originalData[structure] };
        });
        updateMeshUserData();
        updateStatistics();
        updateBrainVisualization();
    }

    if (Object.keys(state.currentData).length > 0) {
        loadBrainMeshes();
    }
}

function setupCollapsibleSections() {
    document.querySelectorAll('.section').forEach(section => {
        const header = section.querySelector('h3');
        if (!header) return;
        const wrapper = document.createElement('div');
        wrapper.classList.add('section-content');

        Array.from(section.childNodes).forEach(node => {
            if (node !== header) wrapper.appendChild(node);
        });

        section.innerHTML = '';
        section.appendChild(header);
        section.appendChild(wrapper);

        const indicator = document.createElement('span');
        indicator.classList.add('toggle-indicator');
        indicator.setAttribute('aria-hidden', 'true');
        const initiallyExpanded = section.id === 'gallerySection';
        section.classList.toggle('collapsed', !initiallyExpanded);
        indicator.textContent = initiallyExpanded ? '▼' : '▲';
        header.appendChild(indicator);

        header.setAttribute('tabindex', '0');
        header.setAttribute('role', 'button');
        header.setAttribute('aria-expanded', String(initiallyExpanded));

        const toggle = () => {
            section.classList.toggle('collapsed');
            const isCollapsed = section.classList.contains('collapsed');
            indicator.textContent = isCollapsed ? '▲' : '▼';
            header.setAttribute('aria-expanded', String(!isCollapsed));
        };

        header.addEventListener('click', toggle);
        header.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggle();
            }
        });
    });
}

function showInitialMessage() {
    const loading = document.getElementById('loading');
    loading.style.display = 'block';
    loading.innerHTML = `
        <div class="loading-welcome">
            <h3>Numerical variability Visualiser</h3>
            <p><strong>Browse the gallery for sample datasets</strong></p>
            <p>or</p>
            <p><strong>Upload a CSV file with "Structure", an effect-size/statistic column, and "population_size"</strong></p>
            <p class="loading-welcome-hint">Click anywhere to dismiss this message</p>
        </div>
    `;

    const hideMessage = () => {
        loading.style.display = 'none';
        document.removeEventListener('click', hideMessage);
    };

    setTimeout(() => {
        document.addEventListener('click', hideMessage);
    }, 100);
}

function setupInitialState() {
    const csvFile = document.getElementById('csvFile');
    const uploadWarning = document.getElementById('uploadWarning');

    if (csvFile) csvFile.disabled = true;
    if (uploadWarning) uploadWarning.style.display = 'block';

    onMetricUploadChange();
}

function setupEventListeners() {
    // File upload handler is wired by initializeDataProcessing() (data-processing.js).

    // Gallery
    addEventListenerSafe('loadGalleryBtn', 'click', loadGallery);
    addEventListenerSafe('randomExampleBtn', 'click', loadRandomExample);
    addEventListenerSafe('refreshGalleryBtn', 'click', refreshGallery);
    addEventListenerSafe('paperSelect', 'change', onPaperChange);
    addEventListenerSafe('diseaseSelect', 'change', onDiseaseChange);
    addEventListenerSafe('metricSelect', 'change', onMetricChange);
    addEventListenerSafe('subgroupSelect', 'change', onSubgroupChange);
    addEventListenerSafe('loadDatasetBtn', 'click', loadSelectedDataset);

    // View buttons
    addEventListenerSafe('corticalBtn', 'click', () => setView('cortical'));
    addEventListenerSafe('subcorticalBtn', 'click', () => setView('subcortical'));

    // Atlas / metric selectors
    addEventListenerSafe('atlasSelect', 'change', handleAtlasChange);
    addEventListenerSafe('metricSelectUpload', 'change', onMetricUploadChange);

    // Color mapping
    addEventListenerSafe('updateRangeBtn', 'click', updateColorMapping);
    addEventListenerSafe('autoRangeBtn', 'click', autoRange);
    addEventListenerSafe('minRange', 'change', updateColorMapping);
    addEventListenerSafe('maxRange', 'change', updateColorMapping);
    addEventListenerSafe('valueModeSelect', 'change', (event) => {
        setVisualizationMode(event.target.value);
        updateStatistics();
    });
    addEventListenerSafe('colorMapSelect', 'change', updateColorMap);
    addEventListenerSafe('lowColorPicker', 'input', updateCustomColorMap);
    addEventListenerSafe('midColorPicker', 'input', updateCustomColorMap);
    addEventListenerSafe('highColorPicker', 'input', updateCustomColorMap);

    // Scene colors
    addEventListenerSafe('thresholdedColorPicker', 'change', updateThresholdedColor);
    addEventListenerSafe('backgroundColorPicker', 'change', updateBackgroundColor);
    addEventListenerSafe('resetColorsBtn', 'click', resetSceneColors);

    // Display options
    addEventListenerSafe('wireframeBtn', 'click', toggleWireframe);
    addEventListenerSafe('resetViewBtn', 'click', resetView);
    addEventListenerSafe('toggleInfoBtn', 'click', toggleInfo);
    addEventListenerSafe('debugMeshesBtn', 'click', debugMeshes);

    // Thresholding
    addEventListenerSafe('loadNavrBtn', 'click', loadNavrData);
    addEventListenerSafe('toggleThresholdBtn', 'click', toggleThresholding);
    addEventListenerSafe('exportDataBtn', 'click', exportThresholdedData);
    addEventListenerSafe('showThresholdedCheck', 'change', toggleShowThresholded);

    // Theme
    addEventListenerSafe('themeToggle', 'click', toggleTheme);

    window.addEventListener('resize', handleResize);
}

function init() {
    setupScene();
    state.cameraControls = setupControls();
    setupEventListeners();
    setupCollapsibleSections();
    initializeDataProcessing();

    setTimeout(() => {
        setupInitialState();
    }, 100);

    updateColorbar();
    showInitialMessage();
    animate();
}

function startApplication() {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}

startApplication();

window.addEventListener('beforeunload', () => {
    if (state.cameraControls) {
        state.cameraControls.dispose();
    }
});
