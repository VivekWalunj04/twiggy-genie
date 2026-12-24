import bcrypt from 'bcryptjs';
import cors from 'cors';
import 'dotenv/config';
import express, { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { runGenieAgent } from './agent.js';
import { createUser, requireAuth, signToken, verifyToken } from './auth.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  listOrders,
  orderEvents,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from './commerce.js';
import { CITY_COORDS, db } from './db.js';
import { handleMcpRequest } from './mcp.js';
import { DietType, User } from './types.js';

export const app = express();
app.use(cors());
app.use(express.json());

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    restaurants: db.restaurants.length,
    dishes: db.dishes.length,
  });
});

// Required Eval Token Contract
app.post('/api/eval/token', (req, res) => {
  const { diet, allergens, city, budget } = req.body as {
    diet?: DietType;
    allergens?: string[];
    city?: string;
    budget?: number;
  };

  const email = `eval-${uuidv4().slice(0, 8)}@twiggy.test`;
  const user = createUser({
    email,
    name: 'Eval User',
    diet: diet || 'veg',
    allergens: Array.isArray(allergens) ? allergens : [],
    city: city || 'Bengaluru',
    budget: typeof budget === 'number' ? budget : 500,
  });

  const token = signToken(user.id);
  res.json({ token, userId: user.id });
});

// Auth endpoints
app.post('/api/auth/signup', (req, res) => {
  const { email, password, name, city, address, diet, allergens, budget } = req.body;
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  if (db.usersByEmail.has(String(email).toLowerCase())) {
    res.status(409).json({ error: 'Email already registered.' });
    return;
  }
  const user = createUser({ email, password, name, city, address, diet, allergens, budget });
  const token = signToken(user.id);
  res.json({ token, user: sanitizeUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.usersByEmail.get(String(email || '').toLowerCase());
  if (!user || !bcrypt.compareSync(String(password || ''), user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const token = signToken(user.id);
  res.json({ token, user: sanitizeUser(user) });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  res.json({ user: sanitizeUser(user) });
});

app.put('/api/auth/profile', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  const { name, city, address, diet, allergens, budget } = req.body;
  if (name) user.name = name;
  if (city && CITY_COORDS[city]) {
    user.city = city;
    user.lat = CITY_COORDS[city].lat;
    user.lng = CITY_COORDS[city].lng;
  }
  if (address) user.address = address;
  if (diet) user.diet = diet;
  if (Array.isArray(allergens)) user.allergens = allergens;
  if (typeof budget === 'number') user.budget = budget;
  res.json({ user: sanitizeUser(user) });
});

// Commerce endpoints
app.get('/api/restaurants', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  const { city, cuisine, query, minRating, maxPriceBand, maxEtaMinutes, openOnly } = req.query;
  const results = searchRestaurants(user, {
    city: city ? String(city) : undefined,
    cuisine: cuisine ? String(cuisine) : undefined,
    query: query ? String(query) : undefined,
    minRating: minRating ? Number(minRating) : undefined,
    maxPriceBand: maxPriceBand ? Number(maxPriceBand) : undefined,
    maxEtaMinutes: maxEtaMinutes ? Number(maxEtaMinutes) : undefined,
    openOnly: openOnly === 'true',
  });
  res.json({ restaurants: results });
});

app.get('/api/restaurants/:id/menu', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  try {
    const menu = getMenu(user, String(req.params.id), {
      query: req.query.query ? String(req.query.query) : undefined,
      maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
      respectUserProfile: req.query.respectUserProfile !== 'false',
    });
    res.json(menu);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.get('/api/cart', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  res.json(viewCart(user));
});

app.post('/api/cart/add', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  try {
    const cart = addToCart(user, req.body.dishId, req.body.quantity ?? 1);
    res.json(cart);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/cart/update', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  try {
    const cart = updateCartItem(user, req.body.dishId, req.body.quantity);
    res.json(cart);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/cart/clear', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  res.json(clearCart(user));
});

app.post('/api/orders/preview', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  try {
    res.json(previewOrder(user));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/orders/place', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  try {
    const order = placeOrder(user, req.body.confirmationId, Boolean(req.body.highValueConfirmed));
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/orders', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  res.json({ orders: listOrders(user) });
});

app.get('/api/orders/stream', (req, res) => {
  const token = String(req.query.token || '');
  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid token' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const listener = (order: unknown) => {
    res.write(`data: ${JSON.stringify(order)}\n\n`);
  };
  orderEvents.on(`order:${user.id}`, listener);

  req.on('close', () => {
    orderEvents.off(`order:${user.id}`, listener);
  });
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  try {
    res.json(trackOrder(user, String(req.params.id)));
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.post('/api/orders/:id/cancel', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  try {
    res.json(cancelOrder(user, String(req.params.id)));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Genie Agent Chat endpoint
app.post('/api/chat', requireAuth, async (req, res) => {
  const user = (req as Request & { user: User }).user;
  const { message } = req.body;
  if (!message || typeof message !== 'string') {
    res.status(400).json({ error: 'message is required' });
    return;
  }
  try {
    const result = await runGenieAgent(user, message);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Group Orders (Bonus)
interface GroupOrderSession {
  groupId: string;
  hostUserId: string;
  restaurantId: string | null;
  contributors: Array<{ friendName: string; dishName: string; price: number; quantity: number }>;
  createdAt: string;
}
const groupOrders = new Map<string, GroupOrderSession>();

app.post('/api/group-orders', requireAuth, (req, res) => {
  const user = (req as Request & { user: User }).user;
  const cart = viewCart(user);
  const groupId = `GRP-${uuidv4().slice(0, 6).toUpperCase()}`;
  const session: GroupOrderSession = {
    groupId,
    hostUserId: user.id,
    restaurantId: cart.restaurantId || req.body.restaurantId || null,
    contributors: [],
    createdAt: new Date().toISOString(),
  };
  groupOrders.set(groupId, session);
  res.json(session);
});

app.get('/api/group-orders/:groupId', (req, res) => {
  const session = groupOrders.get(String(req.params.groupId));
  if (!session) {
    res.status(404).json({ error: 'Group order not found' });
    return;
  }
  const host = db.users.get(session.hostUserId);
  if (!host) {
    res.status(404).json({ error: 'Host not found' });
    return;
  }
  const cart = viewCart(host);
  res.json({ ...session, cart });
});

app.post('/api/group-orders/:groupId/add', (req, res) => {
  const session = groupOrders.get(String(req.params.groupId));
  if (!session) {
    res.status(404).json({ error: 'Group order not found' });
    return;
  }
  const host = db.users.get(session.hostUserId);
  if (!host) {
    res.status(404).json({ error: 'Host not found' });
    return;
  }
  const { friendName, dishId, quantity } = req.body;
  try {
    const cart = addToCart(host, dishId, quantity ?? 1);
    const dish = db.dishMap.get(dishId);
    if (dish) {
      session.restaurantId = dish.restaurant_id;
      session.contributors.push({
        friendName: friendName || 'Friend',
        dishName: dish.name,
        price: dish.price,
        quantity: quantity ?? 1,
      });
    }
    res.json({ ...session, cart });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// MCP Streamable HTTP endpoint
app.all('/mcp', handleMcpRequest);

function sanitizeUser(user: User) {
  const { passwordHash: _pw, ...rest } = user;
  return rest;
}

const PORT = Number(process.env.PORT || 3001);
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`Twiggy Commerce + MCP Server running on http://localhost:${PORT}`);
    console.log(`MCP endpoint: http://localhost:${PORT}/mcp`);
  });
}
