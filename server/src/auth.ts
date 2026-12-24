import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { Request, Response, NextFunction } from 'express';
import { CITY_COORDS, db } from './db.js';
import { DietType, User } from './types.js';

const JWT_SECRET = process.env.JWT_SECRET || 'twiggy-genie-dev-secret-2026';

export interface AuthPayload {
  userId: string;
}

export function signToken(userId: string): string {
  return jwt.sign({ userId } satisfies AuthPayload, JWT_SECRET, { expiresIn: '7d' });
}

export function verifyToken(token: string): User | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthPayload;
    return db.users.get(decoded.userId) ?? null;
  } catch {
    return null;
  }
}

export function createUser(params: {
  email: string;
  password?: string;
  name?: string;
  city?: string;
  address?: string;
  diet?: DietType;
  allergens?: string[];
  budget?: number;
}): User {
  const city = params.city && CITY_COORDS[params.city] ? params.city : 'Bengaluru';
  const coords = CITY_COORDS[city];
  const id = `U-${uuidv4().slice(0, 8)}`;
  const passwordHash = bcrypt.hashSync(params.password || 'eval-pass', 8);

  const user: User = {
    id,
    email: params.email.toLowerCase(),
    passwordHash,
    name: params.name || 'Twiggy User',
    city,
    address: params.address || `MG Road, ${city}`,
    lat: coords.lat,
    lng: coords.lng,
    diet: params.diet || 'veg',
    allergens: params.allergens || [],
    budget: params.budget ?? 500,
    createdAt: new Date().toISOString(),
  };

  db.users.set(user.id, user);
  db.usersByEmail.set(user.email, user);
  return user;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
  (req as Request & { user: User }).user = user;
  next();
}
