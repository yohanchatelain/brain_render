import { test, expect } from '@playwright/test';

test('retrospective flip probabilities load as derived gallery values', async ({ page }) => {
    const pageErrors = [];
    const consoleErrors = [];
    const requestedSubcorticalMeshes = new Set();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('request', (request) => {
        if (request.method() === 'HEAD' && request.url().includes('/meshes/subcortical/')) {
            requestedSubcorticalMeshes.add(request.url());
        }
    });
    page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text());
    });

    await page.goto('/index.html');
    await page.locator('#canvas-container').click();
    await page.click('#loadGalleryBtn');

    await page.selectOption('#paperSelect', 'Chagas_2017');
    await page.selectOption('#diseaseSelect', 'parkinson');
    await page.selectOption('#metricSelect', 'subcortical_volume');
    await expect(page.locator('#subgroupSelect option[value="retrospective-cross-sectional-f"]'))
        .toHaveText('Cross-sectional');
    await page.selectOption('#subgroupSelect', 'retrospective-cross-sectional-f');
    await expect(page.locator('#paperDetails')).toContainText('Statistical test: F-test');
    await expect(page.locator('#paperUrl')).toBeVisible();
    await expect(page.locator('#paperUrl')).toHaveAttribute(
        'href',
        'https://www.sciencedirect.com/science/article/pii/S0022395616301881',
    );
    await page.click('#loadDatasetBtn');

    await expect(page.locator('#totalCount')).toHaveText('3', { timeout: 15000 });
    await expect(page.locator('#significantCount')).toHaveText('3');
    await expect.poll(() => requestedSubcorticalMeshes.size, { timeout: 15000 }).toBeGreaterThan(20);
    await expect(page.locator('#statisticTypeIndicator')).toContainText('Significance-flip probability');
    await expect(page.locator('#valueModeSelect')).toHaveValue('flip_probability');
    await expect(page.locator('#colorbarValueLabel')).toHaveText('Probability of significance flip');
    await expect(page.locator('#minLabel')).toHaveText('0.00');
    await expect(page.locator('#maxLabel')).toHaveText('1.00');

    await page.locator('#colorMappingSection h3').click();
    const valueModes = [
        ['p_value', 'p-value'],
        ['statistic', 'Statistical test value'],
        ['p_uncertainty', 'p-value uncertainty (SD)'],
        ['statistic_uncertainty', 'Statistical test value uncertainty (SD)'],
        ['flip_probability', 'Probability of significance flip'],
    ];
    for (const [mode, label] of valueModes) {
        await page.selectOption('#valueModeSelect', mode);
        await expect(page.locator('#colorbarValueLabel')).toHaveText(label);
        await expect(page.locator('#validCount')).toHaveText('3');
    }

    await expect(page.locator('#thresholdWarning')).toBeHidden();
    await expect(page.locator('#toggleThresholdBtn')).toHaveText('Threshold Not Applicable');
    await expect(page.locator('#thresholdStatus')).toContainText('no additional NPVR threshold');

    expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
    expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
});
