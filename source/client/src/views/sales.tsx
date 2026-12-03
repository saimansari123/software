import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api } from "../api";
import {
EmptyState, FIELDS, Field, FormError, Modal, SectionTitle, StatusPill, TableWrap,
btnGhost, btnGold, btnSmall, downloadFile, dtime, inputCls, rs, tdCls, thCls, toCsv,
type Purchase, type Sale, type Variant,
} from "../ui";

type CartLine = { variantId: number; qty: number; unitPrice: number };

function VariantPicker({ variants, onAdd, label }: { variants: Variant[]; onAdd: (v: Variant) => void; label: string }) {
  const [q, setQ] = useState("");
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return variants.filter((v) => v.active && (v.sku.toLowerCase().includes(s) || v.productName.toLowerCase().includes(s) || v.barcode.toLowerCase().includes(s))).slice(0, 8);
  }, [variants, q]);
  return (
    <div className="relative">
      <Field label={label}>
        <input aria-label={label} className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="SKU, barcode ya product name likhein…" />
      </Field>
      {matches.length > 0 && (
        <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
          {matches.map((v) => (
            <button key={v.id} type="button" className="block w-full px-3 py-2 text-left text-sm text-[var(--text)] hover:bg-[var(--surface2)]"
              onClick={() => { onAdd(v); setQ(""); }}>
              <span className="font-semibold">{v.sku}</span> — {v.productName} ({v.label}) · {rs(v.salePrice > 0 ? v.salePrice : v.price)} · Available {v.available}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SalesView() {
  const qc = useQueryClient();
  const sales = useQuery({ queryKey: ["sales"], queryFn: () => api.listSales({ limit: 150 }) });
  const [showNew, setShowNew] = useState(false);
  const [paying, setPaying] = useState<Sale | null>(null);
  const [voiding, setVoiding] = useState<Sale | null>(null);
  const [viewing, setViewing] = useState<Sale | null>(null);
  const [filter, setFilter] = useState("all");

  const confirmMut = useMutation({
    mutationFn: async (id: number) => await api.confirmSale({ id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sales"] }),
    onError: (e) => window.alert(e instanceof Error ? e.message : "Confirm nahi ho saka."),
  });

  const rows = (sales.data?.sales ?? []).filter((s) => filter === "all" || s.status === filter);

  const exportCsv = () => {
    const out: (string | number)[][] = [["Invoice", "Date", "Customer", "Channel", "Status", "Payment", "Discount", "Delivery", "Total", "Paid", "Due"]];
    for (const s of sales.data?.sales ?? [])
      out.push([s.invoiceNo, dtime(s.createdAt), s.customerName, s.channel, s.status, s.paymentStatus, s.discount, s.deliveryFee, s.total, s.paidAmount, s.total - s.paidAmount]);
    downloadFile("giftwala-sales-register.csv", toCsv(out), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex gap-2">
            <button type="button" className={btnGhost} onClick={exportCsv}>Sales Register CSV</button>
            <button type="button" className={btnGold} onClick={() => setShowNew(true)}>+ New Sale</button>
          </div>
        }
      >
        Sales &amp; Invoices
      </SectionTitle>
      <div className="mb-3 flex flex-wrap gap-2">
        {["all", "confirmed", "draft", "void"].map((f) => (
          <button key={f} type="button" className={filter === f ? "rounded-lg bg-[var(--text)] px-3 py-1.5 text-xs font-bold text-[var(--bg)]" : "rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)]"} onClick={() => setFilter(f)}>
            {f === "all" ? "Sab" : f}
          </button>
        ))}
      </div>
      {sales.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {sales.data && rows.length === 0 && (
        <EmptyState title="Abhi koi invoice nahi" hint="New Sale se pehla invoice banayein. Draft invoice stock change nahi karta; Confirm karne par stock issue hota hai aur payment status track hota hai." />
      )}
      {rows.length > 0 && (
        <TableWrap>
          <table className="w-full min-w-[820px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                <th className={thCls}>Invoice</th><th className={thCls}>Customer</th><th className={thCls}>Channel</th>
                <th className={thCls}>Total</th><th className={thCls}>Paid</th><th className={thCls}>Due</th>
                <th className={thCls}>Status</th><th className={thCls}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-[var(--border)] last:border-0">
                  <td className={tdCls}>
                    <button type="button" className="font-bold underline decoration-[var(--gold)] decoration-2 underline-offset-2" onClick={() => setViewing(s)}>{s.invoiceNo}</button>
                    <span className="block text-xs text-[var(--dim)]">{dtime(s.createdAt)}</span>
                  </td>
                  <td className={tdCls}>{s.customerName}</td>
                  <td className={tdCls}>{s.channel}</td>
                  <td className={tdCls}>{rs(s.total)}</td>
                  <td className={tdCls}>{rs(s.paidAmount)}</td>
                  <td className={tdCls}>{s.status === "confirmed" ? rs(Math.max(0, s.total - s.paidAmount)) : "—"}</td>
                  <td className={tdCls}><StatusPill status={s.status} /> <StatusPill status={s.paymentStatus} /></td>
                  <td className={tdCls}>
                    <div className="flex flex-wrap gap-1.5">
                      {s.status === "draft" && <button type="button" className={btnSmall} onClick={() => confirmMut.mutate(s.id)}>Confirm (stock issue)</button>}
                      {s.status === "confirmed" && s.paidAmount < s.total && <button type="button" className={btnSmall} onClick={() => setPaying(s)}>Payment lein</button>}
                      {s.status !== "void" && <button type="button" className={btnSmall} onClick={() => setVoiding(s)}>Void</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      <p className="mt-2 text-xs text-[var(--dim)]">Invoice delete nahi hota — Void karein taake audit trail mehfooz rahe. Void par issued stock wapas aa jata hai.</p>

      {showNew && <NewSaleModal onClose={() => setShowNew(false)} onDone={() => { setShowNew(false); qc.invalidateQueries({ queryKey: ["sales"] }); }} />}
      {paying && <SalePaymentModal sale={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); qc.invalidateQueries({ queryKey: ["sales"] }); }} />}
      {voiding && <VoidSaleModal sale={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); qc.invalidateQueries({ queryKey: ["sales"] }); }} />}
      {viewing && <InvoiceModal sale={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function NewSaleModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const variants = useQuery({ queryKey: ["variants"], queryFn: () => api.listVariants({}) });
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => api.listCustomers({}) });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const [customerId, setCustomerId] = useState<string>("");
  const [customerName, setCustomerName] = useState("");
  const [channel, setChannel] = useState("In-store");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("0");
  const [deliveryFee, setDeliveryFee] = useState<string | null>(null);
  const [method, setMethod] = useState("Cash");
  const [paidNow, setPaidNow] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [barcode, setBarcode] = useState("");
  const [barcodeMsg, setBarcodeMsg] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);

  const vMap = useMemo(() => new Map((variants.data?.variants ?? []).map((v) => [v.id, v])), [variants.data]);
  const subtotal = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  const fee = deliveryFee === null ? (settings.data?.defaultDeliveryFee ?? 300) : Number(deliveryFee || 0);
  const total = Math.max(0, subtotal - Number(discount || 0) - couponDiscount) + fee;

  const addVariant = (v: Variant) => {
    setLines((arr) => {
      const found = arr.find((l) => l.variantId === v.id);
      if (found) return arr.map((l) => (l.variantId === v.id ? { ...l, qty: l.qty + 1 } : l));
      return [...arr, { variantId: v.id, qty: 1, unitPrice: v.salePrice > 0 ? v.salePrice : v.price }];
    });
  };
  const scanBarcode = () => {
    const code = barcode.trim().toLowerCase();
    if (!code) return;
    const v = (variants.data?.variants ?? []).find((x) => x.barcode.toLowerCase() === code || x.sku.toLowerCase() === code);
    if (v) {
      addVariant(v);
      setBarcodeMsg(`✔ ${v.sku} cart mein add ho gaya.`);
    } else {
      setBarcodeMsg("✘ Is barcode/SKU ka product nahi mila.");
    }
    setBarcode("");
  };
  const couponMut = useMutation({
    mutationFn: async () => await api.validateCoupon({ code: couponCode.trim(), subtotal }),
    onSuccess: (data) => {
      setCouponMsg(data.message);
      setCouponDiscount(data.valid ? data.discount : 0);
    },
    onError: (e) => { setCouponMsg(e instanceof Error ? e.message : "Coupon check nahi ho saka."); setCouponDiscount(0); },
  });

  const doCreate = async (confirm: boolean) =>
    await api.createSale({
      customerId: customerId ? Number(customerId) : null,
      customerName: customerId ? (customers.data?.customers.find((c) => c.id === Number(customerId))?.name ?? "Walk-in Customer") : (customerName.trim() || "Walk-in Customer"),
      channel: channel as "In-store" | "Phone" | "WhatsApp" | "Instagram" | "Website" | "Other",
      confirm, discount: Number(discount || 0), couponCode: couponDiscount > 0 ? couponCode.trim() : "", deliveryFee: fee,
      paymentMethod: method as "Cash" | "Bank / Wallet" | "Credit / Due" | "COD",
      paidAmount: confirm ? Number(paidNow || 0) : 0,
      notes, items: lines,
    });
  const mut = useMutation({ mutationFn: doCreate, onSuccess: onDone, onError: (e) => setError(e instanceof Error ? e.message : "Sale save nahi ho saki.") });

  const submit = (confirm: boolean) => (ev: FormEvent) => {
    ev.preventDefault();
    if (lines.length === 0) { setError("Kam az kam ek item cart mein add karein."); return; }
    setError(null);
    mut.mutate(confirm);
  };

  return (
    <Modal title="New Sale / Invoice" onClose={onClose}>
      <form className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Customer (saved)">
            <select aria-label="Saved customer" className={inputCls} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">Walk-in / naya naam neeche likhein</option>
              {(customers.data?.customers ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` — ${c.phone}` : ""}</option>)}
            </select>
          </Field>
          <Field label="Ya customer ka naam">
            <input {...FIELDS.createSale.customerName} aria-label="Customer name" className={inputCls} value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Walk-in Customer" disabled={!!customerId} />
          </Field>
          <Field label="Channel">
            <select aria-label="Channel" className={inputCls} value={channel} onChange={(e) => setChannel(e.target.value)}>
              {["In-store", "Phone", "WhatsApp", "Instagram", "Website", "Other"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Payment method">
            <select aria-label="Payment method" className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
              {["Cash", "Bank / Wallet", "Credit / Due", "COD"].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>
        <VariantPicker variants={variants.data?.variants ?? []} label="Item add karein (search)" onAdd={addVariant} />
        <div>
          <Field label="📷 Barcode scan karein (scanner ya type + Enter)">
            <input
              aria-label="Barcode scan"
              className={inputCls}
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); scanBarcode(); } }}
              placeholder="Barcode scan karein — product khud cart mein aa jayega"
            />
          </Field>
          {barcodeMsg && <p className="mt-1 text-xs font-semibold text-[var(--dim)]">{barcodeMsg}</p>}
        </div>
        {lines.length > 0 && (
          <div className="space-y-2">
            {lines.map((l) => {
              const v = vMap.get(l.variantId);
              return (
                <div key={l.variantId} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
                  <span className="min-w-40 flex-1 text-sm text-[var(--text)]"><span className="font-semibold">{v?.sku}</span> — {v?.productName} ({v?.label}) <span className="text-[var(--dim)]">· avail {v?.available}</span></span>
                  <label className="text-xs text-[var(--dim)]">Qty <input {...FIELDS.createSale.items.qty} aria-label={`Qty ${v?.sku}`} type="number" className="w-16 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={l.qty} onChange={(e) => setLines((arr) => arr.map((x) => (x.variantId === l.variantId ? { ...x, qty: Number(e.target.value || 0) } : x)))} /></label>
                  <label className="text-xs text-[var(--dim)]">Price <input {...FIELDS.createSale.items.unitPrice} aria-label={`Price ${v?.sku}`} type="number" className="w-24 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={l.unitPrice} onChange={(e) => setLines((arr) => arr.map((x) => (x.variantId === l.variantId ? { ...x, unitPrice: Number(e.target.value || 0) } : x)))} /></label>
                  <span className="text-sm font-semibold text-[var(--text)]">{rs(l.qty * l.unitPrice)}</span>
                  <button type="button" aria-label={`Remove ${v?.sku}`} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--bad)] hover:bg-[var(--bad-soft)]" onClick={() => setLines((arr) => arr.filter((x) => x.variantId !== l.variantId))}><X size={15} strokeWidth={2.2} aria-hidden="true" /></button>
                </div>
              );
            })}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Discount (Rs)"><input {...FIELDS.createSale.discount} aria-label="Discount" className={inputCls} type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          <Field label="Delivery fee (Rs)"><input {...FIELDS.createSale.deliveryFee} aria-label="Delivery fee" className={inputCls} type="number" value={deliveryFee === null ? (settings.data?.defaultDeliveryFee ?? 300) : deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} /></Field>
          <Field label="Abhi payment (Rs)"><input {...FIELDS.createSale.paidAmount} aria-label="Paid now" className={inputCls} type="number" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} placeholder="0" /></Field>
          <Field label="Notes"><input {...FIELDS.createSale.notes} aria-label="Notes" className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <div>
          <div className="flex gap-2">
            <div className="flex-1">
              <Field label="Coupon code (website wala discount code)">
                <input {...FIELDS.createSale.couponCode} aria-label="Coupon code" className={inputCls} value={couponCode} onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCouponDiscount(0); setCouponMsg(null); }} placeholder="WELCOME10" />
              </Field>
            </div>
            <button type="button" className={`${btnGhost} self-end`} disabled={couponMut.isPending || !couponCode.trim() || subtotal === 0} onClick={() => couponMut.mutate()}>
              {couponMut.isPending ? "Check…" : "Apply"}
            </button>
          </div>
          {couponMsg && <p className={`mt-1 text-xs font-semibold ${couponDiscount > 0 ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>{couponMsg}</p>}
        </div>
        <div className="flex items-center justify-between rounded-lg bg-[var(--gold-soft)] px-3 py-2">
          <span className="text-sm text-[var(--text)]">Subtotal {rs(subtotal)}{couponDiscount > 0 ? ` · Coupon −${rs(couponDiscount)}` : ""}</span>
          <span className="font-display text-lg font-bold text-[var(--text)]">Total {rs(total)}</span>
        </div>
        <FormError message={error} />
        <div className="flex gap-2">
          <button type="submit" onClick={submit(false)} className={`${btnGhost} flex-1`} disabled={mut.isPending}>Save Draft (stock nahi katega)</button>
          <button type="submit" onClick={submit(true)} className={`${btnGold} flex-1`} disabled={mut.isPending}>Confirm Sale (stock issue)</button>
        </div>
      </form>
    </Modal>
  );
}

function SalePaymentModal({ sale, onClose, onDone }: { sale: Sale; onClose: () => void; onDone: () => void }) {
  const due = Math.max(0, sale.total - sale.paidAmount);
  const [amount, setAmount] = useState(String(due));
  const [method, setMethod] = useState("Cash");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.recordPayment({
      kind: "customer_receipt", amount: Number(amount || 0), method: method as "Cash" | "Bank / Wallet" | "COD",
      partyName: sale.customerName, refLabel: sale.invoiceNo, saleId: sale.id, notes: "Invoice payment",
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Payment save nahi ho saka."),
  });
  return (
    <Modal title={`Payment — ${sale.invoiceNo}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">Total {rs(sale.total)} · Paid {rs(sale.paidAmount)} · <span className="font-bold text-[var(--bad)]">Due {rs(due)}</span></p>
      <form onSubmit={(ev) => { ev.preventDefault(); if (Number(amount || 0) < 1) { setError("Amount likhein."); return; } mut.mutate(); }} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount (Rs) *"><input {...FIELDS.recordPayment.amount} aria-label="Payment amount" className={inputCls} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Method">
            <select aria-label="Payment method" className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
              {["Cash", "Bank / Wallet"].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Payment Record Karein</button>
      </form>
    </Modal>
  );
}

function VoidSaleModal({ sale, onClose, onDone }: { sale: Sale; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.voidSale({ id: sale.id, reason }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Void nahi ho saka."),
  });
  return (
    <Modal title={`Void Invoice — ${sale.invoiceNo}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">Invoice delete nahi hogi — void ho jayegi aur confirmed stock ledger se wapas aa jayega. Yeh action audit log mein record hoga.</p>
      <form onSubmit={(ev) => { ev.preventDefault(); if (reason.trim().length < 3) { setError("Void ki wajah lazmi likhein."); return; } mut.mutate(); }} className="space-y-3">
        <Field label="Void ki wajah *"><input {...FIELDS.voidSale.reason} aria-label="Void reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer ne order cancel kar diya" /></Field>
        <FormError message={error} />
        <button type="submit" className="w-full rounded-lg bg-[var(--bad)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={mut.isPending}>Invoice Void Karein</button>
      </form>
    </Modal>
  );
}

function InvoiceModal({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const printInvoice = () => {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const rows = sale.items.map((i) => `<tr><td>${esc(i.productName)} (${esc(i.variantLabel)})<br><small>${esc(i.sku)}</small></td><td>${i.qty}</td><td>Rs ${i.unitPrice.toLocaleString()}</td><td>Rs ${(i.qty * i.unitPrice).toLocaleString()}</td></tr>`).join("");
    const html = `<html><head><title>${esc(sale.invoiceNo)}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#141210}h1{margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:left}.gold{color:#9a7b14}</style></head><body><h1>GiftWALA</h1><p class="gold">Invoice ${esc(sale.invoiceNo)} · ${esc(dtime(sale.createdAt))} · ${esc(sale.channel)}</p><p>Customer: <b>${esc(sale.customerName)}</b> · Payment: ${esc(sale.paymentStatus)}</p><table><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr>${rows}</table><p>Discount: Rs ${sale.discount.toLocaleString()} · Delivery: Rs ${sale.deliveryFee.toLocaleString()}</p><h3>Total: Rs ${sale.total.toLocaleString()} · Paid: Rs ${sale.paidAmount.toLocaleString()} · Due: Rs ${Math.max(0, sale.total - sale.paidAmount).toLocaleString()}</h3><p>Thank you for shopping with GiftWALA.</p></body></html>`;
    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); w.focus(); w.print(); }
  };
  return (
    <Modal title={`Invoice ${sale.invoiceNo}`} onClose={onClose}>
      <div className="space-y-2 text-sm text-[var(--text)]">
        <p><span className="text-[var(--dim)]">Customer:</span> <b>{sale.customerName}</b> · {sale.channel} · {dtime(sale.createdAt)}</p>
        <p><StatusPill status={sale.status} /> <StatusPill status={sale.paymentStatus} /></p>
        <TableWrap>
          <table className="w-full min-w-[420px]">
            <thead><tr className="border-b border-[var(--border)]"><th className={thCls}>Item</th><th className={thCls}>Qty</th><th className={thCls}>Price</th><th className={thCls}>Line Total</th></tr></thead>
            <tbody>
              {sale.items.map((i) => (
                <tr key={i.id} className="border-b border-[var(--border)] last:border-0">
                  <td className={tdCls}>{i.productName} ({i.variantLabel})<span className="block text-xs text-[var(--dim)]">{i.sku} · cost {rs(i.unitCost)}</span></td>
                  <td className={tdCls}>{i.qty}</td><td className={tdCls}>{rs(i.unitPrice)}</td><td className={tdCls}>{rs(i.qty * i.unitPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p>Discount {rs(sale.discount)} · Delivery {rs(sale.deliveryFee)}</p>
        <p className="font-display text-base font-bold">Total {rs(sale.total)} · Paid {rs(sale.paidAmount)} · Due {rs(Math.max(0, sale.total - sale.paidAmount))}</p>
        {sale.notes && <p className="text-[var(--dim)]">{sale.notes}</p>}
        <button type="button" className={`${btnGold} w-full`} onClick={printInvoice}>Print / PDF Invoice</button>
      </div>
    </Modal>
  );
}

// ---------------- Purchases ----------------

export function PurchasesView() {
  const qc = useQueryClient();
  const purchases = useQuery({ queryKey: ["purchases"], queryFn: () => api.listPurchases({ limit: 150 }) });
  const [showNew, setShowNew] = useState(false);
  const [receiving, setReceiving] = useState<Purchase | null>(null);
  const [paying, setPaying] = useState<Purchase | null>(null);
  const [cancelling, setCancelling] = useState<Purchase | null>(null);

  const exportCsv = () => {
    const out: (string | number)[][] = [["Bill", "Date", "Supplier", "Status", "Total", "Paid", "Payable"]];
    for (const p of purchases.data?.purchases ?? [])
      out.push([p.billRef, dtime(p.createdAt), p.supplierName, p.status, p.total, p.paidAmount, p.total - p.paidAmount]);
    downloadFile("giftwala-purchase-register.csv", toCsv(out), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex gap-2">
            <button type="button" className={btnGhost} onClick={exportCsv}>Purchase Register CSV</button>
            <button type="button" className={btnGold} onClick={() => setShowNew(true)}>+ New Purchase Bill</button>
          </div>
        }
      >
        Purchases &amp; Supplier Bills
      </SectionTitle>
      {purchases.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {purchases.data && purchases.data.purchases.length === 0 && (
        <EmptyState title="Abhi koi purchase bill nahi" hint="Supplier bill banayein — Draft par stock nahi barhega. Maal aane par Receive karein, sirf received quantity stock mein jayegi (partial receive bhi chalega)." />
      )}
      {(purchases.data?.purchases ?? []).length > 0 && (
        <TableWrap>
          <table className="w-full min-w-[860px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                <th className={thCls}>Bill</th><th className={thCls}>Supplier</th><th className={thCls}>Items</th>
                <th className={thCls}>Total</th><th className={thCls}>Paid</th><th className={thCls}>Payable</th>
                <th className={thCls}>Status</th><th className={thCls}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(purchases.data?.purchases ?? []).map((p) => (
                <tr key={p.id} className="border-b border-[var(--border)] last:border-0">
                  <td className={tdCls}><span className="font-bold">{p.billRef}</span><span className="block text-xs text-[var(--dim)]">{dtime(p.createdAt)}</span></td>
                  <td className={tdCls}>{p.supplierName}</td>
                  <td className={tdCls}>{p.items.map((i) => `${i.sku} ×${i.qty} (recv ${i.receivedQty})`).join(", ")}</td>
                  <td className={tdCls}>{rs(p.total)}</td>
                  <td className={tdCls}>{rs(p.paidAmount)}</td>
                  <td className={tdCls}>{rs(Math.max(0, p.total - p.paidAmount))}</td>
                  <td className={tdCls}><StatusPill status={p.status} /></td>
                  <td className={tdCls}>
                    <div className="flex flex-wrap gap-1.5">
                      {!["received", "cancelled"].includes(p.status) && <button type="button" className={btnSmall} onClick={() => setReceiving(p)}>Receive Goods</button>}
                      {p.status !== "cancelled" && p.paidAmount < p.total && <button type="button" className={btnSmall} onClick={() => setPaying(p)}>Pay Supplier</button>}
                      {p.status !== "cancelled" && <button type="button" className={btnSmall} onClick={() => setCancelling(p)}>Cancel Bill</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {showNew && <NewPurchaseModal onClose={() => setShowNew(false)} onDone={() => { setShowNew(false); qc.invalidateQueries({ queryKey: ["purchases"] }); }} />}
      {receiving && <ReceiveModal purchase={receiving} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); qc.invalidateQueries({ queryKey: ["purchases"] }); qc.invalidateQueries({ queryKey: ["variants"] }); }} />}
      {paying && <PurchasePaymentModal purchase={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); qc.invalidateQueries({ queryKey: ["purchases"] }); }} />}
      {cancelling && <CancelPurchaseModal purchase={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); qc.invalidateQueries({ queryKey: ["purchases"] }); }} />}
    </div>
  );
}

function NewPurchaseModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const variants = useQuery({ queryKey: ["variants"], queryFn: () => api.listVariants({}) });
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: () => api.listSuppliers({}) });
  const [billRef, setBillRef] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [status, setStatus] = useState("draft");
  const [lines, setLines] = useState<{ variantId: number; qty: number; unitCost: number }[]>([]);
  const [discount, setDiscount] = useState("0");
  const [paidNow, setPaidNow] = useState("");
  const [method, setMethod] = useState("Bank / Wallet");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const vMap = useMemo(() => new Map((variants.data?.variants ?? []).map((v) => [v.id, v])), [variants.data]);
  const total = Math.max(0, lines.reduce((a, l) => a + l.qty * l.unitCost, 0) - Number(discount || 0));

  const mut = useMutation({
    mutationFn: async () => await api.createPurchase({
      billRef, supplierId: supplierId ? Number(supplierId) : null,
      supplierName: supplierId ? (suppliers.data?.suppliers.find((s) => s.id === Number(supplierId))?.name ?? supplierName) : supplierName,
      status: status as "draft" | "ordered", discount: Number(discount || 0),
      paymentMethod: method as "Cash" | "Bank / Wallet" | "Credit / Due",
      paidAmount: Number(paidNow || 0), notes, items: lines,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Bill save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!billRef.trim()) { setError("Bill number / reference lazmi hai."); return; }
    if (!supplierId && !supplierName.trim()) { setError("Supplier select karein ya naam likhein."); return; }
    if (lines.length === 0) { setError("Kam az kam ek item add karein."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title="New Purchase Bill" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bill no / reference *"><input {...FIELDS.createPurchase.billRef} aria-label="Bill reference" className={inputCls} value={billRef} onChange={(e) => setBillRef(e.target.value)} placeholder="SUP-2026-014" /></Field>
          <Field label="Status">
            <select aria-label="Bill status" className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="draft">Draft (stock nahi barhega)</option>
              <option value="ordered">Ordered</option>
            </select>
          </Field>
          <Field label="Supplier (saved)">
            <select aria-label="Saved supplier" className={inputCls} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">— naya naam neeche likhein —</option>
              {(suppliers.data?.suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Ya supplier ka naam"><input {...FIELDS.createPurchase.supplierName} aria-label="Supplier name" className={inputCls} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} disabled={!!supplierId} /></Field>
        </div>
        <VariantPicker variants={variants.data?.variants ?? []} label="Item add karein" onAdd={(v) => {
          setLines((arr) => {
            const found = arr.find((l) => l.variantId === v.id);
            if (found) return arr.map((l) => (l.variantId === v.id ? { ...l, qty: l.qty + 1 } : l));
            return [...arr, { variantId: v.id, qty: 1, unitCost: v.cost }];
          });
        }} />
        {lines.map((l) => {
          const v = vMap.get(l.variantId);
          return (
            <div key={l.variantId} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
              <span className="min-w-40 flex-1 text-sm text-[var(--text)]"><span className="font-semibold">{v?.sku}</span> — {v?.productName} ({v?.label})</span>
              <label className="text-xs text-[var(--dim)]">Qty <input {...FIELDS.createPurchase.items.qty} aria-label={`Qty ${v?.sku}`} type="number" className="w-16 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={l.qty} onChange={(e) => setLines((arr) => arr.map((x) => (x.variantId === l.variantId ? { ...x, qty: Number(e.target.value || 0) } : x)))} /></label>
              <label className="text-xs text-[var(--dim)]">Unit cost <input {...FIELDS.createPurchase.items.unitCost} aria-label={`Unit cost ${v?.sku}`} type="number" className="w-24 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={l.unitCost} onChange={(e) => setLines((arr) => arr.map((x) => (x.variantId === l.variantId ? { ...x, unitCost: Number(e.target.value || 0) } : x)))} /></label>
              <span className="text-sm font-semibold text-[var(--text)]">{rs(l.qty * l.unitCost)}</span>
              <button type="button" aria-label={`Remove ${v?.sku}`} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--bad)] hover:bg-[var(--bad-soft)]" onClick={() => setLines((arr) => arr.filter((x) => x.variantId !== l.variantId))}><X size={15} strokeWidth={2.2} aria-hidden="true" /></button>
            </div>
          );
        })}
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Discount (Rs)"><input {...FIELDS.createPurchase.discount} aria-label="Discount" className={inputCls} type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          <Field label="Abhi paid (Rs)"><input {...FIELDS.createPurchase.paidAmount} aria-label="Paid now" className={inputCls} type="number" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} /></Field>
          <Field label="Payment method">
            <select aria-label="Payment method" className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
              {["Cash", "Bank / Wallet", "Credit / Due"].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Notes"><input {...FIELDS.createPurchase.notes} aria-label="Notes" className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <div className="rounded-lg bg-[var(--gold-soft)] px-3 py-2 text-right font-display text-lg font-bold text-[var(--text)]">Bill Total {rs(total)}</div>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Purchase Bill</button>
      </form>
    </Modal>
  );
}

function ReceiveModal({ purchase, onClose, onDone }: { purchase: Purchase; onClose: () => void; onDone: () => void }) {
  const [qtys, setQtys] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.receivePurchase({
      purchaseId: purchase.id,
      lines: purchase.items.map((i) => ({ itemId: i.id, receiveQty: Number(qtys[i.id] || 0) })),
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Receive nahi ho saka."),
  });
  return (
    <Modal title={`Receive Goods — ${purchase.billRef}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">Sirf jo quantity asal mein aayi hai wahi likhein — baqi baad mein receive ho jayegi (partial receive). Sirf received quantity stock mein jayegi.</p>
      <form onSubmit={(ev) => { ev.preventDefault(); mut.mutate(); }} className="space-y-2">
        {purchase.items.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
            <span className="min-w-44 flex-1 text-sm text-[var(--text)]"><span className="font-semibold">{i.sku}</span> — {i.productName} ({i.variantLabel})<span className="block text-xs text-[var(--dim)]">Ordered {i.qty} · Received {i.receivedQty} · Baaqi {i.qty - i.receivedQty}</span></span>
            <label className="text-xs text-[var(--dim)]">Ab receive <input {...FIELDS.receivePurchase.lines.receiveQty} aria-label={`Receive qty ${i.sku}`} type="number" className="w-20 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={qtys[i.id] ?? ""} placeholder="0" onChange={(e) => setQtys((m) => ({ ...m, [i.id]: e.target.value }))} /></label>
            <button type="button" className={btnSmall} onClick={() => setQtys((m) => ({ ...m, [i.id]: String(i.qty - i.receivedQty) }))}>Full</button>
          </div>
        ))}
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Receive &amp; Stock Update</button>
      </form>
    </Modal>
  );
}

function PurchasePaymentModal({ purchase, onClose, onDone }: { purchase: Purchase; onClose: () => void; onDone: () => void }) {
  const due = Math.max(0, purchase.total - purchase.paidAmount);
  const [amount, setAmount] = useState(String(due));
  const [method, setMethod] = useState("Bank / Wallet");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.recordPayment({
      kind: "supplier_payment", amount: Number(amount || 0), method: method as "Cash" | "Bank / Wallet",
      partyName: purchase.supplierName, refLabel: purchase.billRef, purchaseId: purchase.id, notes: "Supplier bill payment",
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Payment save nahi ho saka."),
  });
  return (
    <Modal title={`Supplier Payment — ${purchase.billRef}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">{purchase.supplierName} · Total {rs(purchase.total)} · Paid {rs(purchase.paidAmount)} · <span className="font-bold text-[var(--bad)]">Payable {rs(due)}</span></p>
      <form onSubmit={(ev) => { ev.preventDefault(); if (Number(amount || 0) < 1) { setError("Amount likhein."); return; } mut.mutate(); }} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount (Rs) *"><input {...FIELDS.recordPayment.amount} aria-label="Payment amount" className={inputCls} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Method">
            <select aria-label="Payment method" className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
              {["Cash", "Bank / Wallet"].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Payment Record Karein</button>
      </form>
    </Modal>
  );
}

function CancelPurchaseModal({ purchase, onClose, onDone }: { purchase: Purchase; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.cancelPurchase({ id: purchase.id, reason }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Cancel nahi ho saka."),
  });
  return (
    <Modal title={`Cancel Bill — ${purchase.billRef}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">Jo stock receive ho chuka hai sirf wahi reverse hoga, aur cancellation audit log mein record hogi.</p>
      <form onSubmit={(ev) => { ev.preventDefault(); if (reason.trim().length < 3) { setError("Cancel ki wajah lazmi likhein."); return; } mut.mutate(); }} className="space-y-3">
        <Field label="Cancel ki wajah *"><input {...FIELDS.cancelPurchase.reason} aria-label="Cancel reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <FormError message={error} />
        <button type="submit" className="w-full rounded-lg bg-[var(--bad)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={mut.isPending}>Bill Cancel Karein</button>
      </form>
    </Modal>
  );
}
