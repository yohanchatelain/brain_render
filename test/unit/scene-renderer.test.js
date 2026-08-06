import { test } from 'node:test';
import assert from 'node:assert/strict';

import { STATISTIC_TYPES } from '../../js/formulas.js';
import {
    VISUALIZATION_MODES,
    getVisualizationValue,
} from '../../js/scene-renderer.js';

test('getVisualizationValue selects each retrospective display mode', () => {
    const data = {
        statistic_type: STATISTIC_TYPES.FLIP_PROBABILITY,
        cohen_d: 0.12,
        p_value: 0.013,
        source_statistic_value: 4.884,
        std_p: 0.0141,
        statistic_std: 0.838,
        precomputed_flip_probability: 0.0278,
    };

    assert.equal(getVisualizationValue(data, VISUALIZATION_MODES.P_VALUE), 0.013);
    assert.equal(getVisualizationValue(data, VISUALIZATION_MODES.STATISTIC), 4.884);
    assert.equal(getVisualizationValue(data, VISUALIZATION_MODES.P_UNCERTAINTY), 0.0141);
    assert.equal(getVisualizationValue(data, VISUALIZATION_MODES.STATISTIC_UNCERTAINTY), 0.838);
    assert.equal(getVisualizationValue(data, VISUALIZATION_MODES.FLIP_PROBABILITY), 0.0278);
});

test('getVisualizationValue reports unavailable source values as null', () => {
    const data = {
        statistic_type: STATISTIC_TYPES.FLIP_PROBABILITY,
        source_statistic_value: '',
        statistic_std: null,
    };

    assert.equal(getVisualizationValue(data, VISUALIZATION_MODES.STATISTIC), null);
    assert.equal(getVisualizationValue(data, VISUALIZATION_MODES.STATISTIC_UNCERTAINTY), null);
});
