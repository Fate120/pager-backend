import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

const DEFAULT_CONFIG = {
  outletName: 'Kedai Kopi Aksiva',
  address: 'Jl. Rinjani No. 12, Semarang',
  phoneNumber: '08562872671',
  receiptCustomText: 'Terima kasih atas kunjungan Anda!'
};

const DEFAULT_CATEGORIES = [
  { id: 1, name: 'Kopi', emoji: '☕', sortOrder: 1 },
  { id: 2, name: 'Non-Kopi', emoji: '🍵', sortOrder: 2 },
  { id: 3, name: 'Makanan', emoji: '🥪', sortOrder: 3 },
  { id: 4, name: 'Camilan', emoji: '🍟', sortOrder: 4 }
];

const DEFAULT_PRODUCTS = [
  {
    id: 1,
    categoryId: 1,
    name: 'Kopi Susu Aksiva',
    price: 18000,
    isAvailable: true,
    emoji: '☕',
    imageUrl: 'https://images.unsplash.com/photo-1517256064527-09c73fc73e38?w=300&auto=format&fit=crop&q=80',
    addOns: []
  },
  {
    id: 2,
    categoryId: 1,
    name: 'Americano Double',
    price: 15000,
    isAvailable: true,
    emoji: '☕',
    imageUrl: 'https://images.unsplash.com/photo-1551030173-122aabc4489c?w=300&auto=format&fit=crop&q=80',
    addOns: []
  },
  {
    id: 3,
    categoryId: 1,
    name: 'Caramel Macchiato',
    price: 22000,
    isAvailable: true,
    emoji: '☕',
    imageUrl: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=300&auto=format&fit=crop&q=80',
    addOns: []
  },
  {
    id: 4,
    categoryId: 2,
    name: 'Matcha Latte Ice',
    price: 20000,
    isAvailable: true,
    emoji: '🍵',
    imageUrl: 'https://images.unsplash.com/photo-1536256263959-770b48d82b0a?w=300&auto=format&fit=crop&q=80',
    addOns: []
  },
  {
    id: 5,
    categoryId: 2,
    name: 'Lemon Tea Segar',
    price: 12000,
    isAvailable: true,
    emoji: '🍋',
    imageUrl: 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?w=300&auto=format&fit=crop&q=80',
    addOns: []
  },
  {
    id: 6,
    categoryId: 3,
    name: 'Croissant Cokelat',
    price: 18000,
    isAvailable: true,
    emoji: '🥐',
    imageUrl: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=300&auto=format&fit=crop&q=80',
    addOns: []
  },
  {
    id: 7,
    categoryId: 3,
    name: 'Roti Bakar Srikaya',
    price: 16000,
    isAvailable: true,
    emoji: '🍞',
    imageUrl: 'https://images.unsplash.com/photo-1525351484163-7529414344d8?w=300&auto=format&fit=crop&q=80',
    addOns: []
  },
  {
    id: 8,
    categoryId: 4,
    name: 'Kentang Goreng Truffle',
    price: 15000,
    isAvailable: true,
    emoji: '🍟',
    imageUrl: 'https://images.unsplash.com/photo-1576107232684-1279f390859f?w=300&auto=format&fit=crop&q=80',
    addOns: []
  }
];

function normalizeAddOns(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list.map((addon, idx) => ({
    id: addon?.id ? String(addon.id) : String(idx + 1),
    name: String(addon?.name ?? ''),
    price: Number(addon?.price ?? 0) || 0
  }));
}

function formatDayMonth(dateStr) {
  const [, month, day] = dateStr.split('-');
  return `${day}/${month}`;
}

export class OrderStore {
  constructor(filePath) {
    this.filePath = filePath;
    mkdirSync(dirname(filePath), { recursive: true });
    this.state = this._load();
    if (!this.state.config) {
      this.state.config = { ...DEFAULT_CONFIG };
    }
    if (!Array.isArray(this.state.categories) || this.state.categories.length === 0) {
      this.state.categories = DEFAULT_CATEGORIES.map(c => ({ ...c }));
    }
    if (!Array.isArray(this.state.products) || this.state.products.length === 0) {
      this.state.products = DEFAULT_PRODUCTS.map(p => ({ ...p, addOns: [...p.addOns] }));
    } else {
      const seedImages = new Map(DEFAULT_PRODUCTS.map(p => [p.id, p.imageUrl]));
      this.state.products = this.state.products.map(p => ({
        ...p,
        imageUrl: p.imageUrl !== undefined ? p.imageUrl : (p.image_url ?? seedImages.get(p.id) ?? null),
        addOns: normalizeAddOns(p.addOns ?? p.addons)
      }));
    }
  }

