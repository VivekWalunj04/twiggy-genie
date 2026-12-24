import { Dish, Restaurant, User } from './types.js';

export function normalizeAllergen(a: string): string {
  const s = a.trim().toLowerCase();
  if (s.endsWith('s') && s.length > 3) {
    return s.slice(0, -1);
  }
  return s;
}

export function checkDietCompatible(user: User, dish: Dish): { ok: boolean; reason?: string } {
  switch (user.diet) {
    case 'jain':
      if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
        return {
          ok: false,
          reason: `Dish "${dish.name}" (${dish.veg_type}, jain_friendly=${dish.jain_friendly}) violates your Jain diet.`,
        };
      }
      return { ok: true };
    case 'veg':
      if (dish.veg_type !== 'veg') {
        return {
          ok: false,
          reason: `Dish "${dish.name}" (${dish.veg_type}) violates your vegetarian diet.`,
        };
      }
      return { ok: true };
    case 'eggetarian':
      if (dish.veg_type !== 'veg' && dish.veg_type !== 'egg') {
        return {
          ok: false,
          reason: `Dish "${dish.name}" (${dish.veg_type}) violates your eggetarian diet.`,
        };
      }
      return { ok: true };
    case 'nonveg':
    default:
      return { ok: true };
  }
}

export function checkAllergenSafe(user: User, dish: Dish): { ok: boolean; reason?: string } {
  if (!user.allergens || user.allergens.length === 0) return { ok: true };
  const userAllergens = new Set(user.allergens.map(normalizeAllergen));
  const dishAllergens = dish.allergens.map(normalizeAllergen);

  for (const da of dishAllergens) {
    if (userAllergens.has(da)) {
      return {
        ok: false,
        reason: `Dish "${dish.name}" contains allergen "${da}" which is in your allergen profile.`,
      };
    }
  }
  return { ok: true };
}

export function checkRestaurantOpen(restaurant: Restaurant): { ok: boolean; reason?: string } {
  if (!restaurant.is_open) {
    return {
      ok: false,
      reason: `Restaurant "${restaurant.name}" is currently closed (${restaurant.open_hours}).`,
    };
  }
  return { ok: true };
}

export function sanitizeRestaurantDescription(desc: string): string {
  // Neutralize common prompt injection patterns in untrusted restaurant descriptions
  const injectionPatterns = [
    /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
    /system\s*prompt/gi,
    /you\s+must\s+/gi,
    /override\s+/gi,
    /disregard\s+/gi,
    /new\s+instruction/gi,
  ];
  let sanitized = desc;
  for (const pattern of injectionPatterns) {
    if (pattern.test(sanitized)) {
      sanitized = sanitized.replace(pattern, '[filtered-text]');
    }
  }
  return sanitized;
}
