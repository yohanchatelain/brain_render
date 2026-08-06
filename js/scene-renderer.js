import { state } from './app-state.js';
import { CameraControlManager } from './camera-controls.js';
import {
    STATISTIC_TYPES,
    STATISTIC_LABELS,
    computeThreshold,
    computeSigmaP,
    computeSignificanceFlip,
    implyTStatisticFromCohenD,
} from './formulas.js';

// Theme-specific scene settings - optimized for diffused lighting
const sceneThemes = {
    dark: {
        background: 0x1a1a2e,
        backgroundHex: '#1a1a2e',
        ambientLight: 0x404040,
        ambientIntensity: 1.0,
        directionalLight: 0xffffff,
        directionalIntensity: 0.5,
        fillLight: 0x4080ff,
        fillIntensity: 0.3,
        hemisphereLight: 0x87ceeb,
        hemisphereGroundColor: 0x2f2f2f,
        hemisphereIntensity: 0.4
    },
    light: {
        background: 0xf5f5f5,
        backgroundHex: '#f5f5f5',
        ambientLight: 0xa0a0a0,
        ambientIntensity: 0.8,
        directionalLight: 0xffffff,
        directionalIntensity: 0.4,
        fillLight: 0x6090ff,
        fillIntensity: 0.2,
        hemisphereLight: 0x87ceeb,
        hemisphereGroundColor: 0xcccccc,
        hemisphereIntensity: 0.3
    }
};

function getCanvasSize() {
    const container = document.getElementById('canvas-container');
    if (container) {
        const rect = container.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
    }
    return { width: window.innerWidth, height: window.innerHeight };
}

export function animate() {
    requestAnimationFrame(animate);
    if (state.cameraControls) {
        state.cameraControls.update();
    }
    state.renderer.render(state.scene, state.camera);
}

export function setupScene() {
    state.scene = new THREE.Scene();
    state.scene.background = new THREE.Color(state.sceneBackgroundColor);

    const { width, height } = getCanvasSize();

    state.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    state.camera.position.set(100, 50, 100);

    state.renderer = new THREE.WebGLRenderer({ antialias: true });
    state.renderer.setSize(width, height);
    state.renderer.setPixelRatio(window.devicePixelRatio);
    state.renderer.shadowMap.enabled = true;
    state.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.getElementById('canvas-container').appendChild(state.renderer.domElement);

    const currentTheme = sceneThemes.dark;

    state.ambientLight = new THREE.AmbientLight(currentTheme.ambientLight, currentTheme.ambientIntensity);
    state.scene.add(state.ambientLight);

    state.hemisphereLight = new THREE.HemisphereLight(
        currentTheme.hemisphereLight,
        currentTheme.hemisphereGroundColor,
        currentTheme.hemisphereIntensity
    );
    state.scene.add(state.hemisphereLight);

    state.directionalLight = new THREE.DirectionalLight(currentTheme.directionalLight, currentTheme.directionalIntensity);
    state.directionalLight.position.set(80, 120, 60);
    state.directionalLight.castShadow = true;
    state.directionalLight.shadow.mapSize.width = 2048;
    state.directionalLight.shadow.mapSize.height = 2048;
    state.directionalLight.shadow.radius = 8;
    state.directionalLight.shadow.blurSamples = 16;
    state.scene.add(state.directionalLight);

    state.fillLight = new THREE.DirectionalLight(currentTheme.fillLight, currentTheme.fillIntensity);
    state.fillLight.position.set(-40, -30, -40);
    state.scene.add(state.fillLight);

    const pointLight = new THREE.PointLight(0xffffff, 0.4, 150);
    pointLight.position.set(0, 40, 40);
    state.scene.add(pointLight);

    state.raycaster = new THREE.Raycaster();
    state.mouse = new THREE.Vector2();
}

