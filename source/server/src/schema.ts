import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) =>
  integer(name, { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  category: text("category").notNull().default("General"),
  description: text("description").notNull().default(""),
  preferredSupplier: text("preferred_supplier").notNull().default(""),
  imageUrl: text("image_url").notNull().default(""),
  location: text("location").notNull().default("Main Store"),
  active: integer("active").notNull().default(1),
  createdAt: ts("created_at"),
});

export const variants = sqliteTable("variants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  sku: text("sku").notNull().unique(),
  barcode: text("barcode").notNull().default(""),
  label: text("label").notNull().default("Standard"),
  cost: integer("cost").notNull().default(0),
  price: integer("price").notNull().default(0),
  salePrice: integer("sale_price").notNull().default(0),
  reorderLevel: integer("reorder_level").notNull().default(5),
  onHand: integer("on_hand").notNull().default(0),
  reserved: integer("reserved").notNull().default(0),
  damaged: integer("damaged").notNull().default(0),
  inTransit: integer("in_transit").notNull().default(0),
  createdAt: ts("created_at"),
});

export const stockLedger = sqliteTable("stock_ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  variantId: integer("variant_id").notNull(),
  sku: text("sku").notNull(),
  type: text("type").notNull(),
  onHandDelta: integer("on_hand_delta").notNull().default(0),
  reservedDelta: integer("reserved_delta").notNull().default(0),
  damagedDelta: integer("damaged_delta").notNull().default(0),
  reference: text("reference").notNull().default(""),
  reason: text("reason").notNull().default(""),
  balanceAfter: integer("balance_after").notNull().default(0),
  createdAt: ts("created_at"),
});

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  city: text("city").notNull().default(""),
  address: text("address").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const suppliers = sqliteTable("suppliers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  city: text("city").notNull().default(""),
  address: text("address").notNull().default(""),
  categories: text("categories").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const sales = sqliteTable("sales", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  invoiceNo: text("invoice_no").notNull().unique(),
  customerId: integer("customer_id"),
  customerName: text("customer_name").notNull().default("Walk-in Customer"),
  channel: text("channel").notNull().default("In-store"),
  status: text("status", { enum: ["draft", "confirmed", "void"] }).notNull().default("draft"),
  paymentStatus: text("payment_status").notNull().default("due"),
  discount: integer("discount").notNull().default(0),
  deliveryFee: integer("delivery_fee").notNull().default(0),
  total: integer("total").notNull().default(0),
  paidAmount: integer("paid_amount").notNull().default(0),
  paymentMethod: text("payment_method").notNull().default("Cash"),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const saleItems = sqliteTable("sale_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  saleId: integer("sale_id").notNull(),
  variantId: integer("variant_id").notNull(),
  productName: text("product_name").notNull(),
  variantLabel: text("variant_label").notNull().default(""),
  sku: text("sku").notNull(),
  qty: integer("qty").notNull(),
  unitPrice: integer("unit_price").notNull(),
  unitCost: integer("unit_cost").notNull().default(0),
});

export const purchases = sqliteTable("purchases", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  billRef: text("bill_ref").notNull(),
  supplierId: integer("supplier_id"),
  supplierName: text("supplier_name").notNull(),
  status: text("status", {
    enum: ["draft", "ordered", "partially_received", "received", "cancelled"],
  })
    .notNull()
    .default("draft"),
  discount: integer("discount").notNull().default(0),
  total: integer("total").notNull().default(0),
  paidAmount: integer("paid_amount").notNull().default(0),
  paymentMethod: text("payment_method").notNull().default("Bank"),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const purchaseItems = sqliteTable("purchase_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  purchaseId: integer("purchase_id").notNull(),
  variantId: integer("variant_id").notNull(),
  productName: text("product_name").notNull(),
  variantLabel: text("variant_label").notNull().default(""),
  sku: text("sku").notNull(),
  qty: integer("qty").notNull(),
  receivedQty: integer("received_qty").notNull().default(0),
  unitCost: integer("unit_cost").notNull(),
});

export const webOrders = sqliteTable("web_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  externalId: text("external_id"),
  source: text("source").notNull().default("Manual"),
  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull().default(""),
  city: text("city").notNull().default(""),
  address: text("address").notNull().default(""),
  status: text("status", {
    enum: ["new", "confirmed", "packed", "booked", "in_transit", "delivered", "cancelled", "returned"],
  })
    .notNull()
    .default("new"),
  codAmount: integer("cod_amount").notNull().default(0),
  deliveryFee: integer("delivery_fee").notNull().default(0),
  reservedApplied: integer("reserved_applied").notNull().default(0),
  packedBy: text("packed_by").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const webOrderItems = sqliteTable("web_order_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id").notNull(),
  variantId: integer("variant_id"),
  itemName: text("item_name").notNull(),
  sku: text("sku").notNull().default(""),
  qty: integer("qty").notNull(),
  unitPrice: integer("unit_price").notNull().default(0),
});

