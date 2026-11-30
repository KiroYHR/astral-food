import { Router, Request, Response } from 'express';
import { prisma } from '../prisma.js';
import { serializeStore, serializeCategory, serializeProduct, serializeReview } from '../utils/serializer.js';
import {
  getStoreOrdersHandler,
  getStoreAnalyticsHandler,
  assertStoreOwnership,
} from './orders.routes.js';
import { requireRole, AuthRequest } from '../middleware/auth.middleware.js';

export const storesRouter = Router();

function assertStoreApprovedForMenu(
  store: { isActive: boolean },
  req: AuthRequest,
  res: Response
): boolean {
  if (req.user?.role === 'ADMIN' || store.isActive) {
    return true;
  }

  res.status(403).json({
    error:
      'Cửa hàng của bạn đang chờ Quản trị viên (Admin) phê duyệt. Bạn chỉ có thể thêm hoặc chỉnh sửa thực đơn sau khi được duyệt.',
  });
  return false;
}

// 1. Lấy danh sách cửa hàng cho Khách hàng (hỗ trợ search)
storesRouter.get('/', async (req: Request, res: Response) => {
  try {
    const { search } = req.query;
    const where: any = { isActive: true };

    if (search && typeof search === 'string') {
      where.name = { contains: search, mode: 'insensitive' };
    }

    const stores = await prisma.store.findMany({
      where,
      include: {
        _count: {
          select: { reviews: true, products: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json(stores.map(serializeStore));
  } catch (error) {
    console.error('[STORES LIST ERROR]', error);
    return res.status(500).json({ error: 'Không thể tải danh sách cửa hàng.' });
  }
});

// 2. Lấy danh sách cửa hàng thuộc quyền sở hữu của Merchant đang đăng nhập (hoặc tất cả nếu Admin ?all=true)
storesRouter.get('/mine', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const authUser = req.user;
    if (!authUser?.sub) {
      return res.status(401).json({ error: 'Yêu cầu đăng nhập.' });
    }

    const showAllForAdmin = authUser.role === 'ADMIN' && req.query.all === 'true';
    const stores = await prisma.store.findMany({
      where: showAllForAdmin ? {} : { ownerId: authUser.sub },
      include: {
        _count: {
          select: { reviews: true, products: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.json(stores.map(serializeStore));
  } catch (error) {
    console.error('[STORES MINE ERROR]', error);
    return res.status(500).json({ error: 'Không thể tải danh sách cửa hàng của bạn.' });
  }
});

// 2b. Lấy cửa hàng đầu tiên thuộc sở hữu của Merchant hiện tại
storesRouter.get('/me', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const authUser = req.user;
    const targetOwnerId =
      authUser?.role === 'ADMIN' && typeof req.query.ownerId === 'string'
        ? req.query.ownerId
        : authUser?.sub;

    if (!targetOwnerId) {
      return res.status(401).json({ error: 'Yêu cầu đăng nhập.' });
    }

    const store = await prisma.store.findFirst({
      where: { ownerId: targetOwnerId },
      include: {
        categories: { orderBy: { displayOrder: 'asc' } },
        products: {
          include: { category: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        },
        _count: {
          select: { reviews: true, products: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!store) {
      return res.status(404).json({ error: 'Bạn chưa tạo cửa hàng nào.' });
    }

    return res.json(serializeStore(store));
  } catch (error) {
    console.error('[STORE ME ERROR]', error);
    return res.status(500).json({ error: 'Lỗi khi lấy thông tin cửa hàng.' });
  }
});

// 2c. Lấy Top 4 món ăn được đặt nhiều nhất trong ngày hôm qua (cho Banner trang chủ Khách hàng)
storesRouter.get('/products/top-selling', async (req: Request, res: Response) => {
  try {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(10, Math.max(1, Math.trunc(rawLimit)))
      : 4;

    // Tính khung giờ ngày hôm qua theo múi giờ Việt Nam (UTC+7)
    const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
    const nowVn = new Date(Date.now() + VN_OFFSET_MS);
    const startOfTodayVnUtc =
      Date.UTC(nowVn.getUTCFullYear(), nowVn.getUTCMonth(), nowVn.getUTCDate()) - VN_OFFSET_MS;
    const startOfYesterday = new Date(startOfTodayVnUtc - 24 * 60 * 60 * 1000);
    const endOfYesterday = new Date(startOfTodayVnUtc);

    const yesterdayVn = new Date(startOfYesterday.getTime() + VN_OFFSET_MS);
    const dateLabel = `${String(yesterdayVn.getUTCDate()).padStart(2, '0')}/${String(
      yesterdayVn.getUTCMonth() + 1
    ).padStart(2, '0')}/${yesterdayVn.getUTCFullYear()}`;

    type AggregatedDish = {
      product: any;
      quantitySold: number;
      totalRevenue: number;
      orderIds: Set<string>;
      source: 'yesterday' | 'recent' | 'featured';
    };

    const aggregateItems = (
      rows: Array<{ orderId: string; productId: string; quantity: number; unitPrice?: any; product: any }>,
      source: 'yesterday' | 'recent',
      excludeIds: Set<string>
    ) => {
      const map = new Map<string, AggregatedDish>();
      for (const row of rows) {
        if (!row.product || excludeIds.has(row.productId)) continue;
        const qty = Number(row.quantity) || 1;
        const unitPrice = Number(row.unitPrice) || Number(row.product.price) || 0;
        const current = map.get(row.productId) || {
          product: row.product,
          quantitySold: 0,
          totalRevenue: 0,
          orderIds: new Set<string>(),
          source,
        };
        current.quantitySold += qty;
        current.totalRevenue += unitPrice * qty;
        current.orderIds.add(row.orderId);
        map.set(row.productId, current);
      }
      return Array.from(map.values()).sort(
        (a, b) =>
          b.totalRevenue - a.totalRevenue ||
          b.quantitySold - a.quantitySold ||
          b.orderIds.size - a.orderIds.size
      );
    };

    const itemInclude = {
      product: {
        include: {
          category: { select: { id: true, name: true } },
          store: {
            include: {
              _count: { select: { reviews: true, products: true } },
            },
          },
        },
      },
    } as const;

    const yesterdayRows = await prisma.orderItem.findMany({
      where: {
        order: {
          createdAt: {
            gte: startOfYesterday,
            lt: endOfYesterday,
          },
          status: { not: 'CANCELLED' },
        },
        product: {
          isAvailable: true,
          store: { isActive: true },
        },
      },
      include: itemInclude,
    });

    const selectedIds = new Set<string>();
    const selected: AggregatedDish[] = [];

    for (const item of aggregateItems(yesterdayRows, 'yesterday', selectedIds)) {
      if (selected.length >= limit) break;
      selected.push(item);
      selectedIds.add(item.product.id);
    }

    // Fallback 1: Nếu hôm qua chưa đủ 4 món, bổ sung từ các món đặt nhiều gần đây
    if (selected.length < limit) {
      const recentRows = await prisma.orderItem.findMany({
        where: {
          order: { status: { not: 'CANCELLED' } },
          product: {
            isAvailable: true,
            store: { isActive: true },
          },
        },
        include: itemInclude,
      });

      for (const item of aggregateItems(recentRows, 'recent', selectedIds)) {
        if (selected.length >= limit) break;
        selected.push(item);
        selectedIds.add(item.product.id);
      }
    }

    // Fallback 2: Nếu hệ thống mới chưa đủ đơn, lấy thêm món nổi bật từ các quán đang mở
    if (selected.length < limit) {
      const candidateProducts = await prisma.product.findMany({
        where: {
          isAvailable: true,
          id: { notIn: Array.from(selectedIds) },
          store: { isActive: true },
        },
        include: {
          category: { select: { id: true, name: true } },
          store: {
            include: {
              _count: { select: { reviews: true, products: true } },
            },
          },
        },
        orderBy: [{ store: { rating: 'desc' } }, { price: 'desc' }],
        take: limit * 4,
      });

      const usedStoreIds = new Set<string>();
      for (const prod of candidateProducts) {
        if (selected.length >= limit) break;
        if (!usedStoreIds.has(prod.storeId)) {
          selected.push({
            product: prod,
            quantitySold: 0,
            totalRevenue: 0,
            orderIds: new Set<string>(),
            source: 'featured',
          });
          selectedIds.add(prod.id);
          usedStoreIds.add(prod.storeId);
        }
      }

      for (const prod of candidateProducts) {
        if (selected.length >= limit) break;
        if (!selectedIds.has(prod.id)) {
          selected.push({
            product: prod,
            quantitySold: 0,
            totalRevenue: 0,
            orderIds: new Set<string>(),
            source: 'featured',
          });
          selectedIds.add(prod.id);
        }
      }
    }

    const items = selected.slice(0, limit).map((entry, idx) => ({
      rank: idx + 1,
      quantity_sold: entry.quantitySold,
      quantitySold: entry.quantitySold,
      total_revenue: entry.totalRevenue,
      totalRevenue: entry.totalRevenue,
      orders_count: entry.orderIds.size,
      ordersCount: entry.orderIds.size,
      source: entry.source,
      product: serializeProduct(entry.product),
      store: serializeStore(entry.product.store),
    }));

    return res.json({
      period: 'yesterday',
      date_label: dateLabel,
      dateLabel,
      items,
    });
  } catch (error) {
    console.error('[TOP SELLING PRODUCTS ERROR]', error);
    return res.status(500).json({ error: 'Không thể tải danh sách món bán chạy nhất hôm qua.' });
  }
});

// 3. Lấy thông tin chi tiết một cửa hàng theo ID (TV3 Store Detail)
storesRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const store = await prisma.store.findUnique({
      where: { id },
      include: {
        categories: { orderBy: { displayOrder: 'asc' } },
        products: {
          include: { category: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        },
        _count: {
          select: { reviews: true, products: true },
        },
      },
    });

    if (!store) {
      return res.status(404).json({ error: 'Không tìm thấy thông tin cửa hàng.' });
    }

    return res.json(serializeStore(store));
  } catch (error) {
    console.error('[STORE DETAIL ERROR]', error);
    return res.status(500).json({ error: 'Lỗi khi lấy chi tiết cửa hàng.' });
  }
});

// 4. Tạo cửa hàng mới (Mặc định isActive=false chờ Admin duyệt, tạo sẵn danh mục mặc định "Món Chính")
storesRouter.post('/', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const {
      ownerId,
      owner_id,
      name,
      description,
      categoryTag,
      category_tag,
      address,
      logoS3Url,
      logo_s3_url,
      isActive,
      is_active,
    } = req.body;
    const authUser = req.user;

    let targetOwnerId =
      authUser?.role === 'ADMIN' && (ownerId || owner_id)
        ? String(ownerId || owner_id)
        : authUser?.sub;

    if (!targetOwnerId && process.env.ALLOW_DEV_MOCK_AUTH === 'true') {
      const merchant = await prisma.user.findFirst({ where: { role: 'MERCHANT' } });
      targetOwnerId = merchant?.id;
    }

    if (!targetOwnerId) {
      return res.status(401).json({ error: 'Yêu cầu đăng nhập để tạo cửa hàng.' });
    }

    if (!name || !address) {
      return res.status(400).json({ error: 'name và address là bắt buộc.' });
    }

    const initialIsActive =
      authUser?.role === 'ADMIN'
        ? isActive !== undefined
          ? Boolean(isActive)
          : is_active !== undefined
            ? Boolean(is_active)
            : false
        : false;

    const resolvedCategoryTag = categoryTag ?? category_tag;
    const store = await prisma.store.create({
      data: {
        ownerId: targetOwnerId,
        name: String(name).trim(),
        description: description ? String(description).trim() : '',
        categoryTag:
          resolvedCategoryTag && String(resolvedCategoryTag).trim()
            ? String(resolvedCategoryTag).trim()
            : null,
        address: String(address).trim(),
        logoS3Url:
          logoS3Url ||
          logo_s3_url ||
          'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=500&q=80',
        isActive: initialIsActive,
        categories: {
          create: [
            { name: 'Món Chính', displayOrder: 1 },
            { name: 'Món Thêm & Ăn Kèm', displayOrder: 2 },
            { name: 'Đồ Uống', displayOrder: 3 },
          ],
        },
      },
      include: {
        categories: { orderBy: { displayOrder: 'asc' } },
        products: true,
        _count: {
          select: { reviews: true, products: true },
        },
      },
    });

    return res.status(201).json(serializeStore(store));
  } catch (error) {
    console.error('[STORES CREATE ERROR]', error);
    return res.status(500).json({ error: 'Không thể tạo cửa hàng mới.' });
  }
});

// 5. Cập nhật thông tin cửa hàng (TV3 Điểm 2)
storesRouter.put('/:id', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const ownedStore = await assertStoreOwnership(id, req, res);
    if (!ownedStore) return;

    const {
      name,
      description,
      categoryTag,
      category_tag,
      address,
      logoS3Url,
      logo_s3_url,
      isActive,
      is_active,
    } = req.body;
    const requestedActive =
      isActive !== undefined
        ? Boolean(isActive)
        : is_active !== undefined
          ? Boolean(is_active)
          : undefined;
    const nextCategoryTag = categoryTag !== undefined ? categoryTag : category_tag;

    if (req.user?.role !== 'ADMIN' && !ownedStore.isActive && requestedActive === true) {
      return res.status(403).json({
        error:
          'Cửa hàng đang chờ Admin phê duyệt hoặc đang bị tạm khóa. Chỉ Admin mới có thể phê duyệt mở bán.',
      });
    }

    const updated = await prisma.store.update({
      where: { id },
      data: {
        ...(name && { name }),
        ...(description !== undefined && { description }),
        ...(nextCategoryTag !== undefined && {
          categoryTag:
            nextCategoryTag && String(nextCategoryTag).trim()
              ? String(nextCategoryTag).trim()
              : null,
        }),
        ...(address && { address }),
        ...((logoS3Url || logo_s3_url) && { logoS3Url: logoS3Url || logo_s3_url }),
        ...(requestedActive !== undefined && { isActive: requestedActive }),
      },
    });

    return res.json(serializeStore(updated));
  } catch (error) {
    console.error('[STORE UPDATE ERROR]', error);
    return res.status(500).json({ error: 'Không thể cập nhật cửa hàng.' });
  }
});

// 6. Lấy danh sách danh mục của cửa hàng
storesRouter.get('/:id/categories', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const categories = await prisma.category.findMany({
      where: { storeId: id },
      orderBy: { displayOrder: 'asc' },
    });
    return res.json(categories.map(serializeCategory));
  } catch (error) {
    console.error('[CATEGORIES LIST ERROR]', error);
    return res.status(500).json({ error: 'Không thể lấy danh mục món ăn.' });
  }
});

// 7. Tạo danh mục món ăn mới (TV3 Điểm 2)
storesRouter.post('/:id/categories', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const ownedStore = await assertStoreOwnership(id, req, res);
    if (!ownedStore) return;
    if (!assertStoreApprovedForMenu(ownedStore, req, res)) return;

    const { name, displayOrder, display_order } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Tên danh mục là bắt buộc.' });
    }

    const category = await prisma.category.create({
      data: {
        storeId: id,
        name,
        displayOrder: displayOrder !== undefined ? displayOrder : (display_order || 0),
      },
    });

    return res.status(201).json(serializeCategory(category));
  } catch (error) {
    console.error('[CATEGORY CREATE ERROR]', error);
    return res.status(500).json({ error: 'Không thể tạo danh mục mới.' });
  }
});

