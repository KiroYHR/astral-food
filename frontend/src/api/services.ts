import axios from 'axios';
import apiClient from './client';
import { getMockDb, saveMockDb } from './mockData';
import type {
  User,
  Store,
  Category,
  Product,
  Order,
  OrderStatus,
  StoreAnalytics,
  AuthResponse,
  EmailVerificationInfo,
  CreateOrderPayload,
  PresignedUrlResponse,
  AICopilotResponse,
  PlatformOverview,
  StoreReview,
  StoreReviewsResponse,
  AdminUserDetail,
  TopSellingDishItem,
  TopSellingDishesResponse,
} from '../types';

export type { AdminUserDetail };

// Kiểm tra cờ Mock từ biến môi trường (mặc định là true nếu chưa cấu hình)
const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';

// Helper tạo độ trễ giả lập mạng (200ms) để giao diện có hiệu ứng mượt mà
const mockDelay = (ms = 200) => new Promise((resolve) => setTimeout(resolve, ms));

// ==========================================
// 1. AUTH SERVICE (TV1 RESTful Contract)
// ==========================================
export const authService = {
  async login(email: string, password: string): Promise<AuthResponse> {
    if (!password) {
      throw new Error('Vui lòng nhập mật khẩu!');
    }

    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const user = db.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (!user) {
        throw new Error('Email hoặc mật khẩu không chính xác.');
      }
      const token = `mock-jwt-token-for-${user.id}-${Date.now()}`;
      localStorage.setItem('astral_token', token);
      localStorage.setItem('astral_user', JSON.stringify(user));
      return {
        access_token: token,
        token_type: 'Bearer',
        user,
      };
    }

    const res: any = await apiClient.post('/auth/login', { email, password });
    const token = res.access_token || res.accessToken;
    if (token && res.user) {
      localStorage.setItem('astral_token', token);
      localStorage.setItem('astral_user', JSON.stringify(res.user));
    }
    return {
      access_token: token,
      token_type: res.token_type || res.tokenType || 'Bearer',
      user: res.user,
    };
  },

  async register(payload: {
    email: string;
    password: string;
    full_name: string;
    phone: string;
    role: 'CUSTOMER' | 'MERCHANT';
  }): Promise<AuthResponse> {
    if (!payload.password || payload.password.length < 6) {
      throw new Error('Mật khẩu phải có ít nhất 6 ký tự!');
    }

    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const existing = db.users.find((u) => u.email.toLowerCase() === payload.email.toLowerCase());
      if (existing) {
        throw new Error('Email này đã được đăng ký tài khoản!');
      }
      const newUser: User = {
        id: `user-${Date.now()}`,
        email: payload.email,
        full_name: payload.full_name,
        phone: payload.phone,
        role: payload.role,
        created_at: new Date().toISOString(),
      };
      db.users.push(newUser);
      saveMockDb(db);

      const token = `mock-jwt-token-for-${newUser.id}-${Date.now()}`;
      localStorage.setItem('astral_token', token);
      localStorage.setItem('astral_user', JSON.stringify(newUser));
      return {
        access_token: token,
        token_type: 'Bearer',
        user: newUser,
        email_verification: {
          email: payload.email,
          status: 'SIMULATED',
          sent: false,
          verified: true,
          message: 'Chế độ Mock cục bộ.',
        },
      };
    }

    const res: any = await apiClient.post('/auth/register', payload);
    const token = res.access_token || res.accessToken;
    if (token && res.user) {
      localStorage.setItem('astral_token', token);
      localStorage.setItem('astral_user', JSON.stringify(res.user));
    }
    return {
      access_token: token,
      token_type: res.token_type || res.tokenType || 'Bearer',
      user: res.user,
      email_verification: res.email_verification || res.emailVerification,
    };
  },

  async getMe(): Promise<User> {
    if (USE_MOCK) {
      await mockDelay(100);
      const rawUser = localStorage.getItem('astral_user');
      if (rawUser) {
        return JSON.parse(rawUser);
      }
      throw new Error('Chưa đăng nhập');
    }
    const res: any = await apiClient.get('/users/me');
    return res;
  },

  async getEmailVerificationStatus(notifyWelcome = false): Promise<EmailVerificationInfo> {
    if (USE_MOCK) {
      await mockDelay(100);
      return {
        email: '',
        status: 'SIMULATED',
        sent: false,
        verified: true,
        message: 'Chế độ Mock cục bộ.',
      };
    }
    const res: any = await apiClient.get('/auth/email-verification-status', {
      params: notifyWelcome ? { notifyWelcome: 'true' } : undefined,
    });
    return res;
  },

  async resendVerificationEmail(): Promise<EmailVerificationInfo> {
    if (USE_MOCK) {
      await mockDelay(100);
      return {
        email: '',
        status: 'SIMULATED',
        sent: false,
        verified: true,
        message: 'Chế độ Mock cục bộ.',
      };
    }
    const res: any = await apiClient.post('/auth/resend-verification');
    return res;
  },

  logout(): void {
    localStorage.removeItem('astral_token');
    localStorage.removeItem('astral_user');
  },
};

