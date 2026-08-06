// Mesh loading and management functionality
import { state } from './app-state.js';
import { brainAtlases } from './atlas-definitions.js';
import { getHemisphere } from './formulas.js';
import { getColorFromCohenD, getVisualizationValue, updateBrainVisualization } from './scene-renderer.js';
import { showError } from './ui-utils.js';

export const MESH_LOADING_MODES = Object.freeze({
    DATA_ONLY: 'data-only',
    CONTEXT: 'context',
});

/** Select atlas structures without issuing requests for absent sparse-data regions. */
export function selectStructuresToLoad(atlas, view, currentData, mode = MESH_LOADING_MODES.DATA_ONLY) {
    const atlasStructures = [...(atlas?.[view] || [])];
    if (mode === MESH_LOADING_MODES.CONTEXT) return atlasStructures;
    if (mode !== MESH_LOADING_MODES.DATA_ONLY) {
        throw new Error(`Unknown mesh loading mode "${mode}"`);
    }
    return atlasStructures.filter((structure) =>
        Object.prototype.hasOwnProperty.call(currentData, structure)
    );
}

// Main mesh loading function
export async function loadBrainMeshes({ mode = MESH_LOADING_MODES.DATA_ONLY } = {}) {
    if (Object.keys(state.currentData).length === 0) {
        showError('No data loaded. Please upload a CSV file first.');
        return;
    }

    const objAvailable = typeof THREE.OBJLoader !== 'undefined';
    const plyAvailable = typeof THREE.PLYLoader !== 'undefined';

    if (!objAvailable && !plyAvailable) {
        showError('No mesh loaders are available. Please refresh the page and ensure internet connection for CDN access.');
        return;
    }

    const loadingEl = document.getElementById('loading');
    loadingEl.style.display = 'block';
    loadingEl.textContent = 'Loading brain meshes...';

    clearBrainMeshes();

    const atlas = brainAtlases[state.currentAtlas];
    if (!atlas) {
        showError(`Atlas "${state.currentAtlas}" not found.`);
        return;
    }

    let loadedCount = 0;
    let errorCount = 0;

    const structuresToLoad = selectStructuresToLoad(
        atlas,
        state.currentView,
        state.currentData,
        mode,
    );

    const totalCount = structuresToLoad.length;
    console.log(`Attempting to load ${totalCount} structures in ${mode} mode`);

    for (const structure of structuresToLoad) {
        try {
            const type = state.currentView;
            await loadSingleMesh(structure, type);
            loadedCount++;
            updateLoadingProgress(loadedCount, totalCount);
        } catch (error) {
            console.warn(`Could not load structure ${structure}:`, error);
            errorCount++;
        }
    }

    loadingEl.style.display = 'none';

    if (state.brainMeshes.length === 0) {
        console.warn(`No mesh files found. Creating simple visualization from CSV data.`);
    } else {
        updateBrainVisualization();
        console.log(`Successfully loaded ${state.brainMeshes.length} brain structures (${errorCount} failed)`);
    }
}

// Load a single mesh file
async function loadSingleMesh(structure, type) {
    let possiblePaths;
    if (type === 'cortical') {
        possiblePaths = [
            `meshes/${type}/${state.currentAtlas}/${structure}`,
        ];
    } else if (type === 'subcortical') {
        possiblePaths = [
            `meshes/${type}/${structure}`,
        ];
    } else {
        throw new Error(`Unknown type "${type}" for structure "${structure}"`);
    }

    // if structure contains Thalamus, add possible Thalamus paths
    if (structure.includes('Thalamus')) {
        possiblePaths.unshift(
            `meshes/${type}/${structure}-Proper`,
        );
    }

    const possibleFormats = ['obj', 'ply'];

    for (const format of possibleFormats) {
        if (format === 'obj' && typeof THREE.OBJLoader === 'undefined') {
            console.warn('OBJLoader not available, skipping OBJ files');
            continue;
        }
        if (format === 'ply' && typeof THREE.PLYLoader === 'undefined') {
            console.warn('PLYLoader not available, skipping PLY files');
            continue;
        }

        for (const basePath of possiblePaths) {
            const path = `${basePath}.${format}`;
            try {
                const object = await loadMeshFile(path, format);
                if (object) {
                    setupMeshProperties(object, structure, type);
                    state.scene.add(object);
                    console.log(`Successfully loaded ${structure} from ${path}`);
                    return object;
                }
            } catch (error) {
                console.warn(`Error loading mesh for ${structure} from ${path}:`, error);
                continue;
            }
        }
    }
    throw new Error(`Could not load mesh for ${structure} - no valid files found`);
}