// 7b. Cập nhật tên / thứ tự danh mục món ăn của cửa hàng
storesRouter.patch('/:id/categories/:categoryId', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { id, categoryId } = req.params;
    const ownedStore = await assertStoreOwnership(id, req, res);
    if (!ownedStore) return;
    if (!assertStoreApprovedForMenu(ownedStore, req, res)) return;

    const existing = await prisma.category.findFirst({
      where: { id: categoryId, storeId: id },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Không tìm thấy danh mục trong cửa hàng.' });
    }

    const { name, displayOrder, display_order } = req.body;
    const nextOrder = displayOrder !== undefined ? Number(displayOrder) : display_order !== undefined ? Number(display_order) : undefined;

    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ error: 'Tên danh mục không được để trống.' });
    }

    const updated = await prisma.category.update({
      where: { id: categoryId },
      data: {
        ...(name !== undefined && { name: String(name).trim() }),
        ...(nextOrder !== undefined && Number.isFinite(nextOrder) && { displayOrder: nextOrder }),
      },
    });

    return res.json(serializeCategory(updated));
  } catch (error) {
    console.error('[CATEGORY UPDATE ERROR]', error);
    return res.status(500).json({ error: 'Không thể cập nhật danh mục món ăn.' });
  }
});

// 7c. Xóa danh mục món ăn (chỉ cho xóa khi danh mục rỗng)
storesRouter.delete('/:id/categories/:categoryId', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { id, categoryId } = req.params;
    const ownedStore = await assertStoreOwnership(id, req, res);
    if (!ownedStore) return;
    if (!assertStoreApprovedForMenu(ownedStore, req, res)) return;

    const existing = await prisma.category.findFirst({
      where: { id: categoryId, storeId: id },
      include: {
        _count: { select: { products: true } },
      },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Không tìm thấy danh mục trong cửa hàng.' });
    }

    if (existing._count.products > 0) {
      return res.status(400).json({
        error: 'Không thể xóa danh mục đang có món ăn. Hãy chuyển các món sang danh mục khác trước.',
      });
    }

    await prisma.category.delete({ where: { id: categoryId } });
    return res.json({
      success: true,
      message: 'Đã xóa danh mục thành công.',
      deletedCategoryId: categoryId,
    });
  } catch (error) {
    console.error('[CATEGORY DELETE ERROR]', error);
    return res.status(500).json({ error: 'Không thể xóa danh mục món ăn.' });
  }
});