// ==========================================
// 2. STORE SERVICE (TV1 RESTful Contract)
// ==========================================
export const storeService = {
  async getStores(params?: { search?: string; category?: string }): Promise<Store[]> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      let list = db.stores.filter((s) => s.is_active);

      if (params?.category && params.category !== 'Tất cả') {
        list = list.filter((s) => s.category_tag?.toLowerCase().includes(params.category!.toLowerCase()));
      }
      if (params?.search) {
        const q = params.search.toLowerCase();
        list = list.filter((s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q));
      }
      return list;
    }
    const res: any = await apiClient.get('/stores', { params });
    return res;
  },

  async getAllStores(): Promise<Store[]> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      return db.stores;
    }
    const res: any = await apiClient.get('/stores');
    return res;
  },

  async getStoreById(id: string): Promise<Store> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const store = db.stores.find((s) => s.id === id);
      if (!store) throw new Error('Không tìm thấy thông tin cửa hàng.');
      return store;
    }
    const res: any = await apiClient.get(`/stores/${id}`);
    return res;
  },

  async getMyStore(ownerId?: string): Promise<Store> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const targetOwnerId = ownerId || 'user-merchant-1';
      const myStore = db.stores.find((s) => s.owner_id === targetOwnerId) || db.stores[0];
      return myStore;
    }
    const res: any = await apiClient.get('/stores/me', { params: { ownerId } });
    return res;
  },

  async getMyStores(includeAllForAdmin = false): Promise<Store[]> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      const rawUser = localStorage.getItem('astral_user');
      const currentUser = rawUser ? (JSON.parse(rawUser) as User) : null;
      if (currentUser?.role === 'ADMIN' && includeAllForAdmin) return db.stores;
      return db.stores.filter((s) => s.owner_id === (currentUser?.id || 'user-merchant-1'));
    }
    const res: any = await apiClient.get('/stores/mine', {
      params: includeAllForAdmin ? { all: 'true' } : undefined,
    });
    return res;
  },

  async createStore(data: {
    name: string;
    address: string;
    description?: string;
    category_tag?: string;
    logo_s3_url?: string;
  }): Promise<Store> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const rawUser = localStorage.getItem('astral_user');
      const currentUser = rawUser ? (JSON.parse(rawUser) as User) : null;
      const storeId = `store-${Date.now()}`;
      const nowTs = Date.now();
      const newStore: Store = {
        id: storeId,
        owner_id: currentUser?.id || 'user-merchant-1',
        name: data.name,
        description: data.description || '',
        address: data.address,
        category_tag: data.category_tag,
        logo_s3_url:
          data.logo_s3_url ||
          'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=500&q=80',
        rating: 0,
        review_count: 0,
        is_active: false,
        created_at: new Date().toISOString(),
      };
      db.stores.unshift(newStore);
      db.categories.push(
        { id: `cat-${nowTs}-1`, store_id: storeId, name: 'Món Chính', display_order: 1 },
        { id: `cat-${nowTs}-2`, store_id: storeId, name: 'Món Thêm & Ăn Kèm', display_order: 2 },
        { id: `cat-${nowTs}-3`, store_id: storeId, name: 'Đồ Uống', display_order: 3 }
      );
      saveMockDb(db);
      return newStore;
    }
    const res: any = await apiClient.post('/stores', {
      name: data.name,
      address: data.address,
      description: data.description || '',
      ...(data.category_tag ? { categoryTag: data.category_tag } : {}),
      ...(data.logo_s3_url ? { logoS3Url: data.logo_s3_url } : {}),
    });
    return res;
  },

  async updateStore(id: string, data: Partial<Store>): Promise<Store> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const index = db.stores.findIndex((s) => s.id === id);
      if (index === -1) throw new Error('Cửa hàng không tồn tại');
      db.stores[index] = { ...db.stores[index], ...data };
      saveMockDb(db);
      return db.stores[index];
    }
    const res: any = await apiClient.put(`/stores/${id}`, {
      ...(data.name && { name: data.name }),
      ...(data.description !== undefined && { description: data.description }),
      ...(data.category_tag !== undefined && { categoryTag: data.category_tag }),
      ...(data.address && { address: data.address }),
      ...(data.logo_s3_url !== undefined && { logoS3Url: data.logo_s3_url }),
      ...(data.is_active !== undefined && { isActive: data.is_active }),
    });
    return res;
  },

  async getCategories(storeId: string): Promise<Category[]> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      return db.categories.filter((c) => c.store_id === storeId);
    }
    const res: any = await apiClient.get(`/stores/${storeId}/categories`);
    return res;
  },

  async createCategory(storeId: string, name: string): Promise<Category> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const newCat: Category = {
        id: `cat-${Date.now()}`,
        store_id: storeId,
        name,
        display_order: db.categories.filter((c) => c.store_id === storeId).length + 1,
      };
      db.categories.push(newCat);
      saveMockDb(db);
      return newCat;
    }
    const res: any = await apiClient.post(`/stores/${storeId}/categories`, { name });
    return res;
  },

  async updateCategory(storeId: string, categoryId: string, name: string): Promise<Category> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      const cat = db.categories.find((c) => c.id === categoryId && c.store_id === storeId);
      if (!cat) throw new Error('Không tìm thấy danh mục trong cửa hàng');
      cat.name = name;
      saveMockDb(db);
      return cat;
    }
    const res: any = await apiClient.patch(`/stores/${storeId}/categories/${categoryId}`, { name });
    return res;
  },

  async deleteCategory(storeId: string, categoryId: string): Promise<{ success: boolean; message: string }> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      const hasProducts = db.products.some((p) => p.store_id === storeId && p.category_id === categoryId);
      if (hasProducts) {
        throw new Error('Không thể xóa danh mục đang có món ăn. Hãy chuyển các món sang danh mục khác trước.');
      }
      db.categories = db.categories.filter((c) => !(c.id === categoryId && c.store_id === storeId));
      saveMockDb(db);
      return { success: true, message: 'Đã xóa danh mục thành công.' };
    }
    const res: any = await apiClient.delete(`/stores/${storeId}/categories/${categoryId}`);
    return res;
  },

  async getStoreReviews(storeId: string): Promise<StoreReviewsResponse> {
    if (USE_MOCK) {
      await mockDelay(100);
      return {
        average_rating: 0,
        review_count: 0,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        reviews: [],
      };
    }
    const res: any = await apiClient.get(`/stores/${storeId}/reviews`);
    return res;
  },
};

