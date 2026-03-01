// cypress/support/e2e.js
import './commands';

// Silence uncaught exceptions from the app that aren't test failures
Cypress.on('uncaught:exception', (err) => {
    if (err.message.includes('ResizeObserver') || err.message.includes('Non-Error')) return false;
    return true;
});
