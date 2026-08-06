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

/**
 * Computes the significance-flip result (false-positive/negative risk) for
 * a structure, when a raw p-value and NPVR reference value are available.
 * Cohen's-d datasets are bridged to the t-statistic sigma_p formula via the
 * exact d->t identity, since the paper defines no sigma_p for Cohen's d
 * directly (see js/formulas.js).
 */
function computeFlipResultForStructure(structure) {
    const navrInfo = state.navrData[structure];
    const original = state.originalData[structure];
    if (!navrInfo || !original || original.p_value == null) return null;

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
    const currentCohenD = userData.cohen_d;
    const isCurrentValid = !Number.isNaN(currentCohenD) && currentCohenD !== null;

    const originalValue = state.originalData[userData.structure]?.cohen_d;
    const wasThresholded = !isCurrentValid && !Number.isNaN(originalValue) && originalValue !== null;

    const structureData = state.currentData[userData.structure] || state.originalData[userData.structure];
    const statType = structureData?.statistic_type || STATISTIC_TYPES.COHEN_D;
    const typeLabel = STATISTIC_LABELS[statType] || "Cohen's d";

    let cohenDDisplay;
    if (isCurrentValid) {
        cohenDDisplay = currentCohenD.toFixed(3);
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
        ? `<p class="structure-info-row"><strong>Noise-floor threshold:</strong> ${thresholdValue.toFixed(4)}</p>`
        : '';
    const partialRCaveat = (statType === STATISTIC_TYPES.PARTIAL_R && thresholdValue != null)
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

    structureInfo.innerHTML = `
        <div class="structure-info-card">
            <h4 class="structure-info-title">${userData.structure}</h4>
            <p class="structure-info-row"><strong>Type:</strong> ${userData.type}</p>
            <p class="structure-info-row"><strong>Hemisphere:</strong> ${userData.hemisphere}</p>
            <p class="structure-info-row"><strong>${typeLabel}:</strong> ${cohenDDisplay}</p>
            ${isCurrentValid && statType === STATISTIC_TYPES.COHEN_D ? `<p class="structure-info-row"><strong>Effect size:</strong> ${getEffectSizeLabel(Math.abs(currentCohenD))}</p>` : ''}
            ${thresholdDisplay}
            ${partialRCaveat}
            ${populationDisplay}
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

// Diverging blue/red pair (dataviz skill, references/palette.md) with a
// neutral gray midpoint - not pure white, which read as blown-out against
// the light theme's near-white scene background.
const DIVERGING_NEGATIVE = { r: 0x39 / 255, g: 0x87 / 255, b: 0xe5 / 255 }; // #3987e5
const DIVERGING_NEUTRAL = { r: 0.5, g: 0.5, b: 0.5 };
const DIVERGING_POSITIVE = { r: 0xe6 / 255, g: 0x67 / 255, b: 0x67 / 255 }; // #e66767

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

    if (normalizedValue < 0.5) {
        return lerpColor(DIVERGING_NEGATIVE, DIVERGING_NEUTRAL, normalizedValue * 2);
    }
    return lerpColor(DIVERGING_NEUTRAL, DIVERGING_POSITIVE, (normalizedValue - 0.5) * 2);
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

    updateBrainVisualization();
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
        if (!structureData) return;

        const cohenD = structureData.cohen_d;
        let colorRGB;

        const isThresholded = Number.isNaN(cohenD) || cohenD === null;

        if (isThresholded && state.showThresholdedRegions) {
            colorRGB = state.thresholdedColor;
        } else if (isThresholded && !state.showThresholdedRegions) {
            colorRGB = { r: 0.5, g: 0.5, b: 0.5 };
        } else {
            colorRGB = getColorFromCohenD(cohenD);
        }

        if (mesh.material) {
            mesh.material.color.setRGB(colorRGB.r, colorRGB.g, colorRGB.b);

            if (isThresholded && !state.showThresholdedRegions) {
                mesh.material.opacity = 0.3;
                mesh.material.transparent = true;
            } else {
                mesh.material.opacity = 0.9;
                mesh.material.transparent = false;
            }
        }

        mesh.userData.cohen_d = cohenD;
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
        console.log(`${index + 1}. ${userData.structure}: value = ${userData.cohen_d}, Type = ${userData.type}`);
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

    document.getElementById('minLabel').textContent = minVal.toFixed(1);
    document.getElementById('maxLabel').textContent = maxVal.toFixed(1);

    updateBrainVisualization();
    updateColorbar();
}

export function autoRange() {
    if (Object.keys(state.currentData).length === 0) return;

    const values = Object.values(state.currentData)
        .map(d => d.cohen_d)
        .filter(d => !Number.isNaN(d) && d !== null);

    if (values.length === 0) return;

    const min = Math.min(...values);
    const max = Math.max(...values);
    const padding = (max - min) * 0.1;

    state.colorMapping.min = min - padding;
    state.colorMapping.max = max + padding;

    document.getElementById('minRange').value = state.colorMapping.min.toFixed(1);
    document.getElementById('maxRange').value = state.colorMapping.max.toFixed(1);
    document.getElementById('minLabel').textContent = state.colorMapping.min.toFixed(1);
    document.getElementById('maxLabel').textContent = state.colorMapping.max.toFixed(1);

    updateBrainVisualization();
    updateColorbar();
}

export function updateColorbar() {
    const colorbar = document.getElementById('colorbar');
    const gradient = 'linear-gradient(to right, #3987e5 0%, #808080 50%, #e66767 100%)';
    colorbar.style.background = gradient;
}

export function handleResize() {
    if (!state.camera || !state.renderer) return;
    const { width, height } = getCanvasSize();
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height);
}