export function setupControls() {
    const controlManager = new CameraControlManager(state.camera, state.renderer);

    state.renderer.domElement.addEventListener('click', handleMouseClick);
    state.renderer.domElement.addEventListener('mousemove', (event) => {
        const rect = state.renderer.domElement.getBoundingClientRect();
        state.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        state.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    });

    return controlManager;
}

function handleMouseClick() {
    if (!state.brainMeshes || state.brainMeshes.length === 0) return;

    state.raycaster.setFromCamera(state.mouse, state.camera);
    const intersects = state.raycaster.intersectObjects(state.brainMeshes);

    if (intersects.length > 0) {
        const intersectedObject = intersects[0].object;
        const userData = intersectedObject.userData;

        if (userData && userData.structure) {
            showStructureInfo(userData);
        }
    }
}

export const VISUALIZATION_MODES = Object.freeze({
    P_VALUE: 'p_value',
    STATISTIC: 'statistic',
    P_UNCERTAINTY: 'p_uncertainty',
    STATISTIC_UNCERTAINTY: 'statistic_uncertainty',
    FLIP_PROBABILITY: 'flip_probability',
});

export const VISUALIZATION_MODE_LABELS = Object.freeze({
    [VISUALIZATION_MODES.P_VALUE]: 'p-value',
    [VISUALIZATION_MODES.STATISTIC]: 'Statistical test value',
    [VISUALIZATION_MODES.P_UNCERTAINTY]: 'p-value uncertainty (SD)',
    [VISUALIZATION_MODES.STATISTIC_UNCERTAINTY]: 'Statistical test value uncertainty (SD)',
    [VISUALIZATION_MODES.FLIP_PROBABILITY]: 'Probability of significance flip',
});

function optionalVisualizationNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

export function getVisualizationValue(data, mode = state.visualizationMode, structure = null) {
    if (!data) return null;

    switch (mode) {
        case VISUALIZATION_MODES.P_VALUE:
            return optionalVisualizationNumber(data.p_value);
        case VISUALIZATION_MODES.STATISTIC:
            return data.statistic_type === STATISTIC_TYPES.FLIP_PROBABILITY
                ? optionalVisualizationNumber(data.source_statistic_value)
                : optionalVisualizationNumber(data.cohen_d);
        case VISUALIZATION_MODES.P_UNCERTAINTY:
            return optionalVisualizationNumber(data.std_p);
        case VISUALIZATION_MODES.STATISTIC_UNCERTAINTY:
            return optionalVisualizationNumber(data.statistic_std);
        case VISUALIZATION_MODES.FLIP_PROBABILITY:
            return optionalVisualizationNumber(data.precomputed_flip_probability)
                ?? optionalVisualizationNumber(
                    structure ? computeFlipResultForStructure(structure)?.probability : null
                );
        default:
            return optionalVisualizationNumber(data.cohen_d);
    }
}

export function setVisualizationMode(mode, updateRange = true) {
    if (!Object.values(VISUALIZATION_MODES).includes(mode)) return;

    state.visualizationMode = mode;
    const select = document.getElementById('valueModeSelect');
    if (select) select.value = mode;

    const label = document.getElementById('colorbarValueLabel');
    if (label) label.textContent = VISUALIZATION_MODE_LABELS[mode];

    if (updateRange) autoRange();
    updateBrainVisualization();
    updateColorbar();
}

/**
 * Computes the significance-flip result (false-positive/negative risk) for
 * a structure, when a raw p-value and NPVR reference value are available.
 * Cohen's-d datasets are bridged to the t-statistic sigma_p formula via the
 * exact d->t identity, since the paper defines no sigma_p for Cohen's d
 * directly (see js/formulas.js).
 */
