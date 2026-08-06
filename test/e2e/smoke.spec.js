import { test, expect } from '@playwright/test';

// Fixture: gallery/Hettwer_2022/adhd/adhd_thickness_all_thresholded.csv - 68
// cortical structures, all covered by data/desikan/navr_cortical_thickness.csv.
// Expected counts (11 thresholded / 57 valid) were captured from a live run
// of the app against the fixed formula + regenerated reference data -
// not guessed. E.g. lh_fusiform: Cohen_d=-0.01, population_size=1272,
// NAVR=0.2095 -> threshold=2/sqrt(1272)*0.2095=0.01175, |−0.01|<0.01175.

test('page loads, gallery dataset loads, thresholding produces the expected counts, no console errors', async ({ page }) => {
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/index.html');
    await expect(page).toHaveTitle('Numerical variability Visualiser');
    await expect(page.locator('.app-title')).toHaveText('Numerical variability Visualiser');
    await expect(page.locator('#sidebar')).toBeVisible();
    await expect(page.locator('#gallerySection')).not.toHaveClass(/collapsed/);
    for (const sectionId of [
        'dataUploadSection',
        'colorMappingSection',
        'sceneColorsSection',
        'cameraControlsSection',
        'displayOptionsSection',
    ]) {
        await expect(page.locator(`#${sectionId}`)).toHaveClass(/collapsed/);
    }

    // Dismiss the welcome overlay (click-anywhere-to-dismiss)
    await page.locator('#canvas-container').click();

    await page.click('#loadGalleryBtn');
    await expect(page.locator('#galleryContainer')).toBeVisible();

    await page.selectOption('#paperSelect', 'Hettwer_2022');
    await page.selectOption('#diseaseSelect', 'adhd');
    await page.selectOption('#metricSelect', 'thickness');
    await page.selectOption('#subgroupSelect', 'all');
    await page.click('#loadDatasetBtn');

    await expect(page.locator('#totalCount')).toHaveText('68', { timeout: 15000 });
    await expect(page.locator('#statisticTypeIndicator')).toContainText("Cohen's d");

    await page.click('#loadNavrBtn');
    await expect(page.locator('#toggleThresholdBtn')).toBeEnabled({ timeout: 15000 });

    await page.click('#toggleThresholdBtn');
    await expect(page.locator('#nanCount')).toHaveText('11');
    await expect(page.locator('#validCount')).toHaveText('57');
    await expect(page.locator('#toggleThresholdBtn')).toHaveText('Remove Threshold');

    expect(pageErrors, `page errors: ${pageErrors.join('; ')}`).toEqual([]);
    expect(consoleErrors, `console errors: ${consoleErrors.join('; ')}`).toEqual([]);
});

test('missing population_size warns instead of silently mis-thresholding', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#canvas-container').click();
    await page.locator('#dataUploadSection h3').click();

    await page.selectOption('#metricSelectUpload', 'thickness');
    await expect(page.locator('#csvFile')).toBeEnabled();

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#csvFile').click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('adhd_cohen_d.csv'); // no population_size column

    await expect(page.locator('#totalCount')).toHaveText('68', { timeout: 15000 });
    await expect(page.locator('#thresholdWarning')).toBeVisible();
    await expect(page.locator('#thresholdWarning')).toContainText('population_size');
});
