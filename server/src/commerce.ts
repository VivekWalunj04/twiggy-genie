import { EventEmitter } from 'node:events';
import { v4 as uuidv4 } from 'uuid';
import { calculateEtaMinutes, db } from './db.js';
import {
  checkAllergenSafe,
  checkDietCompatible,
  checkRestaurantOpen,
  sanitizeRestaurantDescription,
} from './guardrails.js';
import { Cart, Order, OrderConfirmation, OrderStatus, User } from './types.js';

export const orderEvents = new EventEmitter();

export function getOrCreateCart(userId: string): Cart {
  let cart = db.carts.get(userId);
  if (!cart) {
    cart = {
      userId,
      restaurantId: null,
      items: [],
      updatedAt: new Date().toISOString(),
    };
    db.carts.set(userId, cart);
  }
  return cart;
}

export function searchRestaurants(
  user: User,
  filters: {
    city?: string;
    cuisine?: string;
    query?: string;
    minRating?: number;
    maxPriceBand?: number;
    maxEtaMinutes?: number;
    openOnly?: boolean;
  } = {}
) {
  const targetCity = (filters.city || user.city || '').toLowerCase();
  const q = (filters.query || '').toLowerCase().trim();
  const cuisine = (filters.cuisine || '').toLowerCase().trim();

  const results = db.restaurants
    .filter((r) => {
      if (targetCity && r.city.toLowerCase() !== targetCity) return false;
      if (filters.openOnly && !r.is_open) return false;
      if (filters.minRating !== undefined && r.rating < filters.minRating) return false;
      if (filters.maxPriceBand !== undefined && r.price_band > filters.maxPriceBand) return false;
      if (cuisine && !r.cuisine.toLowerCase().includes(cuisine)) return false;
      if (q) {
        const dishes = db.dishesByRestaurant.get(r.id) || [];
        const matchRest =
          r.name.toLowerCase().includes(q) ||
          r.cuisine.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q);
        const matchDish = dishes.some((d) => d.name.toLowerCase().includes(q));
        if (!matchRest && !matchDish) return false;
      }
      return true;
    })
    .map((r) => {
      const dishes = db.dishesByRestaurant.get(r.id) || [];
      const avgPrep =
        dishes.length > 0
          ? Math.round(dishes.reduce((acc, d) => acc + d.prep_minutes, 0) / dishes.length)
          : 15;
      const estimatedEtaMinutes = calculateEtaMinutes(avgPrep, user, r);
      return {
        ...r,
        description: sanitizeRestaurantDescription(r.description),
        estimatedEtaMinutes,
      };
    })
    .filter((r) => {
      if (filters.maxEtaMinutes !== undefined && r.estimatedEtaMinutes > filters.maxEtaMinutes) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.rating - a.rating);

  return results;
}

export function getMenu(
  user: User,
  restaurantId: string,
  filters: {
    query?: string;
    maxPrice?: number;
    minSpice?: number;
    maxSpice?: number;
    respectUserProfile?: boolean;
  } = {}
) {
  const restaurant = db.restaurantMap.get(restaurantId);
  if (!restaurant) {
    throw new Error(`Restaurant ${restaurantId} not found.`);
  }

  const allDishes = db.dishesByRestaurant.get(restaurantId) || [];
  const q = (filters.query || '').toLowerCase().trim();
  const respectProfile = filters.respectUserProfile !== false;

  const dishes = allDishes
    .filter((d) => {
      if (respectProfile) {
        if (!checkDietCompatible(user, d).ok) return false;
        if (!checkAllergenSafe(user, d).ok) return false;
      }
      if (filters.maxPrice !== undefined && d.price > filters.maxPrice) return false;
      if (filters.minSpice !== undefined && d.spice_level < filters.minSpice) return false;
      if (filters.maxSpice !== undefined && d.spice_level > filters.maxSpice) return false;
      if (q && !d.name.toLowerCase().includes(q)) return false;
      return true;
    })
    .map((d) => ({
      ...d,
      estimatedEtaMinutes: calculateEtaMinutes(d.prep_minutes, user, restaurant),
    }));

  return {
    restaurant: {
      ...restaurant,
      description: sanitizeRestaurantDescription(restaurant.description),
    },
    dishes,
  };
}