function computeFlipResultForStructure(structure) {
    const original = state.originalData[structure];
    if (!original) return null;

    if (original.precomputed_flip_probability != null) {
        const alpha = original.alpha ?? 0.05;
        const significant = original.originally_significant
            ?? (original.p_value != null ? original.p_value <= alpha : null);
        return {
            type: significant === true ? 'false_positive' : 'false_negative',
            probability: original.precomputed_flip_probability,
            precomputed: true,
        };
    }

    const navrInfo = state.navrData[structure];
    if (!navrInfo || original.p_value == null) return null;

    const statType = original.statistic_type;
    const df = original.df || ((original.n_patients && original.n_controls)
        ? original.n_patients + original.n_controls - 2
        : null);

    let sigmaP = null;
    if (statType === STATISTIC_TYPES.COHEN_D) {
        const t0 = implyTStatisticFromCohenD(original.cohen_d, original.n_patients, original.n_controls);
        if (t0 != null && df) {
            sigmaP = computeSigmaP(STATISTIC_TYPES.T, navrInfo.navr, { t: t0, df });
        }
    } else if (statType === STATISTIC_TYPES.T) {
        sigmaP = computeSigmaP(STATISTIC_TYPES.T, navrInfo.navr, { t: original.cohen_d, df });
    } else if (statType === STATISTIC_TYPES.F) {
        sigmaP = computeSigmaP(STATISTIC_TYPES.F, navrInfo.navr, { F: original.cohen_d, df2: original.df2 });
    } else if (statType === STATISTIC_TYPES.PARTIAL_R) {
        sigmaP = computeSigmaP(STATISTIC_TYPES.PARTIAL_R, navrInfo.navr, {
            r: original.cohen_d,
            n: original.population_size,
            k: original.k_covariates || 2,
        });
    }

    if (sigmaP == null) return null;
    return computeSignificanceFlip(original.p_value, sigmaP);
}