// 7d. Lấy danh sách đánh giá khách hàng & phân bố số sao của cửa hàng
storesRouter.get('/:id/reviews', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const store = await prisma.store.findUnique({
      where: { id },
      select: { id: true, rating: true },
    });

    if (!store) {
      return res.status(404).json({ error: 'Không tìm thấy cửa hàng.' });
    }

    const reviews = await prisma.review.findMany({
      where: { storeId: id },
      include: {
        customer: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of reviews) {
      const star = Math.min(5, Math.max(1, Math.round(r.rating)));
      distribution[star] = (distribution[star] || 0) + 1;
    }

    const avgRating = Number(store.rating || 0);
    return res.json({
      store_id: id,
      storeId: id,
      average_rating: avgRating,
      averageRating: avgRating,
      review_count: reviews.length,
      reviewCount: reviews.length,
      distribution,
      reviews: reviews.map(serializeReview),
    });
  } catch (error) {
    console.error('[STORE REVIEWS ERROR]', error);
    return res.status(500).json({ error: 'Không thể tải danh sách đánh giá cửa hàng.' });
  }
});

// 8. Lấy danh sách món ăn của cửa hàng
storesRouter.get('/:id/products', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const products = await prisma.product.findMany({
      where: { storeId: id },
      include: {
        category: { select: { id: true, name: true } },
      },
      orderBy: [{ category: { displayOrder: 'asc' } }, { createdAt: 'desc' }],
    });
    return res.json(products.map(serializeProduct));
  } catch (error) {
    console.error('[STORE PRODUCTS ERROR]', error);
    return res.status(500).json({ error: 'Không thể tải thực đơn món ăn.' });
  }
});

