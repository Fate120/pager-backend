import express from 'express';
import QRCode from 'qrcode';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const publicDir = join(__dirname, '..', 'public');

export function createApp(store) {
  const app = express();

  // CORS middleware
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.static(publicDir));

  // In-memory SSE connections
  // ticketToken -> Set of response objects
  const ticketSubscribers = new Map();
  // Set of staff response objects
  const staffSubscribers = new Set();

  function broadcastToTicket(token, eventName, data) {
    const subscribers = ticketSubscribers.get(token);
    if (!subscribers || subscribers.size === 0) return;
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of subscribers) {
      try {
        res.write(payload);
      } catch (err) {
        // client disconnected
      }
    }
  }

  function broadcastToStaff(eventName, data) {
    if (staffSubscribers.size === 0) return;
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of staffSubscribers) {
      try {
        res.write(payload);
      } catch (err) {
        // client disconnected
      }
    }
  }

  // Global SSE heartbeat every 10 seconds
  const heartbeatTimer = setInterval(() => {
    const ping = ':ping\n\n';
    for (const set of ticketSubscribers.values()) {
      for (const res of set) {
        try { res.write(ping); } catch (e) {}
      }
    }
    for (const res of staffSubscribers) {
      try { res.write(ping); } catch (e) {}
    }
  }, 10000);
  heartbeatTimer.unref?.();

  // --- API ROUTES ---

  // 1. Config
  app.get('/api/v1/config', (req, res) => {
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.get('host');
    const cfg = store.getConfig();
    res.json({
      ...cfg,
      baseUrl: `${protocol}://${host}`
    });
  });

  const handleUpdateConfig = (req, res) => {
    const updated = store.updateConfig(req.body);
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.get('host');
    res.json({
      ...updated,
      baseUrl: `${protocol}://${host}`
    });
  };
  app.put('/api/v1/config', handleUpdateConfig);
  app.post('/api/v1/config', handleUpdateConfig);

  // Categories & Products
  app.get('/api/v1/categories', (req, res) => {
    res.json(store.getCategories());
  });

  app.post('/api/v1/categories', (req, res) => {
    const cat = store.addCategory(req.body);
    res.status(201).json(cat);
  });

  app.put('/api/v1/categories/:id', (req, res) => {
    const cat = store.updateCategory(req.params.id, req.body);
    if (!cat) return res.status(404).json({ error: 'Category not found' });
    res.json(cat);
  });

  app.delete('/api/v1/categories/:id', (req, res) => {
    const ok = store.deleteCategory(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Category not found' });
    res.json({ success: true });
  });

  app.get('/api/v1/products', (req, res) => {
    res.json(store.getProducts());
  });

  app.post('/api/v1/products', (req, res) => {
    const p = store.addProduct(req.body);
    res.status(201).json(p);
  });

  app.put('/api/v1/products/:id', (req, res) => {
    const p = store.updateProduct(req.params.id, req.body);
    if (!p) return res.status(404).json({ error: 'Product not found' });
    res.json(p);
  });

  app.delete('/api/v1/products/:id', (req, res) => {
    const ok = store.deleteProduct(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Product not found' });
    res.json({ success: true });
  });

  // 1b. Next Queue Number (peek without creating)
  app.get('/api/v1/queue/next', (req, res) => {
    res.json({
      nextQueue: store.peekNextQueueNumber()
    });
  });

  // 1c. Orders History & Reports
  app.get('/api/v1/orders', (req, res) => {
    const limit = parseInt(req.query.limit, 10) || 50;
    res.json(store.getOrders(limit));
  });

  app.get('/api/v1/reports/summary', (req, res) => {
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    res.json(store.getDailySummary(date));
  });

  const handleReportTrends = (req, res) => {
    const type = req.query.type || 'daily';
    const count = req.query.count ? parseInt(req.query.count, 10) : undefined;
    const days = req.query.days ? parseInt(req.query.days, 10) : undefined;
    res.json(store.getRevenueTrends({ type, count, days }));
  };
  app.get('/api/v1/reports/trend', handleReportTrends);
  app.get('/api/v1/reports/trends', handleReportTrends);

  app.get('/api/v1/reports/hourly', (req, res) => {
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    res.json(store.getHourlySales(date));
  });

  app.get('/api/v1/reports/top-products', (req, res) => {
    const limit = parseInt(req.query.limit, 10) || 5;
    res.json(store.getTopProducts(limit));
  });

  app.get('/api/v1/reports/transactions', (req, res) => {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 30;
    const date = req.query.date || undefined;
    res.json(store.getTransactions({ page, limit, date }));
  });

  // 2. Create POS Order
  app.post('/api/v1/pos/orders', async (req, res) => {
    const { paymentMethod = 'cash', items = [], cashPaid = 0, outletName = 'Kedai Kopi Aksiva', customerName = 'Pelanggan', orderType = 'dine_in', tableNo = '' } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Item pesanan tidak boleh kosong' });
    }

    const { order, ticket } = store.createOrder({ paymentMethod, items, cashPaid, outletName, customerName, orderType, tableNo });

    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.get('host');
    const ticketUrl = `${protocol}://${host}/t/${ticket.token}`;
    ticket.ticketUrl = ticketUrl;

    // Generate QR Code SVG
    const qrSvg = await QRCode.toString(ticketUrl, {
      type: 'svg',
      margin: 1,
      width: 220,
      color: { dark: '#000000', light: '#ffffff' }
    });

    // Notify staff stream
    broadcastToStaff('order_created', { ticket, order });

    res.status(201).json({
      orderId: ticket.ticketId,
      orderNo: ticket.orderNo,
      queueNumber: ticket.queueNumber,
      ticketToken: ticket.token,
      ticketUrl,
      qrSvg,
      ticket,
      createdAt: ticket.createdAt
    });
  });

  // 3. Active Tickets for Staff
  app.get('/api/v1/queue/active', (req, res) => {
    res.json({
      activeTickets: store.getActiveTickets(),
      allTickets: store.getAllTickets(20)
    });
  });

  // 4. Call Ticket
  app.post('/api/v1/queue/:ticketId/call', (req, res) => {
    const { ticketId } = req.params;
    const ticket = store.callTicket(ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Tiket antrean tidak ditemukan' });
    }

    // Broadcast to customer ticket (support both ticket_update and ticket:update)
    broadcastToTicket(ticket.token, 'ticket_update', ticket);
    broadcastToTicket(ticket.token, 'ticket:update', ticket);
    // Broadcast to staff
    broadcastToStaff('ticket_updated', { ticket, action: 'call' });

    res.json({ success: true, ticket });
  });

  // 5. Recall Ticket
  app.post('/api/v1/queue/:ticketId/recall', (req, res) => {
    const { ticketId } = req.params;
    const ticket = store.recallTicket(ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Tiket antrean tidak ditemukan' });
    }

    broadcastToTicket(ticket.token, 'ticket_update', ticket);
    broadcastToTicket(ticket.token, 'ticket:update', ticket);
    broadcastToStaff('ticket_updated', { ticket, action: 'recall' });

    res.json({ success: true, ticket });
  });

  // 7. Complete Ticket
  app.post('/api/v1/queue/:ticketId/complete', (req, res) => {
    const { ticketId } = req.params;
    const ticket = store.completeTicket(ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Tiket antrean tidak ditemukan' });
    }

    broadcastToTicket(ticket.token, 'ticket_update', ticket);
    broadcastToTicket(ticket.token, 'ticket:update', ticket);
    broadcastToStaff('ticket_updated', { ticket, action: 'complete' });

    res.json({ success: true, ticket });
  });

  // 7. Get Customer Ticket by Token
  app.get('/api/v1/tickets/:token', (req, res) => {
    const { token } = req.params;
    const ticket = store.getTicketByToken(token);
    if (!ticket) {
      return res.status(404).json({ error: 'Tiket antrean tidak ditemukan atau sudah kedaluwarsa' });
    }
    res.json({ ticket });
  });

  // 8. Customer Realtime SSE Stream
  app.get('/api/v1/tickets/:token/stream', (req, res) => {
    const { token } = req.params;
    const ticket = store.getTicketByToken(token);
    if (!ticket) {
      return res.status(404).send('Tiket tidak ditemukan');
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    if (!ticketSubscribers.has(token)) {
      ticketSubscribers.set(token, new Set());
    }
    ticketSubscribers.get(token).add(res);

    // Send initial snapshot
    res.write(`event: ticket_sync\ndata: ${JSON.stringify(ticket)}\n\n`);

    req.on('close', () => {
      const subs = ticketSubscribers.get(token);
      if (subs) {
        subs.delete(res);
        if (subs.size === 0) {
          ticketSubscribers.delete(token);
        }
      }
    });
  });

  // 9. Staff Realtime SSE Stream
  app.get('/api/v1/staff/stream', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    staffSubscribers.add(res);

    // Send initial snapshot
    const activeTickets = store.getActiveTickets();
    res.write(`event: staff_sync\ndata: ${JSON.stringify({ activeTickets })}\n\n`);

    req.on('close', () => {
      staffSubscribers.delete(res);
    });
  });

  // --- PAGE ROUTING ---

  // POS Page
  app.get('/pos', (req, res) => {
    res.sendFile(join(publicDir, 'pos.html'));
  });

  app.get('/', (req, res) => {
    res.redirect('/pos');
  });

  // Queue Board Page
  app.get('/queue', (req, res) => {
    res.sendFile(join(publicDir, 'queue.html'));
  });

  // Customer ticket page (/t/:token, /pelanggan, /ticket, /customer)
  app.get(['/t/:token', '/pelanggan', '/ticket', '/customer', '/t'], (req, res) => {
    res.sendFile(join(publicDir, 'ticket.html'));
  });

  // Cashier / Staff Simulator (legacy)
  app.get('/sim', (req, res) => {
    res.sendFile(join(publicDir, 'sim.html'));
  });

  app.stopHeartbeat = () => clearInterval(heartbeatTimer);

  return app;
}