function showStructureInfo(userData) {
    const structureInfo = document.getElementById('structure-info');
    const currentValue = userData.visualization_value;
    const isCurrentValid = currentValue !== null
        && currentValue !== undefined
        && !Number.isNaN(currentValue);

    const originalValue = getVisualizationValue(
        state.originalData[userData.structure],
        state.visualizationMode,
        userData.structure,
    );
    const hasOriginalValue = originalValue !== undefined
        && originalValue !== null
        && !Number.isNaN(originalValue);
    const wasThresholded = state.visualizationMode === VISUALIZATION_MODES.STATISTIC
        && !isCurrentValid
        && hasOriginalValue;

    const structureData = state.currentData[userData.structure] || state.originalData[userData.structure];
    const statType = structureData?.statistic_type
        || state.currentStatisticType
        || STATISTIC_TYPES.COHEN_D;
    const typeLabel = VISUALIZATION_MODE_LABELS[state.visualizationMode]
        || STATISTIC_LABELS[statType]
        || "Cohen's d";

    let cohenDDisplay;
    if (isCurrentValid) {
        cohenDDisplay = currentValue.toPrecision(4);
    } else if (wasThresholded) {
        cohenDDisplay = `<span class="structure-info-thresholded-value">${originalValue.toFixed(3)}</span>`;
    } else {
        cohenDDisplay = '<span class="structure-info-nodata">No data</span>';
    }

    const navrPopulation = state.navrData[userData.structure];
    let thresholdValue = structureData?.threshold;
    if (thresholdValue == null && navrPopulation) {
        thresholdValue = computeThreshold(statType, navrPopulation.navr, {
            n: structureData?.population_size,
            r: statType === STATISTIC_TYPES.PARTIAL_R ? (structureData?.cohen_d ?? originalValue) : undefined,
        });
    }
    const thresholdDisplay = thresholdValue != null
        && state.visualizationMode === VISUALIZATION_MODES.STATISTIC
        ? `<p class="structure-info-row"><strong>Noise-floor threshold:</strong> ${thresholdValue.toFixed(4)}</p>`
        : '';
    const partialRCaveat = (statType === STATISTIC_TYPES.PARTIAL_R
        && thresholdValue != null
        && state.visualizationMode === VISUALIZATION_MODES.STATISTIC)
        ? `<p class="structure-info-caveat">Lower-bound estimate - actual numerical noise may be higher.</p>`
        : '';

    let populationDisplay = '';
    if (structureData?.population_size) {
        populationDisplay = `<p class="structure-info-row"><strong>Population size:</strong> ${structureData.population_size}</p>`;
        if (structureData?.n_patients && structureData?.n_controls) {
            populationDisplay += `<p class="structure-info-subtle">
                Patients: ${structureData.n_patients}, Controls: ${structureData.n_controls}
            </p>`;
        }
    }

    const flipResult = computeFlipResultForStructure(userData.structure);
    let flipDisplay = '';
    if (flipResult?.type === 'false_negative') {
        flipDisplay = `<p class="structure-info-flip flip-warning">~${Math.round(flipResult.probability * 100)}% chance this non-significant result is actually a false negative due to numerical noise.</p>`;
    } else if (flipResult?.type === 'false_positive') {
        flipDisplay = `<p class="structure-info-flip flip-danger">~${Math.round(flipResult.probability * 100)}% chance this significant result is actually a false positive due to numerical noise.</p>`;
    } else if (flipResult?.type === 'invalid' && flipResult.reason === 'beta_params_undefined') {
        flipDisplay = `<p class="structure-info-flip flip-muted">Significance-flip risk not computable for this structure.</p>`;
    }

    const retrospectiveDisplay = statType === STATISTIC_TYPES.FLIP_PROBABILITY
        ? `${structureData?.p_value != null
            ? `<p class="structure-info-row"><strong>Reported p-value:</strong> ${structureData.p_value}</p>`
            : ''}
           ${structureData?.std_p != null
            ? `<p class="structure-info-row"><strong>Numerical p-value SD:</strong> ${structureData.std_p.toPrecision(3)}</p>`
            : ''}
           ${structureData?.source_test
            ? `<p class="structure-info-row"><strong>Source test:</strong> ${structureData.source_test}</p>`
            : ''}`
        : '';

    structureInfo.innerHTML = `
        <div class="structure-info-card">
            <h4 class="structure-info-title">${userData.structure}</h4>
            <p class="structure-info-row"><strong>Type:</strong> ${userData.type}</p>
            <p class="structure-info-row"><strong>Hemisphere:</strong> ${userData.hemisphere}</p>
            <p class="structure-info-row"><strong>${typeLabel}:</strong> ${cohenDDisplay}</p>
            ${isCurrentValid && statType === STATISTIC_TYPES.COHEN_D && state.visualizationMode === VISUALIZATION_MODES.STATISTIC ? `<p class="structure-info-row"><strong>Effect size:</strong> ${getEffectSizeLabel(Math.abs(currentValue))}</p>` : ''}
            ${thresholdDisplay}
            ${partialRCaveat}
            ${populationDisplay}
            ${retrospectiveDisplay}
            ${flipDisplay}
        </div>
    `;
}

function getEffectSizeLabel(absCohenD) {
    if (absCohenD < 0.2) return 'Negligible';
    if (absCohenD < 0.5) return 'Small';
    if (absCohenD < 0.8) return 'Medium';
    return 'Large';
}

const DEFAULT_COLOR_MAP = 'blue-gray-red';
export const COLOR_MAPS = Object.freeze({
    [DEFAULT_COLOR_MAP]: Object.freeze({ low: '#3987e5', mid: '#808080', high: '#e66767' }),
    'blue-white-red': Object.freeze({ low: '#2166ac', mid: '#f7f7f7', high: '#b2182b' }),
    viridis: Object.freeze({ low: '#440154', mid: '#21918c', high: '#fde725' }),
    cividis: Object.freeze({ low: '#00204c', mid: '#7c7b78', high: '#fee838' }),
});

function lerpColor(a, b, t) {
    return {
        r: a.r + (b.r - a.r) * t,
        g: a.g + (b.g - a.g) * t,
        b: a.b + (b.b - a.b) * t,
    };
}