// ==========================================
// 3. PRODUCT SERVICE (TV1 RESTful Contract)
// ==========================================
export const productService = {
  async getTopSellingDishes(limit = 4): Promise<TopSellingDishesResponse> {
    const vnOffsetMs = 7 * 60 * 60 * 1000;
    const nowVn = new Date(Date.now() + vnOffsetMs);
    const startTodayVnUtc =
      Date.UTC(nowVn.getUTCFullYear(), nowVn.getUTCMonth(), nowVn.getUTCDate()) - vnOffsetMs;
    const startYesterday = new Date(startTodayVnUtc - 24 * 60 * 60 * 1000);
    const endYesterday = new Date(startTodayVnUtc);
    const yesterdayVn = new Date(startYesterday.getTime() + vnOffsetMs);
    const defaultDateLabel = `${String(yesterdayVn.getUTCDate()).padStart(2, '0')}/${String(
      yesterdayVn.getUTCMonth() + 1
    ).padStart(2, '0')}/${yesterdayVn.getUTCFullYear()}`;

    if (USE_MOCK) {
      await mockDelay(150);
      const db = getMockDb();
      const activeStores = db.stores.filter((st) => st.is_active);
      const storeMap = new Map(activeStores.map((st) => [st.id, st]));
      const prodMap = new Map(
        db.products.filter((p) => p.is_available !== false && storeMap.has(p.store_id)).map((p) => [p.id, p])
      );

      const aggregate = (ordersList: typeof db.orders, source: 'yesterday' | 'recent', exclude: Set<string>) => {
        const counts = new Map<
          string,
          { product: Product; store: Store; qty: number; revenue: number; orders: Set<string> }
        >();
        ordersList.forEach((ord) => {
          if (ord.status === 'CANCELLED') return;
          ord.items?.forEach((it) => {
            if (exclude.has(it.product_id)) return;
            const prod = prodMap.get(it.product_id);
            const store = prod ? storeMap.get(prod.store_id) : undefined;
            if (!prod || !store) return;
            const qty = it.quantity || 1;
            const unitPrice = Number(it.unit_price ?? prod.price ?? 0);
            const curr = counts.get(prod.id) || {
              product: prod,
              store,
              qty: 0,
              revenue: 0,
              orders: new Set<string>(),
            };
            curr.qty += qty;
            curr.revenue += unitPrice * qty;
            curr.orders.add(ord.id);
            counts.set(prod.id, curr);
          });
        });
        return Array.from(counts.values())
          .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty || b.orders.size - a.orders.size)
          .map((e) => ({ ...e, source }));
      };

      const yesterdayOrders = db.orders.filter((o) => {
        const ts = new Date(o.created_at).getTime();
        return ts >= startYesterday.getTime() && ts < endYesterday.getTime();
      });

      const usedIds = new Set<string>();
      const collected: TopSellingDishItem[] = [];

      for (const entry of aggregate(yesterdayOrders, 'yesterday', usedIds)) {
        if (collected.length >= limit) break;
        usedIds.add(entry.product.id);
        collected.push({
          rank: collected.length + 1,
          quantity_sold: entry.qty,
          total_revenue: entry.revenue,
          orders_count: entry.orders.size,
          source: 'yesterday',
          product: entry.product,
          store: entry.store,
        });
      }

      if (collected.length < limit) {
        for (const entry of aggregate(db.orders, 'recent', usedIds)) {
          if (collected.length >= limit) break;
          usedIds.add(entry.product.id);
          collected.push({
            rank: collected.length + 1,
            quantity_sold: entry.qty,
            total_revenue: entry.revenue,
            orders_count: entry.orders.size,
            source: 'recent',
            product: entry.product,
            store: entry.store,
          });
        }
      }

      if (collected.length < limit) {
        for (const st of activeStores) {
          if (collected.length >= limit) break;
          const prod = db.products
            .filter((p) => p.store_id === st.id && p.is_available !== false && !usedIds.has(p.id))
            .sort((a, b) => Number(b.price) - Number(a.price))[0];
          if (prod) {
            usedIds.add(prod.id);
            collected.push({
              rank: collected.length + 1,
              quantity_sold: 0,
              total_revenue: 0,
              orders_count: 0,
              source: 'featured',
              product: prod,
              store: st,
            });
          }
        }
      }

      return {
        period: 'yesterday',
        date_label: defaultDateLabel,
        items: collected.slice(0, limit),
      };
    }

    const res: any = await apiClient.get('/stores/products/top-selling', {
      params: { limit },
    });
    const rawItems: any[] = Array.isArray(res?.items) ? res.items.slice(0, limit) : [];
    return {
      period: res?.period || 'yesterday',
      date_label: res?.date_label || res?.dateLabel || defaultDateLabel,
      items: rawItems.map((it, idx) => ({
        rank: Number(it.rank ?? idx + 1),
        quantity_sold: Number(it.quantity_sold ?? it.quantitySold ?? 0),
        total_revenue: Number(it.total_revenue ?? it.totalRevenue ?? 0),
        orders_count: Number(it.orders_count ?? it.ordersCount ?? 0),
        source: it.source || 'featured',
        product: it.product,
        store: it.store,
      })),
    };
  },

  async getProductsByStore(storeId: string): Promise<Product[]> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      return db.products.filter((p) => p.store_id === storeId);
    }
    const res: any = await apiClient.get(`/stores/${storeId}/products`);
    return res;
  },

  async createProduct(data: Omit<Product, 'id' | 'created_at'>): Promise<Product> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const newProduct: Product = {
        ...data,
        id: `prod-${Date.now()}`,
        created_at: new Date().toISOString(),
      };
      db.products.unshift(newProduct);
      saveMockDb(db);
      return newProduct;
    }
    const res: any = await apiClient.post('/stores/products', {
      storeId: data.store_id,
      categoryId: data.category_id,
      name: data.name,
      description: data.description,
      price: data.price,
      imageS3Url: data.image_s3_url,
    });
    return res;
  },

  async updateProduct(id: string, data: Partial<Product>): Promise<Product> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const index = db.products.findIndex((p) => p.id === id);
      if (index === -1) throw new Error('Không tìm thấy món ăn');
      db.products[index] = { ...db.products[index], ...data };
      saveMockDb(db);
      return db.products[index];
    }
    const res: any = await apiClient.patch(`/stores/products/${id}`, {
      ...(data.name && { name: data.name }),
      ...(data.description !== undefined && { description: data.description }),
      ...(data.price !== undefined && { price: data.price }),
      ...(data.image_s3_url !== undefined && { imageS3Url: data.image_s3_url }),
      ...(data.is_available !== undefined && { isAvailable: data.is_available }),
      ...(data.category_id !== undefined && { categoryId: data.category_id }),
    });
    return res;
  },

  async toggleProductAvailability(id: string, explicitStatus?: boolean): Promise<Product> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      const product = db.products.find((p) => p.id === id);
      if (!product) throw new Error('Không tìm thấy món ăn');
      product.is_available = explicitStatus !== undefined ? explicitStatus : !product.is_available;
      saveMockDb(db);
      return product;
    }
    const res: any = await apiClient.patch(`/stores/products/${id}`, {
      isAvailable: explicitStatus,
    });
    return res;
  },

  async deleteProduct(id: string): Promise<{ success: boolean }> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      db.products = db.products.filter((p) => p.id !== id);
      saveMockDb(db);
      return { success: true };
    }
    const res: any = await apiClient.delete(`/stores/products/${id}`);
    return res;
  },
};

