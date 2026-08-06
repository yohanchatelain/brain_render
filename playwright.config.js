import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './test/e2e',
    timeout: 60000,
    fullyParallel: false,
    workers: 1,
    reporter: 'list',
    use: {
        baseURL: 'http://127.0.0.1:8099',
    },
    webServer: {
        command: 'python3 -m http.server 8099',
        url: 'http://127.0.0.1:8099/index.html',
        reuseExistingServer: !process.env.CI,
        timeout: 15000,
    },
});
