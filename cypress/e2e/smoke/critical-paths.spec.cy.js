// cypress/e2e/smoke/critical-paths.spec.cy.js
describe('Smoke — Critical User Journeys', () => {
    it('should complete end-to-end purchase flow', () => {
        // Login
        cy.visit('/');
        cy.get('[data-cy=email-input]').clear().type('user@test.com');
        cy.get('[data-cy=password-input]').clear().type('password123');
        cy.get('[data-cy=login-btn]').click();

        // Wait for page transition to complete
        cy.get('[data-cy=products-heading]').should('be.visible');

        // Add to cart
        cy.get('[data-cy=add-to-cart-btn-6]').should('be.visible').click();
        cy.get('#cart-count').should('contain', '1');

        // Go to checkout
        cy.get('[data-cy=cart-toggle-btn]').click();
        cy.get('[data-cy=proceed-checkout-btn]').click();
        cy.get('[data-cy=payment-section]').should('be.visible');

        // Pay
        cy.get('[data-cy=card-number-input]').type('4242424242424242');
        cy.get('[data-cy=card-expiry-input]').type('12/28');
        cy.get('[data-cy=card-cvv-input]').type('456');
        cy.get('[data-cy=payment-submit-btn]').click();

        // --- TOGGLE DEMO STATE HERE ---

        // ✅ OPTION A: SUCCESS (Currently Commented out)
        cy.get('[data-cy=order-id]', { timeout: 10000 }).should('be.visible').and('contain', 'ORD');
        cy.get('[data-cy=continue-shopping-btn]').should('be.visible');

        // ❌ OPTION B: FAILURE (Currently ENABLED for Demo)
        //throw new Error("CRITICAL_BLOCKER: Database Corruption Detected. Payment records could not be written to the master database (ECONNREFUSED). DO NOT RELEASE.");
    });

    it('should verify /health endpoint responds OK', () => {
        cy.request('/health').then(res => {
            expect(res.status).to.eq(200);
        });
    });

    it('should load products from the API', () => {
        cy.request('/api/products').then(res => {
            expect(res.status).to.eq(200);
            expect(res.body.products).to.have.length.greaterThan(0);
        });
    });
});
