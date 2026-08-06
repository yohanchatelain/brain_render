import { test, expect } from '@playwright/test';

// Exercises the t-statistic path end-to-end (upload -> detection -> NAVR ->
// threshold) using the documented synthetic fixture, since no real gallery
// dataset carries anything but Cohen's d yet.
test('t-statistic CSV: detected, thresholded, and rendered without errors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/index.html');
    await page.locator('#canvas-container').click();
    await page.locator('#dataUploadSection h3').click();

    await page.selectOption('#metricSelectUpload', 'thickness');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.locator('#csvFile').click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('test/fixtures/synthetic_t_statistic.csv');

    await expect(page.locator('#totalCount')).toHaveText('3', { timeout: 15000 });
    await expect(page.locator('#statisticTypeIndicator')).toContainText('Two-sample t');
    await expect(page.locator('#thresholdWarning')).toBeHidden();
    await expect(page.locator('#valueModeSelect')).toHaveValue('statistic');
    await expect(page.locator('#colorbarValueLabel')).toHaveText('Statistical test value');

    await page.locator('#colorMappingSection h3').click();
    await page.selectOption('#colorMapSelect', 'viridis');
    await expect(page.locator('#lowColorPicker')).toHaveValue('#440154');
    await expect(page.locator('#midColorPicker')).toHaveValue('#21918c');
    await expect(page.locator('#highColorPicker')).toHaveValue('#fde725');
    await expect(page.locator('#colorbar')).toHaveAttribute('aria-label', /#440154.*#21918c.*#fde725/);

    await page.locator('#midColorPicker').fill('#123456');
    await page.locator('#midColorPicker').dispatchEvent('input');
    await expect(page.locator('#colorMapSelect')).toHaveValue('custom');
    await expect(page.locator('#colorbar')).toHaveAttribute('aria-label', /#123456/);

    expect(pageErrors).toEqual([]);
});
