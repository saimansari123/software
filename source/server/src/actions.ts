import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

function getDb(ctx: Ctx) {
  return ctx.db<typeof schema>();
}
type Db = ReturnType<typeof getDb>;

async function audit(db: Db, module: string, action: string, recordRef: string, detail: string) {
  await db.insert(schema.auditLog).values({ module, action, recordRef, detail });
}

async function runBatch(db: Db, statements: BatchItem<"sqlite">[]) {
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

// GiftWALA's own store is a custom site (NOT Shopify). Its public products API
// lives at <store origin>/api/products and needs no token. When no store URL
// is saved yet, the user's known store is the default.
const GIFTWALA_DEFAULT_ORIGIN = "https://giftwalapk.store";

function giftwalaOrigin(storeUrl: string): string {
  let raw = (storeUrl || "").trim();
  if (!raw) raw = GIFTWALA_DEFAULT_ORIGIN;
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  raw = raw.replace(/\/+$/, "");
  if (raw.toLowerCase().endsWith("/api/products")) raw = raw.slice(0, -"/api/products".length);
  return raw;
}

// ---------- Parcels: website orders + courier APIs ----------
// PostEx Merchant API (Integration Guide v4.1.9): base https://api.postex.pk,
// parcel list GET /services/integration/api/order/v1/get-all-order with a
// `token` header, orderStatusID=0 (all), fromDate/toDate (yyyy-mm-dd).
const POSTEX_API_BASE = "https://api.postex.pk";
const POSTEX_ORDERS_PATH = "/services/integration/api/order/v1/get-all-order";

type OrderRow = typeof schema.webOrders.$inferSelect;
type ShipmentStatus = "booked" | "picked_up" | "in_transit" | "out_for_delivery" | "delivered" | "returned" | "failed";

function isPostEx(name: string): boolean {
  return name.toLowerCase().replace(/[^a-z]/g, "").includes("postex");
}

// Profile ka API base: jo URL save hai wohi; khaali ho aur courier PostEx ho
// to guide wala default base lagta hai (usedDefault se caller user ko batata hai).
function courierApiBase(name: string, apiUrl: string): { base: string; usedDefault: boolean } {
  const saved = apiUrl.trim().replace(/\/+$/, "");
  if (saved) return { base: saved, usedDefault: false };
  if (isPostEx(name)) return { base: POSTEX_API_BASE, usedDefault: true };
  return { base: "", usedDefault: false };
}

// PostEx dates Pakistan time (Asia/Karachi) mein yyyy-mm-dd — guide ka format.
// UTC (toISOString) aadhi raat ke aas-paas ghalat date de sakta hai.
function pktDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

type PostExFetch =
  | { kind: "ok"; list: unknown[]; apiStatus: string }
  | { kind: "http_error"; httpStatus: number; apiStatus: string }
  | { kind: "api_error"; apiStatus: string }
  | { kind: "bad_format"; apiStatus: string }
  | { kind: "network_error" };

// PostEx List Orders API (Integration Guide v4.1.9, §3.16):
// GET <base>/services/integration/api/order/v1/get-all-order — header mein
// SIRF `token: <merchant token>` (Authorization: Bearer NAHI bhejte, warna
// kuch gateways 400 dete hain), params query string mein: orderStatusID=0
// (sab orders), dates lazmi, yyyy-mm-dd. Guide fromDate/toDate kehta hai,
// lekin LIVE server ka asal 400 jawab ("Required String parameter
// 'startDate' is not present", sandbox mein verify) startDate/endDate
// maangta hai — aur status param ka naam bhi live server par orderStatusId
// (chhota d) hai, guide ke orderStatusID se mukhtalif. Is liye har naam ki
// dono shaklein bhejte hain, jo server ko nahi chahiye woh ignore ho jata
// hai. Jawab ka statusCode/statusMessage (ya plain-text
// error) har surat mein parha jata hai taake asal error UI mein dikh sake —
// sirf "HTTP 400" nahi.
async function fetchPostExOrders(base: string, token: string, days: number): Promise<PostExFetch> {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const qs = new URLSearchParams({
    orderStatusID: "0", orderStatusId: "0",
    fromDate: pktDate(from), toDate: pktDate(to),
    startDate: pktDate(from), endDate: pktDate(to),
  });
  const url = base.includes("get-all-order") ? `${base}?${qs.toString()}` : `${base}${POSTEX_ORDERS_PATH}?${qs.toString()}`;
  let res: Response;
  let text: string;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    res = await fetch(url, { method: "GET", signal: controller.signal, headers: { Accept: "application/json", token } });
    clearTimeout(timer);
    text = await res.text();
  } catch {
    return { kind: "network_error" };
  }
  let payload: unknown = null;
  try { payload = JSON.parse(text); } catch { payload = null; }
  const rec = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : null;
  const code = rec && rec.statusCode != null && rec.statusCode !== "" ? String(rec.statusCode) : "";
  const msg = rec && typeof rec.statusMessage === "string" ? rec.statusMessage : rec && typeof rec.message === "string" ? rec.message : "";
  const apiStatus = [code ? `statusCode ${code}` : "", msg].filter(Boolean).join(" — ");
  if (!res.ok) return { kind: "http_error", httpStatus: res.status, apiStatus: apiStatus || text.slice(0, 200) };
  // PostEx aksar HTTP 200 ke saath body mein statusCode deta hai — 200 ke
  // ilawa woh API-level error hai (maslan token reject), parcel list nahi.
  if (code && code !== "200") return { kind: "api_error", apiStatus };
  let list: unknown[] | null = null;
  if (Array.isArray(payload)) list = payload;
  else if (rec) {
    for (const k of ["dist", "orders", "parcels", "shipments", "data", "results", "response"]) {
      if (Array.isArray(rec[k])) { list = rec[k] as unknown[]; break; }
    }
  }
  if (!list) return { kind: "bad_format", apiStatus };
  return { kind: "ok", list, apiStatus };
}

function mapCourierStatus(raw: string): ShipmentStatus {
  const s = raw.toLowerCase();
  if (s.includes("out for")) return "out_for_delivery";
  if (s.includes("deliver")) return "delivered";
  if (s.includes("return")) return "returned";
  if (s.includes("picked") || s.includes("warehouse") || s.includes("en-route") || s.includes("enroute")) return "picked_up";
  if (s.includes("transit") || s.includes("route") || s.includes("root") || s.includes("attempt") || s.includes("review")) return "in_transit";
  if (s.includes("fail") || s.includes("expire") || s.includes("cancel") || s.includes("unbooked") || s.includes("un-assigned") || s.includes("unassigned")) return "failed";
  return "booked";
}

// Aik order = aik parcel. Parcel pehle se ho to wahi return hota hai —
// duplicate kabhi nahi banta. AWB na diya jaye to order se bana deterministic
// AWB lagta hai (GW-PARCEL-<order id>), jo khud bhi dedupe ki guarantee hai.
async function ensureParcelForOrder(
  db: Db,
  order: OrderRow,
  opts?: { courierName?: string; awb?: string; weightKg?: string; courierFee?: number },
): Promise<{ id: number; created: boolean }> {
  const existing = await db.select().from(schema.shipments).where(eq(schema.shipments.orderId, order.id));
  const first = existing[0];
  if (first) return { id: first.id, created: false };

  let courierName = (opts?.courierName ?? "").trim();
  if (!courierName) {
    const settingRows = await db.select().from(schema.settings);
    const map = new Map(settingRows.map((r) => [r.key, r.value]));
    courierName = (map.get("defaultCourier") ?? "").trim();
    if (!courierName) {
      const profiles = await db.select().from(schema.courierProfiles);
      courierName = profiles.find((p) => p.active === 1)?.name ?? "";
    }
    if (!courierName) courierName = "Courier (baad mein select karein)";
  }

  let awb = (opts?.awb ?? "").trim();
  if (!awb) awb = `GW-PARCEL-${order.id}`;
  const dupAwb = await db.select().from(schema.shipments).where(eq(schema.shipments.awb, awb));
  const dupFirst = dupAwb[0];
  if (dupFirst) return { id: dupFirst.id, created: false };

  const ref = order.externalId || `ORD-${order.id}`;
  const ins = await db.insert(schema.shipments).values({
    orderId: order.id, orderRef: ref, customerName: order.customerName,
    courierName, awb, status: "booked", weightKg: opts?.weightKg ?? "",
    codExpected: order.codAmount, courierFee: opts?.courierFee ?? 0,
    source: "Website",
    notes: `Website order ${ref} ka parcel${order.city ? ` — ${order.city}` : ""}${order.phone ? ` · ${order.phone}` : ""}${order.address ? ` · ${order.address}` : ""}`.slice(0, 300),
  }).returning({ id: schema.shipments.id });
  const id = ins[0]?.id;
  if (!id) throw new Error("Parcel save nahi ho saka.");
  await audit(db, "Courier", "Parcel created from website order", awb, `${courierName} — ${ref} — COD Rs ${order.codAmount.toLocaleString("en-PK")}`);
  return { id, created: true };
}

// Order ka status badle to us ke parcel ka status bhi saath chalta hai.
async function syncParcelStatusForOrder(db: Db, orderId: number, orderStatus: string) {
  const map: Record<string, ShipmentStatus> = {
    booked: "booked", in_transit: "in_transit", delivered: "delivered", returned: "returned", cancelled: "failed",
  };
  const target = map[orderStatus];
  if (!target) return;
  const rows = await db.select().from(schema.shipments).where(eq(schema.shipments.orderId, orderId));
  for (const s of rows) {
    if (s.status === target) continue;
    if (s.status === "delivered" && target !== "delivered") continue;
    await db.update(schema.shipments).set({ status: target }).where(eq(schema.shipments.id, s.id));
  }
}

type CouponRow = typeof schema.coupons.$inferSelect;

function couponProblem(c: CouponRow, subtotal: number): string | null {
  if (c.active !== 1) return "Coupon inactive hai.";
  if (c.expiresAt && c.expiresAt < new Date().toISOString().slice(0, 10)) return "Coupon expire ho chuka hai.";
  if (c.usageLimit > 0 && c.usedCount >= c.usageLimit) return "Coupon ki usage limit khatam ho gayi hai.";
  if (subtotal < c.minOrder) return `Is coupon ke liye kam az kam Rs ${c.minOrder.toLocaleString("en-PK")} ki khareed zaroori hai.`;
  return null;
}

function couponDiscountAmount(c: CouponRow, subtotal: number): number {
  let d = c.kind === "percent" ? Math.floor((subtotal * c.value) / 100) : c.value;
  if (c.maxDiscount > 0) d = Math.min(d, c.maxDiscount);
  return Math.max(0, Math.min(d, subtotal));
}

async function buildBackupJson(db: Db): Promise<string> {
  const tables = {
    products: await db.select().from(schema.products),
    variants: await db.select().from(schema.variants),
    stockLedger: await db.select().from(schema.stockLedger),
    customers: await db.select().from(schema.customers),
    suppliers: await db.select().from(schema.suppliers),
    sales: await db.select().from(schema.sales),
    saleItems: await db.select().from(schema.saleItems),
    purchases: await db.select().from(schema.purchases),
    purchaseItems: await db.select().from(schema.purchaseItems),
    webOrders: await db.select().from(schema.webOrders),
    webOrderItems: await db.select().from(schema.webOrderItems),
    shipments: await db.select().from(schema.shipments),
    courierProfiles: await db.select().from(schema.courierProfiles),
    returns: await db.select().from(schema.returns),
    returnItems: await db.select().from(schema.returnItems),
    payments: await db.select().from(schema.payments),
    expenses: await db.select().from(schema.expenses),
    coupons: await db.select().from(schema.coupons),
    deliveryCharges: await db.select().from(schema.deliveryCharges),
    staffMembers: await db.select().from(schema.staffMembers),
    auditLog: await db.select().from(schema.auditLog),
    settings: await db.select().from(schema.settings),
  };
  return JSON.stringify({ app: "GiftWALA Local Business Software", version: 2, exportedAt: new Date().toISOString(), tables }, null, 2);
}

// ---------- Laptop Local Version: sanitized data pack ----------
// Local package ke liye data export — is mein KOI secret/token/key NAHI
// jata: courier profiles se apiKey/apiSecret values hata kar sirf
// hasApiKey/hasApiSecret flags rehte hain, staff PINs hata kar hasPin
// flag, aur settings se saari token/key/secret wali keys hi nikaal di
// jati hain. User ko ye credentials local copy ki Settings mein dobara
// khud daalne hote hain (README-LOCAL mein saaf likha hai).
const SECRET_SETTING_KEYS = new Set([
  "giftwalaAdminToken", "shopifyAccessToken", "courierApiKey", "courierApiSecret",
]);

function isSecretSettingKey(key: string): boolean {
  if (SECRET_SETTING_KEYS.has(key)) return true;
  const k = key.toLowerCase();
  return k.includes("token") || k.includes("secret") || k.includes("password") || k.includes("apikey") || k.includes("api_key");
}

async function buildLocalDataPackJson(db: Db): Promise<string> {
  const courierProfiles = await db.select().from(schema.courierProfiles);
  const staffMembers = await db.select().from(schema.staffMembers);
  const settingsRows = await db.select().from(schema.settings);
  const tables = {
    products: await db.select().from(schema.products),
    variants: await db.select().from(schema.variants),
    customers: await db.select().from(schema.customers),
    suppliers: await db.select().from(schema.suppliers),
    sales: await db.select().from(schema.sales),
    saleItems: await db.select().from(schema.saleItems),
    purchases: await db.select().from(schema.purchases),
    purchaseItems: await db.select().from(schema.purchaseItems),
    webOrders: await db.select().from(schema.webOrders),
    webOrderItems: await db.select().from(schema.webOrderItems),
    shipments: await db.select().from(schema.shipments),
    returns: await db.select().from(schema.returns),
    returnItems: await db.select().from(schema.returnItems),
    payments: await db.select().from(schema.payments),
    expenses: await db.select().from(schema.expenses),
    coupons: await db.select().from(schema.coupons),
    deliveryCharges: await db.select().from(schema.deliveryCharges),
    courierProfiles: courierProfiles.map((p) => ({
      id: p.id, name: p.name, accountNo: p.accountNo, apiUrl: p.apiUrl,
      active: p.active, hasApiKey: p.apiKey.length > 0, hasApiSecret: p.apiSecret.length > 0,
      createdAt: p.createdAt,
    })),
    staffMembers: staffMembers.map((s) => ({
      id: s.id, name: s.name, role: s.role, active: s.active,
      hasPin: s.pin.length > 0, createdAt: s.createdAt,
    })),
    settings: settingsRows
      .filter((r) => !isSecretSettingKey(r.key))
      .map((r) => ({ key: r.key, value: r.value })),
  };
  return JSON.stringify({
    app: "GiftWALA Local Business Software",
    kind: "local-data-pack",
    version: 1,
    secretsIncluded: false,
    exportedAt: new Date().toISOString(),
    tables,
  }, null, 2);
}

function paymentStatusFor(total: number, paid: number, method: string): string {
  if (paid >= total && total > 0) return "paid";
  if (paid > 0) return "partially_paid";
  if (method === "COD") return "cod_pending";
  if (method === "Credit / Due") return "due";
  return "due";
}

const variantOut = z.object({
  id: z.number(),
  productId: z.number(),
  productName: z.string(),
  category: z.string(),
  sku: z.string(),
  barcode: z.string(),
  label: z.string(),
  cost: z.number(),
  price: z.number(),
  salePrice: z.number(),
  reorderLevel: z.number(),
  onHand: z.number(),
  reserved: z.number(),
  damaged: z.number(),
  inTransit: z.number(),
  available: z.number(),
  location: z.string(),
  active: z.boolean(),
});

const productOut = z.object({
  id: z.number(),
  name: z.string(),
  category: z.string(),
  description: z.string(),
  preferredSupplier: z.string(),
  imageUrl: z.string(),
  location: z.string(),
  active: z.boolean(),
  createdAt: z.string(),
  variants: z.array(variantOut),
});

type VariantRow = typeof schema.variants.$inferSelect;
type ProductRow = typeof schema.products.$inferSelect;

function toVariantOut(v: VariantRow, p: ProductRow) {
  return {
    id: v.id,
    productId: v.productId,
    productName: p.name,
    category: p.category,
    sku: v.sku,
    barcode: v.barcode,
    label: v.label,
    cost: v.cost,
    price: v.price,
    salePrice: v.salePrice,
    reorderLevel: v.reorderLevel,
    onHand: v.onHand,
    reserved: v.reserved,
    damaged: v.damaged,
    inTransit: v.inTransit,
    available: v.onHand - v.reserved,
    location: p.location,
    active: p.active === 1,
  };
}

async function loadCatalog(db: Db) {
  const products = await db.select().from(schema.products).orderBy(asc(schema.products.name));
  const variants = await db.select().from(schema.variants).orderBy(asc(schema.variants.sku));
  const byProduct = new Map<number, ProductRow>();
  for (const p of products) byProduct.set(p.id, p);
  return { products, variants, byProduct };
}

// Low-stock rule (dashboard, catalog, inventory sab jagah yahi):
// available reorder level se NECHE ho — level ke barabar hona alarm nahi.
// Aur woh variant jis ka apna stock 0 hai lekin usi product ke doosre
// variants mein stock mojood hai (jaise stock sizes mein move ho gaya ho)
// placeholder hai — woh bhi alarm nahi. Reorder level 0 = alerts band.
function lowStockVariants(variants: VariantRow[]): VariantRow[] {
  const totalByProduct = new Map<number, number>();
  for (const v of variants) {
    totalByProduct.set(v.productId, (totalByProduct.get(v.productId) ?? 0) + (v.onHand - v.reserved));
  }
  return variants.filter((v) => {
    const available = v.onHand - v.reserved;
    if (v.reorderLevel <= 0) return false;
    if (available >= v.reorderLevel) return false;
    if (available <= 0 && (totalByProduct.get(v.productId) ?? 0) > v.reorderLevel) return false;
    return true;
  });
}

const okResponse = z.object({ ok: z.literal(true) });
type Ok = z.infer<typeof okResponse>;