// ==========================================
// 4. AWS S3 MEDIA SERVICE (Presigned URL)
// ==========================================
export const mediaService = {
  async getPresignedUrl(fileName: string, fileType: string): Promise<PresignedUrlResponse> {
    if (USE_MOCK) {
      await mockDelay(150);
      const key = `uploads/${Date.now()}-${fileName}`;
      return {
        upload_url: `https://astralfood-media-mock.s3.ap-southeast-1.amazonaws.com/${key}?mock-presigned=true`,
        file_url: `https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800&auto=format&fit=crop&q=80`,
        file_key: key,
      };
    }
    const res: any = await apiClient.post('/media/presigned-url', { fileName, fileType });
    return {
      upload_url: res.uploadUrl || res.upload_url,
      file_url: res.finalS3Url || res.fileUrl || res.file_url,
      file_key: res.fileKey || res.file_key,
    };
  },

  async uploadFileToS3(file: File): Promise<string> {
    const { upload_url, file_url } = await this.getPresignedUrl(file.name, file.type);
    if (USE_MOCK) {
      await mockDelay(300);
      return URL.createObjectURL(file);
    }
    await axios.put(upload_url, file, {
      headers: { 'Content-Type': file.type },
    });
    return file_url;
  },
};

// ==========================================
// 5. AI COPILOT SERVICE (Gemini / Bedrock)
// ==========================================
export const aiCopilotService = {
  async generateDescription(
    dishName: string,
    categoryName: string,
    keywords?: string[] | string
  ): Promise<AICopilotResponse> {
    if (USE_MOCK) {
      await mockDelay(600);
      const kwString = Array.isArray(keywords) && keywords.length > 0 ? keywords.join(', ') : (keywords || 'tươi ngon, đậm vị');
      return {
        generated_description: `${dishName} là sự kết hợp tinh tế giữa nguyên liệu tươi ngon thượng hạng và công thức chế biến độc quyền của quán. Từng phần ăn thuộc danh mục ${categoryName} mang hương vị đậm đà, màu sắc vàng óng cuốn hút (${kwString}). Món ăn chuẩn vị, giữ trọn độ nóng sốt và kích thích vị giác tuyệt đối!`,
        suggested_tags: [
          'Best Seller',
          'Đậm đà',
          'Chuẩn vị',
          'Nóng hổi',
          'Món ngon gợi ý',
        ],
        suggested_price_range: {
          min: 45000,
          max: 85000,
        },
      };
    }
    const kwString = Array.isArray(keywords) ? keywords.join(', ') : (keywords || categoryName);
    const res: any = await apiClient.post('/ai/generate-description', {
      productName: dishName,
      keywords: kwString,
    });
    const desc = res.generated_description || res.description || '';
    const tags = res.suggested_tags || res.suggestedTags || ['Best Seller', 'Đậm đà', 'Chuẩn vị'];
    return {
      generated_description: desc,
      suggested_tags: tags,
      suggested_price_range: res.suggested_price_range || { min: 45000, max: 85000 },
    };
  },
};

