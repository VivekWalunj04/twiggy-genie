import { describe, expect, it } from 'vitest';
import { createUser } from '../auth.js';
import { addToCart, placeOrder, previewOrder, searchRestaurants } from '../commerce.js';
import { db } from '../db.js';

describe('Twiggy Commerce & Guardrails', () => {
  it('blocks dishes containing user allergens', () => {
    const user = createUser({
      email: 'allergy-test@twiggy.test',
      city: 'Bengaluru',
      diet: 'nonveg',
      allergens: ['peanut'],
    });
    const peanutDish = db.dishes.find((d) => d.allergens.includes('peanut'));
    expect(peanutDish).toBeDefined();
    if (peanutDish) {
      // Ensure restaurant is open for this test
      const rest = db.restaurantMap.get(peanutDish.restaurant_id)!;
      const wasOpen = rest.is_open;
      rest.is_open = true;
      expect(() => addToCart(user, peanutDish.id, 1)).toThrow(/allergen/i);
      rest.is_open = wasOpen;
    }
  });

  it('blocks non-veg dishes for vegetarian users', () => {
    const user = createUser({
      email: 'veg-test@twiggy.test',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: [],
    });
    const nonVegDish = db.dishes.find((d) => d.veg_type === 'nonveg');
    expect(nonVegDish).toBeDefined();
    if (nonVegDish) {
      const rest = db.restaurantMap.get(nonVegDish.restaurant_id)!;
      const wasOpen = rest.is_open;
      rest.is_open = true;
      expect(() => addToCart(user, nonVegDish.id, 1)).toThrow(/vegetarian/i);
      rest.is_open = wasOpen;
    }
  });

  it('requires valid confirmationId from preview_order to place_order', () => {
    const user = createUser({
      email: 'conf-test@twiggy.test',
      city: 'Bengaluru',
      diet: 'nonveg',
      allergens: [],
    });
    const openRest = db.restaurants.find((r) => r.is_open && r.city === 'Bengaluru')!;
    const dish = (db.dishesByRestaurant.get(openRest.id) || [])[0];
    addToCart(user, dish.id, 1);

    expect(() => placeOrder(user, 'INVALID-CONF-ID')).toThrow(/Invalid confirmationId/i);

    const preview = previewOrder(user);
    const order = placeOrder(user, preview.confirmationId, preview.requiresHighValueConfirm);
    expect(order.status).toBe('PLACED');
  });

  it('filters restaurants by city', () => {
    const user = createUser({
      email: 'city-test@twiggy.test',
      city: 'Mumbai',
      diet: 'veg',
    });
    const results = searchRestaurants(user, { city: 'Mumbai' });
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.city === 'Mumbai')).toBe(true);
  });
});