export const Actions = {
  // ---------- Dashboard ----------
  getDashboard: defineAction({
    description: "Returns today's sales, pending orders, low stock, COD pending, dues and recent activity for the dashboard.",
    request: z.object({}),
    response: z.object({
      todaySales: z.number(),
      todaySalesCount: z.number(),
      totalSalesAllTime: z.number(),
      ordersToPack: z.number(),
      ordersInTransit: z.number(),
      lowStockCount: z.number(),
      codPending: z.number(),
      customerDues: z.number(),
      supplierPayables: z.number(),
      stockValue: z.number(),
      pendingReturns: z.number(),
      lowStock: z.array(z.object({ sku: z.string(), name: z.string(), available: z.number(), reorderLevel: z.number() })),
      recentSales: z.array(z.object({ invoiceNo: z.string(), customerName: z.string(), total: z.number(), paymentStatus: z.string(), createdAt: z.string() })),
      recentAudit: z.array(z.object({ module: z.string(), action: z.string(), recordRef: z.string(), detail: z.string(), createdAt: z.string() })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const allSales = await db.select().from(schema.sales);
      const confirmed = allSales.filter((s) => s.status === "confirmed");
      const today = confirmed.filter((s) => s.createdAt >= start);
      const orders = await db.select().from(schema.webOrders);
      const { variants, byProduct } = await loadCatalog(db);
      const shipments = await db.select().from(schema.shipments);
      const purchases = await db.select().from(schema.purchases);
      const returns = await db.select().from(schema.returns);
      const low = lowStockVariants(variants)
        .map((v) => ({
          sku: v.sku,
          name: `${byProduct.get(v.productId)?.name ?? ""} — ${v.label}`,
          available: v.onHand - v.reserved,
          reorderLevel: v.reorderLevel,
        }));
      const recentAudit = await db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.id)).limit(8);
      return {
        todaySales: today.reduce((a, s) => a + s.total, 0),
        todaySalesCount: today.length,
        totalSalesAllTime: confirmed.reduce((a, s) => a + s.total, 0),
        ordersToPack: orders.filter((o) => ["new", "confirmed", "packed"].includes(o.status)).length,
        ordersInTransit: orders.filter((o) => o.status === "in_transit" || o.status === "booked").length,
        lowStockCount: low.length,
        codPending: shipments
          .filter((s) => s.status !== "returned" && s.status !== "failed")
          .reduce((a, s) => a + Math.max(0, s.codExpected - s.codReceived), 0),
        customerDues: confirmed.reduce((a, s) => a + Math.max(0, s.total - s.paidAmount), 0),
        supplierPayables: purchases
          .filter((p) => p.status !== "cancelled")
          .reduce((a, p) => a + Math.max(0, p.total - p.paidAmount), 0),
        stockValue: variants.reduce((a, v) => a + v.onHand * v.cost, 0),
        pendingReturns: returns.filter((r) => r.status === "pending_inspection").length,
        lowStock: low.slice(0, 8),
        recentSales: [...confirmed]
          .sort((a, b) => b.id - a.id)
          .slice(0, 6)
          .map((s) => ({
            invoiceNo: s.invoiceNo,
            customerName: s.customerName,
            total: s.total,
            paymentStatus: s.paymentStatus,
            createdAt: s.createdAt.toISOString(),
          })),
        recentAudit: recentAudit.map((a) => ({
          module: a.module,
          action: a.action,
          recordRef: a.recordRef,
          detail: a.detail,
          createdAt: a.createdAt.toISOString(),
        })),
      };
    },
  }),

  // ---------- Products ----------
  listProducts: defineAction({
    description: "Lists all products with their variants and live stock buckets.",
    request: z.object({}),
    response: z.object({ products: z.array(productOut) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const { products, variants } = await loadCatalog(db);
      return {
        products: products.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          description: p.description,
          preferredSupplier: p.preferredSupplier,
          imageUrl: p.imageUrl,
          location: p.location,
          active: p.active === 1,
          createdAt: p.createdAt.toISOString(),
          variants: variants.filter((v) => v.productId === p.id).map((v) => toVariantOut(v, p)),
        })),
      };
    },
  }),

  listVariants: defineAction({
    description: "Lists every sellable variant (SKU) with stock, for pickers in sales, purchases, orders and returns.",
    request: z.object({}),
    response: z.object({ variants: z.array(variantOut) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const { variants, byProduct } = await loadCatalog(db);
      return {
        variants: variants
          .filter((v) => byProduct.get(v.productId))
          .map((v) => toVariantOut(v, byProduct.get(v.productId) as ProductRow)),
      };
    },
  }),

  createProduct: defineAction({
    description: "Creates a product with one or more variants; opening stock is written to the stock ledger. Duplicate SKUs are rejected.",
    request: z.object({
      name: z.string().trim().min(1).max(120),
      category: z.string().trim().max(60).default("General"),
      description: z.string().max(500).default(""),
      preferredSupplier: z.string().max(120).default(""),
      imageUrl: z.string().max(1000).default(""),
      location: z.string().max(80).default("Main Store"),
      variants: z
        .array(
          z.object({
            sku: z.string().trim().min(1).max(60),
            barcode: z.string().max(60).default(""),
            label: z.string().trim().max(80).default("Standard"),
            cost: z.number().int().min(0).max(100000000),
            price: z.number().int().min(0).max(100000000),
            salePrice: z.number().int().min(0).max(100000000).default(0),
            reorderLevel: z.number().int().min(0).max(100000).default(5),
            openingStock: z.number().int().min(0).max(1000000).default(0),
          }),
        )
        .min(1)
        .max(50),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const skus = args.variants.map((v) => v.sku);
      if (new Set(skus).size !== skus.length) throw new Error("Duplicate SKU inside this product. Har variant ki SKU unique honi chahiye.");
      const existing = await db.select().from(schema.variants).where(inArray(schema.variants.sku, skus));
      if (existing.length > 0) throw new Error(`SKU pehle se maujood hai: ${existing[0]?.sku}. Duplicate SKU reject kar di gayi.`);
      const inserted = await db
        .insert(schema.products)
        .values({
          name: args.name,
          category: args.category || "General",
          description: args.description,
          preferredSupplier: args.preferredSupplier,
          imageUrl: args.imageUrl,
          location: args.location || "Main Store",
        })
        .returning({ id: schema.products.id });
      const productId = inserted[0]?.id;
      if (!productId) throw new Error("Product save nahi ho saka.");
      for (const v of args.variants) {
        const vr = await db
          .insert(schema.variants)
          .values({
            productId,
            sku: v.sku,
            barcode: v.barcode,
            label: v.label || "Standard",
            cost: v.cost,
            price: v.price,
            salePrice: v.salePrice,
            reorderLevel: v.reorderLevel,
            onHand: v.openingStock,
          })
          .returning({ id: schema.variants.id });
        if (v.openingStock > 0 && vr[0]) {
          await db.insert(schema.stockLedger).values({
            variantId: vr[0].id,
            sku: v.sku,
            type: "opening",
            onHandDelta: v.openingStock,
            reference: args.name,
            reason: "Opening stock",
            balanceAfter: v.openingStock,
          });
        }
      }
      await audit(db, "Products", "Product created", args.name, `${args.variants.length} variant(s)`);
      ctx.invalidateQueries();
      return { id: productId };
    },
  }),

  updateProduct: defineAction({
    description: "Updates a product's catalog details (name, category, supplier, location, active status).",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(120),
      category: z.string().trim().max(60),
      description: z.string().max(500),
      preferredSupplier: z.string().max(120),
      imageUrl: z.string().max(1000),
      location: z.string().max(80),
      active: z.boolean(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.products)
        .set({
          name: args.name,
          category: args.category,
          description: args.description,
          preferredSupplier: args.preferredSupplier,
          imageUrl: args.imageUrl,
          location: args.location,
          active: args.active ? 1 : 0,
        })
        .where(eq(schema.products.id, args.id));
      await audit(db, "Products", "Product updated", args.name, "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  addVariant: defineAction({
    description: "Adds a new variant (own SKU, prices, opening stock) to an existing product.",
    request: z.object({
      productId: z.number().int().positive(),
      sku: z.string().trim().min(1).max(60),
      barcode: z.string().max(60).default(""),
      label: z.string().trim().max(80).default("Standard"),
      cost: z.number().int().min(0).max(100000000),
      price: z.number().int().min(0).max(100000000),
      salePrice: z.number().int().min(0).max(100000000).default(0),
      reorderLevel: z.number().int().min(0).max(100000).default(5),
      openingStock: z.number().int().min(0).max(1000000).default(0),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.variants).where(eq(schema.variants.sku, args.sku));
      if (existing.length > 0) throw new Error(`SKU pehle se maujood hai: ${args.sku}`);
      const vr = await db
        .insert(schema.variants)
        .values({
          productId: args.productId,
          sku: args.sku,
          barcode: args.barcode,
          label: args.label || "Standard",
          cost: args.cost,
          price: args.price,
          salePrice: args.salePrice,
          reorderLevel: args.reorderLevel,
          onHand: args.openingStock,
        })
        .returning({ id: schema.variants.id });
      const id = vr[0]?.id;
      if (!id) throw new Error("Variant save nahi ho saka.");
      if (args.openingStock > 0) {
        await db.insert(schema.stockLedger).values({
          variantId: id,
          sku: args.sku,
          type: "opening",
          onHandDelta: args.openingStock,
          reference: "New variant",
          reason: "Opening stock",
          balanceAfter: args.openingStock,
        });
      }
      await audit(db, "Products", "Variant added", args.sku, args.label);
      ctx.invalidateQueries();
      return { id };
    },
  }),

  updateVariant: defineAction({
    description: "Updates a variant's prices, cost, barcode and reorder level. Stock is never edited here — only via the ledger. Owner override: when actorRole is Owner, an optional new SKU renames the variant and every denormalized SKU copy (ledger, sale/purchase/order/return items) so history stays consistent; any other role sending a changed SKU is refused.",
    request: z.object({
      id: z.number().int().positive(),
      label: z.string().trim().max(80),
      barcode: z.string().max(60),
      cost: z.number().int().min(0).max(100000000),
      price: z.number().int().min(0).max(100000000),
      salePrice: z.number().int().min(0).max(100000000),
      reorderLevel: z.number().int().min(0).max(100000),
      sku: z.string().trim().min(1).max(60).optional(),
      actorRole: z.enum(["Owner", "Manager", "Sales", "Inventory", "Accounts"]).optional(),
      actorName: z.string().trim().max(80).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.variants).where(eq(schema.variants.id, args.id));
      const v = rows[0];
      if (!v) throw new Error("Variant nahi mila.");
      const skuChanging = args.sku !== undefined && args.sku !== v.sku;
      if (skuChanging) {
        if (args.actorRole !== "Owner") {
          throw new Error("SKU sirf Owner badal sakta hai — Owner role mein switch kar ke dobara try karein. Baaki roles ke liye SKU fix rehta hai taake purani records ki pehchan na toote.");
        }
        const clash = await db.select({ id: schema.variants.id }).from(schema.variants).where(eq(schema.variants.sku, args.sku as string)).limit(1);
        if (clash.length > 0) throw new Error(`SKU pehle se maujood hai: ${args.sku}`);
      }
      const stmts: BatchItem<"sqlite">[] = [
        db
          .update(schema.variants)
          .set({
            label: args.label,
            barcode: args.barcode,
            cost: args.cost,
            price: args.price,
            salePrice: args.salePrice,
            reorderLevel: args.reorderLevel,
            ...(skuChanging ? { sku: args.sku as string } : {}),
          })
          .where(eq(schema.variants.id, args.id)),
      ];
      if (skuChanging) {
        const newSku = args.sku as string;
        // SKU har jagah copy hota hai (ledger + purani item rows) — sab par
        // naya SKU lag jaye taake history purane naam se alag na ho jaye.
        stmts.push(
          db.update(schema.stockLedger).set({ sku: newSku }).where(eq(schema.stockLedger.variantId, args.id)),
          db.update(schema.saleItems).set({ sku: newSku }).where(eq(schema.saleItems.variantId, args.id)),
          db.update(schema.purchaseItems).set({ sku: newSku }).where(eq(schema.purchaseItems.variantId, args.id)),
          db.update(schema.webOrderItems).set({ sku: newSku }).where(eq(schema.webOrderItems.variantId, args.id)),
          db.update(schema.returnItems).set({ sku: newSku }).where(eq(schema.returnItems.variantId, args.id)),
        );
      }
      await runBatch(db, stmts);
      if (skuChanging) {
        await audit(db, "Products", "SKU changed (Owner)", v.sku, `${v.sku} → ${args.sku}${args.actorName ? ` — by ${args.actorName} (Owner)` : " — Owner"}`);
      } else {
        await audit(db, "Products", "Variant prices updated", v.sku, "");
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteVariant: defineAction({
    description: "Deletes one variant permanently — only when it holds no stock in any bucket and appears in no sale, purchase, order or return record. Otherwise it refuses and explains why (use Inactive instead). Owner override: with force=true, actorRole Owner and a reason, the guards are skipped and the variant is deleted even with stock or history; the override and reason are written to the audit log.",
    request: z.object({
      id: z.number().int().positive(),
      force: z.boolean().default(false),
      reason: z.string().trim().max(300).default(""),
      actorRole: z.enum(["Owner", "Manager", "Sales", "Inventory", "Accounts"]).optional(),
      actorName: z.string().trim().max(80).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.variants).where(eq(schema.variants.id, args.id));
      const v = rows[0];
      if (!v) throw new Error("Variant nahi mila.");
      if (args.force) {
        if (args.actorRole !== "Owner") {
          throw new Error("Owner Override sirf Owner role ke liye hai — pehle Owner role mein switch karein.");
        }
        if (args.reason.trim().length < 3) {
          throw new Error("Owner Override ke liye reason lazmi hai — audit log mein wajah record hogi.");
        }
        await db.delete(schema.variants).where(eq(schema.variants.id, args.id));
        await audit(db, "Products", "Variant DELETED (Owner Override)", v.sku,
          `${v.label} — delete ke waqt stock: on hand ${v.onHand}, reserved ${v.reserved}, damaged ${v.damaged}, in transit ${v.inTransit}. Reason: ${args.reason}${args.actorName ? ` — by ${args.actorName} (Owner)` : " — Owner"}`);
        ctx.invalidateQueries();
        return { ok: true as const };
      }
      if (v.onHand !== 0 || v.reserved !== 0 || v.damaged !== 0 || v.inTransit !== 0) {
        throw new Error(`SKU ${v.sku} delete nahi ho sakta — is mein abhi stock hai (on hand ${v.onHand}, reserved ${v.reserved}, damaged ${v.damaged}). Pehle stock khatam/adjust karein, ya product ko Inactive kar dein.`);
      }
      const [inSales, inPurchases, inOrders, inReturns] = await Promise.all([
        db.select({ id: schema.saleItems.id }).from(schema.saleItems).where(eq(schema.saleItems.variantId, args.id)).limit(1),
        db.select({ id: schema.purchaseItems.id }).from(schema.purchaseItems).where(eq(schema.purchaseItems.variantId, args.id)).limit(1),
        db.select({ id: schema.webOrderItems.id }).from(schema.webOrderItems).where(eq(schema.webOrderItems.variantId, args.id)).limit(1),
        db.select({ id: schema.returnItems.id }).from(schema.returnItems).where(eq(schema.returnItems.variantId, args.id)).limit(1),
      ]);
      if (inSales.length || inPurchases.length || inOrders.length || inReturns.length) {
        throw new Error(`SKU ${v.sku} delete nahi ho sakta — yeh purani sale/purchase/order/return records mein hai, woh history mehfooz rakhni hai. Is variant ko chhupana hai to product ko Edit se Inactive kar dein.`);
      }
      await db.delete(schema.variants).where(eq(schema.variants.id, args.id));
      await audit(db, "Products", "Variant deleted", v.sku, v.label);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteProduct: defineAction({
    description: "Deletes a product with all its variants permanently — only when every variant passes the same guard as deleteVariant (no stock anywhere, no transaction history). Otherwise it refuses and names the blocking SKU. Owner override: with force=true, actorRole Owner and a reason, the guards are skipped and the whole product is deleted even with stock or history; the override and reason are written to the audit log.",
    request: z.object({
      id: z.number().int().positive(),
      force: z.boolean().default(false),
      reason: z.string().trim().max(300).default(""),
      actorRole: z.enum(["Owner", "Manager", "Sales", "Inventory", "Accounts"]).optional(),
      actorName: z.string().trim().max(80).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const prods = await db.select().from(schema.products).where(eq(schema.products.id, args.id));
      const p = prods[0];
      if (!p) throw new Error("Product nahi mila.");
      const vs = await db.select().from(schema.variants).where(eq(schema.variants.productId, args.id));
      if (args.force) {
        if (args.actorRole !== "Owner") {
          throw new Error("Owner Override sirf Owner role ke liye hai — pehle Owner role mein switch karein.");
        }
        if (args.reason.trim().length < 3) {
          throw new Error("Owner Override ke liye reason lazmi hai — audit log mein wajah record hogi.");
        }
        const stockNote = vs.map((v) => `${v.sku}: on hand ${v.onHand}`).join(", ");
        const stmts: BatchItem<"sqlite">[] = vs.map((v) => db.delete(schema.variants).where(eq(schema.variants.id, v.id)));
        stmts.push(db.delete(schema.products).where(eq(schema.products.id, args.id)));
        await runBatch(db, stmts);
        await audit(db, "Products", "Product DELETED (Owner Override)", p.name,
          `${vs.length} variant(s) ke saath delete. Stock us waqt: ${stockNote || "koi variant nahi"}. Reason: ${args.reason}${args.actorName ? ` — by ${args.actorName} (Owner)` : " — Owner"}`);
        ctx.invalidateQueries();
        return { ok: true as const };
      }
      for (const v of vs) {
        if (v.onHand !== 0 || v.reserved !== 0 || v.damaged !== 0 || v.inTransit !== 0) {
          throw new Error(`Product delete nahi ho sakta — SKU ${v.sku} mein abhi stock hai (on hand ${v.onHand}). Pehle stock khatam/adjust karein, ya product ko Inactive kar dein.`);
        }
        const [inSales, inPurchases, inOrders, inReturns] = await Promise.all([
          db.select({ id: schema.saleItems.id }).from(schema.saleItems).where(eq(schema.saleItems.variantId, v.id)).limit(1),
          db.select({ id: schema.purchaseItems.id }).from(schema.purchaseItems).where(eq(schema.purchaseItems.variantId, v.id)).limit(1),
          db.select({ id: schema.webOrderItems.id }).from(schema.webOrderItems).where(eq(schema.webOrderItems.variantId, v.id)).limit(1),
          db.select({ id: schema.returnItems.id }).from(schema.returnItems).where(eq(schema.returnItems.variantId, v.id)).limit(1),
        ]);
        if (inSales.length || inPurchases.length || inOrders.length || inReturns.length) {
          throw new Error(`Product delete nahi ho sakta — SKU ${v.sku} purani sale/purchase/order/return records mein hai. Product ko chhupana hai to Edit se Inactive kar dein.`);
        }
      }
      const stmts: BatchItem<"sqlite">[] = vs.map((v) => db.delete(schema.variants).where(eq(schema.variants.id, v.id)));
      stmts.push(db.delete(schema.products).where(eq(schema.products.id, args.id)));
      await runBatch(db, stmts);
      await audit(db, "Products", "Product deleted", p.name, `${vs.length} variant(s) ke saath`);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  bulkUpdateCosts: defineAction({
    description: "Sets the cost price of many variants in one save (bulk cost entry). Only cost changes — prices and stock are untouched.",
    request: z.object({
      items: z.array(z.object({
        id: z.number().int().positive(),
        cost: z.number().int().min(0).max(100000000),
      })).min(1).max(1000),
    }),
    response: z.object({ updated: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const stmts: BatchItem<"sqlite">[] = args.items.map((it) =>
        db.update(schema.variants).set({ cost: it.cost }).where(eq(schema.variants.id, it.id)),
      );
      await runBatch(db, stmts);
      await audit(db, "Products", "Bulk costs updated", `${args.items.length} variants`, "");
      ctx.invalidateQueries();
      return { updated: args.items.length };
    },
  }),

  backfillDescriptions: defineAction({
    description: "Fills product descriptions from a SKU → description map (the store's own catalog text), matched by each product's base SKU. Only products whose description is currently empty are filled — text the user typed themselves is never overwritten.",
    request: z.object({
      descriptions: z.record(z.string().max(60), z.string().max(500)),
    }),
    response: z.object({ updated: z.number(), alreadyFilled: z.number(), notFound: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const entries = Object.entries(args.descriptions).filter(([, d]) => d.trim().length > 0);
      const { variants, byProduct } = await loadCatalog(db);
      const variantBySku = new Map(variants.map((v) => [v.sku, v]));
      let updated = 0;
      let alreadyFilled = 0;
      let notFound = 0;
      const doneProducts = new Set<number>();
      for (const [sku, desc] of entries) {
        const v = variantBySku.get(sku);
        const p = v ? byProduct.get(v.productId) : undefined;
        if (!v || !p) { notFound++; continue; }
        if (doneProducts.has(p.id)) continue;
        doneProducts.add(p.id);
        if (p.description.trim().length > 0) { alreadyFilled++; continue; }
        await db.update(schema.products).set({ description: desc }).where(eq(schema.products.id, p.id));
        updated++;
      }
      if (updated > 0) await audit(db, "Products", "Descriptions backfilled", `${updated} products`, "Store catalog text se, sirf khaali descriptions bhari gayi");
      ctx.invalidateQueries();
      return { updated, alreadyFilled, notFound };
    },
  }),

  // ---------- Inventory ----------
  adjustStock: defineAction({
    description: "Records a stock adjustment (count correction, damage, loss, write-off) as a ledger entry with a mandatory reason. Quantities are never overwritten directly.",
    request: z.object({
      variantId: z.number().int().positive(),
      kind: z.enum(["count_correction", "damage", "loss", "write_off", "transfer_in", "transfer_out"]),
      qty: z.number().int().min(1).max(1000000),
      direction: z.enum(["in", "out"]),
      reason: z.string().trim().min(3).max(300),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.variants).where(eq(schema.variants.id, args.variantId));
      const v = rows[0];
      if (!v) throw new Error("Variant nahi mila.");
      const signed = args.direction === "in" ? args.qty : -args.qty;
      const stmts: BatchItem<"sqlite">[] = [];
      if (args.kind === "damage" && args.direction === "out") {
        if (v.onHand < args.qty) throw new Error("On-hand stock is se kam hai.");
        stmts.push(
          db.update(schema.variants).set({ onHand: v.onHand - args.qty, damaged: v.damaged + args.qty }).where(eq(schema.variants.id, v.id)),
          db.insert(schema.stockLedger).values({
            variantId: v.id, sku: v.sku, type: "damage", onHandDelta: -args.qty, damagedDelta: args.qty,
            reference: "Adjustment", reason: args.reason, balanceAfter: v.onHand - args.qty,
          }),
        );
      } else {
        const newOnHand = v.onHand + signed;
        if (newOnHand < 0) throw new Error("Stock negative ho jayega — pehle quantity check karein.");
        if (newOnHand < v.reserved) throw new Error("Reserved quantity se kam stock nahi ho sakta.");
        stmts.push(
          db.update(schema.variants).set({ onHand: newOnHand }).where(eq(schema.variants.id, v.id)),
          db.insert(schema.stockLedger).values({
            variantId: v.id, sku: v.sku, type: args.kind, onHandDelta: signed,
            reference: "Adjustment", reason: args.reason, balanceAfter: newOnHand,
          }),
        );
      }
      await runBatch(db, stmts);
      await audit(db, "Inventory", "Stock adjustment", v.sku, `${args.kind} ${args.direction} ${args.qty} — ${args.reason}`);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  setStockDirect: defineAction({
    description: "OWNER OVERRIDE: sets a variant's On Hand quantity directly to an exact number (no +/- adjustment flow). Owner role only, reason mandatory. The change is still written to the stock ledger (type owner_direct_set) and the audit log, so the trail stays complete. If the new On Hand is below Reserved, Reserved is reduced to match and that is recorded too.",
    request: z.object({
      variantId: z.number().int().positive(),
      newOnHand: z.number().int().min(0).max(1000000),
      reason: z.string().trim().min(3).max(300),
      actorRole: z.enum(["Owner", "Manager", "Sales", "Inventory", "Accounts"]),
      actorName: z.string().trim().max(80).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      if (args.actorRole !== "Owner") {
        throw new Error("Stock seedha set karna sirf Owner ke liye hai — baaki roles ke liye Stock Adjustment (ledger) wala tareeqa hai.");
      }
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.variants).where(eq(schema.variants.id, args.variantId));
      const v = rows[0];
      if (!v) throw new Error("Variant nahi mila.");
      const delta = args.newOnHand - v.onHand;
      const newReserved = Math.min(v.reserved, args.newOnHand);
      const reservedDelta = newReserved - v.reserved;
      if (delta === 0 && reservedDelta === 0) {
        throw new Error(`On Hand pehle se hi ${v.onHand} hai — koi change nahi hua.`);
      }
      const reasonText = reservedDelta !== 0
        ? `${args.reason} (Owner direct set: reserved bhi ${v.reserved} se ${newReserved} kar diya gaya, kyunke On Hand us se kam set hua)`
        : `${args.reason} (Owner direct set)`;
      const stmts: BatchItem<"sqlite">[] = [
        db.update(schema.variants).set({ onHand: args.newOnHand, reserved: newReserved }).where(eq(schema.variants.id, v.id)),
        db.insert(schema.stockLedger).values({
          variantId: v.id, sku: v.sku, type: "owner_direct_set",
          onHandDelta: delta, reservedDelta,
          reference: "Owner Override", reason: reasonText, balanceAfter: args.newOnHand,
        }),
      ];
      await runBatch(db, stmts);
      await audit(db, "Inventory", "Owner direct stock set", v.sku,
        `On Hand ${v.onHand} → ${args.newOnHand} — ${args.reason}${args.actorName ? ` — by ${args.actorName} (Owner)` : " — Owner"}`);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  listLedger: defineAction({
    description: "Lists stock ledger entries, newest first — every stock movement with source reference and reason.",
    request: z.object({ limit: z.number().int().positive().max(500).default(200) }),
    response: z.object({
      entries: z.array(
        z.object({
          id: z.number(), sku: z.string(), type: z.string(),
          onHandDelta: z.number(), reservedDelta: z.number(), damagedDelta: z.number(),
          reference: z.string(), reason: z.string(), balanceAfter: z.number(), createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.stockLedger).orderBy(desc(schema.stockLedger.id)).limit(args.limit);
      return {
        entries: rows.map((r) => ({
          id: r.id, sku: r.sku, type: r.type,
          onHandDelta: r.onHandDelta, reservedDelta: r.reservedDelta, damagedDelta: r.damagedDelta,
          reference: r.reference, reason: r.reason, balanceAfter: r.balanceAfter,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  // ---------- Customers & Suppliers ----------
  listCustomers: defineAction({
    description: "Lists customers with their receivable (due) balance computed from confirmed sales.",
    request: z.object({}),
    response: z.object({
      customers: z.array(
        z.object({
          id: z.number(), name: z.string(), phone: z.string(), email: z.string(),
          city: z.string(), address: z.string(), notes: z.string(),
          totalBilled: z.number(), totalPaid: z.number(), due: z.number(), ordersCount: z.number(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.customers).orderBy(asc(schema.customers.name));
      const sales = await db.select().from(schema.sales);
      return {
        customers: rows.map((c) => {
          const mine = sales.filter((s) => s.customerId === c.id && s.status === "confirmed");
          const billed = mine.reduce((a, s) => a + s.total, 0);
          const paid = mine.reduce((a, s) => a + s.paidAmount, 0);
          return {
            id: c.id, name: c.name, phone: c.phone, email: c.email, city: c.city,
            address: c.address, notes: c.notes,
            totalBilled: billed, totalPaid: paid, due: billed - paid, ordersCount: mine.length,
          };
        }),
      };
    },
  }),

  saveCustomer: defineAction({
    description: "Creates or updates a customer record.",
    request: z.object({
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1).max(120),
      phone: z.string().max(30).default(""),
      email: z.string().max(120).default(""),
      city: z.string().max(60).default(""),
      address: z.string().max(300).default(""),
      notes: z.string().max(300).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db.update(schema.customers).set({
          name: args.name, phone: args.phone, email: args.email, city: args.city, address: args.address, notes: args.notes,
        }).where(eq(schema.customers.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const r = await db.insert(schema.customers).values({
        name: args.name, phone: args.phone, email: args.email, city: args.city, address: args.address, notes: args.notes,
      }).returning({ id: schema.customers.id });
      const id = r[0]?.id;
      if (!id) throw new Error("Customer save nahi ho saka.");
      await audit(db, "Customers", "Customer added", args.name, args.phone);
      ctx.invalidateQueries();
      return { id };
    },
  }),

  listSuppliers: defineAction({
    description: "Lists suppliers with their payable balance computed from purchase bills.",
    request: z.object({}),
    response: z.object({
      suppliers: z.array(
        z.object({
          id: z.number(), name: z.string(), phone: z.string(), email: z.string(),
          city: z.string(), address: z.string(), categories: z.string(), notes: z.string(),
          totalBilled: z.number(), totalPaid: z.number(), payable: z.number(), billsCount: z.number(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.suppliers).orderBy(asc(schema.suppliers.name));
      const purchases = await db.select().from(schema.purchases);
      return {
        suppliers: rows.map((s) => {
          const mine = purchases.filter((p) => p.supplierId === s.id && p.status !== "cancelled");
          const billed = mine.reduce((a, p) => a + p.total, 0);
          const paid = mine.reduce((a, p) => a + p.paidAmount, 0);
          return {
            id: s.id, name: s.name, phone: s.phone, email: s.email, city: s.city,
            address: s.address, categories: s.categories, notes: s.notes,
            totalBilled: billed, totalPaid: paid, payable: billed - paid, billsCount: mine.length,
          };
        }),
      };
    },
  }),

  saveSupplier: defineAction({
    description: "Creates or updates a supplier record.",
    request: z.object({
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1).max(120),
      phone: z.string().max(30).default(""),
      email: z.string().max(120).default(""),
      city: z.string().max(60).default(""),
      address: z.string().max(300).default(""),
      categories: z.string().max(200).default(""),
      notes: z.string().max(300).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        await db.update(schema.suppliers).set({
          name: args.name, phone: args.phone, email: args.email, city: args.city, address: args.address, categories: args.categories, notes: args.notes,
        }).where(eq(schema.suppliers.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const r = await db.insert(schema.suppliers).values({
        name: args.name, phone: args.phone, email: args.email, city: args.city, address: args.address, categories: args.categories, notes: args.notes,
      }).returning({ id: schema.suppliers.id });
      const id = r[0]?.id;
      if (!id) throw new Error("Supplier save nahi ho saka.");
      await audit(db, "Suppliers", "Supplier added", args.name, args.phone);
      ctx.invalidateQueries();
      return { id };
    },
  }),

  // ---------- Sales ----------
  listSales: defineAction({
    description: "Lists sales invoices with line items, newest first.",
    request: z.object({ limit: z.number().int().positive().max(300).default(150) }),
    response: z.object({
      sales: z.array(
        z.object({
          id: z.number(), invoiceNo: z.string(), customerId: z.number().nullable(), customerName: z.string(),
          channel: z.string(), status: z.string(), paymentStatus: z.string(),
          discount: z.number(), deliveryFee: z.number(), total: z.number(), paidAmount: z.number(),
          paymentMethod: z.string(), notes: z.string(), createdAt: z.string(),
          items: z.array(z.object({
            id: z.number(), variantId: z.number(), productName: z.string(), variantLabel: z.string(),
            sku: z.string(), qty: z.number(), unitPrice: z.number(), unitCost: z.number(),
          })),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.sales).orderBy(desc(schema.sales.id)).limit(args.limit);
      const items = await db.select().from(schema.saleItems);
      return {
        sales: rows.map((s) => ({
          id: s.id, invoiceNo: s.invoiceNo, customerId: s.customerId, customerName: s.customerName,
          channel: s.channel, status: s.status, paymentStatus: s.paymentStatus,
          discount: s.discount, deliveryFee: s.deliveryFee, total: s.total, paidAmount: s.paidAmount,
          paymentMethod: s.paymentMethod, notes: s.notes, createdAt: s.createdAt.toISOString(),
          items: items.filter((i) => i.saleId === s.id).map((i) => ({
            id: i.id, variantId: i.variantId, productName: i.productName, variantLabel: i.variantLabel,
            sku: i.sku, qty: i.qty, unitPrice: i.unitPrice, unitCost: i.unitCost,
          })),
        })),
      };
    },
  }),

  createSale: defineAction({
    description: "Creates a sale invoice. A draft does not touch stock; confirming issues stock from available quantity and rejects overselling.",
    request: z.object({
      customerId: z.number().int().positive().nullable().default(null),
      customerName: z.string().trim().max(120).default("Walk-in Customer"),
      channel: z.enum(["In-store", "Phone", "WhatsApp", "Instagram", "Website", "Other"]).default("In-store"),
      confirm: z.boolean().default(true),
      discount: z.number().int().min(0).max(100000000).default(0),
      couponCode: z.string().trim().max(40).default(""),
      deliveryFee: z.number().int().min(0).max(1000000).default(0),
      paymentMethod: z.enum(["Cash", "Bank / Wallet", "Credit / Due", "COD"]).default("Cash"),
      paidAmount: z.number().int().min(0).max(100000000).default(0),
      notes: z.string().max(300).default(""),
      items: z.array(z.object({
        variantId: z.number().int().positive(),
        qty: z.number().int().min(1).max(100000),
        unitPrice: z.number().int().min(0).max(100000000),
      })).min(1).max(100),
    }),
    response: z.object({ id: z.number(), invoiceNo: z.string(), total: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { variants, byProduct } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      let subtotal = 0;
      for (const item of args.items) {
        const v = vMap.get(item.variantId);
        if (!v) throw new Error("Ek item ka variant nahi mila.");
        subtotal += item.qty * item.unitPrice;
        if (args.confirm) {
          const available = v.onHand - v.reserved;
          if (item.qty > available) {
            throw new Error(`Stock kam hai — ${v.sku} available sirf ${available} hai, sale ${item.qty} ki hai. Pehle quantity kam karein ya stock receive karein.`);
          }
        }
      }
      let couponDiscount = 0;
      let couponRow: CouponRow | undefined;
      if (args.couponCode) {
        const found = await db.select().from(schema.coupons).where(eq(schema.coupons.code, args.couponCode.toUpperCase()));
        couponRow = found[0];
        if (!couponRow) throw new Error(`Coupon code "${args.couponCode}" nahi mila.`);
        const problem = couponProblem(couponRow, subtotal);
        if (problem) throw new Error(problem);
        couponDiscount = couponDiscountAmount(couponRow, subtotal);
      }
      const totalDiscount = args.discount + couponDiscount;
      const total = Math.max(0, subtotal - totalDiscount) + args.deliveryFee;
      const paid = args.confirm ? Math.min(args.paidAmount, total) : 0;
      const countRows = await db.select({ id: schema.sales.id }).from(schema.sales);
      const invoiceNo = `INV-${String(countRows.length + 1).padStart(4, "0")}`;
      const inserted = await db.insert(schema.sales).values({
        invoiceNo,
        customerId: args.customerId,
        customerName: args.customerName || "Walk-in Customer",
        channel: args.channel,
        status: args.confirm ? "confirmed" : "draft",
        paymentStatus: args.confirm ? paymentStatusFor(total, paid, args.paymentMethod) : "due",
        discount: totalDiscount,
        deliveryFee: args.deliveryFee,
        total,
        paidAmount: paid,
        paymentMethod: args.paymentMethod,
        notes: couponRow ? `${args.notes}${args.notes ? " · " : ""}Coupon ${couponRow.code} (−Rs ${couponDiscount.toLocaleString("en-PK")})` : args.notes,
      }).returning({ id: schema.sales.id });
      const saleId = inserted[0]?.id;
      if (!saleId) throw new Error("Invoice save nahi ho saka.");
      const stmts: BatchItem<"sqlite">[] = [];
      for (const item of args.items) {
        const v = vMap.get(item.variantId) as VariantRow;
        const p = byProduct.get(v.productId);
        stmts.push(db.insert(schema.saleItems).values({
          saleId, variantId: v.id,
          productName: p?.name ?? "", variantLabel: v.label, sku: v.sku,
          qty: item.qty, unitPrice: item.unitPrice, unitCost: v.cost,
        }));
        if (args.confirm) {
          stmts.push(
            db.update(schema.variants).set({ onHand: v.onHand - item.qty }).where(eq(schema.variants.id, v.id)),
            db.insert(schema.stockLedger).values({
              variantId: v.id, sku: v.sku, type: "sale_issue", onHandDelta: -item.qty,
              reference: invoiceNo, reason: `Sale — ${args.channel}`, balanceAfter: v.onHand - item.qty,
            }),
          );
        }
      }
      if (paid > 0) {
        stmts.push(db.insert(schema.payments).values({
          kind: "customer_receipt", partyName: args.customerName || "Walk-in Customer",
          refLabel: invoiceNo, saleId, amount: paid, method: args.paymentMethod === "COD" ? "Cash" : args.paymentMethod,
          notes: "Invoice ke saath payment",
        }));
      }
      if (couponRow && args.confirm) {
        stmts.push(db.update(schema.coupons).set({ usedCount: couponRow.usedCount + 1 }).where(eq(schema.coupons.id, couponRow.id)));
      }
      await runBatch(db, stmts);
      await audit(db, "Sales", args.confirm ? "Sale confirmed" : "Sale draft saved", invoiceNo, `Rs ${total.toLocaleString("en-PK")}`);
      ctx.invalidateQueries();
      return { id: saleId, invoiceNo, total };
    },
  }),

  confirmSale: defineAction({
    description: "Confirms a draft sale: checks available stock and issues it via the ledger.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.sales).where(eq(schema.sales.id, args.id));
      const sale = rows[0];
      if (!sale) throw new Error("Invoice nahi mila.");
      if (sale.status !== "draft") throw new Error("Yeh invoice draft nahi hai.");
      const items = await db.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, sale.id));
      const { variants } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      const stmts: BatchItem<"sqlite">[] = [];
      for (const item of items) {
        const v = vMap.get(item.variantId);
        if (!v) throw new Error(`Variant nahi mila: ${item.sku}`);
        const available = v.onHand - v.reserved;
        if (item.qty > available) throw new Error(`Stock kam hai — ${item.sku} available sirf ${available} hai.`);
        stmts.push(
          db.update(schema.variants).set({ onHand: v.onHand - item.qty }).where(eq(schema.variants.id, v.id)),
          db.insert(schema.stockLedger).values({
            variantId: v.id, sku: v.sku, type: "sale_issue", onHandDelta: -item.qty,
            reference: sale.invoiceNo, reason: "Draft sale confirmed", balanceAfter: v.onHand - item.qty,
          }),
        );
      }
      stmts.push(db.update(schema.sales).set({
        status: "confirmed",
        paymentStatus: paymentStatusFor(sale.total, sale.paidAmount, sale.paymentMethod),
      }).where(eq(schema.sales.id, sale.id)));
      await runBatch(db, stmts);
      await audit(db, "Sales", "Draft sale confirmed", sale.invoiceNo, "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  voidSale: defineAction({
    description: "Voids an invoice (never deletes it). Confirmed sales return their issued stock through the ledger, keeping the audit trail.",
    request: z.object({ id: z.number().int().positive(), reason: z.string().trim().min(3).max(300) }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.sales).where(eq(schema.sales.id, args.id));
      const sale = rows[0];
      if (!sale) throw new Error("Invoice nahi mila.");
      if (sale.status === "void") throw new Error("Yeh invoice pehle hi void hai.");
      const stmts: BatchItem<"sqlite">[] = [];
      if (sale.status === "confirmed") {
        const items = await db.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, sale.id));
        const { variants } = await loadCatalog(db);
        const vMap = new Map(variants.map((v) => [v.id, v]));
        for (const item of items) {
          const v = vMap.get(item.variantId);
          if (!v) continue;
          stmts.push(
            db.update(schema.variants).set({ onHand: v.onHand + item.qty }).where(eq(schema.variants.id, v.id)),
            db.insert(schema.stockLedger).values({
              variantId: v.id, sku: v.sku, type: "void_reversal", onHandDelta: item.qty,
              reference: sale.invoiceNo, reason: `Void: ${args.reason}`, balanceAfter: v.onHand + item.qty,
            }),
          );
        }
      }
      stmts.push(db.update(schema.sales).set({ status: "void", paymentStatus: "refunded" }).where(eq(schema.sales.id, sale.id)));
      await runBatch(db, stmts);
      await audit(db, "Sales", "Invoice voided", sale.invoiceNo, args.reason);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- Purchases ----------
  listPurchases: defineAction({
    description: "Lists purchase bills with line items and received quantities, newest first.",
    request: z.object({ limit: z.number().int().positive().max(300).default(150) }),
    response: z.object({
      purchases: z.array(z.object({
        id: z.number(), billRef: z.string(), supplierId: z.number().nullable(), supplierName: z.string(),
        status: z.string(), discount: z.number(), total: z.number(), paidAmount: z.number(),
        paymentMethod: z.string(), notes: z.string(), createdAt: z.string(),
        items: z.array(z.object({
          id: z.number(), variantId: z.number(), productName: z.string(), variantLabel: z.string(),
          sku: z.string(), qty: z.number(), receivedQty: z.number(), unitCost: z.number(),
        })),
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.purchases).orderBy(desc(schema.purchases.id)).limit(args.limit);
      const items = await db.select().from(schema.purchaseItems);
      return {
        purchases: rows.map((p) => ({
          id: p.id, billRef: p.billRef, supplierId: p.supplierId, supplierName: p.supplierName,
          status: p.status, discount: p.discount, total: p.total, paidAmount: p.paidAmount,
          paymentMethod: p.paymentMethod, notes: p.notes, createdAt: p.createdAt.toISOString(),
          items: items.filter((i) => i.purchaseId === p.id).map((i) => ({
            id: i.id, variantId: i.variantId, productName: i.productName, variantLabel: i.variantLabel,
            sku: i.sku, qty: i.qty, receivedQty: i.receivedQty, unitCost: i.unitCost,
          })),
        })),
      };
    },
  }),

  createPurchase: defineAction({
    description: "Creates a purchase bill as Draft or Ordered. Stock does NOT increase until goods are received.",
    request: z.object({
      billRef: z.string().trim().min(1).max(60),
      supplierId: z.number().int().positive().nullable().default(null),
      supplierName: z.string().trim().min(1).max(120),
      status: z.enum(["draft", "ordered"]).default("draft"),
      discount: z.number().int().min(0).max(100000000).default(0),
      paymentMethod: z.enum(["Cash", "Bank / Wallet", "Credit / Due"]).default("Bank / Wallet"),
      paidAmount: z.number().int().min(0).max(100000000).default(0),
      notes: z.string().max(300).default(""),
      items: z.array(z.object({
        variantId: z.number().int().positive(),
        qty: z.number().int().min(1).max(100000),
        unitCost: z.number().int().min(0).max(100000000),
      })).min(1).max(100),
    }),
    response: z.object({ id: z.number(), total: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { variants, byProduct } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      const subtotal = args.items.reduce((a, i) => a + i.qty * i.unitCost, 0);
      const total = Math.max(0, subtotal - args.discount);
      const paid = Math.min(args.paidAmount, total);
      const inserted = await db.insert(schema.purchases).values({
        billRef: args.billRef, supplierId: args.supplierId, supplierName: args.supplierName,
        status: args.status, discount: args.discount, total, paidAmount: paid,
        paymentMethod: args.paymentMethod, notes: args.notes,
      }).returning({ id: schema.purchases.id });
      const pid = inserted[0]?.id;
      if (!pid) throw new Error("Purchase bill save nahi ho saka.");
      const stmts: BatchItem<"sqlite">[] = args.items.map((item) => {
        const v = vMap.get(item.variantId) as VariantRow;
        const p = byProduct.get(v.productId);
        return db.insert(schema.purchaseItems).values({
          purchaseId: pid, variantId: v.id, productName: p?.name ?? "", variantLabel: v.label,
          sku: v.sku, qty: item.qty, unitCost: item.unitCost,
        });
      });
      if (paid > 0) {
        stmts.push(db.insert(schema.payments).values({
          kind: "supplier_payment", partyName: args.supplierName, refLabel: args.billRef,
          purchaseId: pid, amount: paid, method: args.paymentMethod === "Credit / Due" ? "Bank / Wallet" : args.paymentMethod,
          notes: "Bill ke saath payment",
        }));
      }
      await runBatch(db, stmts);
      await audit(db, "Purchases", "Purchase bill created", args.billRef, `${args.supplierName} — Rs ${total.toLocaleString("en-PK")}`);
      ctx.invalidateQueries();
      return { id: pid, total };
    },
  }),

  receivePurchase: defineAction({
    description: "Receives goods against a purchase bill (partial receiving supported). Only received quantity enters stock, via the ledger.",
    request: z.object({
      purchaseId: z.number().int().positive(),
      lines: z.array(z.object({
        itemId: z.number().int().positive(),
        receiveQty: z.number().int().min(0).max(100000),
      })).min(1).max(100),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.purchases).where(eq(schema.purchases.id, args.purchaseId));
      const purchase = rows[0];
      if (!purchase) throw new Error("Purchase bill nahi mila.");
      if (purchase.status === "cancelled" || purchase.status === "received") throw new Error("Is bill par receiving nahi ho sakti.");
      const items = await db.select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchase.id));
      const { variants } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      const stmts: BatchItem<"sqlite">[] = [];
      let anyReceived = false;
      const newReceived = new Map<number, number>();
      for (const line of args.lines) {
        const item = items.find((i) => i.id === line.itemId);
        if (!item || line.receiveQty === 0) continue;
        const remaining = item.qty - item.receivedQty;
        if (line.receiveQty > remaining) throw new Error(`${item.sku}: sirf ${remaining} bachi hui quantity receive ho sakti hai.`);
        const v = vMap.get(item.variantId);
        if (!v) throw new Error(`Variant nahi mila: ${item.sku}`);
        anyReceived = true;
        newReceived.set(item.id, item.receivedQty + line.receiveQty);
        stmts.push(
          db.update(schema.purchaseItems).set({ receivedQty: item.receivedQty + line.receiveQty }).where(eq(schema.purchaseItems.id, item.id)),
          db.update(schema.variants).set({ onHand: v.onHand + line.receiveQty }).where(eq(schema.variants.id, v.id)),
          db.insert(schema.stockLedger).values({
            variantId: v.id, sku: v.sku, type: "purchase_receive", onHandDelta: line.receiveQty,
            reference: purchase.billRef, reason: `Purchase receive — ${purchase.supplierName}`, balanceAfter: v.onHand + line.receiveQty,
          }),
        );
      }
      if (!anyReceived) throw new Error("Receive karne ke liye quantity enter karein.");
      const allDone = items.every((i) => (newReceived.get(i.id) ?? i.receivedQty) >= i.qty);
      stmts.push(db.update(schema.purchases).set({ status: allDone ? "received" : "partially_received" }).where(eq(schema.purchases.id, purchase.id)));
      await runBatch(db, stmts);
      await audit(db, "Purchases", "Goods received", purchase.billRef, allDone ? "Full receive" : "Partial receive");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  cancelPurchase: defineAction({
    description: "Cancels a purchase bill, reversing only the stock that was actually received, with an audit record.",
    request: z.object({ id: z.number().int().positive(), reason: z.string().trim().min(3).max(300) }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.purchases).where(eq(schema.purchases.id, args.id));
      const purchase = rows[0];
      if (!purchase) throw new Error("Purchase bill nahi mila.");
      if (purchase.status === "cancelled") throw new Error("Yeh bill pehle hi cancel hai.");
      const items = await db.select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchase.id));
      const { variants } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      const stmts: BatchItem<"sqlite">[] = [];
      for (const item of items) {
        if (item.receivedQty === 0) continue;
        const v = vMap.get(item.variantId);
        if (!v) continue;
        if (v.onHand < item.receivedQty) throw new Error(`${item.sku}: received stock pehle hi sale ho chuka hai, cancel nahi ho sakta.`);
        stmts.push(
          db.update(schema.variants).set({ onHand: v.onHand - item.receivedQty }).where(eq(schema.variants.id, v.id)),
          db.insert(schema.stockLedger).values({
            variantId: v.id, sku: v.sku, type: "purchase_reversal", onHandDelta: -item.receivedQty,
            reference: purchase.billRef, reason: `Purchase cancel: ${args.reason}`, balanceAfter: v.onHand - item.receivedQty,
          }),
        );
      }
      stmts.push(db.update(schema.purchases).set({ status: "cancelled" }).where(eq(schema.purchases.id, purchase.id)));
      await runBatch(db, stmts);
      await audit(db, "Purchases", "Purchase cancelled", purchase.billRef, args.reason);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- Payments & Expenses ----------
  recordPayment: defineAction({
    description: "Records a money movement: customer receipt against an invoice, supplier payment against a bill, courier COD settlement, or a refund. Linked balances update automatically.",
    request: z.object({
      kind: z.enum(["customer_receipt", "supplier_payment", "cod_settlement", "refund"]),
      amount: z.number().int().min(1).max(100000000),
      method: z.enum(["Cash", "Bank / Wallet", "COD"]).default("Cash"),
      partyName: z.string().max(120).default(""),
      refLabel: z.string().max(80).default(""),
      saleId: z.number().int().positive().nullable().default(null),
      purchaseId: z.number().int().positive().nullable().default(null),
      shipmentId: z.number().int().positive().nullable().default(null),
      notes: z.string().max(300).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const stmts: BatchItem<"sqlite">[] = [
        db.insert(schema.payments).values({
          kind: args.kind, partyName: args.partyName, refLabel: args.refLabel,
          saleId: args.saleId, purchaseId: args.purchaseId, shipmentId: args.shipmentId,
          amount: args.amount, method: args.method, notes: args.notes,
        }),
      ];
      if (args.kind === "customer_receipt" && args.saleId) {
        const rows = await db.select().from(schema.sales).where(eq(schema.sales.id, args.saleId));
        const sale = rows[0];
        if (sale) {
          const paid = Math.min(sale.total, sale.paidAmount + args.amount);
          stmts.push(db.update(schema.sales).set({
            paidAmount: paid, paymentStatus: paymentStatusFor(sale.total, paid, sale.paymentMethod),
          }).where(eq(schema.sales.id, sale.id)));
        }
      }
      if (args.kind === "supplier_payment" && args.purchaseId) {
        const rows = await db.select().from(schema.purchases).where(eq(schema.purchases.id, args.purchaseId));
        const p = rows[0];
        if (p) {
          const paid = Math.min(p.total, p.paidAmount + args.amount);
          stmts.push(db.update(schema.purchases).set({ paidAmount: paid }).where(eq(schema.purchases.id, p.id)));
        }
      }
      if (args.kind === "cod_settlement" && args.shipmentId) {
        const rows = await db.select().from(schema.shipments).where(eq(schema.shipments.id, args.shipmentId));
        const s = rows[0];
        if (s) {
          stmts.push(db.update(schema.shipments).set({ codReceived: s.codReceived + args.amount }).where(eq(schema.shipments.id, s.id)));
        }
      }
      await runBatch(db, stmts);
      await audit(db, "Payments", args.kind, args.refLabel, `Rs ${args.amount.toLocaleString("en-PK")} — ${args.method}`);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  listPayments: defineAction({
    description: "Lists all payment movements (receipts, supplier payments, COD settlements, refunds), newest first.",
    request: z.object({ limit: z.number().int().positive().max(500).default(200) }),
    response: z.object({
      payments: z.array(z.object({
        id: z.number(), kind: z.string(), partyName: z.string(), refLabel: z.string(),
        amount: z.number(), method: z.string(), notes: z.string(), createdAt: z.string(),
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.payments).orderBy(desc(schema.payments.id)).limit(args.limit);
      return {
        payments: rows.map((p) => ({
          id: p.id, kind: p.kind, partyName: p.partyName, refLabel: p.refLabel,
          amount: p.amount, method: p.method, notes: p.notes, createdAt: p.createdAt.toISOString(),
        })),
      };
    },
  }),

  listExpenses: defineAction({
    description: "Lists operating expenses (packaging, ads, rent, utilities…), kept separate from inventory purchases.",
    request: z.object({ limit: z.number().int().positive().max(500).default(200) }),
    response: z.object({
      expenses: z.array(z.object({
        id: z.number(), category: z.string(), description: z.string(),
        amount: z.number(), method: z.string(), createdAt: z.string(),
      })),
      total: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.expenses).orderBy(desc(schema.expenses.id)).limit(args.limit);
      const all = await db.select().from(schema.expenses);
      return {
        expenses: rows.map((e) => ({
          id: e.id, category: e.category, description: e.description,
          amount: e.amount, method: e.method, createdAt: e.createdAt.toISOString(),
        })),
        total: all.reduce((a, e) => a + e.amount, 0),
      };
    },
  }),

  addExpense: defineAction({
    description: "Adds an operating expense (not an inventory purchase).",
    request: z.object({
      category: z.string().trim().min(1).max(60),
      description: z.string().trim().min(1).max(300),
      amount: z.number().int().min(1).max(100000000),
      method: z.enum(["Cash", "Bank / Wallet"]).default("Cash"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const r = await db.insert(schema.expenses).values(args).returning({ id: schema.expenses.id });
      const id = r[0]?.id;
      if (!id) throw new Error("Expense save nahi ho saka.");
      await audit(db, "Expenses", "Expense added", args.category, `${args.description} — Rs ${args.amount.toLocaleString("en-PK")}`);
      ctx.invalidateQueries();
      return { id };
    },
  }),

  deleteExpense: defineAction({
    description: "Deletes an operating expense entry.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.expenses).where(eq(schema.expenses.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- Website Orders ----------
  listOrders: defineAction({
    description: "Lists website/manual orders with items across the full lifecycle (new → confirmed → packed → booked → in transit → delivered / cancelled / returned).",
    request: z.object({ limit: z.number().int().positive().max(300).default(150) }),
    response: z.object({
      orders: z.array(z.object({
        id: z.number(), externalId: z.string().nullable(), source: z.string(),
        customerName: z.string(), phone: z.string(), city: z.string(), address: z.string(),
        status: z.string(), codAmount: z.number(), deliveryFee: z.number(),
        packedBy: z.string(), notes: z.string(), createdAt: z.string(),
        itemsTotal: z.number(),
        items: z.array(z.object({
          id: z.number(), variantId: z.number().nullable(), itemName: z.string(),
          sku: z.string(), qty: z.number(), unitPrice: z.number(),
        })),
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.webOrders).orderBy(desc(schema.webOrders.id)).limit(args.limit);
      const items = await db.select().from(schema.webOrderItems);
      return {
        orders: rows.map((o) => {
          const mine = items.filter((i) => i.orderId === o.id);
          return {
            id: o.id, externalId: o.externalId, source: o.source, customerName: o.customerName,
            phone: o.phone, city: o.city, address: o.address, status: o.status,
            codAmount: o.codAmount, deliveryFee: o.deliveryFee, packedBy: o.packedBy,
            notes: o.notes, createdAt: o.createdAt.toISOString(),
            itemsTotal: mine.reduce((a, i) => a + i.qty * i.unitPrice, 0),
            items: mine.map((i) => ({
              id: i.id, variantId: i.variantId, itemName: i.itemName, sku: i.sku, qty: i.qty, unitPrice: i.unitPrice,
            })),
          };
        }),
      };
    },
  }),

  createOrder: defineAction({
    description: "Imports/creates a website order. A duplicate external (Shopify) order ID is rejected so the same order can never be imported twice.",
    request: z.object({
      externalId: z.string().trim().max(80).default(""),
      source: z.enum(["Shopify", "Website", "Manual", "WhatsApp", "Instagram", "Phone"]).default("Manual"),
      customerName: z.string().trim().min(1).max(120),
      phone: z.string().max(30).default(""),
      city: z.string().max(60).default(""),
      address: z.string().max(400).default(""),
      deliveryFee: z.number().int().min(0).max(1000000).default(300),
      notes: z.string().max(300).default(""),
      items: z.array(z.object({
        variantId: z.number().int().positive().nullable().default(null),
        itemName: z.string().trim().max(160).default(""),
        qty: z.number().int().min(1).max(100000),
        unitPrice: z.number().int().min(0).max(100000000),
      })).min(1).max(100),
    }),
    response: z.object({ id: z.number(), codAmount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.externalId) {
        const dup = await db.select().from(schema.webOrders).where(eq(schema.webOrders.externalId, args.externalId));
        if (dup.length > 0) throw new Error(`Order ID ${args.externalId} pehle se import hai — duplicate import rok di gayi.`);
      }
      const { variants, byProduct } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      const itemsTotal = args.items.reduce((a, i) => a + i.qty * i.unitPrice, 0);
      const codAmount = itemsTotal + args.deliveryFee;
      const inserted = await db.insert(schema.webOrders).values({
        externalId: args.externalId || null, source: args.source, customerName: args.customerName,
        phone: args.phone, city: args.city, address: args.address, status: "new",
        codAmount, deliveryFee: args.deliveryFee, notes: args.notes,
      }).returning({ id: schema.webOrders.id });
      const oid = inserted[0]?.id;
      if (!oid) throw new Error("Order save nahi ho saka.");
      const stmts: BatchItem<"sqlite">[] = args.items.map((item) => {
        const v = item.variantId ? vMap.get(item.variantId) : undefined;
        const p = v ? byProduct.get(v.productId) : undefined;
        return db.insert(schema.webOrderItems).values({
          orderId: oid,
          variantId: item.variantId,
          itemName: item.itemName || (v ? `${p?.name ?? ""} — ${v.label}` : "Item"),
          sku: v?.sku ?? "",
          qty: item.qty,
          unitPrice: item.unitPrice,
        });
      });
      await runBatch(db, stmts);
      await audit(db, "Orders", "Order imported", args.externalId || `#${oid}`, `${args.customerName} — COD Rs ${codAmount.toLocaleString("en-PK")}`);
      ctx.invalidateQueries();
      return { id: oid, codAmount };
    },
  }),

  updateOrderStatus: defineAction({
    description: "Moves a website order through its lifecycle. Confirming reserves stock; cancelling releases the reservation; delivering issues the reserved stock as a sale; returning releases/issues per state.",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(["new", "confirmed", "packed", "booked", "in_transit", "delivered", "cancelled", "returned"]),
      packedBy: z.string().max(80).default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.webOrders).where(eq(schema.webOrders.id, args.id));
      const order = rows[0];
      if (!order) throw new Error("Order nahi mila.");
      if (order.status === args.status) return { ok: true as const };
      if (["delivered", "cancelled", "returned"].includes(order.status)) {
        throw new Error(`Order pehle hi ${order.status} hai — status change nahi ho sakta.`);
      }
      const items = await db.select().from(schema.webOrderItems).where(eq(schema.webOrderItems.orderId, order.id));
      const { variants } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      const ref = order.externalId || `ORD-${order.id}`;
      const stmts: BatchItem<"sqlite">[] = [];

      // Reserve on confirm
      if (args.status === "confirmed" && order.reservedApplied === 0) {
        for (const item of items) {
          if (!item.variantId) continue;
          const v = vMap.get(item.variantId);
          if (!v) continue;
          const available = v.onHand - v.reserved;
          if (item.qty > available) {
            throw new Error(`Oversell warning — ${item.sku || item.itemName} available sirf ${available} hai, order ${item.qty} ka hai.`);
          }
          stmts.push(
            db.update(schema.variants).set({ reserved: v.reserved + item.qty }).where(eq(schema.variants.id, v.id)),
            db.insert(schema.stockLedger).values({
              variantId: v.id, sku: v.sku, type: "reserve", reservedDelta: item.qty, onHandDelta: 0,
              reference: ref, reason: "Order confirmed — stock reserved", balanceAfter: v.onHand,
            }),
          );
        }
        stmts.push(db.update(schema.webOrders).set({ reservedApplied: 1 }).where(eq(schema.webOrders.id, order.id)));
      }

      // Release reservation on cancel (before delivery)
      if (args.status === "cancelled" && order.reservedApplied === 1) {
        for (const item of items) {
          if (!item.variantId) continue;
          const v = vMap.get(item.variantId);
          if (!v) continue;
          stmts.push(
            db.update(schema.variants).set({ reserved: Math.max(0, v.reserved - item.qty) }).where(eq(schema.variants.id, v.id)),
            db.insert(schema.stockLedger).values({
              variantId: v.id, sku: v.sku, type: "reservation_release", reservedDelta: -item.qty, onHandDelta: 0,
              reference: ref, reason: "Order cancelled — reservation released", balanceAfter: v.onHand,
            }),
          );
        }
        stmts.push(db.update(schema.webOrders).set({ reservedApplied: 0 }).where(eq(schema.webOrders.id, order.id)));
      }

      // Issue stock on delivery
      if (args.status === "delivered") {
        for (const item of items) {
          if (!item.variantId) continue;
          const v = vMap.get(item.variantId);
          if (!v) continue;
          const wasReserved = order.reservedApplied === 1;
          if (!wasReserved && item.qty > v.onHand - v.reserved) {
            throw new Error(`${item.sku}: delivery ke liye stock kam hai.`);
          }
          const newOnHand = v.onHand - item.qty;
          const newReserved = wasReserved ? Math.max(0, v.reserved - item.qty) : v.reserved;
          stmts.push(
            db.update(schema.variants).set({ onHand: newOnHand, reserved: newReserved }).where(eq(schema.variants.id, v.id)),
            db.insert(schema.stockLedger).values({
              variantId: v.id, sku: v.sku, type: "order_issue", onHandDelta: -item.qty,
              reservedDelta: wasReserved ? -item.qty : 0,
              reference: ref, reason: "Order delivered — stock issued", balanceAfter: newOnHand,
            }),
          );
        }
        if (order.reservedApplied === 1) {
          stmts.push(db.update(schema.webOrders).set({ reservedApplied: 0 }).where(eq(schema.webOrders.id, order.id)));
        }
      }

      stmts.push(db.update(schema.webOrders).set({
        status: args.status,
        packedBy: args.status === "packed" && args.packedBy ? args.packedBy : order.packedBy,
      }).where(eq(schema.webOrders.id, order.id)));
      await runBatch(db, stmts);
      await audit(db, "Orders", `Status → ${args.status}`, ref, order.customerName);
      // Parcel (tareeqa 1): order Packed ho jaye to us ka parcel Courier Desk
      // mein khud ban jata hai; Booked/In Transit/Delivered/Returned/Cancelled
      // par parcel ka status bhi saath update hota hai.
      if (args.status === "packed") {
        await ensureParcelForOrder(db, order);
      }
      await syncParcelStatusForOrder(db, order.id, args.status);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- Courier ----------
  listShipments: defineAction({
    description: "Lists courier shipments with AWB, status and COD expected vs received reconciliation.",
    request: z.object({ limit: z.number().int().positive().max(300).default(150) }),
    response: z.object({
      shipments: z.array(z.object({
        id: z.number(), orderId: z.number().nullable(), orderRef: z.string(), customerName: z.string(),
        courierName: z.string(), awb: z.string(), status: z.string(), weightKg: z.string(),
        source: z.string(),
        codExpected: z.number(), codReceived: z.number(), courierFee: z.number(),
        difference: z.number(), notes: z.string(), createdAt: z.string(),
      })),
      totals: z.object({ expected: z.number(), received: z.number(), difference: z.number(), fees: z.number() }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.shipments).orderBy(desc(schema.shipments.id)).limit(args.limit);
      const all = await db.select().from(schema.shipments);
      return {
        shipments: rows.map((s) => ({
          id: s.id, orderId: s.orderId, orderRef: s.orderRef, customerName: s.customerName,
          courierName: s.courierName, awb: s.awb, status: s.status, weightKg: s.weightKg,
          source: s.source,
          codExpected: s.codExpected, codReceived: s.codReceived, courierFee: s.courierFee,
          difference: s.codExpected - s.codReceived, notes: s.notes, createdAt: s.createdAt.toISOString(),
        })),
        totals: {
          expected: all.reduce((a, s) => a + s.codExpected, 0),
          received: all.reduce((a, s) => a + s.codReceived, 0),
          difference: all.reduce((a, s) => a + (s.codExpected - s.codReceived), 0),
          fees: all.reduce((a, s) => a + s.courierFee, 0),
        },
      };
    },
  }),

  createShipment: defineAction({
    description: "Books a courier shipment manually (courier name, AWB/tracking ID, COD amount). Duplicate AWB is rejected. Linked orders move to Booked.",
    request: z.object({
      orderId: z.number().int().positive().nullable().default(null),
      orderRef: z.string().max(80).default(""),
      customerName: z.string().max(120).default(""),
      courierName: z.string().trim().min(1).max(60),
      awb: z.string().trim().min(1).max(80),
      weightKg: z.string().max(20).default(""),
      codExpected: z.number().int().min(0).max(100000000).default(0),
      courierFee: z.number().int().min(0).max(1000000).default(0),
      notes: z.string().max(300).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const dup = await db.select().from(schema.shipments).where(eq(schema.shipments.awb, args.awb));
      if (dup.length > 0) throw new Error(`AWB ${args.awb} pehle se booked hai — duplicate tracking ID reject.`);
      const r = await db.insert(schema.shipments).values({
        orderId: args.orderId, orderRef: args.orderRef, customerName: args.customerName,
        courierName: args.courierName, awb: args.awb, weightKg: args.weightKg,
        source: args.orderId ? "Website" : "Manual",
        codExpected: args.codExpected, courierFee: args.courierFee, notes: args.notes,
      }).returning({ id: schema.shipments.id });
      const id = r[0]?.id;
      if (!id) throw new Error("Shipment save nahi ho saka.");
      if (args.orderId) {
        const orows = await db.select().from(schema.webOrders).where(eq(schema.webOrders.id, args.orderId));
        const o = orows[0];
        if (o && ["packed", "confirmed"].includes(o.status)) {
          await db.update(schema.webOrders).set({ status: "booked" }).where(eq(schema.webOrders.id, o.id));
        }
      }
      await audit(db, "Courier", "Shipment booked", args.awb, `${args.courierName} — ${args.orderRef}`);
      ctx.invalidateQueries();
      return { id };
    },
  }),

  updateShipmentStatus: defineAction({
    description: "Updates a shipment's tracking status; delivering a shipment also moves its linked order to In Transit / Delivered.",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(["booked", "picked_up", "in_transit", "out_for_delivery", "delivered", "returned", "failed"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.shipments).where(eq(schema.shipments.id, args.id));
      const s = rows[0];
      if (!s) throw new Error("Shipment nahi mili.");
      await db.update(schema.shipments).set({ status: args.status }).where(eq(schema.shipments.id, s.id));
      await audit(db, "Courier", `Shipment → ${args.status}`, s.awb, s.courierName);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  createParcelFromOrder: defineAction({
    description: "Creates the Courier Desk parcel for a website order (customer, COD and order link copied from the order). One order = one parcel: if the order already has a parcel, that parcel is returned and nothing is duplicated. Courier defaults to the default courier / first active profile; AWB defaults to a generated GW-PARCEL id the user can replace by editing the booking.",
    request: z.object({
      orderId: z.number().int().positive(),
      courierName: z.string().trim().max(60).default(""),
      awb: z.string().trim().max(80).default(""),
      weightKg: z.string().max(20).default(""),
      courierFee: z.number().int().min(0).max(1000000).default(0),
    }),
    response: z.object({ id: z.number(), created: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.webOrders).where(eq(schema.webOrders.id, args.orderId));
      const order = rows[0];
      if (!order) throw new Error("Order nahi mila.");
      if (["cancelled", "returned", "delivered"].includes(order.status)) {
        throw new Error(`Order ${order.status} hai — is ka parcel nahi ban sakta.`);
      }
      const res = await ensureParcelForOrder(db, order, {
        courierName: args.courierName || undefined,
        awb: args.awb || undefined,
        weightKg: args.weightKg || undefined,
        courierFee: args.courierFee,
      });
      ctx.invalidateQueries();
      const ref = order.externalId || `ORD-${order.id}`;
      return {
        id: res.id,
        created: res.created,
        message: res.created
          ? `Parcel ban gaya — ${ref} ab Courier Desk mein nazar aayega (COD Rs ${order.codAmount.toLocaleString("en-PK")}).`
          : `${ref} ka parcel pehle se Courier Desk mein hai — duplicate nahi banaya.`,
      };
    },
  }),

  syncCourierParcels: defineAction({
    description: "Pulls parcels from every active courier profile's API into the Courier Desk (source 'Courier API'), deduped by AWB/tracking number. PostEx profiles use the Merchant API from Integration Guide v4.1.9 §3.16 (GET <base>/services/integration/api/order/v1/get-all-order, ONLY a `token` header — no Authorization Bearer — orderStatusID=0, dates yyyy-mm-dd in Asia/Karachi time sent as both fromDate/toDate and startDate/endDate because the live server requires startDate, last 30 days); a PostEx profile with no saved API URL falls back to the default https://api.postex.pk and the result says so. When PostEx rejects a call, the per-courier result carries the API's own statusCode/statusMessage so the user can see whether the token or the dates are at fault. Profiles without an API URL or key, unreachable endpoints, and unrecognised response formats are reported honestly per courier — no parcels are ever fabricated.",
    request: z.object({}),
    response: z.object({
      imported: z.number(),
      skipped: z.number(),
      profilesChecked: z.number(),
      message: z.string(),
      results: z.array(z.object({
        courier: z.string(),
        status: z.enum(["synced", "empty", "no_url", "no_key", "unreachable", "bad_format", "api_error"]),
        imported: z.number(),
        skipped: z.number(),
        message: z.string(),
      })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const profiles = (await db.select().from(schema.courierProfiles)).filter((p) => p.active === 1);
      type Result = { courier: string; status: "synced" | "empty" | "no_url" | "no_key" | "unreachable" | "bad_format" | "api_error"; imported: number; skipped: number; message: string };
      const results: Result[] = [];
      if (profiles.length === 0) {
        return {
          imported: 0, skipped: 0, profilesChecked: 0, results,
          message: "Koi active courier profile nahi hai — pehle Settings → Courier Profiles mein courier add karein aur Active rakhein, phir Sync karein.",
        };
      }
      const existingAwbs = new Set(
        (await db.select({ awb: schema.shipments.awb }).from(schema.shipments)).map((r) => r.awb),
      );
      let totalImported = 0;
      let totalSkipped = 0;

      type Raw = Record<string, unknown>;
      const pick = (o: Raw, keys: string[]): unknown => {
        for (const k of keys) {
          const v = o[k];
          if (v !== undefined && v !== null && v !== "") return v;
        }
        return undefined;
      };
      const asStr = (v: unknown): string => (typeof v === "string" ? v : v != null && typeof v !== "object" ? String(v) : "");
      const asNum = (v: unknown): number => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      };

      for (const p of profiles) {
        const { base, usedDefault } = courierApiBase(p.name, p.apiUrl);
        const defaultNote = usedDefault ? ` (Profile mein API URL khaali tha — PostEx ka default URL ${POSTEX_API_BASE} lagaya gaya hai; chahein to profile Edit kar ke apna URL bhi de sakte hain.)` : "";
        if (!base) {
          results.push({
            courier: p.name, status: "no_url", imported: 0, skipped: 0,
            message: `${p.name}: API URL khaali hai — Settings → Courier Profiles mein is profile ko Edit kar ke courier ka API URL darj karein, phir Sync karein. Koi parcel import nahi hua.`,
          });
          continue;
        }
        if (!p.apiKey) {
          results.push({
            courier: p.name, status: "no_key", imported: 0, skipped: 0,
            message: `${p.name}: API key saved nahi hai — profile Edit kar ke key save karein, phir Sync karein. Koi parcel import nahi hua.`,
          });
          continue;
        }
        const postex = isPostEx(p.name);
        let list: unknown[] | null = null;
        if (postex) {
          // Guide §3.16 wala tareeqa: sirf token header, dates query string
          // mein, aur error par PostEx ka apna statusCode/statusMessage.
          const r = await fetchPostExOrders(base, p.apiKey, 30);
          if (r.kind === "network_error") {
            results.push({
              courier: p.name, status: "unreachable", imported: 0, skipped: 0,
              message: `${p.name}: API par rabta nahi ho saka${defaultNote}. URL check karke dobara Sync karein. Koi parcel import nahi hua.`,
            });
            continue;
          }
          if (r.kind === "http_error") {
            results.push({
              courier: p.name, status: "api_error", imported: 0, skipped: 0,
              message: `${p.name}: PostEx API ne HTTP ${r.httpStatus} diya${r.apiStatus ? ` — PostEx ka jawab: ${r.apiStatus}` : ""}${defaultNote}. HTTP 400 aam tor par ghalat/expire token ya date range ka masla hota hai — Settings → Courier Profiles mein PostEx ka token check karein. Koi parcel import nahi hua.`,
            });
            continue;
          }
          if (r.kind === "api_error") {
            results.push({
              courier: p.name, status: "api_error", imported: 0, skipped: 0,
              message: `${p.name}: PostEx API ne error diya${r.apiStatus ? ` — ${r.apiStatus}` : ""}${defaultNote}. Token check karein. Koi parcel import nahi hua.`,
            });
            continue;
          }
          if (r.kind === "bad_format") {
            results.push({
              courier: p.name, status: "bad_format", imported: 0, skipped: 0,
              message: `${p.name}: API jawab aaya lekin parcels ki list (dist) nahi mili${r.apiStatus ? ` — PostEx: ${r.apiStatus}` : ""}${defaultNote}. Koi parcel import nahi hua.`,
            });
            continue;
          }
          list = r.list;
        } else {
          let payload: unknown;
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 20000);
            const res = await fetch(base, {
              method: "GET", signal: controller.signal,
              headers: { Accept: "application/json", Authorization: `Bearer ${p.apiKey}`, token: p.apiKey },
            });
            clearTimeout(timer);
            if (!res.ok) {
              results.push({
                courier: p.name, status: "unreachable", imported: 0, skipped: 0,
                message: `${p.name}: API ne jawab diya HTTP ${res.status}${defaultNote} — token aur URL check karein. Koi parcel import nahi hua.`,
              });
              continue;
            }
            payload = await res.json().catch(() => null);
          } catch {
            results.push({
              courier: p.name, status: "unreachable", imported: 0, skipped: 0,
              message: `${p.name}: API par rabta nahi ho saka${defaultNote}. URL check karke dobara Sync karein. Koi parcel import nahi hua.`,
            });
            continue;
          }
          if (Array.isArray(payload)) list = payload;
          else if (payload && typeof payload === "object") {
            const rec = payload as Raw;
            for (const k of ["dist", "orders", "parcels", "shipments", "data", "results", "response"]) {
              if (Array.isArray(rec[k])) { list = rec[k] as unknown[]; break; }
            }
          }
          if (!list) {
            results.push({
              courier: p.name, status: "bad_format", imported: 0, skipped: 0,
              message: `${p.name}: API jawab aaya lekin parcels ki list nahi mili — format samajh nahi aaya${defaultNote}. Koi parcel import nahi hua.`,
            });
            continue;
          }
        }
        if (!list) continue;
        if (list.length === 0) {
          results.push({
            courier: p.name, status: "empty", imported: 0, skipped: 0,
            message: `${p.name}: pichhle 30 din mein koi parcel nahi mila${defaultNote}.`,
          });
          continue;
        }
        let imported = 0;
        let skipped = 0;
        for (const raw of list) {
          if (!raw || typeof raw !== "object") { skipped++; continue; }
          const item = raw as Raw;
          // PostEx har entry ko { trackingResponse: {...}, trackingNumber } mein lapet'ta hai.
          const tr = (item.trackingResponse && typeof item.trackingResponse === "object" ? item.trackingResponse : item) as Raw;
          const awb = (
            asStr(pick(tr, ["trackingNumber", "tracking_number", "trackingNo", "awb", "consignmentNo", "consignment_no", "cnNumber", "tracking_id", "trackingId"])).trim()
            || asStr(pick(item, ["trackingNumber", "tracking_number", "awb"])).trim()
          );
          if (!awb) { skipped++; continue; }
          if (existingAwbs.has(awb)) { skipped++; continue; }
          const customerName = asStr(pick(tr, ["customerName", "customer_name", "consigneeName", "consignee", "receiverName", "name"])).trim();
          const codExpected = Math.max(0, Math.round(asNum(pick(tr, ["invoicePayment", "codAmount", "cod_amount", "cod", "collectAmount", "amount", "total"]))));
          const courierFee = Math.max(0, Math.round(asNum(pick(tr, ["transactionFee", "courierFee", "fee", "charges"]))));
          const statusRaw = asStr(pick(tr, ["transactionStatus", "status", "orderStatus", "currentStatus"]));
          const orderRef = asStr(pick(tr, ["orderRefNumber", "orderRef", "order_ref", "orderId", "order_id", "reference"])).trim();
          const city = asStr(pick(tr, ["cityName", "city"])).trim();
          const phone = asStr(pick(tr, ["customerPhone", "phone"])).trim();
          const detail = asStr(pick(tr, ["orderDetail", "transactionNotes", "notes"])).trim();
          const createdRaw = asStr(pick(tr, ["transactionDate", "created_at", "createdAt", "date", "orderDate"]));
          const createdAt = createdRaw && !Number.isNaN(Date.parse(createdRaw)) ? new Date(createdRaw) : undefined;
          const notes = [`${p.name} API se import`, city, phone, detail].filter(Boolean).join(" · ").slice(0, 300);
          await db.insert(schema.shipments).values({
            orderId: null, orderRef, customerName,
            courierName: p.name, awb, status: mapCourierStatus(statusRaw),
            weightKg: asStr(pick(tr, ["weight", "weightKg"])),
            source: "Courier API",
            codExpected, courierFee, notes,
            ...(createdAt ? { createdAt } : {}),
          });
          existingAwbs.add(awb);
          imported++;
        }
        totalImported += imported;
        totalSkipped += skipped;
        results.push({
          courier: p.name, status: "synced", imported, skipped,
          message: `${p.name}: ${imported} naye parcels Courier Desk mein aa gaye, ${skipped} pehle se mojood thay (AWB duplicate — skip)${defaultNote}.`,
        });
      }
      if (totalImported > 0) {
        await audit(db, "Courier", "Courier parcels sync", "", `${totalImported} parcels import, ${totalSkipped} duplicate skip`);
      }
      ctx.invalidateQueries();
      return {
        imported: totalImported, skipped: totalSkipped, profilesChecked: profiles.length,
        message: results.map((r) => r.message).join(" "),
        results,
      };
    },
  }),

  // ---------- Returns ----------
  listReturns: defineAction({
    description: "Lists returns linked to their original sale/order, with inspection status and item dispositions.",
    request: z.object({ limit: z.number().int().positive().max(300).default(150) }),
    response: z.object({
      returns: z.array(z.object({
        id: z.number(), refType: z.string(), refLabel: z.string(), customerName: z.string(),
        status: z.string(), reason: z.string(), resolution: z.string(), refundAmount: z.number(),
        notes: z.string(), createdAt: z.string(),
        items: z.array(z.object({
          id: z.number(), variantId: z.number().nullable(), itemName: z.string(),
          sku: z.string(), qty: z.number(), condition: z.string(), disposition: z.string(),
        })),
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.returns).orderBy(desc(schema.returns.id)).limit(args.limit);
      const items = await db.select().from(schema.returnItems);
      return {
        returns: rows.map((r) => ({
          id: r.id, refType: r.refType, refLabel: r.refLabel, customerName: r.customerName,
          status: r.status, reason: r.reason, resolution: r.resolution, refundAmount: r.refundAmount,
          notes: r.notes, createdAt: r.createdAt.toISOString(),
          items: items.filter((i) => i.returnId === r.id).map((i) => ({
            id: i.id, variantId: i.variantId, itemName: i.itemName, sku: i.sku,
            qty: i.qty, condition: i.condition, disposition: i.disposition,
          })),
        })),
      };
    },
  }),

  createReturn: defineAction({
    description: "Creates a return linked to an original invoice or order. Stock is NOT restocked yet — that happens only after inspection.",
    request: z.object({
      refType: z.enum(["sale", "order"]),
      refLabel: z.string().trim().min(1).max(80),
      saleId: z.number().int().positive().nullable().default(null),
      customerName: z.string().max(120).default(""),
      reason: z.string().trim().min(1).max(300),
      resolution: z.enum(["refund", "exchange", "store_credit"]).default("refund"),
      refundAmount: z.number().int().min(0).max(100000000).default(0),
      notes: z.string().max(300).default(""),
      items: z.array(z.object({
        variantId: z.number().int().positive().nullable().default(null),
        itemName: z.string().trim().min(1).max(160),
        sku: z.string().max(60).default(""),
        qty: z.number().int().min(1).max(100000),
      })).min(1).max(50),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const r = await db.insert(schema.returns).values({
        refType: args.refType, refLabel: args.refLabel, saleId: args.saleId,
        customerName: args.customerName, reason: args.reason, resolution: args.resolution,
        refundAmount: args.refundAmount, notes: args.notes,
      }).returning({ id: schema.returns.id });
      const rid = r[0]?.id;
      if (!rid) throw new Error("Return save nahi ho saka.");
      const stmts: BatchItem<"sqlite">[] = args.items.map((item) =>
        db.insert(schema.returnItems).values({
          returnId: rid, variantId: item.variantId, itemName: item.itemName, sku: item.sku, qty: item.qty,
        }),
      );
      await runBatch(db, stmts);
      await audit(db, "Returns", "Return created", args.refLabel, args.reason);
      ctx.invalidateQueries();
      return { id: rid };
    },
  }),

  inspectReturn: defineAction({
    description: "Completes inspection of a return: sellable items go back to available stock, damaged items go to the damaged bucket — each as a ledger entry. A refund resolution records the refund payment.",
    request: z.object({
      returnId: z.number().int().positive(),
      lines: z.array(z.object({
        itemId: z.number().int().positive(),
        disposition: z.enum(["restock", "damaged", "reject"]),
      })).min(1).max(50),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.returns).where(eq(schema.returns.id, args.returnId));
      const ret = rows[0];
      if (!ret) throw new Error("Return nahi mila.");
      if (ret.status !== "pending_inspection") throw new Error("Is return ki inspection pehle ho chuki hai.");
      const items = await db.select().from(schema.returnItems).where(eq(schema.returnItems.returnId, ret.id));
      const { variants } = await loadCatalog(db);
      const vMap = new Map(variants.map((v) => [v.id, v]));
      const stmts: BatchItem<"sqlite">[] = [];
      let anyRejected = false;
      for (const line of args.lines) {
        const item = items.find((i) => i.id === line.itemId);
        if (!item) continue;
        stmts.push(db.update(schema.returnItems).set({
          disposition: line.disposition,
          condition: line.disposition === "damaged" ? "damaged" : line.disposition === "restock" ? "sellable" : "rejected",
        }).where(eq(schema.returnItems.id, item.id)));
        if (line.disposition === "reject") { anyRejected = true; continue; }
        if (!item.variantId) continue;
        const v = vMap.get(item.variantId);
        if (!v) continue;
        if (line.disposition === "restock") {
          stmts.push(
            db.update(schema.variants).set({ onHand: v.onHand + item.qty }).where(eq(schema.variants.id, v.id)),
            db.insert(schema.stockLedger).values({
              variantId: v.id, sku: v.sku, type: "return_restock", onHandDelta: item.qty,
              reference: ret.refLabel, reason: `Return inspected — restock (${ret.reason})`, balanceAfter: v.onHand + item.qty,
            }),
          );
        } else {
          stmts.push(
            db.update(schema.variants).set({ damaged: v.damaged + item.qty }).where(eq(schema.variants.id, v.id)),
            db.insert(schema.stockLedger).values({
              variantId: v.id, sku: v.sku, type: "return_damaged", damagedDelta: item.qty, onHandDelta: 0,
              reference: ret.refLabel, reason: `Return inspected — damaged (${ret.reason})`, balanceAfter: v.onHand,
            }),
          );
        }
      }
      stmts.push(db.update(schema.returns).set({ status: anyRejected && args.lines.every((l) => l.disposition === "reject") ? "rejected" : "completed" }).where(eq(schema.returns.id, ret.id)));
      if (ret.resolution === "refund" && ret.refundAmount > 0) {
        stmts.push(db.insert(schema.payments).values({
          kind: "refund", partyName: ret.customerName, refLabel: ret.refLabel,
          saleId: ret.saleId, amount: ret.refundAmount, method: "Cash",
          notes: `Return refund — ${ret.reason}`,
        }));
      }
      await runBatch(db, stmts);
      await audit(db, "Returns", "Return inspected", ret.refLabel, ret.resolution);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- Reports ----------
  getReports: defineAction({
    description: "Computes management reports: sales by channel, gross profit estimate, inventory valuation, receivables, payables, COD reconciliation and return summary.",
    request: z.object({}),
    response: z.object({
      totalSales: z.number(),
      totalCost: z.number(),
      grossProfit: z.number(),
      totalExpenses: z.number(),
      netEstimate: z.number(),
      salesCount: z.number(),
      byChannel: z.array(z.object({ channel: z.string(), total: z.number(), count: z.number() })),
      byCategory: z.array(z.object({ category: z.string(), qty: z.number(), total: z.number() })),
      receivables: z.number(),
      payables: z.number(),
      codExpected: z.number(),
      codReceived: z.number(),
      codDifference: z.number(),
      courierFees: z.number(),
      returnsCount: z.number(),
      refundsTotal: z.number(),
      inventoryValue: z.number(),
      inventoryRetailValue: z.number(),
      totalUnits: z.number(),
      expensesByCategory: z.array(z.object({ category: z.string(), total: z.number() })),
      bestSellers: z.array(z.object({ sku: z.string(), name: z.string(), qty: z.number(), revenue: z.number(), profit: z.number() })),
      productProfit: z.array(z.object({ name: z.string(), qty: z.number(), revenue: z.number(), cost: z.number(), profit: z.number() })),
      deadStock: z.array(z.object({ sku: z.string(), name: z.string(), onHand: z.number(), stockValue: z.number(), daysSinceSale: z.number() })),
      missingCostCount: z.number(),
      missingCostUnits: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const sales = (await db.select().from(schema.sales)).filter((s) => s.status === "confirmed");
      const saleItems = await db.select().from(schema.saleItems);
      const saleIds = new Set(sales.map((s) => s.id));
      const liveItems = saleItems.filter((i) => saleIds.has(i.saleId));
      const totalSales = sales.reduce((a, s) => a + s.total, 0);
      const totalCost = liveItems.reduce((a, i) => a + i.qty * i.unitCost, 0);
      const expenses = await db.select().from(schema.expenses);
      const totalExpenses = expenses.reduce((a, e) => a + e.amount, 0);
      const purchases = (await db.select().from(schema.purchases)).filter((p) => p.status !== "cancelled");
      const shipments = await db.select().from(schema.shipments);
      const rets = await db.select().from(schema.returns);
      const payments = await db.select().from(schema.payments);
      const { variants, byProduct } = await loadCatalog(db);

      const channelMap = new Map<string, { total: number; count: number }>();
      for (const s of sales) {
        const cur = channelMap.get(s.channel) ?? { total: 0, count: 0 };
        cur.total += s.total; cur.count += 1;
        channelMap.set(s.channel, cur);
      }
      const catMap = new Map<string, { qty: number; total: number }>();
      const variantById = new Map(variants.map((v) => [v.id, v]));
      for (const i of liveItems) {
        const v = variantById.get(i.variantId);
        const cat = v ? (byProduct.get(v.productId)?.category ?? "General") : "General";
        const cur = catMap.get(cat) ?? { qty: 0, total: 0 };
        cur.qty += i.qty; cur.total += i.qty * i.unitPrice;
        catMap.set(cat, cur);
      }
      const expMap = new Map<string, number>();
      for (const e of expenses) expMap.set(e.category, (expMap.get(e.category) ?? 0) + e.amount);

      const grossProfit = totalSales - sales.reduce((a, s) => a + s.deliveryFee, 0) - totalCost;

      // Best sellers + per-product profit (confirmed sales only)
      const skuMap = new Map<string, { sku: string; name: string; qty: number; revenue: number; cost: number }>();
      const prodMap = new Map<string, { name: string; qty: number; revenue: number; cost: number }>();
      const lastSaleByVariant = new Map<number, number>();
      const saleDateById = new Map(sales.map((s) => [s.id, s.createdAt.getTime()]));
      for (const i of liveItems) {
        const key = i.sku;
        const cur = skuMap.get(key) ?? { sku: i.sku, name: `${i.productName} — ${i.variantLabel}`, qty: 0, revenue: 0, cost: 0 };
        cur.qty += i.qty; cur.revenue += i.qty * i.unitPrice; cur.cost += i.qty * i.unitCost;
        skuMap.set(key, cur);
        const pc = prodMap.get(i.productName) ?? { name: i.productName, qty: 0, revenue: 0, cost: 0 };
        pc.qty += i.qty; pc.revenue += i.qty * i.unitPrice; pc.cost += i.qty * i.unitCost;
        prodMap.set(i.productName, pc);
        const t = saleDateById.get(i.saleId) ?? 0;
        if (t > (lastSaleByVariant.get(i.variantId) ?? 0)) lastSaleByVariant.set(i.variantId, t);
      }
      const bestSellers = [...skuMap.values()]
        .map((v) => ({ sku: v.sku, name: v.name, qty: v.qty, revenue: v.revenue, profit: v.revenue - v.cost }))
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 10);
      const productProfit = [...prodMap.values()]
        .map((v) => ({ name: v.name, qty: v.qty, revenue: v.revenue, cost: v.cost, profit: v.revenue - v.cost }))
        .sort((a, b) => b.profit - a.profit);

      // Dead stock: stock para hai lekin 30 din se sale nahi (ya kabhi nahi bika)
      const now = Date.now();
      const deadStock = variants
        .filter((v) => v.onHand > 0)
        .map((v) => {
          const last = lastSaleByVariant.get(v.id);
          const days = last ? Math.floor((now - last) / 86400000) : 9999;
          return {
            sku: v.sku,
            name: `${byProduct.get(v.productId)?.name ?? ""} — ${v.label}`,
            onHand: v.onHand,
            stockValue: v.onHand * v.cost,
            daysSinceSale: days,
          };
        })
        .filter((d) => d.daysSinceSale >= 30)
        .sort((a, b) => b.stockValue - a.stockValue)
        .slice(0, 20);

      // Cost khaali variants: in ka profit aur stock value asal se kam aata hai
      const missingCost = variants.filter((v) => v.onHand > 0 && v.cost === 0);

      return {
        totalSales,
        totalCost,
        grossProfit,
        totalExpenses,
        netEstimate: grossProfit - totalExpenses,
        salesCount: sales.length,
        byChannel: [...channelMap.entries()].map(([channel, v]) => ({ channel, total: v.total, count: v.count })),
        byCategory: [...catMap.entries()].map(([category, v]) => ({ category, qty: v.qty, total: v.total })),
        receivables: sales.reduce((a, s) => a + Math.max(0, s.total - s.paidAmount), 0),
        payables: purchases.reduce((a, p) => a + Math.max(0, p.total - p.paidAmount), 0),
        codExpected: shipments.reduce((a, s) => a + s.codExpected, 0),
        codReceived: shipments.reduce((a, s) => a + s.codReceived, 0),
        codDifference: shipments.reduce((a, s) => a + (s.codExpected - s.codReceived), 0),
        courierFees: shipments.reduce((a, s) => a + s.courierFee, 0),
        returnsCount: rets.length,
        refundsTotal: payments.filter((p) => p.kind === "refund").reduce((a, p) => a + p.amount, 0),
        inventoryValue: variants.reduce((a, v) => a + v.onHand * v.cost, 0),
        inventoryRetailValue: variants.reduce((a, v) => a + v.onHand * (v.salePrice > 0 ? v.salePrice : v.price), 0),
        totalUnits: variants.reduce((a, v) => a + v.onHand, 0),
        expensesByCategory: [...expMap.entries()].map(([category, total]) => ({ category, total })),
        bestSellers,
        productProfit,
        deadStock,
        missingCostCount: missingCost.length,
        missingCostUnits: missingCost.reduce((a, v) => a + v.onHand, 0),
      };
    },
  }),

  listAudit: defineAction({
    description: "Lists the audit log — who/what changed, module, action, record reference and time.",
    request: z.object({ limit: z.number().int().positive().max(500).default(200) }),
    response: z.object({
      entries: z.array(z.object({
        id: z.number(), module: z.string(), action: z.string(),
        recordRef: z.string(), detail: z.string(), createdAt: z.string(),
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.id)).limit(args.limit);
      return {
        entries: rows.map((r) => ({
          id: r.id, module: r.module, action: r.action, recordRef: r.recordRef,
          detail: r.detail, createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  // ---------- Settings & Backup ----------
  getSettings: defineAction({
    description: "Returns store settings plus courier API credential status (secrets are never returned in full, only a masked hint).",
    request: z.object({}),
    response: z.object({
      storeName: z.string(), defaultDeliveryFee: z.number(),
      defaultCourier: z.string(), currency: z.string(),
      courierApi: z.object({
        configured: z.boolean(),
        courierName: z.string(),
        accountNo: z.string(),
        apiUrl: z.string(),
        apiKeyHint: z.string(),
        apiSecretHint: z.string(),
      }),
      website: z.object({
        status: z.enum(["connected", "manual", "not_connected"]),
        storeUrl: z.string(),
        shopifyDomain: z.string(),
        apiVersion: z.string(),
        tokenHint: z.string(),
        giftwala: z.object({
          apiBase: z.string(),
          adminTokenSaved: z.boolean(),
          adminTokenHint: z.string(),
          ordersStatus: z.enum(["connected", "manual", "saved", "rejected"]),
        }),
      }),
      backup: z.object({
        autoEnabled: z.boolean(),
        lastBackupAt: z.string(),
        snapshotCount: z.number(),
      }),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const hint = (v: string | undefined) => (v && v.length > 0 ? `••••${v.slice(-4)}` : "");
      const apiKey = map.get("courierApiKey") ?? "";
      const apiSecret = map.get("courierApiSecret") ?? "";
      const token = map.get("shopifyAccessToken") ?? "";
      const storeUrl = map.get("websiteStoreUrl") ?? "";
      const snaps = await db.select({ id: schema.backupSnapshots.id, createdAt: schema.backupSnapshots.createdAt }).from(schema.backupSnapshots).orderBy(desc(schema.backupSnapshots.id));
      return {
        storeName: map.get("storeName") ?? "GiftWALA",
        defaultDeliveryFee: Number(map.get("defaultDeliveryFee") ?? 300),
        defaultCourier: map.get("defaultCourier") ?? "",
        currency: map.get("currency") ?? "Rs.",
        courierApi: {
          configured: apiKey.length > 0,
          courierName: map.get("courierApiName") ?? "",
          accountNo: map.get("courierAccountNo") ?? "",
          apiUrl: map.get("courierApiUrl") ?? "",
          apiKeyHint: hint(apiKey),
          apiSecretHint: hint(apiSecret),
        },
        website: {
          status: token ? "connected" as const : storeUrl ? "manual" as const : "not_connected" as const,
          storeUrl,
          shopifyDomain: map.get("shopifyDomain") ?? "",
          apiVersion: map.get("shopifyApiVersion") ?? "2024-10",
          tokenHint: hint(token),
          giftwala: {
            apiBase: `${giftwalaOrigin(storeUrl)}/api/products`,
            adminTokenSaved: (map.get("giftwalaAdminToken") ?? "").length > 0,
            adminTokenHint: hint(map.get("giftwalaAdminToken")),
            // Orders ka asal status: token hi na ho to Manual Mode; token ho
            // aur aakhri test/sync pass hua ho to Connected; token website ne
            // reject kiya ho to Rejected; warna Saved (test baqi hai).
            ordersStatus: !(map.get("giftwalaAdminToken") ?? "").trim()
              ? "manual" as const
              : map.get("giftwalaOrdersStatus") === "connected"
                ? "connected" as const
                : map.get("giftwalaOrdersStatus") === "rejected"
                  ? "rejected" as const
                  : "saved" as const,
          },
        },
        backup: {
          autoEnabled: map.get("autoBackupEnabled") === "1",
          lastBackupAt: snaps[0] ? snaps[0].createdAt.toISOString() : "",
          snapshotCount: snaps.length,
        },
      };
    },
  }),

  saveWebsiteConnection: defineAction({
    description: "Saves website connection settings: the GiftWALA custom-site connection (store URL + optional admin token for orders) and the Shopify connection (store domain, Admin API access token, API version). Blank token fields keep the previously saved values; the clear flags remove them.",
    request: z.object({
      storeUrl: z.string().trim().max(200),
      shopifyDomain: z.string().trim().max(200),
      accessToken: z.string().trim().max(300),
      apiVersion: z.string().trim().max(20),
      clearCredentials: z.boolean(),
      giftwalaAdminToken: z.string().trim().max(300).default(""),
      clearGiftwalaToken: z.boolean().default(false),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const domain = args.shopifyDomain.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      const storedGwToken = map.get("giftwalaAdminToken") ?? "";
      const nextGwToken = args.clearGiftwalaToken ? "" : args.giftwalaAdminToken || storedGwToken;
      const entries: [string, string][] = [
        ["websiteStoreUrl", args.storeUrl],
        ["shopifyDomain", domain],
        ["shopifyApiVersion", args.apiVersion || "2024-10"],
        ["shopifyAccessToken", args.clearCredentials ? "" : args.accessToken || (map.get("shopifyAccessToken") ?? "")],
        ["giftwalaAdminToken", nextGwToken],
        // Token badle ya remove ho to purana orders-test result invalid —
        // status reset, taake UI dobara Test maange, purana "Connected" na dikhaye.
        ["giftwalaOrdersStatus", nextGwToken !== storedGwToken ? "" : (map.get("giftwalaOrdersStatus") ?? "")],
      ];
      for (const [key, value] of entries) {
        await db.insert(schema.settings).values({ key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      }
      await audit(db, "Settings", args.clearCredentials ? "Website connection token removed" : "Website connection saved", domain || args.storeUrl, "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  testWebsiteConnection: defineAction({
    description: "Tests the saved Shopify connection by calling the shop endpoint with the saved Admin API token and reporting the real result.",
    request: z.object({}),
    response: z.object({
      status: z.enum(["not_configured", "manual", "connected", "failed"]),
      message: z.string(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const token = map.get("shopifyAccessToken") ?? "";
      const domain = (map.get("shopifyDomain") ?? "").trim();
      const version = map.get("shopifyApiVersion") ?? "2024-10";
      const storeUrl = map.get("websiteStoreUrl") ?? "";
      if (!token) {
        return storeUrl
          ? { status: "manual" as const, message: "Store URL save hai lekin Shopify token nahi — abhi Manual Mode hai. Orders haath se import honge. Live sync ke liye Admin API Access Token add karein." }
          : { status: "not_configured" as const, message: "Pehle Store URL aur Shopify Admin API Access Token save karein." };
      }
      if (!domain) {
        return { status: "failed" as const, message: "Token save hai lekin Shopify Store Domain khaali hai — domain likhein (jaise your-store.myshopify.com), phir test karein." };
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        const res = await fetch(`https://${domain}/admin/api/${version}/shop.json`, {
          method: "GET", signal: controller.signal,
          headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { shop?: { name?: string } } | null;
          const shopName = data?.shop?.name ? ` (${data.shop.name})` : "";
          return { status: "connected" as const, message: `Shopify se connect ho gaya${shopName}. Ab Website Orders mein Sync button se orders import ho sakte hain.` };
        }
        return { status: "failed" as const, message: `Shopify ne jawab diya HTTP ${res.status}. Token ya domain ghalat ho sakta hai — Shopify Admin → Settings → Apps → Develop apps se token dobara check karein.` };
      } catch {
        return { status: "failed" as const, message: "Shopify store par rabta nahi ho saka. Domain check karein (your-store.myshopify.com) aur internet connection dekhein." };
      }
    },
  }),

  syncShopifyOrders: defineAction({
    description: "Imports recent orders from the connected Shopify store into Website Orders. Orders already imported (same Shopify order ID) are skipped, never duplicated. Without a saved token it reports Manual Mode and imports nothing.",
    request: z.object({}),
    response: z.object({
      status: z.enum(["not_configured", "synced", "failed"]),
      imported: z.number(),
      skipped: z.number(),
      message: z.string(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const token = map.get("shopifyAccessToken") ?? "";
      const domain = (map.get("shopifyDomain") ?? "").trim();
      const version = map.get("shopifyApiVersion") ?? "2024-10";
      if (!token || !domain) {
        return { status: "not_configured" as const, imported: 0, skipped: 0, message: "Shopify connect nahi hai — pehle Settings → Website / Shopify Connection mein Store Domain aur Admin API Access Token save karein. Tab tak orders Manual Mode mein haath se add karein." };
      }
      let payload: unknown;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const res = await fetch(`https://${domain}/admin/api/${version}/orders.json?status=any&limit=50`, {
          method: "GET", signal: controller.signal,
          headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
        });
        clearTimeout(timer);
        if (!res.ok) {
          return { status: "failed" as const, imported: 0, skipped: 0, message: `Shopify orders nahi aaye (HTTP ${res.status}). Token ke paas Orders parhne ki permission (read_orders) honi chahiye.` };
        }
        payload = await res.json();
      } catch {
        return { status: "failed" as const, imported: 0, skipped: 0, message: "Shopify store par rabta nahi ho saka. Domain aur internet check karke dobara Sync karein." };
      }
      const rawOrders = (payload as { orders?: unknown[] } | null)?.orders ?? [];
      const existing = await db.select({ externalId: schema.webOrders.externalId }).from(schema.webOrders);
      const seen = new Set(existing.map((e) => e.externalId).filter((x): x is string => !!x));
      let imported = 0;
      let skipped = 0;
      for (const raw of rawOrders) {
        const o = raw as {
          id?: number; name?: string; total_price?: string;
          shipping_address?: { name?: string; phone?: string; city?: string; address1?: string; address2?: string };
          billing_address?: { name?: string; phone?: string; city?: string; address1?: string; address2?: string };
          customer?: { first_name?: string; last_name?: string; phone?: string };
          phone?: string;
          total_shipping_price_set?: { shop_money?: { amount?: string } };
          line_items?: { title?: string; sku?: string; quantity?: number; price?: string }[];
        };
        const extId = o.id != null ? String(o.id) : "";
        if (!extId || seen.has(extId)) { skipped++; continue; }
        const addr = o.shipping_address ?? o.billing_address ?? {};
        const customerName = addr.name || [o.customer?.first_name, o.customer?.last_name].filter(Boolean).join(" ") || "Shopify Customer";
        const deliveryFee = Math.round(Number(o.total_shipping_price_set?.shop_money?.amount ?? 0)) || 0;
        const total = Math.round(Number(o.total_price ?? 0));
        const itemsTotal = Math.max(0, total - deliveryFee);
        const inserted = await db.insert(schema.webOrders).values({
          externalId: extId, source: "Shopify", customerName,
          phone: addr.phone || o.phone || o.customer?.phone || "",
          city: addr.city || "",
          address: [addr.address1, addr.address2].filter(Boolean).join(", "),
          status: "new", codAmount: total, deliveryFee,
          notes: o.name ? `Shopify order ${o.name}` : "Shopify sync",
        }).returning({ id: schema.webOrders.id });
        const oid = inserted[0]?.id;
        if (!oid) { skipped++; continue; }
        const lines = (o.line_items ?? []).filter((li) => (li.quantity ?? 0) > 0);
        if (lines.length > 0) {
          const stmts: BatchItem<"sqlite">[] = lines.map((li) => db.insert(schema.webOrderItems).values({
            orderId: oid, variantId: null,
            itemName: li.title || "Shopify Item", sku: li.sku ?? "",
            qty: li.quantity ?? 1, unitPrice: Math.round(Number(li.price ?? 0)),
          }));
          await runBatch(db, stmts);
        } else if (itemsTotal > 0) {
          await db.insert(schema.webOrderItems).values({ orderId: oid, variantId: null, itemName: "Shopify Order", sku: "", qty: 1, unitPrice: itemsTotal });
        }
        seen.add(extId);
        imported++;
      }
      if (imported > 0) await audit(db, "Orders", "Shopify sync", domain, `${imported} naye orders import, ${skipped} duplicate skip`);
      ctx.invalidateQueries();
      return {
        status: "synced" as const, imported, skipped,
        message: imported > 0
          ? `Sync complete — ${imported} naye orders import ho gaye, ${skipped} pehle se mojood thay (skip).`
          : `Sync complete — koi naya order nahi mila (${skipped} pehle se import thay).`,
      };
    },
  }),

  testGiftwalaConnection: defineAction({
    description: "Tests the GiftWALA custom website connection for real: fetches the public products API (no token needed) and reports how many products it returns, then probes the orders API — orders need the website's admin token, so without one (or if it is rejected) orders honestly stay in Manual Mode.",
    request: z.object({}),
    response: z.object({
      status: z.enum(["connected", "failed"]),
      products: z.number(),
      orders: z.enum(["connected", "manual"]),
      message: z.string(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const origin = giftwalaOrigin(map.get("websiteStoreUrl") ?? "");
      const adminToken = (map.get("giftwalaAdminToken") ?? "").trim();
      // Orders ka test result settings mein mehfooz karein taake Settings ki
      // note aur Website Orders ki status line hamesha asal result dikhayein.
      const setOrdersStatus = async (v: string) => {
        await db.insert(schema.settings).values({ key: "giftwalaOrdersStatus", value: v })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
      };
      let count = 0;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const res = await fetch(`${origin}/api/products`, { method: "GET", signal: controller.signal, headers: { Accept: "application/json" } });
        clearTimeout(timer);
        if (!res.ok) {
          return { status: "failed" as const, products: 0, orders: "manual" as const, message: `Website API ne jawab diya HTTP ${res.status}. Store URL check karein — products API ${origin}/api/products par honi chahiye.` };
        }
        const payload = await res.json().catch(() => null);
        if (!Array.isArray(payload)) {
          return { status: "failed" as const, products: 0, orders: "manual" as const, message: "Website API se products ki list nahi aayi — format samajh nahi aaya." };
        }
        count = payload.length;
      } catch {
        return { status: "failed" as const, products: 0, orders: "manual" as const, message: "Website par rabta nahi ho saka. Store URL aur internet check karke dobara test karein." };
      }
      // Orders API admin-protected hai — token ho to asal test, warna Manual Mode.
      if (!adminToken) {
        await setOrdersStatus("");
        return {
          status: "connected" as const, products: count, orders: "manual" as const,
          message: `GiftWALA website connect hai — products API live hai (${count} products mile, token ki zaroorat nahi). Orders abhi Manual Mode mein hain: website ke orders ke liye admin token chahiye — neeche GiftWALA Admin Token save karein, phir orders bhi test ho jayenge.`,
        };
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const res = await fetch(`${origin}/api/orders`, {
          method: "GET", signal: controller.signal,
          headers: { Accept: "application/json", Authorization: `Bearer ${adminToken}` },
        });
        clearTimeout(timer);
        if (res.ok) {
          await setOrdersStatus("connected");
          return {
            status: "connected" as const, products: count, orders: "connected" as const,
            message: `GiftWALA website poori tarah connect hai — products API live hai (${count} products) aur admin token se orders API bhi khul gaya. Ab Website Orders mein "Sync Orders from Website" button se naye orders import ho sakte hain.`,
          };
        }
        await setOrdersStatus("rejected");
        return {
          status: "connected" as const, products: count, orders: "manual" as const,
          message: `Products API live hai (${count} products mile). Lekin orders API ne admin token accept nahi kiya (HTTP ${res.status}) — orders abhi Manual Mode mein rahenge. Token website ke admin panel wala hona chahiye; check karke dobara save karein.`,
        };
      } catch {
        return {
          status: "connected" as const, products: count, orders: "manual" as const,
          message: `Products API live hai (${count} products mile). Orders API par rabta nahi ho saka — orders abhi Manual Mode mein rahenge.`,
        };
      }
    },
  }),

  syncGiftwalaProducts: defineAction({
    description: "Syncs the catalog from the GiftWALA website's public products API: imports products/SKUs that are new, creates size variants from the website's sizes list, updates price and sale price from the website, fills empty descriptions and photos, and sets stock through the ledger only for brand-new variants or products whose total local stock is zero — stock the user already manages locally (including stock held in size variants) is never overwritten or double-counted. Reports imported/updated/skipped counts.",
    request: z.object({}),
    response: z.object({
      status: z.enum(["synced", "failed"]),
      fetched: z.number(),
      imported: z.number(),
      updated: z.number(),
      skipped: z.number(),
      message: z.string(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const srows = await db.select().from(schema.settings);
      const smap = new Map(srows.map((r) => [r.key, r.value]));
      const origin = giftwalaOrigin(smap.get("websiteStoreUrl") ?? "");
      if (!(smap.get("websiteStoreUrl") ?? "").trim()) {
        await db.insert(schema.settings).values({ key: "websiteStoreUrl", value: origin })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value: origin } });
      }
      const fail = (message: string) => ({ status: "failed" as const, fetched: 0, imported: 0, updated: 0, skipped: 0, message });
      type RemoteProduct = {
        name?: string; sku?: string; category?: string; price?: number; sale_price?: number;
        stock?: number; description?: string; image_url?: string; sizes?: unknown;
      };
      let remote: RemoteProduct[] = [];
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        const res = await fetch(`${origin}/api/products`, { method: "GET", signal: controller.signal, headers: { Accept: "application/json" } });
        clearTimeout(timer);
        if (!res.ok) return fail(`Website se products nahi aaye (HTTP ${res.status}). Store URL check karein — Settings → Website Connection.`);
        const payload = await res.json().catch(() => null);
        if (!Array.isArray(payload)) return fail("Website API ne products ki list nahi bheji — format samajh nahi aaya. Thodi dair baad dobara Sync karein.");
        remote = payload as RemoteProduct[];
      } catch {
        return fail("Website par rabta nahi ho saka. Internet aur Store URL check karke dobara Sync karein.");
      }

      const variantBySku = new Map((await db.select().from(schema.variants)).map((v) => [v.sku, v]));
      const productById = new Map<number, ProductRow>();
      const productByName = new Map<string, ProductRow>();
      for (const p of await db.select().from(schema.products)) {
        productById.set(p.id, p);
        productByName.set(p.name.toLowerCase(), p);
      }
      // Har product ka KUL on-hand — website ka stock product-level total hai,
      // is liye kisi variant ko website stock se sirf tab bharein jab poore
      // product ka local stock 0 ho. Warna jin products ka stock size
      // variants mein para hai un ka base variant dobara bhar kar stock
      // double-count ho jayega.
      const productOnHand = new Map<number, number>();
      for (const v of variantBySku.values()) {
        productOnHand.set(v.productId, (productOnHand.get(v.productId) ?? 0) + v.onHand);
      }

      let imported = 0;
      let updated = 0;
      let skipped = 0;
      let newProducts = 0;
      const absImage = (u: string) => (!u ? "" : /^https?:\/\//i.test(u) ? u : `${origin}${u.startsWith("/") ? "" : "/"}${u}`);

      for (const rp of remote) {
        const baseSku = (rp.sku ?? "").trim();
        const name = (rp.name ?? "").trim();
        if (!baseSku || !name) { skipped++; continue; }
        const price = Math.max(0, Math.round(Number(rp.price ?? 0)));
        const salePrice = Math.max(0, Math.round(Number(rp.sale_price ?? 0)));
        const webStock = Math.max(0, Math.round(Number(rp.stock ?? 0)));
        const sizes = Array.isArray(rp.sizes) ? rp.sizes.map((s) => String(s).trim()).filter(Boolean) : [];
        const description = (rp.description ?? "").trim().slice(0, 1000);
        const imageUrl = absImage((rp.image_url ?? "").trim());
        let touched = false;

        // Product resolve: base SKU ka variant → us ka product; warna naam se; warna naya product.
        const baseVariant0 = variantBySku.get(baseSku);
        let product: ProductRow | undefined = baseVariant0 ? productById.get(baseVariant0.productId) : undefined;
        if (!product) product = productByName.get(name.toLowerCase());
        const isNewProduct = !product;
        if (!product) {
          const ins = await db.insert(schema.products).values({
            name, category: (rp.category ?? "").trim() || "General", description, imageUrl,
          }).returning({ id: schema.products.id });
          const pid = ins[0]?.id;
          if (!pid) { skipped++; continue; }
          const prow = (await db.select().from(schema.products).where(eq(schema.products.id, pid)))[0];
          if (!prow) { skipped++; continue; }
          product = prow;
          productById.set(prow.id, prow);
          productByName.set(prow.name.toLowerCase(), prow);
          newProducts++;
          touched = true;
        }
        const prod: ProductRow = product;

        // Product-level: khaali description / photo website se bhar dein (typed text kabhi overwrite nahi).
        if (!isNewProduct) {
          const patch: Partial<ProductRow> = {};
          if (description && prod.description.trim().length === 0) patch.description = description;
          if (imageUrl && prod.imageUrl.trim().length === 0) patch.imageUrl = imageUrl;
          if (Object.keys(patch).length > 0) {
            await db.update(schema.products).set(patch).where(eq(schema.products.id, prod.id));
            const merged = { ...prod, ...patch };
            productById.set(prod.id, merged);
            productByName.set(merged.name.toLowerCase(), merged);
            updated++;
            touched = true;
          }
        }

        const syncVariant = async (sku: string, label: string, allowStock: boolean) => {
          const existing = variantBySku.get(sku);
          if (existing) {
            const patch: Partial<VariantRow> = {};
            if (existing.price !== price) patch.price = price;
            if (existing.salePrice !== salePrice) patch.salePrice = salePrice;
            // Stock sirf tab jab POORE product ka local stock 0 ho — warna
            // website ka product-level total un variants par dobara lagega
            // jin ka stock pehle se size variants mein mojood hai.
            const fillStock = allowStock && existing.onHand === 0 && webStock > 0 && (productOnHand.get(prod.id) ?? 0) === 0;
            if (fillStock) patch.onHand = webStock;
            if (Object.keys(patch).length > 0) {
              await db.update(schema.variants).set(patch).where(eq(schema.variants.id, existing.id));
              if (fillStock) {
                await db.insert(schema.stockLedger).values({
                  variantId: existing.id, sku, type: "count_correction", onHandDelta: webStock,
                  reference: "Website sync", reason: "Website sync — product ka kul local stock 0 tha, website wala stock lagaya", balanceAfter: webStock,
                });
                productOnHand.set(prod.id, webStock);
              }
              variantBySku.set(sku, { ...existing, ...patch });
              updated++;
              touched = true;
            }
            return;
          }
          const startStock = allowStock ? webStock : 0;
          const ins = await db.insert(schema.variants).values({
            productId: prod.id, sku, label, price, salePrice, onHand: startStock,
          }).returning({ id: schema.variants.id });
          const vid = ins[0]?.id;
          if (!vid) return;
          if (startStock > 0) {
            await db.insert(schema.stockLedger).values({
              variantId: vid, sku, type: "opening", onHandDelta: startStock,
              reference: "Website sync", reason: "Website se import — opening stock", balanceAfter: startStock,
            });
          }
          variantBySku.set(sku, {
            id: vid, productId: prod.id, sku, barcode: "", label, cost: 0, price, salePrice,
            reorderLevel: 5, onHand: startStock, reserved: 0, damaged: 0, inTransit: 0, createdAt: new Date(),
          });
          if (startStock > 0) productOnHand.set(prod.id, (productOnHand.get(prod.id) ?? 0) + startStock);
          imported++;
          touched = true;
        };

        if (sizes.length > 0) {
          // Base "Standard" variant price bhi website se rakhein; naya product
          // ho to kul stock base variant mein (sizes baad mein user move karega).
          await syncVariant(baseSku, "Standard", isNewProduct);
          for (const size of sizes) {
            await syncVariant(`${baseSku}-${size}`, size, false);
          }
        } else {
          await syncVariant(baseSku, "Standard", true);
        }
        if (!touched) skipped++;
      }

      await audit(db, "Products", "GiftWALA website sync", origin, `${remote.length} mile — ${newProducts} naye products, ${imported} naye variants, ${updated} updates, ${skipped} skip`);
      ctx.invalidateQueries();
      const parts: string[] = [];
      if (newProducts > 0) parts.push(`${newProducts} naye products`);
      if (imported > 0) parts.push(`${imported} naye variants import`);
      if (updated > 0) parts.push(`${updated} updates (price/description/photo)`);
      return {
        status: "synced" as const,
        fetched: remote.length, imported, updated, skipped,
        message: `Website sync complete — ${origin.replace(/^https?:\/\//, "")} se ${remote.length} products mile: ${parts.length > 0 ? parts.join(", ") : "koi change nahi"}${skipped > 0 ? `, ${skipped} pehle se up-to-date thay (skip)` : ""}. Note: jo stock yahan pehle se manage ho raha hai (size variants wala bhi) woh website se overwrite nahi hota — website wala stock sirf naye products aur un products par lagta hai jin ka kul local stock 0 ho.`,
      };
    },
  }),

  syncGiftwalaOrders: defineAction({
    description: "Imports orders from the GiftWALA website's admin-protected orders API using the saved GiftWALA admin token. Orders already imported (same website order ID) are skipped, never duplicated; items are matched to local variants by SKU (including SKU-size) so confirming an imported order can reserve stock. Without a saved token — or when the website rejects it (401) — it imports nothing and honestly reports Manual Mode.",
    request: z.object({}),
    response: z.object({
      status: z.enum(["not_configured", "synced", "failed"]),
      imported: z.number(),
      skipped: z.number(),
      message: z.string(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const srows = await db.select().from(schema.settings);
      const smap = new Map(srows.map((r) => [r.key, r.value]));
      const origin = giftwalaOrigin(smap.get("websiteStoreUrl") ?? "");
      const adminToken = (smap.get("giftwalaAdminToken") ?? "").trim();
      const setOrdersStatus = async (v: string) => {
        await db.insert(schema.settings).values({ key: "giftwalaOrdersStatus", value: v })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
      };
      if (!adminToken) {
        return {
          status: "not_configured" as const, imported: 0, skipped: 0,
          message: "Orders abhi Manual Mode mein hain — website ke orders ke liye GiftWALA Admin Token chahiye. Settings → Website Connection mein token save karein, phir Sync dabayein. Tab tak orders yahan haath se add karein.",
        };
      }
      let payload: unknown;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        const res = await fetch(`${origin}/api/orders`, {
          method: "GET", signal: controller.signal,
          headers: { Accept: "application/json", Authorization: `Bearer ${adminToken}` },
        });
        clearTimeout(timer);
        if (res.status === 401 || res.status === 403) {
          await setOrdersStatus("rejected");
          return {
            status: "failed" as const, imported: 0, skipped: 0,
            message: `Website ne admin token accept nahi kiya (HTTP ${res.status}) — orders abhi Manual Mode mein hain. Settings → Website Connection mein token check karke dobara save karein (token website ke ADMIN_TOKEN wala hona chahiye), phir Sync karein.`,
          };
        }
        if (!res.ok) {
          return {
            status: "failed" as const, imported: 0, skipped: 0,
            message: `Website se orders nahi aaye (HTTP ${res.status}). Thodi dair baad dobara Sync karein; masla barqarar rahe to Store URL check karein.`,
          };
        }
        payload = await res.json().catch(() => null);
      } catch {
        return {
          status: "failed" as const, imported: 0, skipped: 0,
          message: "Website par rabta nahi ho saka. Internet aur Store URL check karke dobara Sync karein.",
        };
      }
      // Orders list: seedha array, ya { orders: [...] } / { data: [...] } wrapper.
      let list: unknown[] = [];
      if (Array.isArray(payload)) list = payload;
      else if (payload && typeof payload === "object") {
        const p = payload as Record<string, unknown>;
        if (Array.isArray(p.orders)) list = p.orders;
        else if (Array.isArray(p.data)) list = p.data;
        else if (Array.isArray(p.results)) list = p.results;
        else {
          return {
            status: "failed" as const, imported: 0, skipped: 0,
            message: "Website API ne orders ki list nahi bheji — format samajh nahi aaya. Koi order import nahi hua.",
          };
        }
      } else {
        return {
          status: "failed" as const, imported: 0, skipped: 0,
          message: "Website API ne orders ki list nahi bheji — format samajh nahi aaya. Koi order import nahi hua.",
        };
      }
      await setOrdersStatus("connected");

      type Raw = Record<string, unknown>;
      const pick = (o: Raw, keys: string[]): unknown => {
        for (const k of keys) {
          const v = o[k];
          if (v !== undefined && v !== null && v !== "") return v;
        }
        return undefined;
      };
      const asStr = (v: unknown): string => (typeof v === "string" ? v : v != null && typeof v !== "object" ? String(v) : "");
      const asNum = (v: unknown): number => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      };

      const existing = await db.select({ externalId: schema.webOrders.externalId }).from(schema.webOrders);
      const seen = new Set(existing.map((e) => e.externalId).filter((x): x is string => !!x));
      const allVariants = await db.select().from(schema.variants);
      const variantBySku = new Map(allVariants.map((v) => [v.sku, v]));

      let imported = 0;
      let skipped = 0;
      for (const raw of list) {
        if (!raw || typeof raw !== "object") { skipped++; continue; }
        const o = raw as Raw;
        const rawId = asStr(pick(o, ["id", "order_id", "orderId", "order_number", "order_no", "orderNo"])).trim();
        if (!rawId) { skipped++; continue; }
        // Website order ID namespace: khaali number ho to GW- prefix taake
        // Shopify ke numeric IDs se takrao na ho; order number jaisa ID
        // (GW-…, ORD-…) waisa hi rakhein.
        const extId = /^\d+$/.test(rawId) ? `GW-${rawId}` : rawId;
        if (seen.has(extId)) { skipped++; continue; }

        const customerObj = (o.customer && typeof o.customer === "object" ? o.customer : {}) as Raw;
        const customerName = asStr(pick(o, ["customer_name", "customerName", "name"]) ?? pick(customerObj, ["name", "customer_name"])).trim() || "Website Customer";
        const phone = asStr(pick(o, ["phone", "customer_phone", "customerPhone"]) ?? pick(customerObj, ["phone"]));
        const city = asStr(pick(o, ["city", "customer_city"]));
        const addressRaw = pick(o, ["address", "shipping_address", "shippingAddress", "customer_address"]);
        const address = typeof addressRaw === "string"
          ? addressRaw
          : addressRaw && typeof addressRaw === "object"
            ? [asStr(pick(addressRaw as Raw, ["address1", "address", "line1"])), asStr(pick(addressRaw as Raw, ["address2", "line2"]))].filter(Boolean).join(", ")
            : "";
        const rawStatus = asStr(pick(o, ["status", "order_status"])).toLowerCase();
        const status = rawStatus.includes("cancel") ? "cancelled" as const : "new" as const;

        const rawItems = pick(o, ["items", "order_items", "orderItems", "line_items", "products", "cart", "lines"]);
        // Items kabhi JSON string ki shakal mein bhi aate hain — parse kar lein.
        let itemRows: unknown[] = [];
        if (Array.isArray(rawItems)) itemRows = rawItems;
        else if (typeof rawItems === "string") {
          try {
            const parsed: unknown = JSON.parse(rawItems);
            if (Array.isArray(parsed)) itemRows = parsed;
          } catch { /* items string parse nahi hua — fallback line lagegi */ }
        }
        type Line = { variantId: number | null; itemName: string; sku: string; qty: number; unitPrice: number };
        const lines: Line[] = [];
        const toLine = (it: Raw): Line => {
          const qty = Math.max(1, Math.round(asNum(pick(it, ["qty", "quantity", "count"])) || 1));
          const unitPrice = Math.max(0, Math.round(asNum(pick(it, ["price", "unit_price", "unitPrice", "sale_price", "salePrice", "amount"]))));
          const itemName = asStr(pick(it, ["name", "product_name", "productName", "product_title", "title", "item_name", "itemName"])).trim() || "Website Item";
          const sku = asStr(pick(it, ["sku", "product_sku", "productSku"])).trim();
          const size = asStr(pick(it, ["size", "variant", "variant_label"])).trim();
          // Variant match: pehle SKU-size, phir khaali SKU — taake Confirm par stock reserve ho sake.
          const variant = (sku && size ? variantBySku.get(`${sku}-${size}`) : undefined) ?? (sku ? variantBySku.get(sku) : undefined);
          return { variantId: variant?.id ?? null, itemName, sku: variant?.sku ?? sku, qty, unitPrice };
        };
        for (const ri of itemRows) {
          if (typeof ri === "string" && ri.trim()) { lines.push({ variantId: null, itemName: ri.trim(), sku: "", qty: 1, unitPrice: 0 }); continue; }
          if (!ri || typeof ri !== "object") continue;
          lines.push(toLine(ri as Raw));
        }
        // Kuch orders mein items list nahi hoti — product order level par
        // hota hai (product_name / product_sku / quantity). Us se line banayein.
        if (lines.length === 0) {
          const pName = asStr(pick(o, ["product_name", "productName", "product_title", "product"])).trim();
          if (pName) lines.push(toLine(o));
        }
        const itemsTotal = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
        let deliveryFee = Math.max(0, Math.round(asNum(pick(o, ["delivery_fee", "deliveryFee", "delivery_charges", "deliveryCharges", "shipping_fee", "shipping"]))));
        const total = Math.round(asNum(pick(o, ["total", "grand_total", "grandTotal", "total_amount", "cod_amount", "codAmount", "amount"])));
        let codAmount: number;
        if (total > 0) {
          codAmount = total;
          if (deliveryFee === 0 && itemsTotal > 0 && total > itemsTotal) deliveryFee = total - itemsTotal;
        } else {
          codAmount = itemsTotal + deliveryFee;
        }
        const createdRaw = asStr(pick(o, ["created_at", "createdAt", "date", "order_date", "ordered_at", "placed_at", "timestamp"]));
        const createdAt = createdRaw && !Number.isNaN(Date.parse(createdRaw)) ? new Date(createdRaw) : undefined;
        const notesParts = [`Website order ${rawId}`];
        if (rawStatus && rawStatus !== "new" && rawStatus !== "pending") notesParts.push(`website status: ${rawStatus}`);
        const extraNotes = asStr(pick(o, ["notes", "note", "customer_notes"])).trim();
        if (extraNotes) notesParts.push(extraNotes);

        const inserted = await db.insert(schema.webOrders).values({
          externalId: extId, source: "Website", customerName, phone, city, address,
          status, codAmount, deliveryFee,
          notes: notesParts.join(" — ").slice(0, 300),
          ...(createdAt ? { createdAt } : {}),
        }).returning({ id: schema.webOrders.id });
        const oid = inserted[0]?.id;
        if (!oid) { skipped++; continue; }
        if (lines.length > 0) {
          const stmts: BatchItem<"sqlite">[] = lines.map((l) => db.insert(schema.webOrderItems).values({
            orderId: oid, variantId: l.variantId, itemName: l.itemName, sku: l.sku, qty: l.qty, unitPrice: l.unitPrice,
          }));
          await runBatch(db, stmts);
        } else if (itemsTotal > 0 || codAmount > deliveryFee) {
          await db.insert(schema.webOrderItems).values({
            orderId: oid, variantId: null, itemName: "Website Order", sku: "", qty: 1,
            unitPrice: Math.max(0, codAmount - deliveryFee),
          });
        }
        seen.add(extId);
        imported++;
      }
      if (imported > 0) await audit(db, "Orders", "GiftWALA website orders sync", origin, `${imported} naye orders import, ${skipped} duplicate skip`);
      ctx.invalidateQueries();
      return {
        status: "synced" as const, imported, skipped,
        message: imported > 0
          ? `Orders sync complete — ${imported} naye website orders import ho gaye, ${skipped} pehle se mojood thay (skip). Import hue orders "new" status mein hain — Confirm karne par stock reserve hoga.`
          : list.length === 0
            ? "Orders sync complete — website par abhi koi order nahi mila."
            : `Orders sync complete — koi naya order nahi mila (${skipped} pehle se import thay).`,
      };
    },
  }),

  saveCourierApi: defineAction({
    description: "Saves courier API credentials (courier name, account no, API key, API secret, API URL) in settings. Blank key/secret fields keep the previously saved values; clearCredentials removes them.",
    request: z.object({
      courierName: z.string().trim().min(1).max(60),
      accountNo: z.string().trim().max(60),
      apiKey: z.string().trim().max(300),
      apiSecret: z.string().trim().max(300),
      apiUrl: z.string().trim().max(300),
      clearCredentials: z.boolean(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const entries: [string, string][] = [
        ["courierApiName", args.courierName],
        ["courierAccountNo", args.accountNo],
        ["courierApiUrl", args.apiUrl],
        ["courierApiKey", args.clearCredentials ? "" : args.apiKey || (map.get("courierApiKey") ?? "")],
        ["courierApiSecret", args.clearCredentials ? "" : args.apiSecret || (map.get("courierApiSecret") ?? "")],
      ];
      for (const [key, value] of entries) {
        await db.insert(schema.settings).values({ key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      }
      await audit(db, "Settings", args.clearCredentials ? "Courier API credentials removed" : "Courier API credentials saved", args.courierName, args.accountNo ? `Account ${args.accountNo}` : "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  testCourierApi: defineAction({
    description: "Checks saved courier API credentials: reports whether they are saved and, when an API URL is stored, tries to reach it and reports the HTTP result. Live booking still needs the courier's own API integration.",
    request: z.object({}),
    response: z.object({
      status: z.enum(["not_configured", "saved", "reachable", "unreachable"]),
      message: z.string(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const apiKey = map.get("courierApiKey") ?? "";
      const apiUrl = (map.get("courierApiUrl") ?? "").trim();
      const name = map.get("courierApiName") ?? "Courier";
      if (!apiKey) {
        return { status: "not_configured" as const, message: "Pehle API key save karein — abhi koi key saved nahi hai." };
      }
      if (!apiUrl) {
        return { status: "saved" as const, message: `${name} ki API key save hai. Live connection test ke liye courier ka API URL bhi darj karein — har courier ka endpoint mukhtalif hota hai.` };
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(apiUrl, { method: "GET", signal: controller.signal, headers: { Authorization: `Bearer ${apiKey}` } });
        clearTimeout(timer);
        return { status: "reachable" as const, message: `${name} API URL jawab de raha hai (HTTP ${res.status}). Credentials save hain; automatic booking ke liye is courier ki API integration alag se activate hogi.` };
      } catch {
        return { status: "unreachable" as const, message: `${name} API URL par rabta nahi ho saka. URL check karein, ya courier se sahi endpoint confirm karein. Key save hai.` };
      }
    },
  }),

  listCourierProfiles: defineAction({
    description: "Lists all saved courier profiles (any number of couriers, preset or custom names) with masked credential hints, active status, and which one is the default courier. Full API keys/secrets are never returned.",
    request: z.object({}),
    response: z.object({
      defaultCourier: z.string(),
      profiles: z.array(z.object({
        id: z.number(), name: z.string(), accountNo: z.string(), apiUrl: z.string(),
        apiKeyHint: z.string(), apiSecretHint: z.string(), hasKey: z.boolean(),
        active: z.boolean(), isDefault: z.boolean(),
      })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [rows, settingRows] = await Promise.all([
        db.select().from(schema.courierProfiles).orderBy(asc(schema.courierProfiles.name)),
        db.select().from(schema.settings),
      ]);
      const map = new Map(settingRows.map((r) => [r.key, r.value]));
      const def = map.get("defaultCourier") ?? "";
      const hint = (s: string) => (s ? `••••${s.slice(-4)}` : "");
      return {
        defaultCourier: def,
        profiles: rows.map((p) => ({
          id: p.id, name: p.name, accountNo: p.accountNo, apiUrl: p.apiUrl,
          apiKeyHint: hint(p.apiKey), apiSecretHint: hint(p.apiSecret), hasKey: p.apiKey.length > 0,
          active: p.active === 1, isDefault: def !== "" && p.name === def,
        })),
      };
    },
  }),

  saveCourierProfile: defineAction({
    description: "Creates or updates a courier profile: any courier name (preset or fully custom), account no, API key, API secret, API URL and active status. On update, a blank API key/secret keeps the previously saved value. Courier names must be unique.",
    request: z.object({
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1).max(60),
      accountNo: z.string().trim().max(60).default(""),
      apiKey: z.string().trim().max(300).default(""),
      apiSecret: z.string().trim().max(300).default(""),
      apiUrl: z.string().trim().max(300).default(""),
      active: z.boolean().default(true),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const sameName = await db.select().from(schema.courierProfiles).where(eq(schema.courierProfiles.name, args.name));
      if (args.id) {
        const rows = await db.select().from(schema.courierProfiles).where(eq(schema.courierProfiles.id, args.id));
        const existing = rows[0];
        if (!existing) throw new Error("Courier profile nahi mila.");
        if (sameName.some((p) => p.id !== args.id)) throw new Error(`"${args.name}" naam ka courier profile pehle se hai — doosra naam rakhein.`);
        await db.update(schema.courierProfiles).set({
          name: args.name,
          accountNo: args.accountNo,
          apiKey: args.apiKey || existing.apiKey,
          apiSecret: args.apiSecret || existing.apiSecret,
          apiUrl: args.apiUrl,
          active: args.active ? 1 : 0,
        }).where(eq(schema.courierProfiles.id, args.id));
        // Agar default courier ka naam badla, to default setting bhi saath update ho.
        const settingRows = await db.select().from(schema.settings);
        const map = new Map(settingRows.map((r) => [r.key, r.value]));
        if ((map.get("defaultCourier") ?? "") === existing.name && args.name !== existing.name) {
          await db.insert(schema.settings).values({ key: "defaultCourier", value: args.name })
            .onConflictDoUpdate({ target: schema.settings.key, set: { value: args.name } });
        }
        await audit(db, "Settings", "Courier profile updated", args.name, args.accountNo ? `Account ${args.accountNo}` : "");
        ctx.invalidateQueries();
        return { id: args.id };
      }
      if (sameName.length > 0) throw new Error(`"${args.name}" naam ka courier profile pehle se hai — usi ko Edit karein, ya doosra naam rakhein.`);
      const ins = await db.insert(schema.courierProfiles).values({
        name: args.name, accountNo: args.accountNo, apiKey: args.apiKey,
        apiSecret: args.apiSecret, apiUrl: args.apiUrl, active: args.active ? 1 : 0,
      }).returning({ id: schema.courierProfiles.id });
      const id = ins[0]?.id;
      if (!id) throw new Error("Courier profile save nahi ho saka.");
      await audit(db, "Settings", "Courier profile added", args.name, args.accountNo ? `Account ${args.accountNo}` : "");
      ctx.invalidateQueries();
      return { id };
    },
  }),

  deleteCourierProfile: defineAction({
    description: "Deletes a courier profile permanently. If it was the default courier, the default is cleared. Past shipments keep their recorded courier name — only the saved profile is removed.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.courierProfiles).where(eq(schema.courierProfiles.id, args.id));
      const p = rows[0];
      if (!p) throw new Error("Courier profile nahi mila.");
      await db.delete(schema.courierProfiles).where(eq(schema.courierProfiles.id, args.id));
      const settingRows = await db.select().from(schema.settings);
      const map = new Map(settingRows.map((r) => [r.key, r.value]));
      if ((map.get("defaultCourier") ?? "") === p.name) {
        await db.insert(schema.settings).values({ key: "defaultCourier", value: "" })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value: "" } });
      }
      await audit(db, "Settings", "Courier profile deleted", p.name, "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  testCourierProfile: defineAction({
    description: "Tests one courier profile: reports whether its API key is saved and, when the profile has an API URL, tries to reach it and reports the HTTP result. For PostEx it makes the real List Orders call from Integration Guide v4.1.9 §3.16 (token header only, last 7 days) and surfaces PostEx's own statusCode/statusMessage when the API rejects the token or dates. Live booking still needs the courier's own API integration.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      status: z.enum(["not_configured", "saved", "reachable", "unreachable", "api_error"]),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.courierProfiles).where(eq(schema.courierProfiles.id, args.id));
      const p = rows[0];
      if (!p) throw new Error("Courier profile nahi mila.");
      if (!p.apiKey) {
        return { status: "not_configured" as const, message: `${p.name}: abhi koi API key saved nahi hai — pehle Edit kar ke key save karein.` };
      }
      const { base, usedDefault } = courierApiBase(p.name, p.apiUrl);
      if (!base) {
        return { status: "saved" as const, message: `${p.name} ki API key save hai. Live connection test ke liye is profile mein courier ka API URL bhi darj karein — har courier ka endpoint mukhtalif hota hai.` };
      }
      const defaultNote = usedDefault ? ` (Profile mein API URL khaali tha — PostEx ka default URL ${POSTEX_API_BASE} lagaya gaya hai.)` : "";
      if (isPostEx(p.name)) {
        // Asal test: guide §3.16 ki List Orders call, sirf pichhle 7 din —
        // token aur dates dono isi se verify hote hain.
        const r = await fetchPostExOrders(base, p.apiKey, 7);
        if (r.kind === "ok") {
          return { status: "reachable" as const, message: `${p.name}: PostEx API connect ho gaya${r.apiStatus ? ` (${r.apiStatus})` : ""} — pichhle 7 din mein ${r.list.length} parcels mile${defaultNote}. Token theek hai; Courier Desk mein "Sync Parcels from Courier" se parcels la sakte hain.` };
        }
        if (r.kind === "network_error") {
          return { status: "unreachable" as const, message: `${p.name}: PostEx API par rabta nahi ho saka${defaultNote}. URL check karein. Key save hai.` };
        }
        if (r.kind === "http_error") {
          return { status: "api_error" as const, message: `${p.name}: PostEx API ne HTTP ${r.httpStatus} diya${r.apiStatus ? ` — PostEx ka jawab: ${r.apiStatus}` : ""}${defaultNote}. HTTP 400 aam tor par ghalat/expire token ki nishani hai — PostEx merchant panel se naya token le kar profile Edit kar ke save karein.` };
        }
        if (r.kind === "api_error") {
          return { status: "api_error" as const, message: `${p.name}: PostEx API ne error diya${r.apiStatus ? ` — ${r.apiStatus}` : ""}${defaultNote}. Token check karein.` };
        }
        return { status: "api_error" as const, message: `${p.name}: PostEx ka jawab aaya lekin parcels ki list nahi mili${r.apiStatus ? ` — PostEx: ${r.apiStatus}` : ""}${defaultNote}.` };
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(base, { method: "GET", signal: controller.signal, headers: { Authorization: `Bearer ${p.apiKey}`, token: p.apiKey } });
        clearTimeout(timer);
        return { status: "reachable" as const, message: `${p.name} API URL jawab de raha hai (HTTP ${res.status})${defaultNote}. Credentials save hain — Courier Desk mein "Sync Parcels from Courier" se is courier ke parcels khainch sakte hain.` };
      } catch {
        return { status: "unreachable" as const, message: `${p.name} API URL par rabta nahi ho saka${defaultNote}. URL check karein, ya courier se sahi endpoint confirm karein. Key save hai.` };
      }
    },
  }),

  setDefaultCourier: defineAction({
    description: "Sets which courier profile is the default for new bookings (stored in settings as defaultCourier). An empty name clears the default.",
    request: z.object({ name: z.string().trim().max(60) }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      if (args.name) {
        const rows = await db.select().from(schema.courierProfiles).where(eq(schema.courierProfiles.name, args.name));
        if (rows.length === 0) throw new Error(`"${args.name}" naam ka courier profile nahi mila.`);
      }
      await db.insert(schema.settings).values({ key: "defaultCourier", value: args.name })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: args.name } });
      await audit(db, "Settings", "Default courier changed", args.name || "(cleared)", "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  saveSettings: defineAction({
    description: "Saves store settings.",
    request: z.object({
      storeName: z.string().trim().min(1).max(80),
      defaultDeliveryFee: z.number().int().min(0).max(100000),
      defaultCourier: z.string().max(60),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const entries: [string, string][] = [
        ["storeName", args.storeName],
        ["defaultDeliveryFee", String(args.defaultDeliveryFee)],
        ["defaultCourier", args.defaultCourier],
      ];
      for (const [key, value] of entries) {
        await db.insert(schema.settings).values({ key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      }
      await audit(db, "Settings", "Settings saved", args.storeName, "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  exportBackup: defineAction({
    description: "Exports the complete business database as one JSON backup object (products, stock, ledger, sales, purchases, orders, courier, returns, payments, expenses, people, audit).",
    request: z.object({}),
    response: z.object({ json: z.string(), exportedAt: z.string(), counts: z.record(z.string(), z.number()) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const json = await buildBackupJson(db);
      const parsed = JSON.parse(json) as { tables: Record<string, unknown[]> };
      const counts: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed.tables)) counts[k] = v.length;
      return { json, exportedAt: new Date().toISOString(), counts };
    },
  }),

  exportLocalDataPack: defineAction({
    description: "Exports a sanitized data pack for the laptop local version: all business data (products, variants, customers, orders, shipments, courier profiles) with NO secrets — courier API keys/secrets, staff PINs and every token/key setting are stripped (only hasKey/hasPin flags remain), so the user re-enters credentials in the local copy's Settings.",
    request: z.object({}),
    response: z.object({ json: z.string(), exportedAt: z.string(), counts: z.record(z.string(), z.number()) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const json = await buildLocalDataPackJson(db);
      const parsed = JSON.parse(json) as { tables: Record<string, unknown[]> };
      const counts: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed.tables)) counts[k] = v.length;
      await audit(db, "Settings", "Local data pack exported", "Laptop local version", `${counts.products ?? 0} products, ${counts.customers ?? 0} customers, ${counts.webOrders ?? 0} orders, ${counts.courierProfiles ?? 0} courier profiles — secrets excluded`);
      return { json, exportedAt: new Date().toISOString(), counts };
    },
  }),

  // ---------- Coupons ----------
  listCoupons: defineAction({
    description: "Lists discount coupons with usage counts and active status.",
    request: z.object({}),
    response: z.object({
      coupons: z.array(z.object({
        id: z.number(), code: z.string(), kind: z.string(), value: z.number(),
        minOrder: z.number(), maxDiscount: z.number(), usageLimit: z.number(),
        usedCount: z.number(), expiresAt: z.string(), active: z.boolean(),
      })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.coupons).orderBy(desc(schema.coupons.id));
      return {
        coupons: rows.map((c) => ({
          id: c.id, code: c.code, kind: c.kind, value: c.value, minOrder: c.minOrder,
          maxDiscount: c.maxDiscount, usageLimit: c.usageLimit, usedCount: c.usedCount,
          expiresAt: c.expiresAt, active: c.active === 1,
        })),
      };
    },
  }),

  saveCoupon: defineAction({
    description: "Creates or updates a discount coupon (percent or flat Rs, with min order, max discount, usage limit and expiry).",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      code: z.string().trim().min(2).max(40),
      kind: z.enum(["percent", "flat"]),
      value: z.number().int().min(1).max(100000000),
      minOrder: z.number().int().min(0).max(100000000).default(0),
      maxDiscount: z.number().int().min(0).max(100000000).default(0),
      usageLimit: z.number().int().min(0).max(1000000).default(0),
      expiresAt: z.string().max(10).default(""),
      active: z.boolean().default(true),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const code = args.code.toUpperCase();
      if (args.kind === "percent" && args.value > 100) throw new Error("Percent coupon 100% se zyada nahi ho sakta.");
      const dup = await db.select().from(schema.coupons).where(eq(schema.coupons.code, code));
      if (dup.length > 0 && dup[0]?.id !== args.id) throw new Error(`Coupon code ${code} pehle se maujood hai.`);
      const values = {
        code, kind: args.kind, value: args.value, minOrder: args.minOrder,
        maxDiscount: args.maxDiscount, usageLimit: args.usageLimit,
        expiresAt: args.expiresAt, active: args.active ? 1 : 0,
      };
      if (args.id) {
        await db.update(schema.coupons).set(values).where(eq(schema.coupons.id, args.id));
      } else {
        await db.insert(schema.coupons).values(values);
      }
      await audit(db, "Coupons", args.id ? "Coupon updated" : "Coupon created", code, `${args.kind} ${args.value}`);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteCoupon: defineAction({
    description: "Deletes a coupon permanently.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.coupons).where(eq(schema.coupons.id, args.id));
      await audit(db, "Coupons", "Coupon deleted", `#${args.id}`, "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  validateCoupon: defineAction({
    description: "Checks a coupon code against a sale subtotal and returns the discount it would give, without using it.",
    request: z.object({ code: z.string().trim().min(1).max(40), subtotal: z.number().int().min(0).max(100000000) }),
    response: z.object({ valid: z.boolean(), discount: z.number(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.coupons).where(eq(schema.coupons.code, args.code.toUpperCase()));
      const c = rows[0];
      if (!c) return { valid: false, discount: 0, message: "Coupon code nahi mila." };
      const problem = couponProblem(c, args.subtotal);
      if (problem) return { valid: false, discount: 0, message: problem };
      const discount = couponDiscountAmount(c, args.subtotal);
      return { valid: true, discount, message: `Coupon lag gaya — Rs ${discount.toLocaleString("en-PK")} discount milega.` };
    },
  }),

  // ---------- City Delivery Charges ----------
  listDeliveryCharges: defineAction({
    description: "Lists city-wise delivery charges (fee per city, optional free-delivery threshold).",
    request: z.object({}),
    response: z.object({
      charges: z.array(z.object({ id: z.number(), city: z.string(), fee: z.number(), freeAbove: z.number() })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.deliveryCharges).orderBy(asc(schema.deliveryCharges.city));
      return { charges: rows.map((r) => ({ id: r.id, city: r.city, fee: r.fee, freeAbove: r.freeAbove })) };
    },
  }),

  saveDeliveryCharge: defineAction({
    description: "Adds or updates the delivery fee for a city. Orders for that city auto-use this fee (free above the threshold when set).",
    request: z.object({
      city: z.string().trim().min(2).max(60),
      fee: z.number().int().min(0).max(1000000),
      freeAbove: z.number().int().min(0).max(100000000).default(0),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.insert(schema.deliveryCharges)
        .values({ city: args.city, fee: args.fee, freeAbove: args.freeAbove })
        .onConflictDoUpdate({ target: schema.deliveryCharges.city, set: { fee: args.fee, freeAbove: args.freeAbove } });
      await audit(db, "Settings", "Delivery charge saved", args.city, `Rs ${args.fee}`);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteDeliveryCharge: defineAction({
    description: "Removes a city's delivery charge row (orders then fall back to the default fee).",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.deliveryCharges).where(eq(schema.deliveryCharges.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- Staff & Roles ----------
  listStaff: defineAction({
    description: "Lists staff members with their roles (Owner, Manager, Sales, Inventory, Accounts). PINs are never returned, only whether one is set.",
    request: z.object({}),
    response: z.object({
      staff: z.array(z.object({
        id: z.number(), name: z.string(), role: z.string(), hasPin: z.boolean(), active: z.boolean(),
      })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.staffMembers).orderBy(asc(schema.staffMembers.name));
      return {
        staff: rows.map((s) => ({ id: s.id, name: s.name, role: s.role, hasPin: s.pin.length > 0, active: s.active === 1 })),
      };
    },
  }),

  saveStaff: defineAction({
    description: "Adds or updates a staff member with a role and an optional 4-digit local PIN used by the role switcher on this device.",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      name: z.string().trim().min(2).max(80),
      role: z.enum(["Owner", "Manager", "Sales", "Inventory", "Accounts"]),
      pin: z.string().trim().max(12).default(""),
      clearPin: z.boolean().default(false),
      active: z.boolean().default(true),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      if (args.id) {
        const rows = await db.select().from(schema.staffMembers).where(eq(schema.staffMembers.id, args.id));
        const cur = rows[0];
        if (!cur) throw new Error("Staff member nahi mila.");
        await db.update(schema.staffMembers).set({
          name: args.name, role: args.role, active: args.active ? 1 : 0,
          pin: args.clearPin ? "" : args.pin || cur.pin,
        }).where(eq(schema.staffMembers.id, args.id));
      } else {
        await db.insert(schema.staffMembers).values({ name: args.name, role: args.role, pin: args.pin, active: args.active ? 1 : 0 });
      }
      await audit(db, "Staff", args.id ? "Staff updated" : "Staff added", args.name, args.role);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteStaff: defineAction({
    description: "Removes a staff member.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.staffMembers).where(eq(schema.staffMembers.id, args.id));
      await audit(db, "Staff", "Staff removed", `#${args.id}`, "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  verifyStaffPin: defineAction({
    description: "Checks a staff member's local PIN for the role switcher. Members without a PIN pass freely.",
    request: z.object({ id: z.number().int().positive(), pin: z.string().max(12).default("") }),
    response: z.object({ ok: z.boolean(), name: z.string(), role: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.staffMembers).where(eq(schema.staffMembers.id, args.id));
      const s = rows[0];
      if (!s || s.active !== 1) return { ok: false, name: "", role: "" };
      if (s.pin && s.pin !== args.pin) return { ok: false, name: s.name, role: s.role };
      return { ok: true, name: s.name, role: s.role };
    },
  }),

  // ---------- Bulk Product Import (CSV) ----------
  importProducts: defineAction({
    description: "Bulk-imports products from parsed CSV rows (e.g. exported from the website). Duplicate SKUs are skipped and reported; opening stock goes through the ledger. A Description column fills the product's description — for products that already exist it only fills an empty description, never overwrites typed text.",
    request: z.object({
      rows: z.array(z.object({
        name: z.string().trim().min(1).max(120),
        category: z.string().trim().max(60).default("General"),
        sku: z.string().trim().min(1).max(60),
        barcode: z.string().max(60).default(""),
        label: z.string().trim().max(80).default("Standard"),
        cost: z.number().int().min(0).max(100000000).default(0),
        price: z.number().int().min(0).max(100000000),
        salePrice: z.number().int().min(0).max(100000000).default(0),
        stock: z.number().int().min(0).max(1000000).default(0),
        imageUrl: z.string().max(1000).default(""),
        description: z.string().max(500).default(""),
      })).min(1).max(500),
    }),
    response: z.object({ imported: z.number(), skipped: z.number(), skippedSkus: z.array(z.string()) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existingSkus = new Set((await db.select({ sku: schema.variants.sku }).from(schema.variants)).map((r) => r.sku));
      const byName = new Map<string, number>();
      const productById = new Map<number, ProductRow>();
      for (const p of await db.select().from(schema.products)) { byName.set(p.name.toLowerCase(), p.id); productById.set(p.id, p); }
      let imported = 0;
      const skippedSkus: string[] = [];
      const seen = new Set<string>();
      for (const row of args.rows) {
        // Description/image fill pehle: SKU duplicate ho tab bhi product ki
        // khaali description is row se bhar sakti hai (overwrite kabhi nahi).
        const knownId = byName.get(row.name.toLowerCase());
        const known = knownId ? productById.get(knownId) : undefined;
        if (known && row.description && known.description.trim().length === 0) {
          await db.update(schema.products).set({ description: row.description }).where(eq(schema.products.id, known.id));
          productById.set(known.id, { ...known, description: row.description });
        }
        if (existingSkus.has(row.sku) || seen.has(row.sku)) { skippedSkus.push(row.sku); continue; }
        seen.add(row.sku);
        let productId = byName.get(row.name.toLowerCase());
        if (!productId) {
          const ins = await db.insert(schema.products).values({
            name: row.name, category: row.category || "General", imageUrl: row.imageUrl, description: row.description,
          }).returning({ id: schema.products.id });
          productId = ins[0]?.id;
          if (!productId) { skippedSkus.push(row.sku); continue; }
          byName.set(row.name.toLowerCase(), productId);
        }
        const vr = await db.insert(schema.variants).values({
          productId, sku: row.sku, barcode: row.barcode, label: row.label || "Standard",
          cost: row.cost, price: row.price, salePrice: row.salePrice, onHand: row.stock,
        }).returning({ id: schema.variants.id });
        if (row.stock > 0 && vr[0]) {
          await db.insert(schema.stockLedger).values({
            variantId: vr[0].id, sku: row.sku, type: "opening", onHandDelta: row.stock,
            reference: "CSV import", reason: "Imported opening stock", balanceAfter: row.stock,
          });
        }
        imported++;
      }
      await audit(db, "Products", "CSV import", `${imported} imported`, skippedSkus.length ? `Skipped: ${skippedSkus.slice(0, 10).join(", ")}` : "");
      ctx.invalidateQueries();
      return { imported, skipped: skippedSkus.length, skippedSkus: skippedSkus.slice(0, 50) };
    },
  }),

  // ---------- Auto Backup Snapshots ----------
  snapshotBackup: defineAction({
    description: "Saves a full backup snapshot inside the software (used by the weekly auto-backup schedule and the manual Snapshot button). Keeps the newest 12 snapshots.",
    request: z.object({ label: z.string().trim().max(80).default("Auto backup") }),
    response: z.object({ id: z.number(), sizeKb: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const json = await buildBackupJson(db);
      const sizeKb = Math.max(1, Math.round(json.length / 1024));
      const ins = await db.insert(schema.backupSnapshots).values({ label: args.label || "Auto backup", json, sizeKb }).returning({ id: schema.backupSnapshots.id });
      const id = ins[0]?.id ?? 0;
      const all = await db.select({ id: schema.backupSnapshots.id }).from(schema.backupSnapshots).orderBy(desc(schema.backupSnapshots.id));
      const extra = all.slice(12).map((r) => r.id);
      if (extra.length > 0) await db.delete(schema.backupSnapshots).where(inArray(schema.backupSnapshots.id, extra));
      await audit(db, "Backup", "Snapshot saved", args.label || "Auto backup", `${sizeKb} KB`);
      ctx.invalidateQueries();
      return { id, sizeKb };
    },
  }),

  listBackups: defineAction({
    description: "Lists saved backup snapshots (date, label, size) without their contents.",
    request: z.object({}),
    response: z.object({
      backups: z.array(z.object({ id: z.number(), label: z.string(), sizeKb: z.number(), createdAt: z.string() })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select({
        id: schema.backupSnapshots.id, label: schema.backupSnapshots.label,
        sizeKb: schema.backupSnapshots.sizeKb, createdAt: schema.backupSnapshots.createdAt,
      }).from(schema.backupSnapshots).orderBy(desc(schema.backupSnapshots.id));
      return { backups: rows.map((r) => ({ id: r.id, label: r.label, sizeKb: r.sizeKb, createdAt: r.createdAt.toISOString() })) };
    },
  }),

  downloadBackup: defineAction({
    description: "Returns one saved backup snapshot's JSON so it can be downloaded as a file.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ json: z.string(), label: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.backupSnapshots).where(eq(schema.backupSnapshots.id, args.id));
      const b = rows[0];
      if (!b) throw new Error("Backup snapshot nahi mila.");
      return { json: b.json, label: b.label };
    },
  }),

  deleteBackup: defineAction({
    description: "Deletes one saved backup snapshot.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.backupSnapshots).where(eq(schema.backupSnapshots.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  restoreBackup: defineAction({
    description: "Restores catalog, stock, people and settings from a backup snapshot (products, variants, ledger, customers, suppliers, coupons, delivery charges, staff, settings). Sales/purchase/order history is NOT overwritten.",
    request: z.object({ id: z.number().int().positive(), confirm: z.literal(true) }),
    response: z.object({ restored: z.record(z.string(), z.number()) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.backupSnapshots).where(eq(schema.backupSnapshots.id, args.id));
      const b = rows[0];
      if (!b) throw new Error("Backup snapshot nahi mila.");
      let parsed: { tables?: Record<string, Record<string, unknown>[]> };
      try {
        parsed = JSON.parse(b.json) as { tables?: Record<string, Record<string, unknown>[]> };
      } catch {
        throw new Error("Backup file parh nahi ho saka — snapshot kharab hai.");
      }
      const t = parsed.tables ?? {};
      const restored: Record<string, number> = {};
      const restoreTable = async (
        table: typeof schema.products | typeof schema.variants | typeof schema.stockLedger | typeof schema.customers | typeof schema.suppliers | typeof schema.coupons | typeof schema.deliveryCharges | typeof schema.staffMembers | typeof schema.settings | typeof schema.courierProfiles,
        rowsIn: Record<string, unknown>[] | undefined,
        key: string,
      ) => {
        if (!rowsIn || rowsIn.length === 0) { restored[key] = 0; return; }
        await db.delete(table);
        // Strip timestamp fields so defaults regenerate cleanly on re-insert.
        const cleaned = rowsIn.map((r) => {
          const { createdAt: _c, ...rest } = r as Record<string, unknown> & { createdAt?: unknown };
          void _c;
          return rest;
        });
        for (const r of cleaned) {
          await db.insert(table).values(r as never);
        }
        restored[key] = cleaned.length;
      };
      await restoreTable(schema.products, t.products, "products");
      await restoreTable(schema.variants, t.variants, "variants");
      await restoreTable(schema.stockLedger, t.stockLedger, "stockLedger");
      await restoreTable(schema.customers, t.customers, "customers");
      await restoreTable(schema.suppliers, t.suppliers, "suppliers");
      await restoreTable(schema.coupons, t.coupons, "coupons");
      await restoreTable(schema.deliveryCharges, t.deliveryCharges, "deliveryCharges");
      await restoreTable(schema.staffMembers, t.staffMembers, "staffMembers");
      await restoreTable(schema.courierProfiles, t.courierProfiles, "courierProfiles");
      await restoreTable(schema.settings, t.settings, "settings");
      await audit(db, "Backup", "Snapshot restored", b.label, JSON.stringify(restored));
      ctx.invalidateQueries();
      return { restored };
    },
  }),

  setAutoBackup: defineAction({
    description: "Turns the weekly automatic backup snapshot schedule on or off (stored as a setting; the schedule itself runs the snapshotBackup action).",
    request: z.object({ enabled: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.insert(schema.settings).values({ key: "autoBackupEnabled", value: args.enabled ? "1" : "0" })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: args.enabled ? "1" : "0" } });
      await audit(db, "Backup", args.enabled ? "Auto backup ON" : "Auto backup OFF", "", "");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),
} satisfies ActionsModule;
