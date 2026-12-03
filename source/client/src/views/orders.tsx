import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X, Printer, Tag } from "lucide-react";
import { api } from "../api";
import {
BarcodeSvg, EmptyState, FIELDS, Field, FormError, Modal, SectionTitle, StatusPill, TableWrap,
btnGhost, btnGold, btnSmall, dtime, inputCls, rs, tdCls, thCls,
type ReturnRec, type Shipment
} from "../ui";

type OrderStatus = "new" | "confirmed" | "packed" | "booked" | "in_transit" | "delivered" | "cancelled" | "returned";
const ORDER_FLOW: OrderStatus[] = ["new", "confirmed", "packed", "booked", "in_transit", "delivered"];

export function OrdersView() {
  const qc = useQueryClient();
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.listOrders({ limit: 150 }) });
  const shipmentsQ = useQuery({ queryKey: ["shipments"], queryFn: () => api.listShipments({ limit: 150 }) });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const [showNew, setShowNew] = useState(false);
  const [newSource, setNewSource] = useState("Website");
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [parcelFor, setParcelFor] = useState<{ id: number; externalId: string | null; customerName: string; codAmount: number } | null>(null);
  const parcelOrderIds = useMemo(
    () => new Set((shipmentsQ.data?.shipments ?? []).map((s) => s.orderId).filter((x): x is number => x !== null)),
    [shipmentsQ.data],
  );

  const statusMut = useMutation({
    mutationFn: async (args: { id: number; status: OrderStatus }) => await api.updateOrderStatus({ id: args.id, status: args.status }),
    onSuccess: () => { setError(null); qc.invalidateQueries({ queryKey: ["orders"] }); qc.invalidateQueries({ queryKey: ["variants"] }); qc.invalidateQueries({ queryKey: ["shipments"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Status change nahi ho saka."),
  });

  const syncMut = useMutation({
    mutationFn: async () => await api.syncShopifyOrders({}),
    onSuccess: (data) => {
      setSyncMsg(data.message);
      if (data.imported > 0) qc.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (e) => setSyncMsg(e instanceof Error ? e.message : "Sync nahi ho saka."),
  });

  const gwOrdersMut = useMutation({
    mutationFn: async () => await api.syncGiftwalaOrders({}),
    onSuccess: (data) => {
      setSyncMsg(data.message);
      if (data.imported > 0) qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => setSyncMsg(e instanceof Error ? e.message : "Orders sync nahi ho saka."),
  });

  const rows = (orders.data?.orders ?? []).filter((o) => filter === "all" || o.status === filter);
  const web = settings.data?.website;
  const shopifyReady = !!web?.shopifyDomain && !!web?.tokenHint;

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} disabled={gwOrdersMut.isPending} onClick={() => { setSyncMsg(null); gwOrdersMut.mutate(); }}>
              {gwOrdersMut.isPending ? "Orders sync ho rahe hain…" : "⟳ Sync Orders from Website"}
            </button>
            <button type="button" className={btnGhost} disabled={syncMut.isPending} onClick={() => { setSyncMsg(null); syncMut.mutate(); }}>
              {syncMut.isPending ? "Sync ho raha hai…" : "⟳ Sync Orders (Shopify)"}
            </button>
            <button type="button" className={btnGhost} onClick={() => { setNewSource("WhatsApp"); setShowNew(true); }}>💬 WhatsApp Order</button>
            <button type="button" className={btnGhost} onClick={() => { setNewSource("Instagram"); setShowNew(true); }}>📸 Instagram Order</button>
            <button type="button" className={btnGold} onClick={() => { setNewSource("Website"); setShowNew(true); }}>+ Import / New Order</button>
          </div>
        }
      >
        Website / WhatsApp Orders
      </SectionTitle>
      {web && (
        <div className="mb-2 space-y-0.5 text-xs font-semibold text-[var(--dim)]">
          <p>
            GiftWALA website: {web.storeUrl
              ? <span className="text-[var(--good)]">● Connected — products live sync Products page se hota hai (Sync from GiftWALA Website)</span>
              : <span className="text-[var(--bad)]">● Not Connected — Settings → Website Connection mein Store URL save karein</span>}
          </p>
          <p>
            Website orders: {web.giftwala.ordersStatus === "connected"
              ? <span className="text-[var(--good)]">● Orders Connected — admin token test pass hai. Upar "Sync Orders from Website" button se naye website orders import karein; pehle import hue orders dobara nahi aayenge</span>
              : web.giftwala.ordersStatus === "rejected"
                ? <span className="text-[var(--warn)]">● Manual Mode — admin token save hai lekin website ne accept nahi kiya. Settings → Website Connection mein token check karke Test GiftWALA Connection dobara dabayein; tab tak orders yahan haath se add karein</span>
                : web.giftwala.ordersStatus === "saved"
                  ? <span className="text-[var(--warn)]">● Admin token save hai, orders ka test baqi hai — Settings → Website Connection mein Test GiftWALA Connection dabayein; test pass ho jaye tab hi orders sync honge</span>
                  : <span className="text-[var(--warn)]">● Manual Mode — giftwalapk.store Shopify nahi hai; is ke orders wali API admin login maangti hai. Orders automatic lane ke liye Settings → Website Connection mein GiftWALA Admin Token chahiye — tab tak orders yahan haath se add karein</span>}
          </p>
          {shopifyReady && <p>Shopify: <span className="text-[var(--good)]">● Connected — upar Sync Orders (Shopify) button se Shopify orders import karein</span></p>}
          <p>Parcels: order <b>Packed</b> hote hi us ka parcel Courier Desk mein khud ban jata hai — ya Confirmed/Packed order par "Create Parcel" dabayein. Order ka status badlega to parcel ka status bhi saath badlega.</p>
        </div>
      )}
      {syncMsg && <p className="mb-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm font-medium text-[var(--text)]">{syncMsg}</p>}
      <div className="mb-3 flex flex-wrap gap-2">
        {["all", ...ORDER_FLOW, "cancelled", "returned"].map((f) => (
          <button key={f} type="button" className={filter === f ? "rounded-lg bg-[var(--text)] px-3 py-1.5 text-xs font-bold text-[var(--bg)]" : "rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)]"} onClick={() => setFilter(f)}>
            {f === "all" ? "Sab" : f.replace(/_/g, " ")}
          </button>
        ))}
      </div>
      <FormError message={error} />
      {orders.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {orders.data && rows.length === 0 && (
        <EmptyState title="Abhi koi order nahi" hint="Upar 'Sync Orders from Website' button se giftwalapk.store ke orders import karein — jo order pehle import ho chuka hai woh dobara nahi aayega. Confirm karne par stock reserve hoga, delivery par issue hoga." />
      )}
      <div className="space-y-3">
        {rows.map((o) => {
          const idx = ORDER_FLOW.indexOf(o.status as OrderStatus);
          const next = idx >= 0 && idx < ORDER_FLOW.length - 1 ? ORDER_FLOW[idx + 1] : undefined;
          return (
            <div key={o.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-display text-base font-bold text-[var(--text)]">
                    {o.externalId || `ORD-${o.id}`} <span className="ml-1 text-xs font-semibold text-[var(--dim)]">{o.source}</span>
                  </p>
                  <p className="text-sm text-[var(--text)]">{o.customerName}{o.phone ? ` · ${o.phone}` : ""}{o.city ? ` · ${o.city}` : ""}</p>
                  {o.address && <p className="text-xs text-[var(--dim)]">{o.address}</p>}
                  <p className="mt-1 text-xs text-[var(--dim)]">{dtime(o.createdAt)}{o.packedBy ? ` · Packed by ${o.packedBy}` : ""}</p>
                </div>
                <div className="text-right">
                  <StatusPill status={o.status} />
                  <p className="mt-1 text-sm font-bold text-[var(--text)]">COD {rs(o.codAmount)}</p>
                  <p className="text-xs text-[var(--dim)]">Items {rs(o.itemsTotal)} + Delivery {rs(o.deliveryFee)}</p>
                </div>
              </div>
              <ul className="mt-2 list-inside list-disc text-sm text-[var(--text)]">
                {o.items.map((i) => <li key={i.id}>{i.itemName} {i.sku ? `(${i.sku})` : ""} × {i.qty} — {rs(i.qty * i.unitPrice)}</li>)}
              </ul>
              {o.notes && <p className="mt-1 text-xs text-[var(--dim)]">{o.notes}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {o.phone && (
                  <a
                    className={btnGhost}
                    href={whatsappStatusLink(o, settings.data?.storeName ?? "GiftWALA")}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`WhatsApp par status bhejein — ${o.externalId || `ORD-${o.id}`}`}
                  >
                    💬 WhatsApp Status
                  </a>
                )}
              {["confirmed", "packed", "booked", "in_transit"].includes(o.status) && (
                parcelOrderIds.has(o.id)
                  ? <span className="inline-flex items-center rounded-lg bg-[var(--good-soft)] px-3 py-2 text-xs font-bold text-[var(--good)]">🚚 Parcel Courier Desk mein hai</span>
                  : <button type="button" className={btnGhost} onClick={() => setParcelFor(o)}>📦 Create Parcel</button>
              )}
              {!["delivered", "cancelled", "returned"].includes(o.status) && (
                <>
                  {next && (
                    <button type="button" className={btnGold} disabled={statusMut.isPending} onClick={() => statusMut.mutate({ id: o.id, status: next })}>
                      {next === "confirmed" ? "Confirm (stock reserve)" : next === "packed" ? "Mark Packed" : next === "booked" ? "Mark Booked" : next === "in_transit" ? "Mark In Transit" : "Mark Delivered (stock issue)"}
                    </button>
                  )}
                  <button type="button" className={btnGhost} disabled={statusMut.isPending} onClick={() => statusMut.mutate({ id: o.id, status: "cancelled" })}>Cancel Order</button>
                  {["booked", "in_transit"].includes(o.status) && (
                    <button type="button" className={btnGhost} disabled={statusMut.isPending} onClick={() => statusMut.mutate({ id: o.id, status: "returned" })}>Mark Returned</button>
                  )}
                </>
              )}
              </div>
            </div>
          );
        })}
      </div>
      {showNew && <NewOrderModal initialSource={newSource} onClose={() => setShowNew(false)} onDone={() => { setShowNew(false); qc.invalidateQueries({ queryKey: ["orders"] }); }} />}
      {parcelFor && (
        <CreateParcelModal
          order={parcelFor}
          onClose={() => setParcelFor(null)}
          onDone={() => { setParcelFor(null); qc.invalidateQueries({ queryKey: ["shipments"] }); qc.invalidateQueries({ queryKey: ["orders"] }); }}
        />
      )}
    </div>
  );
}

function CreateParcelModal({ order, onClose, onDone }: { order: { id: number; externalId: string | null; customerName: string; codAmount: number }; onClose: () => void; onDone: () => void }) {
  const profiles = useQuery({ queryKey: ["courierProfiles"], queryFn: () => api.listCourierProfiles({}) });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const [courierChoice, setCourierChoice] = useState<string | null>(null);
  const [customCourier, setCustomCourier] = useState("");
  const [awb, setAwb] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [fee, setFee] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const activeProfiles = (profiles.data?.profiles ?? []).filter((p) => p.active);
  const defaultCourier = settings.data?.defaultCourier ?? "";
  const defaultChoice = activeProfiles.some((p) => p.name === defaultCourier)
    ? defaultCourier
    : (activeProfiles[0]?.name ?? "__custom__");
  const choice = courierChoice ?? defaultChoice;
  const courierValue = choice === "__custom__" ? customCourier.trim() : choice;

  const mut = useMutation({
    mutationFn: async () => await api.createParcelFromOrder({
      orderId: order.id, courierName: courierValue, awb: awb.trim(),
      weightKg: weightKg.trim(), courierFee: Number(fee || 0),
    }),
    onSuccess: (data) => { setDoneMsg(data.message); },
    onError: (e) => setError(e instanceof Error ? e.message : "Parcel nahi ban saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={`Create Parcel — ${order.externalId || `ORD-${order.id}`}`} onClose={onClose}>
      {doneMsg ? (
        <div className="space-y-3">
          <p className="rounded-lg bg-[var(--good-soft)] px-3 py-2 text-sm font-semibold text-[var(--text)]">✅ {doneMsg}</p>
          <button type="button" className={`${btnGold} w-full`} onClick={onDone}>Theek Hai — Courier Desk Mein Dekhein</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <p className="text-sm text-[var(--dim)]">
            {order.customerName} · COD <b className="text-[var(--text)]">{rs(order.codAmount)}</b> — parcel Courier Desk mein is order se link ho kar banega. Aik order ka aik hi parcel banta hai.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Courier (profiles se)">
              <select aria-label="Courier select karein" className={inputCls} value={choice} onChange={(e) => setCourierChoice(e.target.value)}>
                {activeProfiles.map((p) => <option key={p.id} value={p.name}>{p.name}{p.isDefault ? " (Default)" : ""}</option>)}
                <option value="__custom__">Apna naam likhein (custom)…</option>
              </select>
            </Field>
            {choice === "__custom__" && (
              <Field label="Custom courier ka naam"><input {...FIELDS.createParcelFromOrder.courierName} aria-label="Custom courier name" className={inputCls} value={customCourier} onChange={(e) => setCustomCourier(e.target.value)} placeholder="e.g. BlueEx" /></Field>
            )}
            <Field label="AWB / Tracking ID (khali = khud banega)"><input {...FIELDS.createParcelFromOrder.awb} aria-label="AWB" className={inputCls} value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="GW-PARCEL-…" /></Field>
            <Field label="Weight (kg)"><input {...FIELDS.createParcelFromOrder.weightKg} aria-label="Weight" className={inputCls} value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="0.5" /></Field>
            <Field label="Courier fee (Rs)"><input {...FIELDS.createParcelFromOrder.courierFee} aria-label="Courier fee" className={inputCls} type="number" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
          </div>
          <FormError message={error} />
          <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>{mut.isPending ? "Parcel ban raha hai…" : "Parcel Banayein"}</button>
        </form>
      )}
    </Modal>
  );
}

type OrderLike = { externalId: string | null; id: number; customerName: string; phone: string; status: string; codAmount: number };

function whatsappStatusLink(o: OrderLike, storeName: string): string {
  let digits = o.phone.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `92${digits.slice(1)}`;
  const ref = o.externalId || `ORD-${o.id}`;
  const statusText: Record<string, string> = {
    new: "receive ho gaya hai aur confirm ho raha hai",
    confirmed: "confirm ho gaya hai",
    packed: "pack ho gaya hai",
    booked: "courier ke paas book ho gaya hai",
    in_transit: "raste mein hai (in transit)",
    delivered: "deliver ho gaya hai — shukriya!",
    cancelled: "cancel ho gaya hai",
    returned: "return ho gaya hai",
  };
  const msg = `Assalam o Alaikum ${o.customerName}, ${storeName} se update: aap ka order ${ref} ${statusText[o.status] ?? o.status}. COD amount: Rs ${o.codAmount.toLocaleString("en-PK")}. Koi sawal ho to is number par reply karein. Shukriya!`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

function NewOrderModal({ initialSource = "Shopify", onClose, onDone }: { initialSource?: string; onClose: () => void; onDone: () => void }) {
  const variants = useQuery({ queryKey: ["variants"], queryFn: () => api.listVariants({}) });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const charges = useQuery({ queryKey: ["deliveryCharges"], queryFn: () => api.listDeliveryCharges({}) });
  const [externalId, setExternalId] = useState("");
  const [source, setSource] = useState(initialSource);
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [deliveryFee, setDeliveryFee] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<{ variantId: number | null; itemName: string; qty: number; unitPrice: number }[]>([]);
  const [freeName, setFreeName] = useState("");
  const [freePrice, setFreePrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const cityCharge = useMemo(
    () => (charges.data?.charges ?? []).find((c) => c.city.trim().toLowerCase() === city.trim().toLowerCase()),
    [charges.data, city],
  );
  const itemsTotal = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  const autoFee = cityCharge ? (cityCharge.freeAbove > 0 && itemsTotal >= cityCharge.freeAbove ? 0 : cityCharge.fee) : null;
  const fee = deliveryFee === null ? (autoFee ?? settings.data?.defaultDeliveryFee ?? 300) : Number(deliveryFee || 0);

  const mut = useMutation({
    mutationFn: async () => await api.createOrder({
      externalId, source: source as "Shopify" | "Website" | "Manual" | "WhatsApp" | "Instagram" | "Phone",
      customerName, phone, city, address, deliveryFee: fee, notes,
      items: lines.map((l) => ({ variantId: l.variantId, itemName: l.itemName, qty: l.qty, unitPrice: l.unitPrice })),
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Order save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!customerName.trim()) { setError("Customer name lazmi hai."); return; }
    if (lines.length === 0) { setError("Kam az kam ek item add karein."); return; }
    setError(null);
    mut.mutate();
  };
  const vMap = useMemo(() => new Map((variants.data?.variants ?? []).map((v) => [v.id, v])), [variants.data]);
  return (
    <Modal title={source === "WhatsApp" ? "💬 New WhatsApp Order" : source === "Instagram" ? "📸 New Instagram Order" : "Import / New Website Order"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Shopify / external order ID"><input {...FIELDS.createOrder.externalId} aria-label="External order ID" className={inputCls} value={externalId} onChange={(e) => setExternalId(e.target.value)} placeholder="#1042 (duplicate reject hoga)" /></Field>
          <Field label="Source">
            <select aria-label="Order source" className={inputCls} value={source} onChange={(e) => setSource(e.target.value)}>
              {["Shopify", "Website", "Manual", "WhatsApp", "Instagram", "Phone"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Customer name *"><input {...FIELDS.createOrder.customerName} aria-label="Customer name" className={inputCls} value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></Field>
          <Field label="Phone (WhatsApp)"><input {...FIELDS.createOrder.phone} aria-label="Phone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="03xx-xxxxxxx" /></Field>
          <Field label="City"><input {...FIELDS.createOrder.city} aria-label="City" className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Lahore — city likhte hi us city ki delivery fee khud lag jayegi" /></Field>
          <Field label="Delivery fee (Rs)"><input {...FIELDS.createOrder.deliveryFee} aria-label="Delivery fee" className={inputCls} type="number" value={deliveryFee === null ? (autoFee ?? settings.data?.defaultDeliveryFee ?? 300) : deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} /></Field>
        </div>
        {cityCharge && deliveryFee === null && (
          <p className="text-xs font-semibold text-[var(--good)]">
            {autoFee === 0
              ? `🎉 ${cityCharge.city} ke liye is order par FREE delivery (Rs ${cityCharge.freeAbove.toLocaleString("en-PK")} se zyada ki khareed par).`
              : `${cityCharge.city} ki delivery fee ${rs(cityCharge.fee)} auto lag gayi (Settings → City Delivery Charges).`}
          </p>
        )}
        <Field label="Complete address"><textarea {...FIELDS.createOrder.address} aria-label="Address" className={inputCls} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field label="Catalog se item add karein">
          <select aria-label="Catalog item" className={inputCls} value="" onChange={(e) => {
            const v = vMap.get(Number(e.target.value));
            if (v) setLines((arr) => [...arr, { variantId: v.id, itemName: `${v.productName} — ${v.label}`, qty: 1, unitPrice: v.salePrice > 0 ? v.salePrice : v.price }]);
          }}>
            <option value="">— variant select karein —</option>
            {(variants.data?.variants ?? []).filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.sku} — {v.productName} ({v.label}) · avail {v.available}</option>)}
          </select>
        </Field>
        <div className="flex gap-2">
          <input aria-label="Free item name" className={inputCls} placeholder="Ya free-text item (baghair SKU)" value={freeName} onChange={(e) => setFreeName(e.target.value)} />
          <input aria-label="Free item price" className={`${inputCls} max-w-28`} type="number" min={0} placeholder="Price" value={freePrice} onChange={(e) => setFreePrice(e.target.value)} />
          <button type="button" className={btnGhost} onClick={() => { if (freeName.trim()) { setLines((arr) => [...arr, { variantId: null, itemName: freeName, qty: 1, unitPrice: Number(freePrice || 0) }]); setFreeName(""); setFreePrice(""); } }}>Add</button>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
            <span className="min-w-40 flex-1 text-sm text-[var(--text)]">{l.itemName}</span>
            <label className="text-xs text-[var(--dim)]">Qty <input {...FIELDS.createOrder.items.qty} aria-label={`Qty line ${i + 1}`} type="number" className="w-16 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={l.qty} onChange={(e) => setLines((arr) => arr.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value || 0) } : x)))} /></label>
            <label className="text-xs text-[var(--dim)]">Price <input {...FIELDS.createOrder.items.unitPrice} aria-label={`Price line ${i + 1}`} type="number" className="w-24 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={l.unitPrice} onChange={(e) => setLines((arr) => arr.map((x, j) => (j === i ? { ...x, unitPrice: Number(e.target.value || 0) } : x)))} /></label>
            <span className="text-sm font-semibold text-[var(--text)]">{rs(l.qty * l.unitPrice)}</span>
            <button type="button" aria-label={`Remove line ${i + 1}`} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--bad)] hover:bg-[var(--bad-soft)]" onClick={() => setLines((arr) => arr.filter((_, j) => j !== i))}><X size={15} strokeWidth={2.2} aria-hidden="true" /></button>
          </div>
        ))}
        <Field label="Notes"><input {...FIELDS.createOrder.notes} aria-label="Notes" className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Landmark, fragile, special instructions…" /></Field>
        <div className="rounded-lg bg-[var(--gold-soft)] px-3 py-2 text-right font-display text-lg font-bold text-[var(--text)]">COD Total {rs(itemsTotal + fee)}</div>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Order Save Karein</button>
      </form>
    </Modal>
  );
}

// ---------------- Courier ----------------

const SHIP_FLOW = ["booked", "picked_up", "in_transit", "out_for_delivery", "delivered"] as const;

export function CourierView() {
  const qc = useQueryClient();
  const shipments = useQuery({ queryKey: ["shipments"], queryFn: () => api.listShipments({ limit: 150 }) });
  const [showNew, setShowNew] = useState(false);
  const [settling, setSettling] = useState<Shipment | null>(null);
  const [labelFor, setLabelFor] = useState<Shipment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [syncResults, setSyncResults] = useState<{ courier: string; status: string; message: string }[] | null>(null);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);

  const statusMut = useMutation({
    mutationFn: async (args: { id: number; status: Shipment["status"] }) => await api.updateShipmentStatus({ id: args.id, status: args.status as (typeof SHIP_FLOW)[number] | "returned" | "failed" }),
    onSuccess: () => { setError(null); qc.invalidateQueries({ queryKey: ["shipments"] }); qc.invalidateQueries({ queryKey: ["orders"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Status change nahi ho saka."),
  });

  const syncMut = useMutation({
    mutationFn: async () => await api.syncCourierParcels({}),
    onSuccess: (data) => {
      setSyncResults(data.results);
      setSyncSummary(data.profilesChecked === 0 ? data.message : `Sync complete — ${data.imported} naye parcels aaye, ${data.skipped} duplicate skip hue (${data.profilesChecked} courier profiles check hue).`);
      if (data.imported > 0) qc.invalidateQueries({ queryKey: ["shipments"] });
    },
    onError: (e) => { setSyncResults(null); setSyncSummary(e instanceof Error ? e.message : "Courier sync nahi ho saka."); },
  });

  const t = shipments.data?.totals;
  const allShipments = shipments.data?.shipments ?? [];
  const visibleShipments = allShipments.filter((s) =>
    (sourceFilter === "all" || s.source === sourceFilter) && (statusFilter === "all" || s.status === statusFilter));
  return (
    <div>
      <SectionTitle
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} disabled={syncMut.isPending} onClick={() => { setSyncResults(null); setSyncSummary(null); syncMut.mutate(); }}>
              {syncMut.isPending ? "Parcels sync ho rahe hain…" : "⟳ Sync Parcels from Courier"}
            </button>
            <button type="button" className={btnGold} onClick={() => setShowNew(true)}>+ Book Shipment (Manual)</button>
          </div>
        }
      >
        Courier Desk — Saare Parcels
      </SectionTitle>
      <p className="mb-3 text-xs font-semibold text-[var(--dim)]">
        Yahan har parcel aik hi list mein nazar aata hai: website orders se bane parcels (Packed order par khud, ya Create Parcel se), courier ki API se aaye parcels (Sync Parcels from Courier — PostEx waghera), aur haath se book kiye gaye parcels.
      </p>
      {syncSummary && <p className="mb-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm font-medium text-[var(--text)]">{syncSummary}</p>}
      {syncResults && syncResults.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {syncResults.map((r) => (
            <li key={r.courier} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
              <b>{r.courier}</b> — {r.message}
            </li>
          ))}
        </ul>
      )}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold tracking-widest text-[var(--dim)]">SOURCE</span>
        {[
          { id: "all", label: "Sab Sources" },
          { id: "Website", label: "🌐 Website Orders" },
          { id: "Courier API", label: "🚚 Courier API" },
          { id: "Manual", label: "✍️ Manual" },
        ].map((f) => (
          <button key={f.id} type="button" className={sourceFilter === f.id ? "rounded-lg bg-[var(--text)] px-3 py-1.5 text-xs font-bold text-[var(--bg)]" : "rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)]"} onClick={() => setSourceFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold tracking-widest text-[var(--dim)]">STATUS</span>
        {["all", ...SHIP_FLOW, "returned", "failed"].map((f) => (
          <button key={f} type="button" className={statusFilter === f ? "rounded-lg bg-[var(--text)] px-3 py-1.5 text-xs font-bold text-[var(--bg)]" : "rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)]"} onClick={() => setStatusFilter(f)}>
            {f === "all" ? "Sab" : f.replace(/_/g, " ")}
          </button>
        ))}
      </div>
      {t && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "COD Expected", value: rs(t.expected) },
            { label: "COD Received", value: rs(t.received) },
            { label: "COD Difference (pending)", value: rs(t.difference) },
            { label: "Courier Fees", value: rs(t.fees) },
          ].map((c) => (
            <div key={c.label} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
              <p className="text-xs font-semibold tracking-wide text-[var(--dim)]">{c.label}</p>
              <p className="font-display mt-1 text-xl font-bold text-[var(--text)]">{c.value}</p>
            </div>
          ))}
        </div>
      )}
      <FormError message={error} />
      {shipments.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {shipments.data && allShipments.length === 0 && (
        <EmptyState title="Abhi koi parcel nahi" hint="Parcel yahan teen tareeqon se aayega: 1) Website Orders mein order Packed karein — parcel khud ban jayega, 2) upar 'Sync Parcels from Courier' dabayein — saved courier profiles (PostEx waghera) ki API se parcels aa jayenge, 3) '+ Book Shipment (Manual)' se haath se booking karein. COD settlement aane par received amount reconcile karein." />
      )}
      {shipments.data && allShipments.length > 0 && visibleShipments.length === 0 && (
        <EmptyState title="Is filter mein koi parcel nahi" hint="Source ya Status filter badal kar dekhein — 'Sab Sources' aur 'Sab' status par saare parcels nazar aayenge." />
      )}
      {visibleShipments.length > 0 && (
        <TableWrap>
          <table className="w-full min-w-[960px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                <th className={thCls}>AWB</th><th className={thCls}>Courier</th><th className={thCls}>Source</th><th className={thCls}>Order / Customer</th>
                <th className={thCls}>COD Expected</th><th className={thCls}>Received</th><th className={thCls}>Difference</th>
                <th className={thCls}>Status</th><th className={thCls}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleShipments.map((s) => {
                const idx = SHIP_FLOW.indexOf(s.status as (typeof SHIP_FLOW)[number]);
                const next = idx >= 0 && idx < SHIP_FLOW.length - 1 ? SHIP_FLOW[idx + 1] : undefined;
                return (
                  <tr key={s.id} className="border-b border-[var(--border)] last:border-0">
                    <td className={tdCls}><span className="font-bold">{s.awb}</span><span className="block text-xs text-[var(--dim)]">{dtime(s.createdAt)}</span></td>
                    <td className={tdCls}>{s.courierName}</td>
                    <td className={tdCls}>
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${s.source === "Website" ? "bg-[var(--info-soft)] text-[var(--info)]" : s.source === "Courier API" ? "bg-[var(--good-soft)] text-[var(--good)]" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
                        {s.source === "Website" ? "🌐 Website" : s.source === "Courier API" ? "🚚 Courier API" : "✍️ Manual"}
                      </span>
                    </td>
                    <td className={tdCls}>{s.orderRef || "—"}<span className="block text-xs text-[var(--dim)]">{s.customerName}</span></td>
                    <td className={tdCls}>{rs(s.codExpected)}</td>
                    <td className={tdCls}>{rs(s.codReceived)}</td>
                    <td className={tdCls}><span className={s.difference > 0 ? "font-semibold text-[var(--warn)]" : "text-[var(--good)]"}>{rs(s.difference)}</span></td>
                    <td className={tdCls}><StatusPill status={s.status} /></td>
                    <td className={tdCls}>
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" className={btnSmall} onClick={() => setLabelFor(s)}><Tag size={13} strokeWidth={2} aria-hidden="true" /> Label</button>
                        {next && <button type="button" className={btnSmall} disabled={statusMut.isPending} onClick={() => statusMut.mutate({ id: s.id, status: next })}>{next.replace(/_/g, " ")}</button>}
                        {s.difference > 0 && s.status === "delivered" && <button type="button" className={btnSmall} onClick={() => setSettling(s)}>COD Settlement</button>}
                        {!["delivered", "returned", "failed"].includes(s.status) && <button type="button" className={btnSmall} disabled={statusMut.isPending} onClick={() => statusMut.mutate({ id: s.id, status: "returned" })}>Returned</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {showNew && <NewShipmentModal onClose={() => setShowNew(false)} onDone={() => { setShowNew(false); qc.invalidateQueries({ queryKey: ["shipments"] }); qc.invalidateQueries({ queryKey: ["orders"] }); }} />}
      {settling && <SettlementModal shipment={settling} onClose={() => setSettling(null)} onDone={() => { setSettling(null); qc.invalidateQueries({ queryKey: ["shipments"] }); }} />}
      {labelFor && <ShippingLabelModal shipment={labelFor} onClose={() => setLabelFor(null)} />}
    </div>
  );
}

function ShippingLabelModal({ shipment, onClose }: { shipment: Shipment; onClose: () => void }) {
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.listOrders({ limit: 150 }) });
  const storeName = settings.data?.storeName ?? "GiftWALA";
  const order = shipment.orderId ? (orders.data?.orders ?? []).find((o) => o.id === shipment.orderId) : undefined;
  return (
    <Modal title={`Parcel Label — ${shipment.awb}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-[var(--dim)]">Yeh label print kar ke parcel par lagayein — courier, AWB barcode, customer ka naam/address aur COD amount is par hai. Print mein sirf label aayega.</p>
        <div id="print-sheet" className="rounded-lg bg-white p-3">
          <div className="mx-auto max-w-md border-2 border-black bg-white p-4 text-black">
            <div className="flex items-start justify-between gap-3 border-b-2 border-black pb-2">
              <div>
                <p className="text-lg font-extrabold leading-tight">{storeName}</p>
                <p className="text-xs text-neutral-600">From: {storeName}</p>
              </div>
              <p className="text-right text-base font-extrabold uppercase">{shipment.courierName}</p>
            </div>
            <div className="flex flex-col items-center py-3">
              <BarcodeSvg value={shipment.awb} height={56} />
              <p className="mt-1 text-sm font-bold tracking-[0.2em]">{shipment.awb}</p>
            </div>
            <div className="border-t border-neutral-300 pt-2 text-sm">
              <p className="text-xs font-bold uppercase tracking-widest text-neutral-500">Deliver to</p>
              <p className="text-base font-bold">{shipment.customerName || order?.customerName || "—"}</p>
              {order?.address && <p>{order.address}</p>}
              {order?.city && <p className="font-semibold">{order.city}</p>}
              {order?.phone && <p>Phone: {order.phone}</p>}
              {shipment.orderRef && <p className="text-xs text-neutral-600">Order: {shipment.orderRef}</p>}
              {shipment.weightKg && <p className="text-xs text-neutral-600">Weight: {shipment.weightKg} kg</p>}
            </div>
            <div className="mt-3 flex items-center justify-between border-t-2 border-black pt-2">
              <p className="text-xs font-bold uppercase tracking-widest text-neutral-500">COD — Cash on Delivery</p>
              <p className="text-xl font-extrabold">{rs(shipment.codExpected)}</p>
            </div>
          </div>
        </div>
        <button type="button" className={`${btnGold} w-full`} onClick={() => window.print()}>
          <Printer size={16} strokeWidth={2} aria-hidden="true" /> Label Print Karein
        </button>
      </div>
    </Modal>
  );
}

function NewShipmentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.listOrders({ limit: 150 }) });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const profiles = useQuery({ queryKey: ["courierProfiles"], queryFn: () => api.listCourierProfiles({}) });
  const [orderId, setOrderId] = useState("");
  const [courierChoice, setCourierChoice] = useState<string | null>(null);
  const [customCourier, setCustomCourier] = useState("");
  const [awb, setAwb] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [fee, setFee] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const order = (orders.data?.orders ?? []).find((o) => o.id === Number(orderId));

  const activeProfiles = (profiles.data?.profiles ?? []).filter((p) => p.active);
  const defaultCourier = settings.data?.defaultCourier ?? "";
  const defaultChoice = activeProfiles.some((p) => p.name === defaultCourier)
    ? defaultCourier
    : (activeProfiles[0]?.name ?? "__custom__");
  const choice = courierChoice ?? defaultChoice;
  const courierValue = choice === "__custom__" ? customCourier : choice;

  const mut = useMutation({
    mutationFn: async () => await api.createShipment({
      orderId: orderId ? Number(orderId) : null,
      orderRef: order ? (order.externalId || `ORD-${order.id}`) : "",
      customerName: order?.customerName ?? "",
      courierName: courierValue,
      awb, weightKg, codExpected: order?.codAmount ?? 0, courierFee: Number(fee || 0), notes,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Booking save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!courierValue.trim()) { setError("Courier lazmi hai — profile select karein ya custom naam likhein."); return; }
    if (!awb.trim()) { setError("AWB / tracking ID lazmi hai."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title="Book Shipment — Manual" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Order select karein (packed/confirmed)">
          <select aria-label="Order" className={inputCls} value={orderId} onChange={(e) => setOrderId(e.target.value)}>
            <option value="">— baghair order ke bhi booking ho sakti hai —</option>
            {(orders.data?.orders ?? []).filter((o) => !["delivered", "cancelled", "returned"].includes(o.status)).map((o) => (
              <option key={o.id} value={o.id}>{o.externalId || `ORD-${o.id}`} — {o.customerName} · COD {rs(o.codAmount)} · {o.status}</option>
            ))}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Courier * (profiles se choose karein)">
            <select aria-label="Courier select karein" className={inputCls} value={choice} onChange={(e) => setCourierChoice(e.target.value)}>
              {activeProfiles.map((p) => <option key={p.id} value={p.name}>{p.name}{p.isDefault ? " (Default)" : ""}</option>)}
              <option value="__custom__">Apna naam likhein (custom)…</option>
            </select>
          </Field>
          {choice === "__custom__" && (
            <Field label="Custom courier ka naam *"><input {...FIELDS.createShipment.courierName} aria-label="Custom courier name" className={inputCls} value={customCourier} onChange={(e) => setCustomCourier(e.target.value)} placeholder="e.g. BlueEx" /></Field>
          )}
          <Field label="AWB / Tracking ID *"><input {...FIELDS.createShipment.awb} aria-label="AWB" className={inputCls} value={awb} onChange={(e) => setAwb(e.target.value)} /></Field>
          <Field label="Weight (kg)"><input {...FIELDS.createShipment.weightKg} aria-label="Weight" className={inputCls} value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="0.5" /></Field>
          <Field label="Courier fee (Rs)"><input {...FIELDS.createShipment.courierFee} aria-label="Courier fee" className={inputCls} type="number" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
        </div>
        {order && <p className="rounded-lg bg-[var(--gold-soft)] px-3 py-2 text-sm text-[var(--text)]">COD expected is order se: <b>{rs(order.codAmount)}</b> — {order.customerName}, {order.city}</p>}
        <Field label="Notes"><input {...FIELDS.createShipment.notes} aria-label="Notes" className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Fragile, handle with care…" /></Field>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Booking Save Karein</button>
      </form>
    </Modal>
  );
}

function SettlementModal({ shipment, onClose, onDone }: { shipment: Shipment; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(Math.max(0, shipment.difference)));
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.recordPayment({
      kind: "cod_settlement", amount: Number(amount || 0), method: "Bank / Wallet",
      partyName: shipment.courierName, refLabel: shipment.awb, shipmentId: shipment.id,
      notes: `COD settlement — ${shipment.orderRef}`,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Settlement save nahi ho saka."),
  });
  return (
    <Modal title={`COD Settlement — ${shipment.awb}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">{shipment.courierName} · Expected {rs(shipment.codExpected)} · Received {rs(shipment.codReceived)} · <span className="font-bold text-[var(--warn)]">Difference {rs(shipment.difference)}</span> (courier fee / deduction alag se check karein)</p>
      <form onSubmit={(ev) => { ev.preventDefault(); if (Number(amount || 0) < 1) { setError("Amount likhein."); return; } mut.mutate(); }} className="space-y-3">
        <Field label="Courier se received amount (Rs) *"><input {...FIELDS.recordPayment.amount} aria-label="Settlement amount" className={inputCls} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Settlement Record Karein</button>
      </form>
    </Modal>
  );
}

// ---------------- Returns ----------------

export function ReturnsView() {
  const qc = useQueryClient();
  const returns = useQuery({ queryKey: ["returns"], queryFn: () => api.listReturns({ limit: 150 }) });
  const [showNew, setShowNew] = useState(false);
  const [inspecting, setInspecting] = useState<ReturnRec | null>(null);

  return (
    <div>
      <SectionTitle action={<button type="button" className={btnGold} onClick={() => setShowNew(true)}>+ New Return</button>}>
        Returns, Refunds &amp; Exchanges
      </SectionTitle>
      {returns.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {returns.data && returns.data.returns.length === 0 && (
        <EmptyState title="Abhi koi return nahi" hint="Return hamesha original invoice/order se link hoga. Inspection se pehle stock wapas nahi aayega — inspected sellable item hi available stock mein jayega, damaged item damaged bucket mein." />
      )}
      <div className="space-y-3">
        {(returns.data?.returns ?? []).map((r) => (
          <div key={r.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-display text-base font-bold text-[var(--text)]">{r.refLabel} <span className="text-xs font-semibold text-[var(--dim)]">({r.refType === "sale" ? "Invoice" : "Order"})</span></p>
                <p className="text-sm text-[var(--text)]">{r.customerName} · {r.reason}</p>
                <p className="text-xs text-[var(--dim)]">{dtime(r.createdAt)} · Resolution: {r.resolution.replace(/_/g, " ")}{r.refundAmount > 0 ? ` · Refund ${rs(r.refundAmount)}` : ""}</p>
              </div>
              <StatusPill status={r.status} />
            </div>
            <ul className="mt-2 list-inside list-disc text-sm text-[var(--text)]">
              {r.items.map((i) => <li key={i.id}>{i.itemName} × {i.qty} — <span className="text-[var(--dim)]">{i.disposition === "pending" ? "inspection baqi" : `${i.condition} / ${i.disposition}`}</span></li>)}
            </ul>
            {r.status === "pending_inspection" && (
              <button type="button" className={`${btnGold} mt-3`} onClick={() => setInspecting(r)}>Inspection Karein</button>
            )}
          </div>
        ))}
      </div>
      {showNew && <NewReturnModal onClose={() => setShowNew(false)} onDone={() => { setShowNew(false); qc.invalidateQueries({ queryKey: ["returns"] }); }} />}
      {inspecting && <InspectModal ret={inspecting} onClose={() => setInspecting(null)} onDone={() => { setInspecting(null); qc.invalidateQueries({ queryKey: ["returns"] }); qc.invalidateQueries({ queryKey: ["variants"] }); }} />}
    </div>
  );
}

function NewReturnModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const sales = useQuery({ queryKey: ["sales"], queryFn: () => api.listSales({ limit: 150 }) });
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api.listOrders({ limit: 150 }) });
  const [refType, setRefType] = useState<"sale" | "order">("sale");
  const [saleId, setSaleId] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [reason, setReason] = useState("");
  const [resolution, setResolution] = useState("refund");
  const [refundAmount, setRefundAmount] = useState("");
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [freeItems, setFreeItems] = useState<{ itemName: string; qty: number }[]>([]);
  const [freeName, setFreeName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const sale = (sales.data?.sales ?? []).find((s) => s.id === Number(saleId));
  const order = (orders.data?.orders ?? []).find((o) => (o.externalId || `ORD-${o.id}`) === orderRef);

  const mut = useMutation({
    mutationFn: async () => {
      const items: { variantId: number | null; itemName: string; sku: string; qty: number }[] = [];
      if (refType === "sale" && sale) {
        for (const i of sale.items) {
          const q = picked[i.id] || 0;
          if (q > 0) items.push({ variantId: i.variantId, itemName: `${i.productName} — ${i.variantLabel}`, sku: i.sku, qty: q });
        }
      }
      if (refType === "order" && order) {
        for (const i of order.items) {
          const q = picked[i.id] || 0;
          if (q > 0) items.push({ variantId: i.variantId, itemName: i.itemName, sku: i.sku, qty: q });
        }
      }
      for (const f of freeItems) items.push({ variantId: null, itemName: f.itemName, sku: "", qty: f.qty });
      return await api.createReturn({
        refType,
        refLabel: refType === "sale" ? (sale?.invoiceNo ?? "") : orderRef,
        saleId: refType === "sale" && sale ? sale.id : null,
        customerName: refType === "sale" ? (sale?.customerName ?? "") : (order?.customerName ?? ""),
        reason, resolution: resolution as "refund" | "exchange" | "store_credit",
        refundAmount: Number(refundAmount || 0), notes: "", items,
      });
    },
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Return save nahi ho saka."),
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (refType === "sale" && !sale) { setError("Original invoice select karein — return baghair link ke nahi banta."); return; }
    if (refType === "order" && !order) { setError("Original order select karein."); return; }
    if (!reason.trim()) { setError("Return ki wajah lazmi hai."); return; }
    const hasItems = Object.values(picked).some((q) => q > 0) || freeItems.length > 0;
    if (!hasItems) { setError("Kam az kam ek returned item select karein."); return; }
    setError(null);
    mut.mutate();
  };

  const sourceItems = refType === "sale" ? (sale?.items ?? []) : (order?.items ?? []);
  return (
    <Modal title="New Return — Original Sale/Order se Link" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Return kis ke against hai?">
            <select aria-label="Reference type" className={inputCls} value={refType} onChange={(e) => { setRefType(e.target.value as "sale" | "order"); setPicked({}); }}>
              <option value="sale">Sale Invoice</option>
              <option value="order">Website Order</option>
            </select>
          </Field>
          {refType === "sale" ? (
            <Field label="Original invoice *">
              <select aria-label="Original invoice" className={inputCls} value={saleId} onChange={(e) => { setSaleId(e.target.value); setPicked({}); }}>
                <option value="">— invoice select karein —</option>
                {(sales.data?.sales ?? []).filter((s) => s.status === "confirmed").map((s) => <option key={s.id} value={s.id}>{s.invoiceNo} — {s.customerName} · {rs(s.total)}</option>)}
              </select>
            </Field>
          ) : (
            <Field label="Original order *">
              <select aria-label="Original order" className={inputCls} value={orderRef} onChange={(e) => { setOrderRef(e.target.value); setPicked({}); }}>
                <option value="">— order select karein —</option>
                {(orders.data?.orders ?? []).map((o) => <option key={o.id} value={o.externalId || `ORD-${o.id}`}>{o.externalId || `ORD-${o.id}`} — {o.customerName} · {o.status}</option>)}
              </select>
            </Field>
          )}
        </div>
        {sourceItems.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold tracking-wide text-[var(--dim)]">RETURNED ITEMS — kitni quantity wapas aayi?</p>
            {sourceItems.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
                <span className="min-w-40 flex-1 text-sm text-[var(--text)]">{"productName" in i ? `${i.productName} (${i.variantLabel})` : i.itemName} <span className="text-[var(--dim)]">· sold ×{i.qty}</span></span>
                <label className="text-xs text-[var(--dim)]">Return qty <input {...FIELDS.createReturn.items.qty} aria-label={`Return qty item ${i.id}`} type="number" className="w-16 rounded border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]" value={picked[i.id] ?? ""} placeholder="0" onChange={(e) => setPicked((m) => ({ ...m, [i.id]: Number(e.target.value || 0) }))} /></label>
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <input aria-label="Extra item name" className={inputCls} placeholder="Extra item (list mein na ho to)" value={freeName} onChange={(e) => setFreeName(e.target.value)} />
          <button type="button" className={btnGhost} onClick={() => { if (freeName.trim()) { setFreeItems((arr) => [...arr, { itemName: freeName, qty: 1 }]); setFreeName(""); } }}>Add</button>
        </div>
        {freeItems.map((f, i) => <p key={i} className="text-sm text-[var(--text)]">{f.itemName} × {f.qty}</p>)}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Return ki wajah *"><input {...FIELDS.createReturn.reason} aria-label="Return reason" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Wrong size / damaged / customer changed mind" /></Field>
          <Field label="Resolution">
            <select aria-label="Resolution" className={inputCls} value={resolution} onChange={(e) => setResolution(e.target.value)}>
              <option value="refund">Refund</option>
              <option value="exchange">Exchange</option>
              <option value="store_credit">Store credit</option>
            </select>
          </Field>
          {resolution === "refund" && (
            <Field label="Refund amount (Rs)"><input {...FIELDS.createReturn.refundAmount} aria-label="Refund amount" className={inputCls} type="number" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} /></Field>
          )}
        </div>
        <p className="text-xs text-[var(--dim)]">Abhi stock wapas nahi aayega — pehle parcel aayega, phir inspection hogi.</p>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Return Record Karein</button>
      </form>
    </Modal>
  );
}

function InspectModal({ ret, onClose, onDone }: { ret: ReturnRec; onClose: () => void; onDone: () => void }) {
  const [disp, setDisp] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.inspectReturn({
      returnId: ret.id,
      lines: ret.items.map((i) => ({ itemId: i.id, disposition: (disp[i.id] ?? "restock") as "restock" | "damaged" | "reject" })),
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Inspection save nahi ho saka."),
  });
  return (
    <Modal title={`Inspection — ${ret.refLabel}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">Har item check karke disposition select karein: <b>Restock</b> = sellable stock mein wapas, <b>Damaged</b> = damaged bucket, <b>Reject</b> = wapas nahi liya gaya.</p>
      <form onSubmit={(ev) => { ev.preventDefault(); mut.mutate(); }} className="space-y-2">
        {ret.items.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
            <span className="min-w-40 flex-1 text-sm text-[var(--text)]">{i.itemName} × {i.qty}</span>
            <select aria-label={`Disposition ${i.itemName}`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)]" value={disp[i.id] ?? "restock"} onChange={(e) => setDisp((m) => ({ ...m, [i.id]: e.target.value }))}>
              <option value="restock">Restock (sellable)</option>
              <option value="damaged">Damaged bucket</option>
              <option value="reject">Reject (no restock)</option>
            </select>
          </div>
        ))}
        {ret.resolution === "refund" && ret.refundAmount > 0 && <p className="text-sm text-[var(--dim)]">Inspection complete hone par refund {rs(ret.refundAmount)} payments mein record ho jayega.</p>}
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Inspection Complete Karein</button>
      </form>
    </Modal>
  );
}