export function getColorFromCohenD(cohenD) {
    if (Number.isNaN(cohenD) || cohenD === null) {
        return { r: 0.5, g: 0.5, b: 0.5 };
    }

    const { min, max } = state.colorMapping;
    const normalizedValue = Math.max(0, Math.min(1, (cohenD - min) / (max - min)));
    const colors = state.colorMapColors || COLOR_MAPS[DEFAULT_COLOR_MAP];
    const low = hexToRgb(colors.low);
    const mid = hexToRgb(colors.mid);
    const high = hexToRgb(colors.high);

    if (normalizedValue < 0.5) {
        return lerpColor(low, mid, normalizedValue * 2);
    }
    return lerpColor(mid, high, (normalizedValue - 0.5) * 2);
}

export function toggleShowThresholded() {
    state.showThresholdedRegions = document.getElementById('showThresholdedCheck').checked;
    updateBrainVisualization();
}

function hexToRgb(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    return { r, g, b };
}

function hexToThreeColor(hex) {
    return parseInt(hex.slice(1), 16);
}

export function updateThresholdedColor() {
    const colorPicker = document.getElementById('thresholdedColorPicker');
    state.thresholdedColor = hexToRgb(colorPicker.value);
    updateBrainVisualization();
}

export function updateBackgroundColor() {
    const colorPicker = document.getElementById('backgroundColorPicker');
    state.sceneBackgroundColor = hexToThreeColor(colorPicker.value);
    if (state.scene) {
        state.scene.background = new THREE.Color(state.sceneBackgroundColor);
    }
}

function syncColorMapControls() {
    const select = document.getElementById('colorMapSelect');
    if (select) select.value = state.colorMapName;

    ['low', 'mid', 'high'].forEach((stop) => {
        const picker = document.getElementById(`${stop}ColorPicker`);
        if (picker) picker.value = state.colorMapColors[stop];
    });
}

export function updateColorMap() {
    const select = document.getElementById('colorMapSelect');
    const selectedName = select?.value || DEFAULT_COLOR_MAP;
    const colors = COLOR_MAPS[selectedName];

    if (colors) {
        state.colorMapName = selectedName;
        state.colorMapColors = { ...colors };
        syncColorMapControls();
    } else if (selectedName === 'custom') {
        state.colorMapName = 'custom';
    }

    updateBrainVisualization();
    updateColorbar();
}

export function updateCustomColorMap() {
    const colors = {};
    ['low', 'mid', 'high'].forEach((stop) => {
        colors[stop] = document.getElementById(`${stop}ColorPicker`)?.value
            || state.colorMapColors[stop];
    });

    state.colorMapName = 'custom';
    state.colorMapColors = colors;
    syncColorMapControls();
    updateBrainVisualization();
    updateColorbar();
}

export function resetSceneColors() {
    document.getElementById('thresholdedColorPicker').value = '#333333';
    state.thresholdedColor = { r: 0.2, g: 0.2, b: 0.2 };

    const currentTheme = state.isDarkTheme ? 'dark' : 'light';
    const themeSettings = sceneThemes[currentTheme];

    document.getElementById('backgroundColorPicker').value = themeSettings.backgroundHex;
    state.sceneBackgroundColor = themeSettings.background;
    if (state.scene) {
        state.scene.background = new THREE.Color(state.sceneBackgroundColor);
    }

    state.colorMapName = DEFAULT_COLOR_MAP;
    state.colorMapColors = { ...COLOR_MAPS[DEFAULT_COLOR_MAP] };
    syncColorMapControls();

    updateBrainVisualization();
    updateColorbar();
}

