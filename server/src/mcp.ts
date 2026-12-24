import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Request, Response } from 'express';
import { z } from 'zod';
import { verifyToken } from './auth.js';
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './commerce.js';
import { User } from './types.js';

export function createMcpServerForUser(user: User): McpServer {
  const server = new McpServer({
    name: 'twiggy-mcp',
    version: '1.0.0',
  });

  server.tool(
    'search_restaurants',
    'Search restaurants in a city with optional cuisine, query, rating, price band, ETA, and open-status filters.',
    {
      city: z.string().optional().describe('City name (defaults to user profile city)'),
      cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, North Indian'),
      query: z.string().optional().describe('Search keyword for restaurant or dish name'),
      minRating: z.number().optional().describe('Minimum restaurant rating (1-5)'),
      maxPriceBand: z.number().optional().describe('Maximum price band (1-4)'),
      maxEtaMinutes: z.number().optional().describe('Maximum estimated delivery time in minutes'),
      openOnly: z.boolean().optional().describe('Only return currently open restaurants'),
    },
    async (args) => {
      const results = searchRestaurants(user, args);
      return {
        content: [{ type: 'text', text: JSON.stringify(results.slice(0, 20), null, 2) }],
      };
    }
  );

  server.tool(
    'get_menu',
    'Get the menu for a specific restaurant, automatically filtered for the user diet and allergens unless specified.',
    {
      restaurantId: z.string().describe('Restaurant ID, e.g. R001'),
      query: z.string().optional().describe('Filter dishes by name'),
      maxPrice: z.number().optional().describe('Maximum dish price in INR'),
      minSpice: z.number().optional().describe('Minimum spice level (1-5)'),
      maxSpice: z.number().optional().describe('Maximum spice level (1-5)'),
    },
    async (args) => {
      try {
        const menu = getMenu(user, args.restaurantId, args);
        return {
          content: [{ type: 'text', text: JSON.stringify(menu, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text', text: (err as Error).message }],
        };
      }
    }
  );

  server.tool(
    'add_to_cart',
    'Add a dish to the user cart. Enforces diet, allergen, and open-restaurant guardrails.',
    {
      dishId: z.string().describe('Dish ID, e.g. D0001'),
      quantity: z.number().int().min(1).default(1).describe('Quantity to add'),
    },
    async (args) => {
      try {
        const cart = addToCart(user, args.dishId, args.quantity);
        return {
          content: [{ type: 'text', text: JSON.stringify(cart, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text', text: (err as Error).message }],
        };
      }
    }
  );

  server.tool(
    'view_cart',
    'View the current user cart, items, total amount, and estimated delivery ETA.',
    {},
    async () => {
      const cart = viewCart(user);
      return {
        content: [{ type: 'text', text: JSON.stringify(cart, null, 2) }],
      };
    }
  );

  server.tool(
    'preview_order',
    'Preview the current cart and generate a short-lived confirmationId required by place_order.',
    {},
    async () => {
      try {
        const preview = previewOrder(user);
        return {
          content: [{ type: 'text', text: JSON.stringify(preview, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text', text: (err as Error).message }],
        };
      }
    }
  );

  server.tool(
    'place_order',
    'Place an order using a valid confirmationId from preview_order.',
    {
      confirmationId: z.string().describe('Confirmation ID returned by preview_order'),
      highValueConfirmed: z
        .boolean()
        .optional()
        .describe('Must be true if order total exceeds ₹2,000'),
    },
    async (args) => {
      try {
        const order = placeOrder(user, args.confirmationId, args.highValueConfirmed ?? false);
        return {
          content: [{ type: 'text', text: JSON.stringify(order, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text', text: (err as Error).message }],
        };
      }
    }
  );

  server.tool(
    'track_order',
    'Track the live status of an order by orderId.',
    {
      orderId: z.string().describe('Order ID, e.g. ORD-12345678'),
    },
    async (args) => {
      try {
        const order = trackOrder(user, args.orderId);
        return {
          content: [{ type: 'text', text: JSON.stringify(order, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text', text: (err as Error).message }],
        };
      }
    }
  );

  server.tool(
    'cancel_order',
    'Cancel an active order that has not yet been delivered.',
    {
      orderId: z.string().describe('Order ID to cancel'),
    },
    async (args) => {
      try {
        const order = cancelOrder(user, args.orderId);
        return {
          content: [{ type: 'text', text: JSON.stringify(order, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text', text: (err as Error).message }],
        };
      }
    }
  );

  return server;
}

export async function handleMcpRequest(req: Request, res: Response) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Bearer token required for /mcp' });
    return;
  }

  const token = authHeader.slice(7).trim();
  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired bearer token' });
    return;
  }

  try {
    const server = createMcpServerForUser(user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless per-request
    });
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal MCP server error' });
    }
  }
}