// 9. Thêm món ăn mới vào thực đơn
storesRouter.post('/products', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { storeId, store_id, categoryId, category_id, name, description, price, imageS3Url, image_s3_url } = req.body;

    const actualStoreId = storeId || store_id;
    const actualCategoryId = categoryId || category_id;

    if (!actualStoreId || !name || price === undefined) {
      return res.status(400).json({ error: 'storeId, name và price là bắt buộc.' });
    }

    const ownedStore = await assertStoreOwnership(actualStoreId, req, res);
    if (!ownedStore) return;
    if (!assertStoreApprovedForMenu(ownedStore, req, res)) return;

    let resolvedCategoryId = actualCategoryId;
    if (!resolvedCategoryId) {
      const firstCat = await prisma.category.findFirst({
        where: { storeId: actualStoreId },
        orderBy: { displayOrder: 'asc' },
      });
      if (firstCat) {
        resolvedCategoryId = firstCat.id;
      } else {
        const createdCat = await prisma.category.create({
          data: { storeId: actualStoreId, name: 'Món Chính', displayOrder: 1 },
        });
        resolvedCategoryId = createdCat.id;
      }
    }

    const product = await prisma.product.create({
      data: {
        storeId: actualStoreId,
        categoryId: resolvedCategoryId,
        name,
        description: description || '',
        price,
        imageS3Url: imageS3Url || image_s3_url || 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=500&q=80',
      },
    });

    return res.status(201).json(serializeProduct(product));
  } catch (error) {
    console.error('[PRODUCTS CREATE ERROR]', error);
    return res.status(500).json({ error: 'Không thể tạo món ăn mới.' });
  }
});