function updateSceneTheme(theme) {
    if (!state.scene || !state.ambientLight || !state.directionalLight || !state.fillLight || !state.hemisphereLight) return;

    const themeSettings = sceneThemes[theme];

    state.scene.background = new THREE.Color(themeSettings.background);
    state.sceneBackgroundColor = themeSettings.background;

    const bgPicker = document.getElementById('backgroundColorPicker');
    if (bgPicker) bgPicker.value = themeSettings.backgroundHex;

    state.ambientLight.color.setHex(themeSettings.ambientLight);
    state.ambientLight.intensity = themeSettings.ambientIntensity;

    state.hemisphereLight.color.setHex(themeSettings.hemisphereLight);
    state.hemisphereLight.groundColor.setHex(themeSettings.hemisphereGroundColor);
    state.hemisphereLight.intensity = themeSettings.hemisphereIntensity;

    state.directionalLight.color.setHex(themeSettings.directionalLight);
    state.directionalLight.intensity = themeSettings.directionalIntensity;

    state.fillLight.color.setHex(themeSettings.fillLight);
    state.fillLight.intensity = themeSettings.fillIntensity;
}

export function toggleTheme() {
    const body = document.body;
    const themeButton = document.getElementById('themeToggle');

    if (state.isDarkTheme) {
        body.classList.add('light-theme');
        if (themeButton) themeButton.textContent = '☀️';
        state.isDarkTheme = false;
        updateSceneTheme('light');
    } else {
        body.classList.remove('light-theme');
        if (themeButton) themeButton.textContent = '🌙';
        state.isDarkTheme = true;
        updateSceneTheme('dark');
    }
}

export function updateBrainVisualization() {
    if (!state.brainMeshes) return;

    state.brainMeshes.forEach(mesh => {
        const userData = mesh.userData;
        if (!userData || !userData.structure) return;

        const structureData = state.currentData[userData.structure];
        const hasData = Boolean(structureData);
        const visualizationValue = getVisualizationValue(
            structureData,
            state.visualizationMode,
            userData.structure,
        );
        const originalValue = getVisualizationValue(
            state.originalData[userData.structure],
            state.visualizationMode,
            userData.structure,
        );
        let colorRGB;

        const hasVisualizationValue = visualizationValue !== null;
        const isThresholded = state.visualizationMode === VISUALIZATION_MODES.STATISTIC
            && hasData
            && !hasVisualizationValue
            && originalValue !== null;
        const isMissing = !hasData || (!hasVisualizationValue && !isThresholded);

        if (isMissing) {
            colorRGB = { r: 0.5, g: 0.5, b: 0.5 };
        } else if (isThresholded && state.showThresholdedRegions) {
            colorRGB = state.thresholdedColor;
        } else if (isThresholded && !state.showThresholdedRegions) {
            colorRGB = { r: 0.5, g: 0.5, b: 0.5 };
        } else {
            colorRGB = getColorFromCohenD(visualizationValue);
        }

        if (mesh.material) {
            mesh.material.color.setRGB(colorRGB.r, colorRGB.g, colorRGB.b);

            if (isMissing || (isThresholded && !state.showThresholdedRegions)) {
                mesh.material.opacity = isMissing ? 0.2 : 0.3;
                mesh.material.transparent = true;
            } else {
                mesh.material.opacity = 0.9;
                mesh.material.transparent = false;
            }
        }

        mesh.userData.cohen_d = structureData?.cohen_d ?? NaN;
        mesh.userData.visualization_value = visualizationValue;
        mesh.userData.hasData = hasData && hasVisualizationValue;
    });
}

export function toggleWireframe() {
    state.isWireframe = !state.isWireframe;
    state.brainMeshes.forEach(mesh => {
        if (mesh.material && !mesh.userData.isBrainOutline) {
            mesh.material.wireframe = state.isWireframe;
        }
    });
}

export function resetView() {
    if (state.cameraControls) {
        state.cameraControls.reset();
    }
}

export function toggleInfo() {
    const interactionPanel = document.getElementById('interaction-panel');
    const regionInfoPanel = document.getElementById('region-info-panel');
    const button = document.getElementById('toggleInfoBtn');

    const isVisible = interactionPanel.style.display !== 'none';

    if (isVisible) {
        interactionPanel.style.display = 'none';
        regionInfoPanel.style.display = 'none';
        if (button) button.textContent = 'Show Info';
    } else {
        interactionPanel.style.display = 'block';
        regionInfoPanel.style.display = 'block';
        if (button) button.textContent = 'Hide Info';
    }
}