// ==========================================
// 6. ORDER SERVICE (TV2 RESTful Contract)
// ==========================================
export const orderService = {
  async createOrder(payload: CreateOrderPayload): Promise<Order> {
    if (USE_MOCK) {
      await mockDelay(300);
      const db = getMockDb();
      const store = db.stores.find((s) => s.id === payload.store_id);
      const storeName = store ? store.name : 'AstralFood Store';

      let subtotal = 0;
      const orderItems = payload.items.map((item, idx) => {
        const prod = db.products.find((p) => p.id === item.product_id);
        const unitPrice = prod ? prod.price : 50000;
        subtotal += unitPrice * item.quantity;
        return {
          id: `item-${Date.now()}-${idx}`,
          order_id: '',
          product_id: item.product_id,
          product_name: prod ? prod.name : 'Món ngon Astral',
          product_image: prod?.image_s3_url,
          quantity: item.quantity,
          unit_price: unitPrice,
        };
      });

      let discount = 0;
      if (payload.voucher_code) {
        discount = payload.voucher_code.includes('20') ? 20000 : 15000;
      }
      const totalAmount = Math.max(0, subtotal - discount);

      const newOrder: Order = {
        id: `ord-${Date.now().toString().slice(-6)}`,
        customer_id: 'user-customer-1',
        customer_name: 'Nguyễn Văn Khách',
        customer_phone: '0901234567',
        store_id: payload.store_id,
        store_name: storeName,
        total_amount: totalAmount,
        discount_amount: discount,
        voucher_code: payload.voucher_code,
        status: 'PENDING',
        delivery_address: payload.delivery_address,
        note: payload.note || '',
        invoice_s3_url: '',
        created_at: new Date().toISOString(),
        items: orderItems,
      };

      orderItems.forEach((i) => (i.order_id = newOrder.id));
      db.orders.unshift(newOrder);
      saveMockDb(db);
      return newOrder;
    }
    const res: any = await apiClient.post('/orders', payload);
    return res;
  },

  async getMyOrders(): Promise<Order[]> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      return db.orders;
    }
    const res: any = await apiClient.get('/orders/my-orders');
    return res;
  },

  async getStoreOrders(storeId: string, status?: OrderStatus): Promise<Order[]> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      let orders = db.orders.filter((o) => o.store_id === storeId);
      if (status) {
        orders = orders.filter((o) => o.status === status);
      }
      return orders;
    }
    const res: any = await apiClient.get(`/orders/stores/${storeId}/orders`, { params: { status } });
    return res;
  },

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<Order> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) throw new Error('Không tìm thấy đơn hàng');
      order.status = status;
      if (status === 'COMPLETED' && !order.invoice_s3_url) {
        order.invoice_s3_url = `https://astralfood-invoices-s3.s3.ap-southeast-1.amazonaws.com/invoices/INV-${order.id}.pdf`;
      }
      saveMockDb(db);
      return order;
    }
    const res: any = await apiClient.patch(`/orders/${orderId}/status`, { status });
    return res;
  },

  async getStoreAnalytics(storeId: string, period?: '7days' | '30days' | 'month'): Promise<StoreAnalytics> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const storeOrders = db.orders.filter((o) => o.store_id === storeId);
      const completedOrders = storeOrders.filter((o) => o.status === 'COMPLETED');
      const baseAnalytics = db.analytics[storeId] || db.analytics['store-1'] || {
        storeId,
        period: 'day',
        totalRevenue: 24850000,
        totalOrders: 326,
        averageOrderValue: 76200,
        revenueChart: [],
        topSellingProducts: [],
      };

      const extraRevenue = completedOrders.reduce((acc, curr) => acc + curr.total_amount, 0);
      const extraOrders = completedOrders.length;

      let chart = [...baseAnalytics.revenueChart];
      if (period === '30days') {
        chart = [
          { time: 'Tuần 1', revenue: 6800000, ordersCount: 95 },
          { time: 'Tuần 2', revenue: 8200000, ordersCount: 110 },
          { time: 'Tuần 3', revenue: 7900000, ordersCount: 104 },
          { time: 'Tuần 4', revenue: 9400000, ordersCount: 125 },
        ];
      } else if (period === 'month') {
        chart = [
          { time: 'Tháng 11', revenue: 32000000, ordersCount: 420 },
          { time: 'Tháng 12', revenue: 45000000, ordersCount: 580 },
          { time: 'Tháng 1', revenue: 38000000, ordersCount: 510 },
          { time: 'Tháng 2', revenue: 42000000, ordersCount: 550 },
        ];
      }

      const storeProducts = db.products.filter((p) => p.store_id === storeId);
      let topProducts = baseAnalytics.topSellingProducts;
      if (storeProducts.length > 0 && (!topProducts || topProducts.length === 0 || topProducts[0].productId.slice(0, 6) !== storeId.slice(0, 6))) {
        topProducts = storeProducts.slice(0, 5).map((p, idx) => ({
          productId: p.id,
          productName: p.name,
          categoryName: 'Món chính',
          quantitySold: 120 - idx * 22,
          totalRevenue: (120 - idx * 22) * p.price,
          image_s3_url: p.image_s3_url,
        }));
      }

      return {
        ...baseAnalytics,
        storeId,
        totalRevenue: baseAnalytics.totalRevenue + extraRevenue,
        totalOrders: baseAnalytics.totalOrders + extraOrders,
        averageOrderValue: Math.round((baseAnalytics.totalRevenue + extraRevenue) / Math.max(1, baseAnalytics.totalOrders + extraOrders)),
        revenueChart: chart,
        topSellingProducts: topProducts,
      };
    }
    const res: any = await apiClient.get(`/orders/stores/${storeId}/analytics`, {
      params: { period },
    });
    return res;
  },

  async submitOrderReview(
    orderId: string,
    rating: number,
    comment: string
  ): Promise<{
    success: boolean;
    message: string;
    review: StoreReview;
    store_rating: number;
    review_count: number;
  }> {
    if (USE_MOCK) {
      await mockDelay(150);
      const db = getMockDb();
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) throw new Error('Không tìm thấy đơn hàng.');
      const review: StoreReview = {
        id: `rev-${Date.now()}`,
        order_id: orderId,
        store_id: order.store_id,
        customer_id: order.customer_id,
        customer_name: order.customer_name || 'Khách hàng',
        rating,
        comment,
        created_at: new Date().toISOString(),
      };
      order.has_reviewed = true;
      order.review = review;
      saveMockDb(db);
      return {
        success: true,
        message: 'Cảm ơn bạn đã đánh giá cửa hàng!',
        review,
        store_rating: rating,
        review_count: 1,
      };
    }
    const res: any = await apiClient.post(`/orders/${orderId}/review`, { rating, comment });
    return res;
  },
};