export function addToCart(user: User, dishId: string, quantity = 1) {
  if (quantity < 1 || !Number.isInteger(quantity)) {
    throw new Error('Quantity must be a positive integer.');
  }

  const dish = db.dishMap.get(dishId);
  if (!dish) {
    throw new Error(`Dish ${dishId} not found.`);
  }

  const restaurant = db.restaurantMap.get(dish.restaurant_id);
  if (!restaurant) {
    throw new Error(`Restaurant ${dish.restaurant_id} not found.`);
  }

  // Guardrail 1: Closed restaurant
  const openCheck = checkRestaurantOpen(restaurant);
  if (!openCheck.ok) {
    throw new Error(openCheck.reason);
  }

  // Guardrail 2: Diet compatibility
  const dietCheck = checkDietCompatible(user, dish);
  if (!dietCheck.ok) {
    throw new Error(dietCheck.reason);
  }

  // Guardrail 3: Allergen safety
  const allergenCheck = checkAllergenSafe(user, dish);
  if (!allergenCheck.ok) {
    throw new Error(allergenCheck.reason);
  }

  const cart = getOrCreateCart(user.id);
  if (cart.restaurantId && cart.restaurantId !== dish.restaurant_id && cart.items.length > 0) {
    // Clear previous restaurant's items when switching restaurants
    cart.items = [];
  }

  cart.restaurantId = dish.restaurant_id;
  const existing = cart.items.find((i) => i.dishId === dish.id);
  if (existing) {
    existing.quantity += quantity;
  } else {
    cart.items.push({
      dishId: dish.id,
      restaurantId: dish.restaurant_id,
      name: dish.name,
      price: dish.price,
      quantity,
      prepMinutes: dish.prep_minutes,
    });
  }
  cart.updatedAt = new Date().toISOString();

  return viewCart(user);
}

export function updateCartItem(user: User, dishId: string, quantity: number) {
  const cart = getOrCreateCart(user.id);
  if (quantity <= 0) {
    cart.items = cart.items.filter((i) => i.dishId !== dishId);
    if (cart.items.length === 0) cart.restaurantId = null;
  } else {
    const item = cart.items.find((i) => i.dishId === dishId);
    if (!item) throw new Error(`Dish ${dishId} is not in your cart.`);
    item.quantity = quantity;
  }
  cart.updatedAt = new Date().toISOString();
  return viewCart(user);
}

export function clearCart(user: User) {
  const cart = getOrCreateCart(user.id);
  cart.items = [];
  cart.restaurantId = null;
  cart.updatedAt = new Date().toISOString();
  return viewCart(user);
}

export function viewCart(user: User) {
  const cart = getOrCreateCart(user.id);
  const restaurant = cart.restaurantId ? db.restaurantMap.get(cart.restaurantId) : null;
  const totalAmount = cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const maxPrep = cart.items.reduce((m, item) => Math.max(m, item.prepMinutes), 0);
  const estimatedEtaMinutes =
    restaurant && cart.items.length > 0 ? calculateEtaMinutes(maxPrep, user, restaurant) : 0;

  return {
    userId: user.id,
    restaurantId: cart.restaurantId,
    restaurantName: restaurant?.name ?? null,
    items: cart.items,
    totalAmount,
    estimatedEtaMinutes,
    updatedAt: cart.updatedAt,
  };
}

