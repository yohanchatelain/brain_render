import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brainAtlases } from '../../js/atlas-definitions.js';

// Guards against the atlas region list silently drifting out of sync with
// data/regenerate_navr_reference.py's region allowlist (derived from these
// same lists) or with the reference NAVR CSVs' expected row counts.
test('desikan atlas: 34 cortical regions x 2 hemispheres = 68', () => {
    assert.equal(brainAtlases.desikan.cortical.length, 68);
});

test('desikan atlas: 12 subcortical structures x 2 hemispheres = 24', () => {
    assert.equal(brainAtlases.desikan.subcortical.length, 24);
});