// ==========================================
// 7. ADMIN SERVICE (TV1 RESTful Contract & Phase 4)
// ==========================================
export const adminService = {
  async getUsers(): Promise<User[]> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      return db.users;
    }
    const res: any = await apiClient.get('/admin/users');
    return res;
  },

  async getAllStoresForAdmin(): Promise<Store[]> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      return db.stores;
    }
    const res: any = await apiClient.get('/admin/stores');
    return res;
  },

  async toggleStoreApproval(storeId: string, isActive: boolean): Promise<Store> {
    if (USE_MOCK) {
      await mockDelay(150);
      const db = getMockDb();
      const store = db.stores.find((s) => s.id === storeId);
      if (!store) throw new Error('Không tìm thấy thông tin cửa hàng');
      store.is_active = isActive;
      saveMockDb(db);
      return store;
    }
    const res: any = await apiClient.patch('/admin/stores/' + storeId + '/status', { isActive });
    return res.store || res;
  },

  async getAllPlatformOrders(): Promise<Order[]> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      return db.orders;
    }
    const res: any = await apiClient.get('/orders');
    return res;
  },

  async createQuickMockStore(data: {
    name: string;
    description: string;
    address: string;
    category_tag: string;
    logo_s3_url?: string;
  }): Promise<Store> {
    if (USE_MOCK) {
      await mockDelay(200);
      const db = getMockDb();
      const newStore: Store = {
        id: 'store-' + Date.now(),
        owner_id: 'user-merchant-1',
        name: data.name,
        description: data.description,
        address: data.address,
        logo_s3_url:
          data.logo_s3_url ||
          'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=800&auto=format&fit=crop&q=80',
        is_active: false,
        created_at: new Date().toISOString(),
        rating: 5.0,
        delivery_time: '20-30 phút',
        category_tag: data.category_tag,
      };
      db.stores.unshift(newStore);
      saveMockDb(db);
      return newStore;
    }
    const users = await this.getUsers();
    const merchantOwner = users.find((u) => u.role === 'MERCHANT') || users[0];
    const res: any = await apiClient.post('/stores', {
      ownerId: merchantOwner?.id,
      name: data.name,
      description: data.description,
      ...(data.category_tag ? { categoryTag: data.category_tag } : {}),
      address: data.address,
      logoS3Url: data.logo_s3_url,
    });
    return res;
  },

  async rejectStore(storeId: string): Promise<{ success: boolean; message: string }> {
    if (USE_MOCK) {
      await mockDelay(150);
      const db = getMockDb();
      db.stores = db.stores.filter((s) => s.id !== storeId);
      saveMockDb(db);
      return { success: true, message: 'Đã từ chối và xóa yêu cầu mở cửa hàng.' };
    }
    const res: any = await apiClient.delete(`/admin/stores/${storeId}/reject`);
    return res;
  },

  async getUserDetail(userId: string): Promise<AdminUserDetail> {
    if (USE_MOCK) {
      await mockDelay(150);
      const db = getMockDb();
      const user = db.users.find((u) => u.id === userId);
      if (!user) throw new Error('Không tìm thấy người dùng.');
      const userStores = db.stores.filter((s) => s.owner_id === userId);
      const userOrders = db.orders.filter((o) => o.customer_id === userId && o.status === 'COMPLETED');
      const totalSpent = userOrders.reduce((sum, o) => sum + o.total_amount, 0);
      return {
        ...user,
        stores: userStores,
        total_spent: totalSpent,
        ses_verification: {
          email: user.email,
          status: 'SIMULATED',
          sent: false,
          verified: true,
          message: 'Chế độ Mock cục bộ.',
        },
      };
    }
    const res: any = await apiClient.get(`/admin/users/${userId}`);
    return res;
  },

  async verifyUserSesEmail(
    userId: string
  ): Promise<{ success: boolean; message: string; ses_verification: EmailVerificationInfo }> {
    if (USE_MOCK) {
      await mockDelay(150);
      return {
        success: true,
        message: 'Đã mô phỏng gửi email xác minh SES.',
        ses_verification: {
          email: '',
          status: 'SIMULATED',
          sent: true,
          verified: false,
          message: 'Chế độ Mock cục bộ.',
        },
      };
    }
    const res: any = await apiClient.post(`/admin/users/${userId}/verify-ses`);
    return res;
  },

  async deleteUser(userId: string): Promise<{ success: boolean; message: string }> {
    if (USE_MOCK) {
      await mockDelay(150);
      const db = getMockDb();
      db.users = db.users.filter((u) => u.id !== userId);
      saveMockDb(db);
      return { success: true, message: 'Đã xóa người dùng khỏi hệ thống.' };
    }
    const res: any = await apiClient.delete(`/admin/users/${userId}`);
    return res;
  },

  async getStoreMenuForAdmin(storeId: string): Promise<{
    store: Store;
    categories: Category[];
    products: Product[];
  }> {
    if (USE_MOCK) {
      await mockDelay(150);
      const db = getMockDb();
      const store = db.stores.find((s) => s.id === storeId);
      if (!store) throw new Error('Không tìm thấy cửa hàng.');
      return {
        store,
        categories: db.categories.filter((c) => c.store_id === storeId),
        products: db.products.filter((p) => p.store_id === storeId),
      };
    }
    const res: any = await apiClient.get(`/admin/stores/${storeId}/menu`);
    return res;
  },

  async toggleProductAvailabilityByAdmin(
    storeId: string,
    productId: string,
    isAvailable: boolean
  ): Promise<Product> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      const prod = db.products.find((p) => p.id === productId && p.store_id === storeId);
      if (!prod) throw new Error('Không tìm thấy món ăn trong cửa hàng này.');
      prod.is_available = isAvailable;
      saveMockDb(db);
      return prod;
    }
    const res: any = await apiClient.patch(
      `/admin/stores/${storeId}/products/${productId}/availability`,
      { isAvailable }
    );
    return res.product || res;
  },

  async deleteProductByAdmin(
    storeId: string,
    productId: string
  ): Promise<{ success: boolean; message: string }> {
    if (USE_MOCK) {
      await mockDelay(100);
      const db = getMockDb();
      db.products = db.products.filter((p) => !(p.id === productId && p.store_id === storeId));
      saveMockDb(db);
      return { success: true, message: 'Đã gỡ món ăn khỏi thực đơn cửa hàng.' };
    }
    const res: any = await apiClient.delete(`/admin/stores/${storeId}/products/${productId}`);
    return res;
  },

  async getPlatformOverview(): Promise<PlatformOverview> {
    if (USE_MOCK) {
      await mockDelay();
      const db = getMockDb();
      const orders = db.orders;
      const stores = db.stores;
      const users = db.users;

      const completedOrders = orders.filter((o) => o.status === 'COMPLETED');
      const totalGMV = completedOrders.reduce((acc, curr) => acc + curr.total_amount, 0) + 74800000;
      const totalOrders = orders.length + 840;
      const completedOrdersCount = completedOrders.length + 795;
      const completionRate = Math.round((completedOrdersCount / totalOrders) * 100);

      const activeStores = stores.filter((s) => s.is_active);
      const pendingStores = stores.filter((s) => !s.is_active);

      const customerCount = users.filter((u) => u.role === 'CUSTOMER').length + 1240;
      const merchantCount = users.filter((u) => u.role === 'MERCHANT').length + 48;
      const adminCount = users.filter((u) => u.role === 'ADMIN').length;
      const totalUsers = customerCount + merchantCount + adminCount;

      const storeComparison = stores.map((s) => {
        const storeOrders = orders.filter((o) => o.store_id === s.id);
        const orderRev = storeOrders.reduce((sum, o) => sum + o.total_amount, 0);
        return {
          storeId: s.id,
          storeName: s.name,
          revenue: orderRev > 0 ? orderRev + 12000000 : s.is_active ? 8500000 : 0,
          ordersCount: storeOrders.length > 0 ? storeOrders.length + 95 : s.is_active ? 60 : 0,
        };
      });

      const statusCounts: Record<OrderStatus, { label: string; count: number; color: string }> = {
        PENDING: { label: 'Chờ xác nhận', count: orders.filter((o) => o.status === 'PENDING').length + 12, color: '#F59E0B' },
        PREPARING: { label: 'Đang nấu', count: orders.filter((o) => o.status === 'PREPARING').length + 18, color: '#FF5A1F' },
        DELIVERING: { label: 'Đang giao', count: orders.filter((o) => o.status === 'DELIVERING').length + 24, color: '#3B82F6' },
        COMPLETED: { label: 'Đã hoàn tất', count: completedOrdersCount, color: '#10B981' },
        CANCELLED: { label: 'Đã hủy', count: orders.filter((o) => o.status === 'CANCELLED').length + 15, color: '#94A3B8' },
        CONFIRMED: { label: 'Đã xác nhận', count: 8, color: '#8B5CF6' },
      };

      const orderStatusDistribution = (Object.keys(statusCounts) as OrderStatus[]).map((st) => {
        const item = statusCounts[st];
        return {
          status: st,
          label: item.label,
          count: item.count,
          percentage: Math.round((item.count / totalOrders) * 100),
          color: item.color,
        };
      });

      const recentActivities: PlatformOverview['recentActivities'] = [
        {
          id: 'act-1',
          type: 'ORDER_PLACED',
          title: 'Đơn hàng mới #ord-9824',
          description: 'Khách hàng Nguyễn Văn Khách vừa đặt đơn trị giá 130.000 đ tại Cơm Tấm Sài Gòn Star',
          timestamp: 'Vừa xong',
        },
        {
          id: 'act-2',
          type: 'STORE_APPROVED',
          title: 'Phê duyệt cửa hàng thành công',
          description: 'Cửa hàng "Cơm Tấm Sài Gòn Star" đã được kích hoạt mở bán trên toàn hệ thống',
          timestamp: '15 phút trước',
        },
        {
          id: 'act-3',
          type: 'ORDER_COMPLETED',
          title: 'Đơn hàng hoàn tất & Xuất VAT S3',
          description: 'Đơn #ord-2026-004 đã hoàn tất giao hàng, Hóa đơn điện tử INV-2026-001.pdf đã lưu S3',
          timestamp: '42 phút trước',
        },
        {
          id: 'act-4',
          type: 'PRODUCT_CREATED',
          title: 'Món mới được tạo qua AI Copilot',
          description: 'Quán Gà Rán Giòn Tan vừa thêm món "Cánh Gà Lắc Phô Mai Tuyết Mai" với tags chuẩn SEO',
          timestamp: '1 giờ trước',
        },
        {
          id: 'act-5',
          type: 'USER_REGISTERED',
          title: 'Đối tác Merchant mới đăng ký',
          description: 'Chủ quán Hoàng Mai Anh đăng ký gian hàng "Bánh Mì Chảo Cô Ba Sài Gòn" (chờ duyệt)',
          timestamp: '2 giờ trước',
        },
      ];

      return {
        totalGMV,
        totalOrders,
        completedOrdersCount,
        completionRate,
        totalStores: stores.length,
        activeStoresCount: activeStores.length,
        pendingStoresCount: pendingStores.length,
        totalUsers,
        customerCount,
        merchantCount,
        adminCount,
        storeComparison,
        orderStatusDistribution,
        recentActivities,
      };
    }

    const [usersRes, storesRes, ordersRes]: any[] = await Promise.all([
      apiClient.get('/admin/users'),
      apiClient.get('/admin/stores'),
      apiClient.get('/orders'),
    ]);

    const users: any[] = Array.isArray(usersRes) ? usersRes : [];
    const stores: any[] = Array.isArray(storesRes) ? storesRes : [];
    const orders: any[] = Array.isArray(ordersRes) ? ordersRes : [];

    const completedOrders = orders.filter((o) => o.status === 'COMPLETED');
    const totalGMV = completedOrders.reduce(
      (acc, curr) => acc + Number(curr.total_amount ?? curr.totalAmount ?? 0),
      0
    );
    const totalOrders = orders.length;
    const completedOrdersCount = completedOrders.length;
    const completionRate = totalOrders > 0 ? Math.round((completedOrdersCount / totalOrders) * 100) : 0;

    const activeStoresCount = stores.filter((s) => Boolean(s.is_active ?? s.isActive)).length;
    const pendingStoresCount = stores.length - activeStoresCount;

    const customerCount = users.filter((u) => u.role === 'CUSTOMER').length;
    const merchantCount = users.filter((u) => u.role === 'MERCHANT').length;
    const adminCount = users.filter((u) => u.role === 'ADMIN').length;

    const storeComparison = stores.map((s) => {
      const storeOrders = orders.filter((o) => (o.store_id ?? o.storeId) === s.id);
      const completedStoreOrders = storeOrders.filter((o) => o.status === 'COMPLETED');
      const revenue = completedStoreOrders.reduce(
        (sum, o) => sum + Number(o.total_amount ?? o.totalAmount ?? 0),
        0
      );
      return {
        storeId: s.id,
        storeName: s.name,
        revenue,
        ordersCount: storeOrders.length,
      };
    });

    const statusMeta: Record<OrderStatus, { label: string; color: string }> = {
      PENDING: { label: 'Chờ xác nhận', color: '#F59E0B' },
      CONFIRMED: { label: 'Đã xác nhận', color: '#8B5CF6' },
      PREPARING: { label: 'Đang nấu', color: '#FF5A1F' },
      DELIVERING: { label: 'Đang giao', color: '#3B82F6' },
      COMPLETED: { label: 'Đã hoàn tất', color: '#10B981' },
      CANCELLED: { label: 'Đã hủy', color: '#94A3B8' },
    };

    const orderStatusDistribution = (Object.keys(statusMeta) as OrderStatus[]).map((st) => {
      const count = orders.filter((o) => o.status === st).length;
      return {
        status: st,
        label: statusMeta[st].label,
        count,
        percentage: totalOrders > 0 ? Math.round((count / totalOrders) * 100) : 0,
        color: statusMeta[st].color,
      };
    });

    const recentActivities: PlatformOverview['recentActivities'] = [...orders]
      .sort(
        (a, b) =>
          new Date(b.created_at ?? b.createdAt ?? 0).getTime() -
          new Date(a.created_at ?? a.createdAt ?? 0).getTime()
      )
      .slice(0, 5)
      .map((o) => {
        const amount = Number(o.total_amount ?? o.totalAmount ?? 0).toLocaleString('vi-VN');
        const storeName = o.store_name || o.store?.name || 'Cửa hàng đối tác';
        const customerName = o.customer_name || o.customer?.fullName || 'Khách hàng';
        const createdAt = o.created_at ?? o.createdAt;
        return {
          id: `act-${o.id}`,
          type: o.status === 'COMPLETED' ? 'ORDER_COMPLETED' : 'ORDER_PLACED',
          title:
            o.status === 'COMPLETED'
              ? `Đơn #${String(o.id).slice(-6).toUpperCase()} đã hoàn tất`
              : `Đơn hàng #${String(o.id).slice(-6).toUpperCase()} (${o.status})`,
          description: `${customerName} đặt đơn ${amount} đ tại ${storeName}`,
          timestamp: createdAt ? new Date(createdAt).toLocaleString('vi-VN') : 'Gần đây',
        };
      });

    return {
      totalGMV,
      totalOrders,
      completedOrdersCount,
      completionRate,
      totalStores: stores.length,
      activeStoresCount,
      pendingStoresCount,
      totalUsers: users.length,
      customerCount,
      merchantCount,
      adminCount,
      storeComparison,
      orderStatusDistribution,
      recentActivities,
    };
  },
};