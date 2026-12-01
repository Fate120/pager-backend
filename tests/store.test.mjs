import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OrderStore } from '../lib/store.mjs';
import { createApp } from '../lib/app.mjs';

function createTempStore(t) {
  const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'pager-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbFile = join(dir, 'test-db.json');
  return { dbFile, store: new OrderStore(dbFile) };
}

async function createTestServer(t) {
  const { store } = createTempStore(t);
  const app = createApp(store);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => {
    app.stopHeartbeat?.();
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections?.();
    return closed;
  });
  const { port } = server.address();
  return { store, baseUrl: `http://127.0.0.1:${port}` };
}

test('OrderStore creates order with sequential queueNumber and token', (t) => {
  const { dbFile, store } = createTempStore(t);

  const res1 = store.createOrder({
    paymentMethod: 'cash',
    items: [{ productName: 'Kopi Susu', quantity: 1, unitPrice: 18000, notes: 'Less sugar' }],
    cashPaid: 20000
  });

  assert.equal(res1.ticket.queueNumber, 'A001');
  assert.equal(res1.ticket.status, 'preparing');
  assert.equal(res1.ticket.callCount, 0);
  assert.match(res1.ticket.token, /^[0-9a-f]{48}$/);

  const res2 = store.createOrder({
    paymentMethod: 'qris',
    items: [{ productName: 'Roti Bakar', quantity: 2, unitPrice: 15000 }]
  });
  assert.equal(res2.ticket.queueNumber, 'A002');

  // Verify persistence
  const reloaded = new OrderStore(dbFile);
  const fetched = reloaded.getTicketByToken(res1.ticket.token);
  assert.equal(fetched.queueNumber, 'A001');
  assert.equal(fetched.itemsSummary, '1x Kopi Susu (Less sugar)');
});

test('OrderStore status lifecycle: preparing -> ready (call) -> recall -> completed', (t) => {
  const { store } = createTempStore(t);

  const { ticket } = store.createOrder({
    items: [{ productName: 'Teh Tarik', quantity: 1, unitPrice: 12000 }]
  });

  const called = store.callTicket(ticket.ticketId);
  assert.equal(called.status, 'ready');
  assert.equal(called.callCount, 1);
  assert.ok(called.calledAt);

  const recalled = store.recallTicket(ticket.ticketId);
  assert.equal(recalled.status, 'ready');
  assert.equal(recalled.callCount, 2);

  const completed = store.completeTicket(ticket.ticketId);
  assert.equal(completed.status, 'completed');
  assert.ok(completed.completedAt);
});

test('Seed products include non-empty imageUrl and addOns for Flutter catalog', (t) => {
  const { store } = createTempStore(t);
  const products = store.getProducts();
  assert.ok(products.length > 0);
  for (const product of products) {
    assert.ok(typeof product.imageUrl === 'string' && product.imageUrl.trim().length > 0);
    assert.ok(Array.isArray(product.addOns));
  }
});

test('Category and Product CRUD preserve imageUrl, addOns, and unassign deleted category', (t) => {
  const { store } = createTempStore(t);

  const cat = store.addCategory({ name: 'Signature', sortOrder: 10 });
  assert.equal(cat.name, 'Signature');
  assert.equal(cat.sortOrder, 10);

  const updatedCat = store.updateCategory(cat.id, { name: 'Signature Menu', sortOrder: 11 });
  assert.equal(updatedCat.name, 'Signature Menu');

  const prod = store.addProduct({
    categoryId: cat.id,
    name: 'Es Kopi Gula Aren',
    price: 21000,
    imageUrl: 'https://example.com/aren.jpg',
    addOns: [{ id: 'a1', name: 'Extra Shot', price: 5000 }]
  });
  assert.equal(prod.imageUrl, 'https://example.com/aren.jpg');
  assert.equal(prod.addOns.length, 1);

  assert.equal(store.deleteCategory(cat.id), true);
  const orphaned = store.getProducts().find(p => p.id === prod.id);
  assert.equal(orphaned.categoryId, null);
});

test('HTTP API exposes Flutter-compatible categories, products, orders, and reports', async (t) => {
  const { baseUrl } = await createTestServer(t);

  // Category CRUD
  const createCatRes = await fetch(`${baseUrl}/api/v1/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Dessert', sortOrder: 5 })
  });
  assert.equal(createCatRes.status, 201);
  const createdCat = await createCatRes.json();
  assert.equal(createdCat.name, 'Dessert');

  const updateCatRes = await fetch(`${baseUrl}/api/v1/categories/${createdCat.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Pastry', sortOrder: 6 })
  });
  assert.equal(updateCatRes.status, 200);
  const updatedCat = await updateCatRes.json();
  assert.equal(updatedCat.name, 'Pastry');

  // Create Cash + QRIS orders with X-Forwarded-Proto
  const order1Res = await fetch(`${baseUrl}/api/v1/pos/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Proto': 'https'
    },
    body: JSON.stringify({
      paymentMethod: 'cash',
      cashPaid: 20000,
      customerName: 'Budi',
      items: [{ productId: 1, productName: 'Kopi Susu Aksiva', unitPrice: 18000, quantity: 1 }]
    })
  });
  assert.equal(order1Res.status, 201);
  const order1 = await order1Res.json();
  assert.ok(order1.ticketUrl.startsWith('https://'));

  const order2Res = await fetch(`${baseUrl}/api/v1/pos/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      paymentMethod: 'qris',
      cashPaid: 20000,
      customerName: 'Sari',
      items: [{ productId: 4, productName: 'Matcha Latte Ice', unitPrice: 20000, quantity: 1 }]
    })
  });
  assert.equal(order2Res.status, 201);

  const today = new Date().toISOString().slice(0, 10);

  // Summary
  const summaryRes = await fetch(`${baseUrl}/api/v1/reports/summary?date=${today}`);
  assert.equal(summaryRes.status, 200);
  const summary = await summaryRes.json();
  assert.equal(summary.totalRevenue, 38000);
  assert.equal(summary.cashRevenue, 18000);
  assert.equal(summary.qrisRevenue, 20000);
  assert.equal(summary.totalOrders, 2);

  // Trend (daily, weekly, monthly)
  for (const type of ['daily', 'weekly', 'monthly']) {
    const trendRes = await fetch(`${baseUrl}/api/v1/reports/trend?type=${type}`);
    assert.equal(trendRes.status, 200);
    const trend = await trendRes.json();
    assert.ok(Array.isArray(trend) && trend.length > 0);
    assert.ok('label' in trend[0]);
    assert.ok('orders' in trend[0]);
  }

  // Hourly
  const hourlyRes = await fetch(`${baseUrl}/api/v1/reports/hourly?date=${today}`);
  assert.equal(hourlyRes.status, 200);
  const hourly = await hourlyRes.json();
  assert.ok(Array.isArray(hourly) && hourly.length >= 1);
  assert.equal(hourly.reduce((sum, h) => sum + h.revenue, 0), 38000);

  // Transactions
  const txRes = await fetch(`${baseUrl}/api/v1/reports/transactions?page=1&limit=30&date=${today}`);
  assert.equal(txRes.status, 200);
  const txBody = await txRes.json();
  assert.equal(txBody.transactions.length, 2);
  assert.ok(txBody.transactions[0].queueNumber.startsWith('A'));

  // Delete category
  const delCatRes = await fetch(`${baseUrl}/api/v1/categories/${createdCat.id}`, {
    method: 'DELETE'
  });
  assert.equal(delCatRes.status, 200);
});
