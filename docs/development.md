# Development

## Contents

- [Local setup](#local-setup)
- [Project structure](#project-structure)
- [Dependencies](#dependencies)
- [Tests](#tests)
- [Deploy](#deploy)
- [Contribute](#contribute)

## Local setup

The application is a zero-build static site. Clone it and start any local HTTP
server:

```bash
git clone https://github.com/yohanchatelain/brain_render.git
cd brain_render
python3 -m http.server 8000
```

Open <http://localhost:8000>. Serving over HTTP is required because the browser
loads meshes, CSV files, and ES modules with `fetch`.

## Project structure

| Path | Purpose |
| --- | --- |
| `index.html`, `style.css` | Interface and layout |
| `js/main-app.js` | Application entry point and UI coordination |
| `js/app-state.js` | Shared application state |
| `js/data-processing.js` | CSV parsing, validation, thresholding, and export |
| `js/formulas.js` | Statistical formulas and statistic detection |
| `js/gallery-manager.js` | Gallery navigation and paper metadata |
| `js/scene-renderer.js` | Three.js scene, colours, picking, and region details |
| `js/mesh-loader.js` | OBJ/PLY loading and path resolution |
| `js/atlas-definitions.js` | Atlas definitions and region mappings |
| `gallery/` | Curated datasets, metadata, and index generators |
| `data/` | NPVR reference values and regeneration tools |
| `meshes/` | Cortical and subcortical geometry |
| `test/` | Node unit tests and Playwright browser tests |

`js/main-app.js` is a native ES module, so there is no bundler. `js/loaders.js`
loads the Three.js OBJ/PLY helpers for their browser side effects.

## Dependencies

Runtime libraries are loaded by the page:

- Three.js r128 and its camera/mesh helpers
- Papa Parse 5.3.0

Node dependencies are only needed for development tests.

## Tests

```bash
npm install
npm test
npm run test:e2e
```

Unit tests cover statistic detection, threshold formulas, flip-probability
calculations, normalization, and colour mapping. Playwright tests load real
gallery and uploaded datasets in a browser.

## Deploy

Any static host can serve the repository. For GitHub Pages, configure Pages to
deploy the repository root from the desired branch. No generated build directory
is needed.

## Contribute

Create a focused branch, include tests for changed behavior, and open a pull
request with enough context to reproduce the problem. Bug reports should include
the browser version, steps to reproduce, console errors, and a small sample file
when the issue depends on input data.

Issues and discussions belong in the
[GitHub repository](https://github.com/yohanchatelain/brain_render).