export const shipments = sqliteTable("shipments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id"),
  orderRef: text("order_ref").notNull().default(""),
  customerName: text("customer_name").notNull().default(""),
  courierName: text("courier_name").notNull(),
  awb: text("awb").notNull().unique(),
  status: text("status", {
    enum: ["booked", "picked_up", "in_transit", "out_for_delivery", "delivered", "returned", "failed"],
  })
    .notNull()
    .default("booked"),
  weightKg: text("weight_kg").notNull().default(""),
  source: text("source").notNull().default("Manual"),
  codExpected: integer("cod_expected").notNull().default(0),
  codReceived: integer("cod_received").notNull().default(0),
  courierFee: integer("courier_fee").notNull().default(0),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const returns = sqliteTable("returns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  refType: text("ref_type").notNull().default("sale"),
  refLabel: text("ref_label").notNull(),
  saleId: integer("sale_id"),
  customerName: text("customer_name").notNull().default(""),
  status: text("status", { enum: ["pending_inspection", "completed", "rejected"] })
    .notNull()
    .default("pending_inspection"),
  reason: text("reason").notNull().default(""),
  resolution: text("resolution").notNull().default("refund"),
  refundAmount: integer("refund_amount").notNull().default(0),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const returnItems = sqliteTable("return_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  returnId: integer("return_id").notNull(),
  variantId: integer("variant_id"),
  itemName: text("item_name").notNull(),
  sku: text("sku").notNull().default(""),
  qty: integer("qty").notNull(),
  condition: text("condition").notNull().default("sellable"),
  disposition: text("disposition").notNull().default("pending"),
});

export const payments = sqliteTable("payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", {
    enum: ["customer_receipt", "supplier_payment", "cod_settlement", "refund"],
  }).notNull(),
  partyName: text("party_name").notNull().default(""),
  refLabel: text("ref_label").notNull().default(""),
  saleId: integer("sale_id"),
  purchaseId: integer("purchase_id"),
  shipmentId: integer("shipment_id"),
  amount: integer("amount").notNull(),
  method: text("method").notNull().default("Cash"),
  notes: text("notes").notNull().default(""),
  createdAt: ts("created_at"),
});

export const expenses = sqliteTable("expenses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  category: text("category").notNull(),
  description: text("description").notNull(),
  amount: integer("amount").notNull(),
  method: text("method").notNull().default("Cash"),
  createdAt: ts("created_at"),
});

export const auditLog = sqliteTable("audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  module: text("module").notNull(),
  action: text("action").notNull(),
  recordRef: text("record_ref").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: ts("created_at"),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const coupons = sqliteTable("coupons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  kind: text("kind", { enum: ["percent", "flat"] }).notNull().default("percent"),
  value: integer("value").notNull().default(0),
  minOrder: integer("min_order").notNull().default(0),
  maxDiscount: integer("max_discount").notNull().default(0),
  usageLimit: integer("usage_limit").notNull().default(0),
  usedCount: integer("used_count").notNull().default(0),
  expiresAt: text("expires_at").notNull().default(""),
  active: integer("active").notNull().default(1),
  createdAt: ts("created_at"),
});

export const courierProfiles = sqliteTable("courier_profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  accountNo: text("account_no").notNull().default(""),
  apiKey: text("api_key").notNull().default(""),
  apiSecret: text("api_secret").notNull().default(""),
  apiUrl: text("api_url").notNull().default(""),
  active: integer("active").notNull().default(1),
  createdAt: ts("created_at"),
});

export const deliveryCharges = sqliteTable("delivery_charges", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  city: text("city").notNull().unique(),
  fee: integer("fee").notNull().default(0),
  freeAbove: integer("free_above").notNull().default(0),
  createdAt: ts("created_at"),
});

export const staffMembers = sqliteTable("staff_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  role: text("role", {
    enum: ["Owner", "Manager", "Sales", "Inventory", "Accounts"],
  })
    .notNull()
    .default("Sales"),
  pin: text("pin").notNull().default(""),
  active: integer("active").notNull().default(1),
  createdAt: ts("created_at"),
});

export const backupSnapshots = sqliteTable("backup_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  label: text("label").notNull().default("Auto backup"),
  json: text("json").notNull(),
  sizeKb: integer("size_kb").notNull().default(0),
  createdAt: ts("created_at"),
});