  _load() {
    if (existsSync(this.filePath)) {
      try {
        return JSON.parse(readFileSync(this.filePath, 'utf8'));
      } catch (err) {
        console.error('Failed to load store, initializing empty:', err.message);
      }
    }
    return {
      dailySequence: 0,
      currentDate: new Date().toISOString().slice(0, 10),
      config: { ...DEFAULT_CONFIG },
      orders: [],
      tickets: {} // token -> ticket
    };
  }

  _save() {
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    renameSync(tmp, this.filePath);
  }

  _nextQueueNumber() {
    const today = new Date().toISOString().slice(0, 10);
    if (this.state.currentDate !== today) {
      this.state.currentDate = today;
      this.state.dailySequence = 0;
    }
    this.state.dailySequence += 1;
    const num = String(this.state.dailySequence).padStart(3, '0');
    return `A${num}`;
  }

  peekNextQueueNumber() {
    const today = new Date().toISOString().slice(0, 10);
    let seq = this.state.dailySequence;
    if (this.state.currentDate !== today) {
      seq = 0;
    }
    const num = String(seq + 1).padStart(3, '0');
    return `A${num}`;
  }

  createOrder({ paymentMethod = 'cash', items = [], cashPaid = 0, outletName = 'Kedai Kopi Aksiva', customerName = 'Pelanggan', orderType = 'dine_in', tableNo = '' }) {
    const now = new Date().toISOString();
    const queueNumber = this._nextQueueNumber();
    const orderNo = `TRX-${now.slice(0, 10).replace(/-/g, '')}-${String(this.state.orders.length + 1).padStart(4, '0')}`;
    const token = randomBytes(24).toString('hex');
    const ticketId = randomBytes(16).toString('hex');

    const normalizedItems = (items || []).map((it, idx) => {
      const unitPrice = Number(it.unitPrice ?? it.price ?? 0);
      const quantity = Number(it.quantity ?? 1);
      const name = it.productName || it.itemName || it.name || 'Menu';
      return {
        id: it.id ?? idx + 1,
        productId: it.productId ?? it.id,
        itemName: name,
        productName: name,
        name,
        unitPrice,
        price: unitPrice,
        quantity,
        subtotal: unitPrice * quantity,
        notes: it.notes || '',
        selectedAddOns: normalizeAddOns(it.selectedAddOns)
      };
    });

    const subtotal = normalizedItems.reduce((acc, it) => acc + (it.unitPrice * it.quantity), 0);
    const totalAmount = subtotal;
    const resolvedCashPaid = Number(cashPaid) || totalAmount;

    const order = {
      orderId: ticketId,
      id: ticketId,
      orderNo,
      queueNumber,
      token,
      outletName,
      customerName,
      orderType,
      tableNo,
      paymentMethod,
      items: normalizedItems,
      subtotal,
      totalAmount,
      cashPaid: resolvedCashPaid,
      createdAt: now
    };

    const ticket = {
      ticketId,
      id: ticketId,
      orderNo,
      outletName,
      queueNumber,
      customerName,
      orderType,
      tableNo,
      paymentMethod,
      cashPaid: resolvedCashPaid,
      token,
      status: 'preparing', // preparing | ready | completed | cancelled
      callCount: 0,
      itemsSummary: normalizedItems.map(it => `${it.quantity}x ${it.productName}${it.notes ? ` (${it.notes})` : ''}`).join(', ') || 'Pesanan Reguler',
      items: normalizedItems,
      totalAmount,
      createdAt: now,
      calledAt: null,
      completedAt: null
    };

    this.state.orders.push(order);
    this.state.tickets[token] = ticket;
    this._save();

    return { order, ticket };
  }

  getTicketByToken(token) {
    return this.state.tickets[token] ? { ...this.state.tickets[token] } : null;
  }

  getTicketById(ticketId) {
    return Object.values(this.state.tickets).find(t => t.ticketId === ticketId) || null;
  }

  getActiveTickets() {
    return Object.values(this.state.tickets)
      .filter(t => t.status === 'preparing' || t.status === 'ready')
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  getAllTickets(limit = 30) {
    return Object.values(this.state.tickets)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit);
  }

  callTicket(ticketId) {
    const ticket = this.getTicketById(ticketId);
    if (!ticket) return null;
    ticket.status = 'ready';
    ticket.callCount += 1;
    ticket.calledAt = new Date().toISOString();
    this.state.tickets[ticket.token] = ticket;
    this._save();
    return { ...ticket };
  }

  recallTicket(ticketId) {
    const ticket = this.getTicketById(ticketId);
    if (!ticket) return null;
    if (ticket.status !== 'ready') {
      ticket.status = 'ready';
    }
    ticket.callCount += 1;
    ticket.calledAt = new Date().toISOString();
    this.state.tickets[ticket.token] = ticket;
    this._save();
    return { ...ticket };
  }

