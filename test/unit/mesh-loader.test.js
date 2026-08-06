import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    MESH_LOADING_MODES,
    selectStructuresToLoad,
} from '../../js/mesh-loader.js';

const atlas = {
    cortical: ['lh_a', 'lh_b', 'rh_c'],
};

test('selectStructuresToLoad defaults to structures present in sparse data', () => {
    assert.deepEqual(
        selectStructuresToLoad(atlas, 'cortical', { lh_b: {}, rh_c: {} }),
        ['lh_b', 'rh_c'],
    );
});

test('selectStructuresToLoad supports explicit full-atlas context mode', () => {
    assert.deepEqual(
        selectStructuresToLoad(
            atlas,
            'cortical',
            { lh_b: {} },
            MESH_LOADING_MODES.CONTEXT,
        ),
        atlas.cortical,
    );
});

test('selectStructuresToLoad rejects unknown modes', () => {
    assert.throws(
        () => selectStructuresToLoad(atlas, 'cortical', {}, 'unknown'),
        /Unknown mesh loading mode/,
    );
});