// 10. Cập nhật món ăn hoặc bật/tắt Còn hàng/Hết hàng (TV3 Điểm 2)
storesRouter.patch('/products/:productId', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { productId } = req.params;
    const existingProduct = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, storeId: true },
    });
    if (!existingProduct) {
      return res.status(404).json({ error: 'Không tìm thấy món ăn.' });
    }

    const ownedStore = await assertStoreOwnership(existingProduct.storeId, req, res);
    if (!ownedStore) return;
    if (!assertStoreApprovedForMenu(ownedStore, req, res)) return;

    const { name, description, price, imageS3Url, image_s3_url, isAvailable, is_available, categoryId, category_id } = req.body;

    const updated = await prisma.product.update({
      where: { id: productId },
      data: {
        ...(name && { name }),
        ...(description !== undefined && { description }),
        ...(price !== undefined && { price }),
        ...((imageS3Url || image_s3_url) && { imageS3Url: imageS3Url || image_s3_url }),
        ...(isAvailable !== undefined ? { isAvailable } : (is_available !== undefined ? { isAvailable: is_available } : {})),
        ...((categoryId || category_id) && { categoryId: categoryId || category_id }),
      },
    });

    return res.json(serializeProduct(updated));
  } catch (error) {
    console.error('[PRODUCT UPDATE ERROR]', error);
    return res.status(500).json({ error: 'Không thể cập nhật món ăn.' });
  }
});

