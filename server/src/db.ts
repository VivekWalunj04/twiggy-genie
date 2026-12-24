import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cart, Dish, Order, OrderConfirmation, Restaurant, User } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASET_DIR = path.resolve(__dirname, '../../dataset/twiggy_genie_v1');

export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.7041, lng: 77.1025 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function calculateEtaMinutes(prepMinutes: number, user: User, restaurant: Restaurant): number {
  const distKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  // Assume ~2.5 mins per km in city traffic, minimum 5 mins travel
  const travelMinutes = Math.max(5, Math.round(distKm * 2.5));
  return prepMinutes + travelMinutes;
}

class InMemoryDB {
  restaurants: Restaurant[] = [];
  dishes: Dish[] = [];
  restaurantMap = new Map<string, Restaurant>();
  dishMap = new Map<string, Dish>();
  dishesByRestaurant = new Map<string, Dish[]>();

  users = new Map<string, User>();
  usersByEmail = new Map<string, User>();
  carts = new Map<string, Cart>();
  confirmations = new Map<string, OrderConfirmation>();
  orders = new Map<string, Order>();

  constructor() {
    this.seed();
  }

  seed() {
    const restPath = path.join(DATASET_DIR, 'restaurants.json');
    const dishPath = path.join(DATASET_DIR, 'dishes.json');

    this.restaurants = JSON.parse(fs.readFileSync(restPath, 'utf-8')) as Restaurant[];
    this.dishes = JSON.parse(fs.readFileSync(dishPath, 'utf-8')) as Dish[];

    for (const r of this.restaurants) {
      this.restaurantMap.set(r.id, r);
      this.dishesByRestaurant.set(r.id, []);
    }

    for (const d of this.dishes) {
      this.dishMap.set(d.id, d);
      const list = this.dishesByRestaurant.get(d.restaurant_id);
      if (list) {
        list.push(d);
      }
    }
  }
}

export const db = new InMemoryDB();