  completeTicket(ticketId) {
    const ticket = this.getTicketById(ticketId);
    if (!ticket) return null;
    ticket.status = 'completed';
    ticket.completedAt = new Date().toISOString();
    this.state.tickets[ticket.token] = ticket;
    this._save();
    return { ...ticket };
  }

  getConfig() {
    return { ...this.state.config };
  }

  updateConfig(data) {
    this.state.config = {
      ...this.state.config,
      ...data
    };
    this._save();
    return { ...this.state.config };
  }

  _enrichOrder(order) {
    const ticket = this.getTicketById(order.orderId || order.id);
    return {
      ...order,
      queueNumber: ticket?.queueNumber || order.queueNumber || '',
      status: ticket?.status || order.status || 'preparing',
      token: ticket?.token || order.token || '',
      callCount: ticket?.callCount ?? order.callCount ?? 0
    };
  }

  getOrders(limit = 50) {
    return [...this.state.orders]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit)
      .map(o => this._enrichOrder(o));
  }

  getTransactions({ page = 1, limit = 30, date } = {}) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Number(limit) || 30);
    const filtered = this.state.orders
      .filter(o => !date || o.createdAt.slice(0, 10) === date)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const start = (safePage - 1) * safeLimit;
    return {
      transactions: filtered.slice(start, start + safeLimit).map(o => this._enrichOrder(o)),
      page: safePage,
      limit: safeLimit,
      total: filtered.length
    };
  }

  getDailySummary(dateStr = new Date().toISOString().slice(0, 10)) {
    const dayOrders = this.state.orders.filter(o => o.createdAt.slice(0, 10) === dateStr);
    const totalRevenue = dayOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const cashRevenue = dayOrders
      .filter(o => (o.paymentMethod || 'cash').toLowerCase() !== 'qris')
      .reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const qrisRevenue = dayOrders
      .filter(o => (o.paymentMethod || '').toLowerCase() === 'qris')
      .reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const totalOrders = dayOrders.length;
    const averageOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;
    return { date: dateStr, totalRevenue, cashRevenue, qrisRevenue, totalOrders, averageOrderValue };
  }

  getRevenueTrends(options = 7) {
    const opts = typeof options === 'number' ? { type: 'daily', count: options } : (options || {});
    const type = opts.type || 'daily';
    const now = new Date();

    if (type === 'weekly') {
      const count = Math.max(1, Number(opts.count) || 4);
      const result = [];
      for (let i = count - 1; i >= 0; i--) {
        const end = new Date(now);
        end.setDate(end.getDate() - (i * 7));
        const start = new Date(end);
        start.setDate(start.getDate() - 6);
        const startStr = start.toISOString().slice(0, 10);
        const endStr = end.toISOString().slice(0, 10);
        const bucket = this.state.orders.filter(o => {
          const d = o.createdAt.slice(0, 10);
          return d >= startStr && d <= endStr;
        });
        const revenue = bucket.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
        result.push({
          date: startStr,
          label: formatDayMonth(startStr),
          revenue,
          orders: bucket.length,
          ordersCount: bucket.length
        });
      }
      return result;
    }

    if (type === 'monthly') {
      const count = Math.max(1, Number(opts.count) || 6);
      const result = [];
      for (let i = count - 1; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        const ym = d.toISOString().slice(0, 7);
        const [year, month] = ym.split('-');
        const bucket = this.state.orders.filter(o => o.createdAt.slice(0, 7) === ym);
        const revenue = bucket.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
        result.push({
          date: ym,
          label: `${month}/${year.slice(2)}`,
          revenue,
          orders: bucket.length,
          ordersCount: bucket.length
        });
      }
      return result;
    }

    const days = Math.max(1, Number(opts.count ?? opts.days) || 7);
    const result = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const dayOrders = this.state.orders.filter(o => o.createdAt.slice(0, 10) === dateStr);
      const revenue = dayOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
      result.push({
        date: dateStr,
        label: formatDayMonth(dateStr),
        revenue,
        orders: dayOrders.length,
        ordersCount: dayOrders.length
      });
    }
    return result;
  }

  getHourlySales(dateStr = new Date().toISOString().slice(0, 10)) {
    const dayOrders = this.state.orders.filter(o => o.createdAt.slice(0, 10) === dateStr);
    const buckets = new Map();
    for (const o of dayOrders) {
      const hour = new Date(o.createdAt).getHours();
      const entry = buckets.get(hour) || { hour, revenue: 0, orders: 0 };
      entry.revenue += (o.totalAmount || 0);
      entry.orders += 1;
      buckets.set(hour, entry);
    }
    return Array.from(buckets.values()).sort((a, b) => a.hour - b.hour);
  }

  getTopProducts(limit = 5) {
    const map = {};
    for (const o of this.state.orders) {
      if (Array.isArray(o.items)) {
        for (const it of o.items) {
          const key = it.productName || it.name || 'Menu';
          if (!map[key]) {
            const matched = (this.state.products || []).find(
              p => (it.productId && p.id === Number(it.productId)) || p.name.toLowerCase() === key.toLowerCase()
            );
            map[key] = {
              productId: it.productId || matched?.id || 0,
              productName: key,
              imageUrl: matched?.imageUrl || null,
              totalQuantity: 0,
              totalRevenue: 0
            };
          }
          map[key].totalQuantity += (it.quantity || 1);
          map[key].totalRevenue += (it.subtotal || (it.unitPrice * (it.quantity || 1)) || 0);
        }
      }
    }
    return Object.values(map).sort((a, b) => b.totalQuantity - a.totalQuantity).slice(0, limit);
  }

  getCategories() {
    return [...(this.state.categories || [])].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  }

  addCategory(category = {}) {
    const categories = this.state.categories || [];
    const id = categories.length > 0 ? Math.max(...categories.map(c => Number(c.id) || 0)) + 1 : 1;
    const newCategory = {
      id,
      name: String(category.name || 'Kategori Baru').trim() || 'Kategori Baru',
      sortOrder: Number(category.sortOrder ?? category.sort_order ?? categories.length + 1),
      emoji: category.emoji || '🍽️'
    };
    this.state.categories = [...categories, newCategory];
    this._save();
    return newCategory;
  }

  updateCategory(id, updates = {}) {
    const targetId = Number(id);
    const idx = (this.state.categories || []).findIndex(c => c.id === targetId);
    if (idx === -1) return null;
    const current = this.state.categories[idx];
    const updated = {
      ...current,
      ...(updates.name !== undefined ? { name: String(updates.name).trim() || current.name } : {}),
      ...(updates.sortOrder !== undefined || updates.sort_order !== undefined
        ? { sortOrder: Number(updates.sortOrder ?? updates.sort_order) }
        : {}),
      ...(updates.emoji !== undefined ? { emoji: updates.emoji } : {}),
      id: targetId
    };
    this.state.categories[idx] = updated;
    this._save();
    return updated;
  }

  deleteCategory(id) {
    const targetId = Number(id);
    const idx = (this.state.categories || []).findIndex(c => c.id === targetId);
    if (idx === -1) return false;
    this.state.categories.splice(idx, 1);
    this.state.products = (this.state.products || []).map(p =>
      p.categoryId === targetId ? { ...p, categoryId: null } : p
    );
    this._save();
    return true;
  }

  getProducts() {
    return [...(this.state.products || [])];
  }

  addProduct(product = {}) {
    const id = this.state.products.length > 0 ? Math.max(...this.state.products.map(p => p.id)) + 1 : 1;
    const rawCatId = product.categoryId ?? product.category_id;
    const newProduct = {
      id,
      categoryId: rawCatId !== undefined && rawCatId !== null && rawCatId !== '' ? Number(rawCatId) : null,
      name: product.name || 'Menu Baru',
      price: Number(product.price || 0),
      isAvailable: (product.isAvailable ?? product.is_available) !== false,
      emoji: product.emoji || '🍽️',
      imageUrl: product.imageUrl ?? product.image_url ?? product.image ?? null,
      addOns: normalizeAddOns(product.addOns ?? product.addons)
    };
    this.state.products.push(newProduct);
    this._save();
    return newProduct;
  }

  updateProduct(id, updates = {}) {
    const targetId = Number(id);
    const idx = this.state.products.findIndex(p => p.id === targetId);
    if (idx === -1) return null;
    const current = this.state.products[idx];
    const hasCat = 'categoryId' in updates || 'category_id' in updates;
    const rawCatId = updates.categoryId ?? updates.category_id;
    const hasImg = 'imageUrl' in updates || 'image_url' in updates || 'image' in updates;
    const hasAddOns = 'addOns' in updates || 'addons' in updates;

    this.state.products[idx] = {
      ...current,
      ...updates,
      id: targetId,
      ...(hasCat ? { categoryId: rawCatId !== null && rawCatId !== '' ? Number(rawCatId) : null } : {}),
      ...(updates.price !== undefined ? { price: Number(updates.price) } : {}),
      ...(updates.isAvailable !== undefined || updates.is_available !== undefined
        ? { isAvailable: Boolean(updates.isAvailable ?? updates.is_available) }
        : {}),
      ...(hasImg ? { imageUrl: updates.imageUrl ?? updates.image_url ?? updates.image ?? null } : {}),
      ...(hasAddOns ? { addOns: normalizeAddOns(updates.addOns ?? updates.addons) } : {})
    };
    this._save();
    return this.state.products[idx];
  }

  deleteProduct(id) {
    const idx = this.state.products.findIndex(p => p.id === Number(id));
    if (idx === -1) return false;
    this.state.products.splice(idx, 1);
    this._save();
    return true;
  }
}
