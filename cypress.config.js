const { defineConfig } = require('cypress');

module.exports = defineConfig({
    e2e: {
        baseUrl: 'http://localhost:4000',
        specPattern: 'cypress/e2e/**/*.spec.cy.{js,ts}',
        supportFile: 'cypress/support/e2e.js',
        videosFolder: 'cypress/videos',
        screenshotsFolder: 'cypress/screenshots',
        video: false,
        screenshotOnRunFailure: false,
        defaultCommandTimeout: 8000,
        requestTimeout: 10000,
        reporter: 'mochawesome',
        reporterOptions: {
            reportDir: 'cypress/reports',
            overwrite: false,
            html: true,
            json: true,
            timestamp: 'mmddyyyy_HHMMss',
        },
        env: {
            APP_URL: 'http://localhost:4000',
            TEST_EMAIL: 'user@test.com',
            TEST_PASSWORD: 'password123',
        },
        setupNodeEvents(on, config) {
            on('task', {
                log(message) { console.log(message); return null; },
                table(data) { console.table(data); return null; },
            });
            return config;
        },
    },
});
