/**
 * Single source of truth for cross-module mutable state.
 *
 * The app previously relied on implicit shared global scope between classic
 * <script> tags (bare top-level `let`s read directly by name across files).
 * ES modules each get their own top-level scope, so every module that needs
 * shared state imports `{ state }` and reads/writes its properties -
 * mutation of an object's properties works the same way across module
 * boundaries as it did with the old bare-global pattern; only *reassigning*
 * a top-level binding would require a setter, which this design avoids.
 */
export const state = {
  // --- data-processing state ---
  currentData: {},
  originalData: {},
  navrData: {},
  isThresholded: false,
  navrDataLoaded: false,
  currentStatisticType: null,
  visualizationMode: 'statistic',

  // --- gallery state ---
  galleryData: {},
  availablePapers: [],
  currentPaper: null,
  currentDatasets: [],
  selectedDataset: null,
  currentDatasetDescription: null,

  // --- scene-renderer state ---
  scene: null,
  camera: null,
  renderer: null,
  raycaster: null,
  mouse: null,
  ambientLight: null,
  directionalLight: null,
  fillLight: null,
  hemisphereLight: null,
  colorMapping: { min: -2.0, max: 2.0 },
  colorMapName: 'blue-gray-red',
  colorMapColors: { low: '#3987e5', mid: '#808080', high: '#e66767' },
  isWireframe: false,
  currentView: 'cortical',
  currentAtlas: 'desikan',
  showThresholdedRegions: false,
  thresholdedColor: { r: 0.2, g: 0.2, b: 0.2 },
  sceneBackgroundColor: 0x1a1a2e,
  isDarkTheme: true,

  // --- mesh-loader state ---
  brainMeshes: [],

  // --- camera-controls state ---
  cameraControls: null,
};