// 11. Xóa món ăn khỏi thực đơn
storesRouter.delete('/products/:productId', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { productId } = req.params;
    const existingProduct = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, storeId: true },
    });
    if (!existingProduct) {
      return res.status(404).json({ error: 'Không tìm thấy món ăn.' });
    }

    const ownedStore = await assertStoreOwnership(existingProduct.storeId, req, res);
    if (!ownedStore) return;
    if (!assertStoreApprovedForMenu(ownedStore, req, res)) return;

    await prisma.product.delete({
      where: { id: productId },
    });
    return res.json({ success: true, message: 'Đã xóa món ăn thành công.' });
  } catch (error) {
    console.error('[PRODUCT DELETE ERROR]', error);
    return res.status(500).json({ error: 'Không thể xóa món ăn.' });
  }
});

// 12. Danh sách đơn hàng của cửa hàng (TV2 - Đồng bộ API Contract Điểm 3: GET /api/v1/stores/:id/orders)
storesRouter.get('/:id/orders', requireRole('MERCHANT', 'ADMIN'), getStoreOrdersHandler);

// 13. Thống kê Analytics cho cửa hàng (TV2 - Đồng bộ Recharts của TV3: GET /api/v1/stores/:id/analytics)
storesRouter.get('/:id/analytics', requireRole('MERCHANT', 'ADMIN'), getStoreAnalyticsHandler);

// Hỗ trợ cả POST /api/v1/categories trực tiếp theo API Contract của TV3
storesRouter.post('/categories', requireRole('MERCHANT', 'ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const { storeId, store_id, name, displayOrder, display_order } = req.body;
    const actualStoreId = storeId || store_id;

    if (!actualStoreId || !name) {
      return res.status(400).json({ error: 'storeId và name là bắt buộc.' });
    }

    const ownedStore = await assertStoreOwnership(actualStoreId, req, res);
    if (!ownedStore) return;
    if (!assertStoreApprovedForMenu(ownedStore, req, res)) return;

    const category = await prisma.category.create({
      data: {
        storeId: actualStoreId,
        name,
        displayOrder: displayOrder !== undefined ? displayOrder : (display_order || 0),
      },
    });

    return res.status(201).json(serializeCategory(category));
  } catch (error) {
    console.error('[CATEGORY CREATE ERROR]', error);
    return res.status(500).json({ error: 'Không thể tạo danh mục mới.' });
  }
});