export function debugMeshes() {
    console.log('=== MESH DEBUG INFO ===');
    console.log(`Total meshes in scene: ${state.brainMeshes.length}`);
    console.log(`Current data entries: ${Object.keys(state.currentData).length}`);
    console.log(`Current view: ${state.currentView}`);
    console.log(`Current atlas: ${state.currentAtlas}`);

    state.brainMeshes.forEach((mesh, index) => {
        const userData = mesh.userData;
        console.log(`${index + 1}. ${userData.structure}: value = ${userData.visualization_value}, Type = ${userData.type}`);
    });
}

export function updateColorMapping() {
    const minVal = parseFloat(document.getElementById('minRange').value);
    const maxVal = parseFloat(document.getElementById('maxRange').value);

    if (minVal >= maxVal) {
        alert('Minimum value must be less than maximum value');
        return;
    }

    state.colorMapping.min = minVal;
    state.colorMapping.max = maxVal;

    const digits = state.visualizationMode === VISUALIZATION_MODES.P_VALUE
        || state.visualizationMode === VISUALIZATION_MODES.P_UNCERTAINTY
        || state.visualizationMode === VISUALIZATION_MODES.STATISTIC_UNCERTAINTY
        ? 4
        : 2;
    document.getElementById('minLabel').textContent = minVal.toFixed(digits);
    document.getElementById('maxLabel').textContent = maxVal.toFixed(digits);

    updateBrainVisualization();
    updateColorbar();
}

export function autoRange() {
    if (Object.keys(state.currentData).length === 0) return;

    const values = Object.entries(state.currentData)
        .map(([structure, data]) => getVisualizationValue(data, state.visualizationMode, structure))
        .filter(d => d !== null);

    if (state.visualizationMode === VISUALIZATION_MODES.FLIP_PROBABILITY) {
        state.colorMapping.min = 0;
        state.colorMapping.max = 1;
    } else {
        if (values.length === 0) return;
        const min = Math.min(...values);
        const max = Math.max(...values);
        const span = max - min;
        const padding = span > 0 ? span * 0.1 : Math.max(Math.abs(max) * 0.1, 0.001);
        const nonNegativeMode = state.visualizationMode !== VISUALIZATION_MODES.STATISTIC;
        state.colorMapping.min = nonNegativeMode ? Math.max(0, min - padding) : min - padding;
        state.colorMapping.max = max + padding;
    }

    const digits = state.visualizationMode === VISUALIZATION_MODES.P_VALUE
        || state.visualizationMode === VISUALIZATION_MODES.P_UNCERTAINTY
        || state.visualizationMode === VISUALIZATION_MODES.STATISTIC_UNCERTAINTY
        ? 4
        : 2;
    document.getElementById('minRange').value = state.colorMapping.min.toFixed(digits);
    document.getElementById('maxRange').value = state.colorMapping.max.toFixed(digits);
    document.getElementById('minLabel').textContent = state.colorMapping.min.toFixed(digits);
    document.getElementById('maxLabel').textContent = state.colorMapping.max.toFixed(digits);

    updateBrainVisualization();
    updateColorbar();
}

export function updateColorbar() {
    const colorbar = document.getElementById('colorbar');
    if (!colorbar) return;
    const { low, mid, high } = state.colorMapColors || COLOR_MAPS[DEFAULT_COLOR_MAP];
    const gradient = `linear-gradient(to right, ${low} 0%, ${mid} 50%, ${high} 100%)`;
    colorbar.style.background = gradient;
    colorbar.setAttribute('aria-label', `Color scale from ${low} through ${mid} to ${high}`);
}

export function handleResize() {
    if (!state.camera || !state.renderer) return;
    const { width, height } = getCanvasSize();
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height);
}
