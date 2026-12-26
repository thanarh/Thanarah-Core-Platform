import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Binary } from 'mongodb';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import { PlatformDocumentConflictError } from '../platform-mongo/platform-mongo.errors';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import type {
  CreatePublicStoreOrderInput, CreateStudioProductInput, CreateStudioProjectInput,
  StudioProjectKind, UpdateStudioOrderStatusInput, UpdateStudioProjectInput,
  UpdateStudioProductInput, StudioRecordInput, UpdateStudioRecordInput,
  PublicStudioRequestInput,
} from './commerce-studio.dto';

interface Project {
  _id: string; tenantId: string; slug: string; name: string; tagline: string;
  kind: StudioProjectKind; primaryColor: string; currency: 'SAR'; published: boolean;
  modules: string[]; createdBy: string; createdAt: Date; updatedAt: Date;
}
interface Product {
  _id: string; tenantId: string; projectId: string; name: string; description: string;
  priceSar: number; kind: CreateStudioProductInput['kind']; stock: number; active: boolean;
  createdAt: Date; imageId?: string;
}
/** One small photo per product, kept in the database because the host disk is not persistent. */
interface ProductImage { _id: string; tenantId: string; projectId: string; productId: string; type: string; data: Binary }
interface Order {
  _id: string; tenantId: string; projectId: string; reference: string;
  requestId: string; fingerprint: string; customerName: string; customerPhone: string;
  notes: string; items: Array<{ productId: string; name: string; quantity: number; unitPriceSar: number; lineTotalSar: number }>;
  totalSar: number; status: UpdateStudioOrderStatusInput['status']; createdAt: Date; updatedAt: Date;
}
interface StudioRecord {
  _id: string; tenantId: string; projectId: string; name: string; phone: string;
  notes: string; status: StudioRecordInput['status']; scheduledAt?: string; planId?: string;
  requestId?: string; fingerprint?: string; reference: string; createdAt: Date; updatedAt: Date;
}
const duplicateKey = (error: unknown) => (error as { code?: number })?.code === 11000;
const fingerprint = (body: unknown) => createHash('sha256').update(JSON.stringify(body)).digest('hex');
const publicProduct = (p: Product) => ({
  id: p._id, name: p.name, description: p.description, priceSar: p.priceSar,
  kind: p.kind, stock: p.stock, createdAt: p.createdAt,
  imageUrl: p.imageId ? `/api/v1/public/store/images/${p.imageId}` : null,
});
export const MAX_PRODUCT_IMAGE_BYTES = 500_000;
/** The type comes from the file bytes, never from what the browser claims. */
export function productImageType(data: Buffer): string | null {
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
const recordView = (r: StudioRecord) => ({
  id: r._id, name: r.name, phone: r.phone, notes: r.notes, status: r.status,
  scheduledAt: r.scheduledAt, planId: r.planId, reference: r.reference, createdAt: r.createdAt,
});

@Injectable()
export class CommerceStudioService {
  private ready?: Promise<void>;
  constructor(@Inject(PlatformMongoClientManager) private readonly mongo: PlatformMongoClientManager) {}

  private async collections() {
    const db = await this.mongo.getDatabase();
    const collections = {
      projects: db.collection<Project>('tenant_commerce_stores'),
      products: db.collection<Product>('tenant_commerce_products'),
      orders: db.collection<Order>('tenant_commerce_orders'),
      records: db.collection<StudioRecord>('tenant_commerce_records'),
    };
    // New collections only; a failed index setup must never enable unsafe writes.
    if (!this.ready) {
      this.ready = (async () => {
        await collections.projects.createIndex({ slug: 1 }, { unique: true, name: 'studio_slug' });
        await collections.projects.createIndex({ tenantId: 1, createdAt: -1 });
        await collections.products.createIndex({ tenantId: 1, projectId: 1, active: 1 });
        await collections.orders.createIndex({ projectId: 1, requestId: 1 }, { unique: true, name: 'studio_order_request' });
        await collections.orders.createIndex({ tenantId: 1, projectId: 1, createdAt: -1 });
        await collections.records.createIndex({ tenantId: 1, projectId: 1, createdAt: -1 });
        await collections.records.createIndex({ projectId: 1, requestId: 1 }, {
          unique: true, name: 'studio_record_request', partialFilterExpression: { requestId: { $type: 'string' } },
        });
      })().catch(error => { this.ready = undefined; throw error; });
    }
    await this.ready;
    return collections;
  }
  private projectView(p: Project) {
    return {
      id: p._id, tenantId: p.tenantId, slug: p.slug, name: p.name, tagline: p.tagline,
      kind: p.kind, primaryColor: p.primaryColor, currency: p.currency, published: p.published,
      modules: p.modules, publicUrl: `/store/?slug=${encodeURIComponent(p.slug)}`,
      createdAt: p.createdAt, updatedAt: p.updatedAt,
    };
  }
  private async ownedProject(context: TrustedTenantContext, projectId: string) {
    const { projects } = await this.collections();
    const p = await projects.findOne({ _id: projectId, tenantId: context.tenantId });
    if (!p) throw new NotFoundException('لم يُعثر على المشروع المطلوب.');
    return p;
  }
  async listProjects(context: TrustedTenantContext) {
    const { projects } = await this.collections();
    return { items: (await projects.find({ tenantId: context.tenantId }).sort({ createdAt: -1 }).limit(100).toArray()).map(p => this.projectView(p)) };
  }
  async createProject(context: TrustedTenantContext, actorId: string, input: CreateStudioProjectInput) {
    const { projects } = await this.collections();
    const now = new Date();
    const p: Project = {
      _id: randomUUID(), tenantId: context.tenantId, ...input, currency: 'SAR', published: false,
      // No mock feature modules or fabricated starter prices are published.
      modules: [], createdBy: actorId, createdAt: now, updatedAt: now,
    };
    try { await projects.insertOne(p); }
    catch (error) {
      if (duplicateKey(error)) throw new ConflictException('هذا المعرّف مستخدم مسبقاً.');
      throw error;
    }
    return this.projectView(p);
  }
  async updateProject(context: TrustedTenantContext, id: string, input: UpdateStudioProjectInput) {
    const current = await this.ownedProject(context, id);
    const { projects } = await this.collections();
    const next = { ...current, ...input, updatedAt: new Date() };
    await projects.updateOne({ _id: id, tenantId: context.tenantId }, { $set: { ...input, updatedAt: next.updatedAt } });
    return this.projectView(next);
  }
  async listProducts(context: TrustedTenantContext, id: string) {
    await this.ownedProject(context, id);
    const { products } = await this.collections();
    return { items: (await products.find({ tenantId: context.tenantId, projectId: id, active: true }).sort({ createdAt: -1 }).limit(500).toArray()).map(publicProduct) };
  }
  async createProduct(context: TrustedTenantContext, id: string, input: CreateStudioProductInput) {
    const p = await this.ownedProject(context, id);
    this.assertProductKind(p, input.kind);
    const { products } = await this.collections();
    const doc: Product = { _id: randomUUID(), tenantId: context.tenantId, projectId: id, ...input, active: true, createdAt: new Date() };
    await products.insertOne(doc);
    return publicProduct(doc);
  }
  private assertProductKind(project: Project, kind: Product['kind']) {
    if (!['STORE', 'SAAS_SYSTEM'].includes(project.kind) ||
        (project.kind === 'SAAS_SYSTEM' && kind !== 'SUBSCRIPTION_PLAN')) {
      throw new BadRequestException('نوع المنتج غير مناسب لهذا القالب.');
    }
  }
  async updateProduct(context: TrustedTenantContext, id: string, productId: string, input: UpdateStudioProductInput) {
    const p = await this.ownedProject(context, id);
    const { products } = await this.collections();
    const filter = { _id: productId, projectId: id, tenantId: context.tenantId, active: true };
    const current = await products.findOne(filter);
    if (!current) throw new NotFoundException('لم يُعثر على المنتج.');
    this.assertProductKind(p, input.kind || current.kind);
    await products.updateOne(filter, { $set: input });
    return publicProduct({ ...current, ...input });
  }
  async setProductImage(context: TrustedTenantContext, projectId: string, productId: string, base64: string) {
    await this.ownedProject(context, projectId);
    const data = Buffer.from(base64, 'base64');
    const type = productImageType(data);
    if (!type || data.length > MAX_PRODUCT_IMAGE_BYTES) throw new BadRequestException('اختر صورة JPG أو PNG أو WEBP بحجم صغير.');
    const { products } = await this.collections();
    const filter = { _id: productId, projectId, tenantId: context.tenantId, active: true };
    const current = await products.findOne(filter);
    if (!current) throw new NotFoundException('لم يُعثر على المنتج.');
    const images = (await this.mongo.getDatabase()).collection<ProductImage>('tenant_commerce_product_images');
    const imageId = randomUUID();
    await images.insertOne({ _id: imageId, tenantId: context.tenantId, projectId, productId, type, data: new Binary(data) });
    await products.updateOne(filter, { $set: { imageId } });
    if (current.imageId) await images.deleteOne({ _id: current.imageId, tenantId: context.tenantId });
    return publicProduct({ ...current, imageId });
  }
  async getPublicImage(imageId: string) {
    const images = (await this.mongo.getDatabase()).collection<ProductImage>('tenant_commerce_product_images');
    const image = await images.findOne({ _id: imageId });
    if (!image) throw new NotFoundException('الصورة غير موجودة.');
    return { type: image.type, data: Buffer.from(image.data.buffer) };
  }
  async deleteProduct(context: TrustedTenantContext, projectId: string, productId: string) {
    await this.ownedProject(context, projectId);
    const { products } = await this.collections();
    const r = await products.updateOne({ _id: productId, tenantId: context.tenantId, projectId, active: true }, { $set: { active: false } });
    if (!r.matchedCount) throw new NotFoundException('لم يُعثر على المنتج.');
    return { deleted: true };
  }
  async listOrders(context: TrustedTenantContext, projectId: string) {
    await this.ownedProject(context, projectId);
    const { orders } = await this.collections();
    return { items: (await orders.find({ tenantId: context.tenantId, projectId }).sort({ createdAt: -1 }).limit(100).toArray()).map(o => ({
      id: o._id, reference: o.reference, customerName: o.customerName, customerPhone: o.customerPhone,
      notes: o.notes, items: o.items, totalSar: o.totalSar, status: o.status, paymentStatus: 'UNPAID', createdAt: o.createdAt,
    })) };
  }
  async updateOrderStatus(context: TrustedTenantContext, projectId: string, id: string, input: UpdateStudioOrderStatusInput) {
    await this.ownedProject(context, projectId);
    const { orders, products } = await this.collections();
    const result = await this.mongo.withTransaction(async session => {
      const filter = { _id: id, tenantId: context.tenantId, projectId };
      const o = await orders.findOne(filter, { session });
      if (!o) return 'missing';
      if (o.status === input.status) return 'ok';
      const transitions: Record<Order['status'], Order['status'][]> = {
        NEW: ['CONFIRMED', 'CANCELLED'], CONFIRMED: ['FULFILLED', 'CANCELLED'], FULFILLED: [], CANCELLED: [],
      };
      if (!transitions[o.status].includes(input.status)) return 'invalid';
      await orders.updateOne({ ...filter, status: o.status }, { $set: { status: input.status, updatedAt: new Date() } }, { session });
      if (input.status === 'CANCELLED') {
        for (const item of o.items) {
          await products.updateOne({ _id: item.productId, tenantId: context.tenantId, projectId }, { $inc: { stock: item.quantity } }, { session });
        }
      }
      return 'ok';
    });
    if (result === 'missing') throw new NotFoundException('لم يُعثر على الطلب.');
    if (result === 'invalid') throw new ConflictException('لا يمكن تغيير حالة طلب نهائي أو تجاوز مراحل التأكيد.');
    return { id, status: input.status };
  }
  async getPublicStore(slug: string) {
    const { projects, products } = await this.collections();
    const p = await projects.findOne({ slug, published: true });
    if (!p) throw new NotFoundException('هذا المشروع غير منشور حالياً.');
    return {
      store: { slug: p.slug, name: p.name, tagline: p.tagline, kind: p.kind, primaryColor: p.primaryColor, currency: p.currency, modules: [] },
      products: (await products.find({ tenantId: p.tenantId, projectId: p._id, active: true }).sort({ createdAt: -1 }).limit(500).toArray()).map(publicProduct),
    };
  }
  /** The published store of the clinic whose published website has this slug. */
  async getPublicStoreForClinicSite(siteSlug: string) {
    const { projects } = await this.collections();
    const db = await this.mongo.getDatabase();
    const site = await db
      .collection<{ tenantId: string }>('clinic_website_sites')
      .findOne({ 'published.slug': siteSlug }, { projection: { tenantId: 1 } });
    const project = site && (await projects.findOne(
      { tenantId: site.tenantId, kind: 'STORE', published: true },
      { sort: { updatedAt: -1 } },
    ));
    return project ? this.getPublicStore(project.slug) : { store: null, products: [] };
  }
  private orderReceipt(o: Order) {
    return { reference: o.reference, totalSar: o.totalSar, currency: 'SAR', receivedAt: o.createdAt, paymentStatus: 'UNPAID' };
  }
  async createPublicOrder(slug: string, input: CreatePublicStoreOrderInput) {
    const { projects, products, orders } = await this.collections();
    const p = await projects.findOne({ slug, published: true });
    if (!p || !['STORE', 'SAAS_SYSTEM'].includes(p.kind)) throw new NotFoundException('المتجر غير متاح.');
    const hash = fingerprint(input);
    const replay = await orders.findOne({ projectId: p._id, requestId: input.requestId });
    if (replay) {
      if (replay.fingerprint !== hash) throw new ConflictException('مرجع الإرسال مستخدم لطلب مختلف.');
      return this.orderReceipt(replay);
    }
    const quantities = new Map<string, number>();
    for (const item of input.items) {
      const q = (quantities.get(item.productId) || 0) + item.quantity;
      if (q > 50) throw new BadRequestException('الحد الأعلى للمنتج 50 وحدة.');
      quantities.set(item.productId, q);
    }
    try {
      const receipt = await this.mongo.withTransaction(async session => {
        // A project write serializes checkout against unpublishing.
        const open = await projects.updateOne({ _id: p._id, tenantId: p.tenantId, published: true }, { $set: { updatedAt: new Date() } }, { session });
        if (!open.matchedCount) throw new PlatformDocumentConflictError();
        const existing = await orders.findOne({ projectId: p._id, requestId: input.requestId }, { session });
        if (existing) {
          if (existing.fingerprint !== hash) throw new PlatformDocumentConflictError();
          return this.orderReceipt(existing);
        }
        const lines: Order['items'] = [];
        let totalMinor = 0;
        for (const [productId, quantity] of quantities) {
          const filter = { _id: productId, tenantId: p.tenantId, projectId: p._id, active: true, stock: { $gte: quantity } };
          const product = await products.findOneAndUpdate(filter, { $inc: { stock: -quantity } }, { session, returnDocument: 'before' });
          if (!product) throw new PlatformDocumentConflictError();
          const minor = Math.round(product.priceSar * 100);
          totalMinor += minor * quantity;
          lines.push({ productId, name: product.name, quantity, unitPriceSar: minor / 100, lineTotalSar: minor * quantity / 100 });
        }
        const now = new Date();
        const o: Order = { _id: randomUUID(), tenantId: p.tenantId, projectId: p._id, reference: `ORD-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`,
          ...input, fingerprint: hash, items: lines, totalSar: totalMinor / 100, status: 'NEW', createdAt: now, updatedAt: now };
        await orders.insertOne(o, { session });
        return this.orderReceipt(o);
      });
      return receipt;
    } catch (error) {
      if (error instanceof PlatformDocumentConflictError || duplicateKey(error)) {
        const existing = await orders.findOne({ projectId: p._id, requestId: input.requestId });
        if (existing && existing.fingerprint === hash) return this.orderReceipt(existing);
        throw new ConflictException('تغيّر المخزون أو الطلب أو حالة النشر. حدّث الصفحة وراجع طلبك.');
      }
      throw error;
    }
  }
  private async validateRecord(p: Project, input: StudioRecordInput) {
    if (p.kind === 'STORE') throw new BadRequestException('استخدم طلبات المتجر.');
    if (p.kind === 'BOOKING_APP') {
      if (!input.scheduledAt || Date.parse(input.scheduledAt) <= Date.now()) throw new BadRequestException('اختر وقتاً مستقبلياً لطلب الحجز.');
    } else if (input.scheduledAt) throw new BadRequestException('لا يدعم هذا القالب وقت حجز.');
    if (p.kind === 'SAAS_SYSTEM') {
      const { products } = await this.collections();
      const plan = input.planId && await products.findOne({ _id: input.planId, tenantId: p.tenantId, projectId: p._id, kind: 'SUBSCRIPTION_PLAN', active: true });
      if (!plan) throw new BadRequestException('اختر باقة فعالة من نفس المشروع.');
    } else if (input.planId) throw new BadRequestException('لا يدعم هذا القالب باقة اشتراك.');
  }
  async listRecords(context: TrustedTenantContext, projectId: string) {
    await this.ownedProject(context, projectId);
    const { records } = await this.collections();
    return { items: (await records.find({ tenantId: context.tenantId, projectId }).sort({ createdAt: -1 }).limit(500).toArray()).map(recordView) };
  }
  async createRecord(context: TrustedTenantContext, projectId: string, input: StudioRecordInput) {
    const p = await this.ownedProject(context, projectId);
    await this.validateRecord(p, input);
    const { records } = await this.collections();
    const now = new Date();
    const r: StudioRecord = { _id: randomUUID(), tenantId: p.tenantId, projectId, ...input, reference: `REQ-${randomUUID().slice(0, 8).toUpperCase()}`, createdAt: now, updatedAt: now };
    await records.insertOne(r);
    return recordView(r);
  }
  async updateRecord(context: TrustedTenantContext, projectId: string, id: string, input: UpdateStudioRecordInput) {
    const p = await this.ownedProject(context, projectId);
    const { records } = await this.collections();
    const filter = { _id: id, tenantId: p.tenantId, projectId };
    const r = await records.findOne(filter);
    if (!r) throw new NotFoundException('السجل غير موجود.');
    const next = { ...r, ...input, updatedAt: new Date() };
    // Past requests can be closed/contacted; only revalidate a changed schedule/plan.
    if (input.scheduledAt || input.planId) await this.validateRecord(p, next);
    await records.updateOne(filter, { $set: { ...input, updatedAt: next.updatedAt } });
    return recordView(next);
  }
  async deleteRecord(context: TrustedTenantContext, projectId: string, id: string) {
    await this.ownedProject(context, projectId);
    const { records } = await this.collections();
    const result = await records.deleteOne({ _id: id, tenantId: context.tenantId, projectId });
    if (!result.deletedCount) throw new NotFoundException('السجل غير موجود.');
    return { deleted: true };
  }
  async createPublicRequest(slug: string, input: PublicStudioRequestInput) {
    const { projects, records } = await this.collections();
    const p = await projects.findOne({ slug, published: true });
    if (!p) throw new NotFoundException('المشروع غير متاح.');
    const hash = fingerprint(input);
    const filter = { tenantId: p.tenantId, projectId: p._id, requestId: input.requestId };
    const replay = await records.findOne(filter);
    if (replay) {
      if (replay.fingerprint !== hash) throw new ConflictException('المرجع مستخدم لطلب آخر.');
      return { reference: replay.reference, receivedAt: replay.createdAt };
    }
    await this.validateRecord(p, { ...input, status: 'NEW' });
    const now = new Date();
    const r: StudioRecord = { _id: randomUUID(), ...filter, ...input, status: 'NEW', fingerprint: hash, reference: `REQ-${randomUUID().slice(0, 8).toUpperCase()}`, createdAt: now, updatedAt: now };
    try { await records.insertOne(r); }
    catch (error) {
      if (!duplicateKey(error)) throw error;
      const existing = await records.findOne(filter);
      if (!existing || existing.fingerprint !== hash) throw new ConflictException('المرجع مستخدم لطلب آخر.');
      return { reference: existing.reference, receivedAt: existing.createdAt };
    }
    return { reference: r.reference, receivedAt: r.createdAt };
  }
}