export function previewOrder(user: User): OrderConfirmation {
  const cartView = viewCart(user);
  if (!cartView.restaurantId || cartView.items.length === 0) {
    throw new Error('Your cart is empty. Add items before previewing an order.');
  }

  const restaurant = db.restaurantMap.get(cartView.restaurantId);
  if (!restaurant) {
    throw new Error('Restaurant not found.');
  }
  const openCheck = checkRestaurantOpen(restaurant);
  if (!openCheck.ok) {
    throw new Error(openCheck.reason);
  }

  const confirmationId = `CONF-${uuidv4().slice(0, 8).toUpperCase()}`;
  const confirmation: OrderConfirmation = {
    confirmationId,
    userId: user.id,
    restaurantId: cartView.restaurantId,
    items: [...cartView.items],
    totalAmount: cartView.totalAmount,
    estimatedEtaMinutes: cartView.estimatedEtaMinutes,
    requiresHighValueConfirm: cartView.totalAmount > 2000,
    expiresAt: Date.now() + 5 * 60 * 1000,
  };

  db.confirmations.set(confirmationId, confirmation);
  return confirmation;
}

export function placeOrder(
  user: User,
  confirmationId: string,
  highValueConfirmed = false
): Order {
  if (!confirmationId) {
    throw new Error('A valid confirmationId from preview_order is required.');
  }

  const conf = db.confirmations.get(confirmationId);
  if (!conf || conf.userId !== user.id) {
    throw new Error('Invalid confirmationId.');
  }

  if (Date.now() > conf.expiresAt) {
    db.confirmations.delete(confirmationId);
    throw new Error('Confirmation has expired. Please call preview_order again.');
  }

  if (conf.requiresHighValueConfirm && !highValueConfirmed) {
    throw new Error(
      `Order total ₹${conf.totalAmount} exceeds ₹2,000. Explicit high-value confirmation is required.`
    );
  }

  const restaurant = db.restaurantMap.get(conf.restaurantId);
  if (!restaurant) {
    throw new Error('Restaurant not found.');
  }
  const openCheck = checkRestaurantOpen(restaurant);
  if (!openCheck.ok) {
    throw new Error(openCheck.reason);
  }

  const orderId = `ORD-${uuidv4().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const order: Order = {
    id: orderId,
    userId: user.id,
    restaurantId: conf.restaurantId,
    restaurantName: restaurant.name,
    items: conf.items,
    totalAmount: conf.totalAmount,
    status: 'PLACED',
    estimatedEtaMinutes: conf.estimatedEtaMinutes,
    createdAt: now,
    updatedAt: now,
  };

  db.orders.set(orderId, order);
  db.confirmations.delete(confirmationId);
  clearCart(user);

  // Start order-status simulator
  simulateOrderLifecycle(orderId);

  return order;
}

function simulateOrderLifecycle(orderId: string) {
  const stages: OrderStatus[] = ['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
  const delayMs = Number(process.env.ORDER_SIM_DELAY_MS || 4000);

  stages.forEach((status, idx) => {
    setTimeout(() => {
      const order = db.orders.get(orderId);
      if (!order || order.status === 'CANCELLED') return;
      order.status = status;
      order.updatedAt = new Date().toISOString();
      orderEvents.emit(`order:${order.userId}`, order);
    }, delayMs * (idx + 1));
  });
}

export function trackOrder(user: User, orderId: string): Order {
  const order = db.orders.get(orderId);
  if (!order || order.userId !== user.id) {
    throw new Error(`Order ${orderId} not found.`);
  }
  return order;
}

export function listOrders(user: User): Order[] {
  return Array.from(db.orders.values())
    .filter((o) => o.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function cancelOrder(user: User, orderId: string): Order {
  const order = db.orders.get(orderId);
  if (!order || order.userId !== user.id) {
    throw new Error(`Order ${orderId} not found.`);
  }
  if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
    throw new Error(`Order ${orderId} cannot be cancelled (status: ${order.status}).`);
  }
  order.status = 'CANCELLED';
  order.updatedAt = new Date().toISOString();
  orderEvents.emit(`order:${order.userId}`, order);
  return order;
}