// Load mesh file with appropriate loader
function loadMeshFile(path, format) {
    return new Promise((resolve, reject) => {
        let loader;

        if (format === 'obj') {
            if (typeof THREE.OBJLoader === 'undefined') {
                reject(new Error('OBJLoader not available'));
                return;
            }
            loader = new THREE.OBJLoader();
        } else if (format === 'ply') {
            if (typeof THREE.PLYLoader === 'undefined') {
                reject(new Error('PLYLoader not available - falling back to OBJ'));
                return;
            }
            loader = new THREE.PLYLoader();
        } else {
            reject(new Error('Unsupported format'));
            return;
        }

        const onLoad = (result) => {
            if (format === 'ply') {
                const material = new THREE.MeshPhongMaterial({ color: 0x888888 });
                const mesh = new THREE.Mesh(result, material);
                const group = new THREE.Group();
                group.add(mesh);
                resolve(group);
            } else {
                resolve(result);
            }
        };

        const onProgress = () => {
            // Optional: handle loading progress
        };

        const onError = (error) => {
            reject(error);
        };

        loader.load(path, onLoad, onProgress, onError);
    });
}

// Setup mesh properties and materials
function setupMeshProperties(object, structure, type) {
    object.traverse((child) => {
        if (child.isMesh) {
            // Better error handling for geometry smoothing
            try {
                if (child.geometry) {
                    if (typeof THREE.BufferGeometryUtils !== 'undefined') {
                        child.geometry.deleteAttribute("normal");
                        child.geometry = THREE.BufferGeometryUtils.mergeVertices(child.geometry);
                        child.geometry.computeVertexNormals();
                    } else {
                        console.warn('BufferGeometryUtils not available, using basic smoothing');
                        child.geometry.computeVertexNormals();
                    }
                }
            } catch (smoothingError) {
                console.warn(`Error smoothing geometry for ${structure}:`, smoothingError);
                try {
                    if (child.geometry && child.geometry.computeVertexNormals) {
                        child.geometry.computeVertexNormals();
                    }
                } catch (fallbackError) {
                    console.warn(`Fallback smoothing also failed for ${structure}:`, fallbackError);
                }
            }

            child.userData = {
                structure: structure,
                type: type,
                cohen_d: state.currentData[structure]?.cohen_d ?? NaN,
                visualization_value: getVisualizationValue(
                    state.currentData[structure],
                    state.visualizationMode,
                    structure,
                ),
                hemisphere: getHemisphere(structure)
            };

            // Better material setup
            try {
                const color = getColorFromCohenD(child.userData.visualization_value);

                // Create a new material instead of modifying existing one
                child.material = new THREE.MeshPhongMaterial({
                    color: new THREE.Color(color.r, color.g, color.b),
                    transparent: false,
                    opacity: 1,
                    side: THREE.FrontSide,
                    flatShading: false,
                    shininess: 30
                });

                child.castShadow = true;
                child.receiveShadow = true;

                state.brainMeshes.push(child);
            } catch (error) {
                console.warn(`Error setting up mesh properties for ${structure}:`, error);
                child.material = new THREE.MeshPhongMaterial({
                    color: 0x888888,
                    transparent: true,
                    opacity: 1,
                    flatShading: false
                });
                state.brainMeshes.push(child);
            }
        }
    });
}

function updateLoadingProgress(loaded, total) {
    const percentage = Math.round((loaded / total) * 100);
    const loadingEl = document.getElementById('loading');
    if (loadingEl) {
        loadingEl.textContent = `Loading brain meshes... ${percentage}% (${loaded}/${total})`;
    }
}

/** Switches cortical/subcortical view and reloads meshes for it. */
export function setView(view) {
    state.currentView = view;

    document.querySelectorAll('#corticalBtn, #subcorticalBtn').forEach(btn => {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
    });
    const activeBtn = document.getElementById(view + 'Btn');
    if (activeBtn) {
        activeBtn.classList.add('active');
        activeBtn.setAttribute('aria-pressed', 'true');
    }

    if (Object.keys(state.currentData).length > 0) {
        loadBrainMeshes();
    }
}

export function clearBrainMeshes() {
    state.brainMeshes.forEach(mesh => {
        if (mesh.parent) {
            mesh.parent.remove(mesh);
        }
    });
    state.brainMeshes = [];

    if (!state.scene) return;

    const objectsToRemove = [];
    state.scene.traverse((object) => {
        if (object.userData && (object.userData.structure || object.userData.isBrainMesh || object.userData.isBrainOutline)) {
            objectsToRemove.push(object);
        }
    });
    objectsToRemove.forEach(obj => state.scene.remove(obj));
}
