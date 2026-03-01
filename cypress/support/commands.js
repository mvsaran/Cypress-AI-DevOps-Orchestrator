// cypress/support/commands.js

/**
 * cy.login(email, password) — logs in via UI
 */
Cypress.Commands.add('login', (email = 'user@test.com', password = 'password123') => {
    cy.visit('/');
    cy.get('[data-cy=email-input]').clear().type(email);
    cy.get('[data-cy=password-input]').clear().type(password);
    cy.get('[data-cy=login-btn]').click();
    cy.get('[data-cy=products-heading]', { timeout: 8000 }).should('be.visible');
});

/**
 * cy.loginViaApi() — faster login that bypasses UI
 */
Cypress.Commands.add('loginViaApi', (email = 'user@test.com', password = 'password123') => {
    cy.request('POST', '/api/auth/login', { email, password }).then(res => {
        expect(res.status).to.eq(200);
        Cypress.env('authToken', res.body.token);
        window.localStorage.setItem('authToken', res.body.token);
    });
});

/**
 * cy.addToCartViaApi(productId) — adds item via API
 */
Cypress.Commands.add('addToCartViaApi', (productId) => {
    cy.request({
        method: 'POST',
        url: '/api/cart/add',
        body: { productId, qty: 1 },
        headers: { 'x-session-id': 'cypress-session' },
    });
});

/**
 * cy.clearCart() — empties cart via API
 */
Cypress.Commands.add('clearCart', () => {
    cy.request({
        method: 'DELETE',
        url: '/api/cart',
        headers: { 'x-session-id': 'cypress-session' },
        failOnStatusCode: false,
    });
});
