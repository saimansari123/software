import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload, Plus, Download, Trash2, Tags, Coins, Printer, RefreshCw } from "lucide-react";
import { api } from "../api";
import {
BarcodeSvg, EmptyState, FIELDS, Field, FormError, Modal, SectionTitle, StatusPill, TableWrap,
btnGhost, btnGold, btnPrimary, btnSmall, displayImageUrl, downloadFile, inputCls, isLowStock, rs, tdCls, thCls, toCsv,
type Product, type Variant,
} from "../ui";

const CATEGORIES = ["Frames", "Hoodies", "Apparel", "Jewellery", "Mugs", "Perfumes", "Gift Boxes", "Flowers", "General"];

type VariantDraft = { sku: string; label: string; barcode: string; cost: string; price: string; salePrice: string; reorderLevel: string; openingStock: string };
const emptyVariant = (): VariantDraft => ({ sku: "", label: "", barcode: "", cost: "", price: "", salePrice: "", reorderLevel: "5", openingStock: "0" });

type ActorProps = { role?: string; actorName?: string };
type RoleName = "Owner" | "Manager" | "Sales" | "Inventory" | "Accounts";
const asRole = (r: string): RoleName => (["Owner", "Manager", "Sales", "Inventory", "Accounts"].includes(r) ? (r as RoleName) : "Owner");

export function ProductsView({ role = "Owner", actorName = "Owner" }: ActorProps) {
  const isOwner = role === "Owner";
  const qc = useQueryClient();
  const products = useQuery({ queryKey: ["products"], queryFn: () => api.listProducts({}) });
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [addingVariantTo, setAddingVariantTo] = useState<Product | null>(null);
  const [editingVariant, setEditingVariant] = useState<Variant | null>(null);
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [deletingVariant, setDeletingVariant] = useState<Variant | null>(null);
  const [settingStock, setSettingStock] = useState<Variant | null>(null);
  const [showBulkCosts, setShowBulkCosts] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [webSyncMsg, setWebSyncMsg] = useState<string | null>(null);

  const webSyncMut = useMutation({
    mutationFn: async () => await api.syncGiftwalaProducts({}),
    onSuccess: (data) => {
      setWebSyncMsg(data.message);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["variants"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => setWebSyncMsg(e instanceof Error ? e.message : "Website sync nahi ho saka."),
  });

  const filtered = useMemo(() => {
    const list = products.data?.products ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(q) || v.barcode.toLowerCase().includes(q)),
    );
  }, [products.data, search]);

  const exportCsv = () => {
    const rows: (string | number)[][] = [["Product", "Category", "SKU", "Barcode", "Variant", "Cost", "Price", "Sale Price", "On Hand", "Reserved", "Available", "Damaged", "Reorder Level"]];
    for (const p of products.data?.products ?? [])
      for (const v of p.variants)
        rows.push([p.name, p.category, v.sku, v.barcode, v.label, v.cost, v.price, v.salePrice, v.onHand, v.reserved, v.available, v.damaged, v.reorderLevel]);
    downloadFile("giftwala-products.csv", toCsv(rows), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} disabled={webSyncMut.isPending} onClick={() => { setWebSyncMsg(null); webSyncMut.mutate(); }}><RefreshCw size={15} strokeWidth={2} aria-hidden="true" /> {webSyncMut.isPending ? "Sync ho raha hai…" : "Sync from GiftWALA Website"}</button>
            <button type="button" className={btnGhost} onClick={exportCsv}><Download size={15} strokeWidth={2} aria-hidden="true" /> CSV Export</button>
            <button type="button" className={btnGhost} onClick={() => setShowImport(true)}><Upload size={15} strokeWidth={2} aria-hidden="true" /> CSV Import</button>
            <button type="button" className={btnGhost} onClick={() => setShowLabels(true)}><Tags size={15} strokeWidth={2} aria-hidden="true" /> Barcode Labels</button>
            <button type="button" className={btnGhost} onClick={() => setShowBulkCosts(true)}><Coins size={15} strokeWidth={2} aria-hidden="true" /> Bulk Costs</button>
            <button type="button" className={btnGold} onClick={() => setShowAdd(true)}><Plus size={16} strokeWidth={2.5} aria-hidden="true" /> Add Product</button>
          </div>
        }
      >
        Products &amp; Catalog
      </SectionTitle>
      {webSyncMsg && <p className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm font-medium text-[var(--text)]">{webSyncMsg}</p>}
      {isOwner && (
        <p className="mb-3 rounded-lg border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-sm font-medium text-[var(--text)]">
          <b>Owner Full Access ON</b> — aap stock seedha set kar sakte hain (<b>Set Stock</b>), SKU badal sakte hain (<b>Prices → SKU</b>), aur stock ya history wala product/variant bhi delete kar sakte hain (<b>Delete → Owner Override</b>). Har override ledger aur audit log mein reason ke saath record hota hai. Ye powers sirf Owner role ko hain — baaki roles par purani pabandiyan lagi rehti hain.
        </p>
      )}
      <input aria-label="Product ya SKU search karein" className={`${inputCls} mb-3`} placeholder="Search product, SKU ya barcode…" value={search} onChange={(e) => setSearch(e.target.value)} />
      {products.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {products.error && <FormError message="Products load nahi ho sakay. Dobara try karein." />}
      {products.data && filtered.length === 0 && (
        <EmptyState title="Abhi koi product nahi" hint="Pehla product add karein — har variant ki apni SKU, cost, price aur opening stock hogi. Opening stock ledger mein record ho jayegi." />
      )}
      <div className="space-y-3">
        {filtered.map((p) => (
          <div key={p.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                {p.imageUrl && (
                  <img
                    src={displayImageUrl(p.imageUrl)}
                    alt={p.name}
                    className="h-14 w-14 shrink-0 rounded-lg border border-[var(--border)] object-cover"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                  />
                )}
                <div>
                <p className="font-display text-base font-bold text-[var(--text)]">
                  {p.name} {!p.active && <span className="ml-1 rounded-full bg-[var(--bad-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--bad)]">inactive</span>}
                </p>
                <p className="text-xs text-[var(--dim)]">
                  {p.category} · {p.location}{p.preferredSupplier ? ` · Supplier: ${p.preferredSupplier}` : ""}
                </p>
                {p.description && <p className="mt-1 text-sm text-[var(--dim)]">{p.description}</p>}
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" className={btnSmall} onClick={() => setAddingVariantTo(p)}><Plus size={13} strokeWidth={2.5} aria-hidden="true" /> Variant</button>
                <button type="button" className={btnSmall} onClick={() => setEditing(p)}>Edit</button>
                <button type="button" className={btnSmall} aria-label={`${p.name} delete karein`} onClick={() => setDeletingProduct(p)}><Trash2 size={13} strokeWidth={2} aria-hidden="true" /> Delete</button>
              </div>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className={thCls}>SKU</th><th className={thCls}>Variant</th><th className={thCls}>Cost</th>
                    <th className={thCls}>Price</th><th className={thCls}>On Hand</th><th className={thCls}>Available</th><th className={thCls}> </th>
                  </tr>
                </thead>
                <tbody>
                  {p.variants.map((v) => (
                    <tr key={v.id} className="border-b border-[var(--border)] last:border-0">
                      <td className={`${tdCls} font-semibold`}>{v.sku}</td>
                      <td className={tdCls}>{v.label}</td>
                      <td className={tdCls}>{rs(v.cost)}</td>
                      <td className={tdCls}>{v.salePrice > 0 ? <>{rs(v.salePrice)} <span className="text-[var(--dim)] line-through">{rs(v.price)}</span></> : rs(v.price)}</td>
                      <td className={tdCls}>{v.onHand}</td>
                      <td className={tdCls}>
                        <span className={isLowStock(v.available, v.reorderLevel, p.variants.reduce((a2, v2) => a2 + v2.available, 0)) ? "font-bold text-[var(--bad)]" : ""}>{v.available}</span>
                        {isLowStock(v.available, v.reorderLevel, p.variants.reduce((a2, v2) => a2 + v2.available, 0)) && <span className="ml-1 text-xs font-semibold text-[var(--bad)]">LOW</span>}
                      </td>
                      <td className={tdCls}>
                        <div className="flex flex-wrap gap-1.5">
                          {isOwner && <button type="button" className={btnSmall} aria-label={`Variant ${v.sku} ka stock seedha set karein — sirf Owner`} onClick={() => setSettingStock(v)}>Set Stock</button>}
                          <button type="button" className={btnSmall} onClick={() => setEditingVariant(v)}>Prices</button>
                          <button type="button" className={btnSmall} aria-label={`Variant ${v.sku} delete karein`} onClick={() => setDeletingVariant(v)}><Trash2 size={13} strokeWidth={2} aria-hidden="true" /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      {showAdd && <AddProductModal onClose={() => setShowAdd(false)} onDone={() => { setShowAdd(false); qc.invalidateQueries({ queryKey: ["products"] }); }} />}
      {showImport && <ImportCsvModal onClose={() => setShowImport(false)} onDone={() => { setShowImport(false); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["variants"] }); }} />}
      {editing && <EditProductModal product={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); qc.invalidateQueries({ queryKey: ["products"] }); }} />}
      {addingVariantTo && <AddVariantModal product={addingVariantTo} onClose={() => setAddingVariantTo(null)} onDone={() => { setAddingVariantTo(null); qc.invalidateQueries({ queryKey: ["products"] }); }} />}
      {editingVariant && <EditVariantModal variant={editingVariant} isOwner={isOwner} role={role} actorName={actorName} onClose={() => setEditingVariant(null)} onDone={() => { setEditingVariant(null); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["variants"] }); }} />}
      {deletingProduct && <DeleteProductModal product={deletingProduct} isOwner={isOwner} role={role} actorName={actorName} onClose={() => setDeletingProduct(null)} onDone={() => { setDeletingProduct(null); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["variants"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }} />}
      {deletingVariant && <DeleteVariantModal variant={deletingVariant} isOwner={isOwner} role={role} actorName={actorName} onClose={() => setDeletingVariant(null)} onDone={() => { setDeletingVariant(null); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["variants"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }} />}
      {settingStock && <OwnerStockModal variant={settingStock} actorName={actorName} onClose={() => setSettingStock(null)} onDone={() => { setSettingStock(null); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["variants"] }); qc.invalidateQueries({ queryKey: ["ledger"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }} />}
      {showBulkCosts && <BulkCostsModal onClose={() => setShowBulkCosts(false)} onDone={() => { setShowBulkCosts(false); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["variants"] }); qc.invalidateQueries({ queryKey: ["reports"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }} />}
      {showLabels && <LabelsModal products={products.data?.products ?? []} onClose={() => setShowLabels(false)} />}
    </div>
  );
}

function VariantFields({ v, i, update }: { v: VariantDraft; i: number; update: (patch: Partial<VariantDraft>) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-3 sm:grid-cols-4">
      <Field label={`SKU ${i + 1} *`}><input aria-label={`Variant ${i + 1} SKU`} className={inputCls} value={v.sku} onChange={(e) => update({ sku: e.target.value })} placeholder="HD-BLK-M" /></Field>
      <Field label="Variant label"><input aria-label={`Variant ${i + 1} label`} className={inputCls} value={v.label} onChange={(e) => update({ label: e.target.value })} placeholder="Black / Medium" /></Field>
      <Field label="Barcode"><input aria-label={`Variant ${i + 1} barcode`} className={inputCls} value={v.barcode} onChange={(e) => update({ barcode: e.target.value })} /></Field>
      <Field label="Cost (Rs)"><input {...FIELDS.createProduct.variants.cost} aria-label={`Variant ${i + 1} cost`} className={inputCls} type="number" value={v.cost} onChange={(e) => update({ cost: e.target.value })} /></Field>
      <Field label="Price (Rs)"><input {...FIELDS.createProduct.variants.price} aria-label={`Variant ${i + 1} price`} className={inputCls} type="number" value={v.price} onChange={(e) => update({ price: e.target.value })} /></Field>
      <Field label="Sale price (Rs)"><input {...FIELDS.createProduct.variants.salePrice} aria-label={`Variant ${i + 1} sale price`} className={inputCls} type="number" value={v.salePrice} onChange={(e) => update({ salePrice: e.target.value })} /></Field>
      <Field label="Reorder level"><input {...FIELDS.createProduct.variants.reorderLevel} aria-label={`Variant ${i + 1} reorder level`} className={inputCls} type="number" value={v.reorderLevel} onChange={(e) => update({ reorderLevel: e.target.value })} /></Field>
      <Field label="Opening stock"><input {...FIELDS.createProduct.variants.openingStock} aria-label={`Variant ${i + 1} opening stock`} className={inputCls} type="number" value={v.openingStock} onChange={(e) => update({ openingStock: e.target.value })} /></Field>
    </div>
  );
}

function AddProductModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("General");
  const [description, setDescription] = useState("");
  const [supplier, setSupplier] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [location, setLocation] = useState("Main Store");
  const [variants, setVariants] = useState<VariantDraft[]>([emptyVariant()]);
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () =>
      await api.createProduct({
        name, category, description, preferredSupplier: supplier, imageUrl, location,
        variants: variants.map((v) => ({
          sku: v.sku, label: v.label || "Standard", barcode: v.barcode,
          cost: Number(v.cost || 0), price: Number(v.price || 0), salePrice: Number(v.salePrice || 0),
          reorderLevel: Number(v.reorderLevel || 0), openingStock: Number(v.openingStock || 0),
        })),
      }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!name.trim()) { setError("Product name lazmi hai."); return; }
    if (variants.some((v) => !v.sku.trim())) { setError("Har variant ki SKU lazmi hai — SKU ke baghair stock track nahi hota."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title="Add Product" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Product name *"><input {...FIELDS.createProduct.name} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Urdu Typography Hoodie" /></Field>
          <Field label="Category">
            <select aria-label="Category" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Preferred supplier"><input {...FIELDS.createProduct.preferredSupplier} className={inputCls} value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
          <Field label="Storage location"><input {...FIELDS.createProduct.location} className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
          <Field label="Product photo (image URL)"><input {...FIELDS.createProduct.imageUrl} className={inputCls} value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://… (website wali photo ka link)" /></Field>
        </div>
        <Field label="Description"><textarea {...FIELDS.createProduct.description} aria-label="Description" className={inputCls} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <p className="text-xs font-semibold tracking-wide text-[var(--dim)]">VARIANTS — har size/colour ki apni SKU aur stock</p>
        {variants.map((v, i) => (
          <VariantFields key={i} v={v} i={i} update={(patch) => setVariants((arr) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x)))} />
        ))}
        <button type="button" className={btnGhost} onClick={() => setVariants((arr) => [...arr, emptyVariant()])}><Plus size={14} strokeWidth={2.5} aria-hidden="true" /> Ek aur variant</button>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>{mut.isPending ? "Saving…" : "Save Product"}</button>
      </form>
    </Modal>
  );
}

function EditProductModal({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(product.name);
  const [category, setCategory] = useState(product.category);
  const [description, setDescription] = useState(product.description);
  const [supplier, setSupplier] = useState(product.preferredSupplier);
  const [imageUrl, setImageUrl] = useState(product.imageUrl);
  const [location, setLocation] = useState(product.location);
  const [active, setActive] = useState(product.active);
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.updateProduct({ id: product.id, name, category, description, preferredSupplier: supplier, imageUrl, location, active }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Save nahi ho saka."),
  });
  return (
    <Modal title={`Edit — ${product.name}`} onClose={onClose}>
      <form onSubmit={(ev) => { ev.preventDefault(); mut.mutate(); }} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Product name *"><input {...FIELDS.updateProduct.name} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Category">
            <select aria-label="Category" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Preferred supplier"><input {...FIELDS.updateProduct.preferredSupplier} className={inputCls} value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
          <Field label="Storage location"><input {...FIELDS.updateProduct.location} className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
          <Field label="Product photo (image URL)"><input {...FIELDS.updateProduct.imageUrl} className={inputCls} value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…" /></Field>
        </div>
        <Field label="Description"><textarea {...FIELDS.updateProduct.description} aria-label="Description" className={inputCls} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5" />
          Active (inactive product purani invoices mein phir bhi nazar aayega)
        </label>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Changes</button>
      </form>
    </Modal>
  );
}

function AddVariantModal({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState<VariantDraft>(emptyVariant());
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.addVariant({
      productId: product.id, sku: v.sku, label: v.label || "Standard", barcode: v.barcode,
      cost: Number(v.cost || 0), price: Number(v.price || 0), salePrice: Number(v.salePrice || 0),
      reorderLevel: Number(v.reorderLevel || 0), openingStock: Number(v.openingStock || 0),
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Save nahi ho saka."),
  });
  return (
    <Modal title={`New Variant — ${product.name}`} onClose={onClose}>
      <form onSubmit={(ev) => { ev.preventDefault(); if (!v.sku.trim()) { setError("SKU lazmi hai."); return; } mut.mutate(); }} className="space-y-3">
        <VariantFields v={v} i={0} update={(patch) => setV((x) => ({ ...x, ...patch }))} />
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Add Variant</button>
      </form>
    </Modal>
  );
}

function EditVariantModal({ variant, onClose, onDone, isOwner = false, role = "Owner", actorName = "Owner" }: { variant: Variant; onClose: () => void; onDone: () => void; isOwner?: boolean; role?: string; actorName?: string }) {
  const [sku, setSku] = useState(variant.sku);
  const [label, setLabel] = useState(variant.label);
  const [barcode, setBarcode] = useState(variant.barcode);
  const [cost, setCost] = useState(String(variant.cost));
  const [price, setPrice] = useState(String(variant.price));
  const [salePrice, setSalePrice] = useState(String(variant.salePrice));
  const [reorderLevel, setReorderLevel] = useState(String(variant.reorderLevel));
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.updateVariant({
      id: variant.id, label, barcode, cost: Number(cost || 0), price: Number(price || 0),
      salePrice: Number(salePrice || 0), reorderLevel: Number(reorderLevel || 0),
      ...(isOwner ? { sku: sku.trim(), actorRole: asRole(role), actorName } : {}),
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (isOwner && !sku.trim()) { setError("SKU lazmi hai — khaali nahi chhor sakte."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={`Prices — ${variant.sku}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {isOwner && (
          <Field label="SKU — Owner only (badalne par purani ledger/sales records ka SKU bhi naya ho jayega)">
            <input {...FIELDS.updateVariant.sku} aria-label="SKU (Owner only)" className={inputCls} value={sku} onChange={(e) => setSku(e.target.value)} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Variant label"><input {...FIELDS.updateVariant.label} className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Field label="Barcode"><input {...FIELDS.updateVariant.barcode} className={inputCls} value={barcode} onChange={(e) => setBarcode(e.target.value)} /></Field>
          <Field label="Cost (Rs)"><input {...FIELDS.updateVariant.cost} className={inputCls} type="number" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
          <Field label="Price (Rs)"><input {...FIELDS.updateVariant.price} className={inputCls} type="number" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field label="Sale price (Rs)"><input {...FIELDS.updateVariant.salePrice} className={inputCls} type="number" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} /></Field>
          <Field label="Reorder level"><input {...FIELDS.updateVariant.reorderLevel} className={inputCls} type="number" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} /></Field>
        </div>
        <p className="text-xs text-[var(--dim)]">
          {isOwner
            ? "Stock yahan change nahi hota — Owner stock Products list ke Set Stock button ya Inventory se seedha set kar sakta hai (ledger + audit mein record ke saath). SKU sirf Owner badal sakta hai."
            : "Stock yahan change nahi hota — stock sirf ledger se badalta hai (Inventory → Adjustment). SKU fix hai, sirf Owner badal sakta hai. Purani invoices par purani price hi rahegi."}
        </p>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Prices</button>
      </form>
    </Modal>
  );
}

export function InventoryView({ role = "Owner", actorName = "Owner" }: ActorProps) {
  const isOwner = role === "Owner";
  const qc = useQueryClient();
  const variants = useQuery({ queryKey: ["variants"], queryFn: () => api.listVariants({}) });
  const ledger = useQuery({ queryKey: ["ledger"], queryFn: () => api.listLedger({ limit: 200 }) });
  const [adjusting, setAdjusting] = useState<Variant | null>(null);
  const [settingStock, setSettingStock] = useState<Variant | null>(null);
  const [tab, setTab] = useState<"stock" | "ledger">("stock");

  const totalsByProduct = useMemo(() => {
    const m = new Map<number, number>();
    for (const v of variants.data?.variants ?? []) m.set(v.productId, (m.get(v.productId) ?? 0) + v.available);
    return m;
  }, [variants.data]);

  const exportCsv = () => {
    const rows: (string | number)[][] = [["SKU", "Product", "Variant", "On Hand", "Reserved", "Available", "Damaged", "In Transit", "Cost", "Stock Value"]];
    for (const v of variants.data?.variants ?? [])
      rows.push([v.sku, v.productName, v.label, v.onHand, v.reserved, v.available, v.damaged, v.inTransit, v.cost, v.onHand * v.cost]);
    downloadFile("giftwala-inventory.csv", toCsv(rows), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={<button type="button" className={btnGhost} onClick={exportCsv}><Download size={15} strokeWidth={2} aria-hidden="true" /> CSV Export</button>}
      >
        Inventory &amp; Stock Ledger
      </SectionTitle>
      <div className="mb-3 flex gap-2">
        <button type="button" className={tab === "stock" ? btnPrimary : btnGhost} onClick={() => setTab("stock")}>Current Stock</button>
        <button type="button" className={tab === "ledger" ? btnPrimary : btnGhost} onClick={() => setTab("ledger")}>Stock Ledger</button>
      </div>
      {tab === "stock" && (
        <>
          {variants.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
          {variants.data && variants.data.variants.length === 0 && (
            <EmptyState title="Stock khaali hai" hint="Products module se product aur opening stock add karein, ya Purchases se maal receive karein — stock yahan khud update hoga." />
          )}
          {variants.data && variants.data.variants.length > 0 && (
            <TableWrap>
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                    <th className={thCls}>SKU</th><th className={thCls}>Product</th><th className={thCls}>On Hand</th>
                    <th className={thCls}>Reserved</th><th className={thCls}>Available</th><th className={thCls}>Damaged</th>
                    <th className={thCls}>Value</th><th className={thCls}> </th>
                  </tr>
                </thead>
                <tbody>
                  {variants.data.variants.map((v) => (
                    <tr key={v.id} className="border-b border-[var(--border)] last:border-0">
                      <td className={`${tdCls} font-semibold`}>{v.sku}</td>
                      <td className={tdCls}>{v.productName} — {v.label}</td>
                      <td className={tdCls}>{v.onHand}</td>
                      <td className={tdCls}>{v.reserved}</td>
                      <td className={tdCls}>
                        <span className={isLowStock(v.available, v.reorderLevel, totalsByProduct.get(v.productId) ?? v.available) ? "font-bold text-[var(--bad)]" : "font-semibold"}>{v.available}</span>
                        {isLowStock(v.available, v.reorderLevel, totalsByProduct.get(v.productId) ?? v.available) && <span className="ml-1 text-xs font-semibold text-[var(--bad)]">LOW</span>}
                      </td>
                      <td className={tdCls}>{v.damaged}</td>
                      <td className={tdCls}>{rs(v.onHand * v.cost)}</td>
                      <td className={tdCls}>
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" className={btnSmall} onClick={() => setAdjusting(v)}>Adjust</button>
                          {isOwner && <button type="button" className={btnSmall} aria-label={`${v.sku} ka stock seedha set karein — sirf Owner`} onClick={() => setSettingStock(v)}>Set (Owner)</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <p className="mt-2 text-xs text-[var(--dim)]">
            Available = On hand − Reserved. Quantity seedha overwrite nahi hoti — har adjustment reason ke saath ledger entry banti hai.
            {isOwner && " Owner ke liye: Set (Owner) se On Hand seedha bhi set ho sakta hai — woh bhi ledger (owner_direct_set) aur audit log mein reason ke saath record hota hai."}
          </p>
        </>
      )}
      {tab === "ledger" && (
        <>
          {ledger.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
          {ledger.data && ledger.data.entries.length === 0 && (
            <EmptyState title="Ledger khaali hai" hint="Pehli stock movement (opening stock, purchase receive ya sale) yahan entry banayegi." />
          )}
          {ledger.data && ledger.data.entries.length > 0 && (
            <TableWrap>
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                    <th className={thCls}>Date</th><th className={thCls}>SKU</th><th className={thCls}>Type</th>
                    <th className={thCls}>Change</th><th className={thCls}>Balance</th><th className={thCls}>Reference</th><th className={thCls}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.data.entries.map((e) => (
                    <tr key={e.id} className="border-b border-[var(--border)] last:border-0">
                      <td className={`${tdCls} whitespace-nowrap`}>{new Date(e.createdAt).toLocaleDateString("en-PK", { day: "numeric", month: "short" })}</td>
                      <td className={`${tdCls} font-semibold`}>{e.sku}</td>
                      <td className={tdCls}><StatusPill status={e.type} /></td>
                      <td className={tdCls}>
                        {e.onHandDelta !== 0 && <span className={e.onHandDelta > 0 ? "font-semibold text-[var(--good)]" : "font-semibold text-[var(--bad)]"}>{e.onHandDelta > 0 ? "+" : ""}{e.onHandDelta} on hand</span>}
                        {e.reservedDelta !== 0 && <span className="block text-xs text-[var(--dim)]">{e.reservedDelta > 0 ? "+" : ""}{e.reservedDelta} reserved</span>}
                        {e.damagedDelta !== 0 && <span className="block text-xs text-[var(--warn)]">+{e.damagedDelta} damaged</span>}
                      </td>
                      <td className={tdCls}>{e.balanceAfter}</td>
                      <td className={tdCls}>{e.reference}</td>
                      <td className={tdCls}>{e.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </>
      )}
      {adjusting && <AdjustModal variant={adjusting} onClose={() => setAdjusting(null)} onDone={() => { setAdjusting(null); qc.invalidateQueries({ queryKey: ["variants"] }); qc.invalidateQueries({ queryKey: ["ledger"] }); qc.invalidateQueries({ queryKey: ["products"] }); }} />}
      {settingStock && <OwnerStockModal variant={settingStock} actorName={actorName} onClose={() => setSettingStock(null)} onDone={() => { setSettingStock(null); qc.invalidateQueries({ queryKey: ["variants"] }); qc.invalidateQueries({ queryKey: ["ledger"] }); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }} />}
    </div>
  );
}

function AdjustModal({ variant, onClose, onDone }: { variant: Variant; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState("count_correction");
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.adjustStock({
      variantId: variant.id,
      kind: kind as "count_correction" | "damage" | "loss" | "write_off" | "transfer_in" | "transfer_out",
      qty: Number(qty || 0), direction: kind === "damage" ? "out" : direction, reason,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Adjustment nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!qty || Number(qty) < 1) { setError("Quantity kam az kam 1 likhein."); return; }
    if (reason.trim().length < 3) { setError("Reason lazmi hai — baghair reason ke stock change nahi hota."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={`Stock Adjustment — ${variant.sku}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">Current: On hand {variant.onHand} · Reserved {variant.reserved} · Available {variant.available} · Damaged {variant.damaged}</p>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Adjustment type">
            <select aria-label="Adjustment type" className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="count_correction">Physical count correction</option>
              <option value="damage">Damage (damaged bucket mein)</option>
              <option value="loss">Loss / missing</option>
              <option value="write_off">Write-off</option>
              <option value="transfer_in">Transfer in (dusri location se)</option>
              <option value="transfer_out">Transfer out (dusri location ko)</option>
            </select>
          </Field>
          <Field label="Direction">
            <select aria-label="Direction" className={inputCls} value={direction} onChange={(e) => setDirection(e.target.value as "in" | "out")} disabled={kind === "damage"}>
              <option value="in">Stock IN (+)</option>
              <option value="out">Stock OUT (−)</option>
            </select>
          </Field>
          <Field label="Quantity *"><input {...FIELDS.adjustStock.qty} className={inputCls} type="number" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Reason *"><input {...FIELDS.adjustStock.reason} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Monthly count — 2 kam niklay" /></Field>
        </div>
        {kind === "damage" && <p className="text-xs text-[var(--dim)]">Damage mein quantity on-hand se nikal kar damaged bucket mein chali jayegi (direction OUT fix hai).</p>}
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Adjustment (ledger entry banegi)</button>
      </form>
    </Modal>
  );
}

type ImportRow = { name: string; category: string; sku: string; barcode: string; label: string; cost: number; price: number; salePrice: number; stock: number; imageUrl: string; description: string };

function parseCsv(text: string): ImportRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i] as string;
      if (inQ) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
        } else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ",") { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const header = splitLine(lines[0] as string).map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const idx = (names: string[]) => header.findIndex((h) => names.includes(h));
  const iName = idx(["name", "product", "productname", "title"]);
  const iCat = idx(["category"]);
  const iSku = idx(["sku"]);
  const iBarcode = idx(["barcode"]);
  const iLabel = idx(["label", "variant", "variantlabel", "size", "colour", "color"]);
  const iCost = idx(["cost", "costprice"]);
  const iPrice = idx(["price", "regularprice"]);
  const iSale = idx(["saleprice", "sale"]);
  const iStock = idx(["stock", "qty", "quantity", "onhand", "inventory"]);
  const iImg = idx(["image", "imageurl", "photo", "photourl"]);
  const iDesc = idx(["description", "desc", "details"]);
  const rows: ImportRow[] = [];
  for (const line of lines.slice(1)) {
    const c = splitLine(line);
    const get = (i: number) => (i >= 0 ? (c[i] ?? "") : "");
    const num = (i: number) => {
      const n = Number(get(i).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) ? Math.round(n) : 0;
    };
    const name = get(iName);
    const sku = get(iSku);
    if (!name || !sku) continue;
    rows.push({
      name, sku,
      category: get(iCat) || "General",
      barcode: get(iBarcode),
      label: get(iLabel) || "Standard",
      cost: num(iCost),
      price: num(iPrice),
      salePrice: num(iSale),
      stock: num(iStock),
      imageUrl: get(iImg),
      description: get(iDesc).slice(0, 500),
    });
  }
  return rows;
}

function ImportCsvModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.importProducts({ rows }),
    onSuccess: (data) => {
      setResult(`${data.imported} products/variants import ho gaye.${data.skipped > 0 ? ` ${data.skipped} duplicate SKU skip huay: ${data.skippedSkus.join(", ")}` : ""}`);
      setTimeout(onDone, 1800);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Import nahi ho saka."),
  });
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setResult(null);
    const text = await f.text();
    const parsed = parseCsv(text);
    setFileName(f.name);
    if (parsed.length === 0) { setError("CSV mein koi valid row nahi mili — header mein kam az kam Name aur SKU columns lazmi hain."); setRows([]); return; }
    setRows(parsed);
  };
  const downloadTemplate = () => {
    downloadFile("giftwala-import-template.csv", toCsv([
      ["Name", "Category", "SKU", "Barcode", "Label", "Cost", "Price", "SalePrice", "Stock", "ImageUrl", "Description"],
      ["Example Hoodie", "Hoodies", "HD-EX-001", "", "Black / Medium", 1500, 2999, 2499, 10, "", "Premium fleece hoodie — soft aur warm."],
    ]), "text/csv");
  };
  return (
    <Modal title="Products CSV Import — website se bulk import" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-[var(--dim)]">
          Apni website/store se products ki CSV export kar ke yahan upload karein — naam, SKU, price aur stock ek saath aa jayega, dobara type nahi karna parega.
          Har row ek variant hai; same naam wale rows ek hi product ke variants ban jayenge. Duplicate SKU skip ho jayegi, opening stock ledger mein record hogi.
          CSV mein <b>Description</b> column ho to woh bhi aa jayegi — jo product pehle se hai, us ki khaali description bhar jayegi (likhi hui description kabhi overwrite nahi hoti), is liye purani file dobara upload kar ke descriptions bhi la sakte hain.
        </p>
        <button type="button" className={btnGhost} onClick={downloadTemplate}>Template CSV Download</button>
        <Field label="CSV file select karein">
          <input
            aria-label="CSV file"
            type="file"
            accept=".csv,text/csv"
            className={inputCls}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </Field>
        {fileName && rows.length > 0 && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-3">
            <p className="text-sm font-semibold text-[var(--text)]">{fileName} — {rows.length} rows ready hain</p>
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-xs text-[var(--dim)]">
              {rows.slice(0, 30).map((r, i) => <li key={i}>{r.sku} — {r.name} ({r.label}) · {rs(r.price)} · stock {r.stock}</li>)}
              {rows.length > 30 && <li>… aur {rows.length - 30} rows</li>}
            </ul>
          </div>
        )}
        <FormError message={error} />
        {result && <p className="rounded-lg bg-[var(--good-soft)] px-3 py-2 text-sm font-medium text-[var(--good)]">{result}</p>}
        <button
          type="button"
          className={`${btnGold} w-full`}
          disabled={mut.isPending || rows.length === 0}
          onClick={() => { setError(null); mut.mutate(); }}
        >
          {mut.isPending ? "Import ho raha hai…" : `${rows.length} Rows Import Karein`}
        </button>
      </div>
    </Modal>
  );
}

const btnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bad)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

function OwnerStockModal({ variant, actorName = "Owner", onClose, onDone }: { variant: Variant; actorName?: string; onClose: () => void; onDone: () => void }) {
  const [newOnHand, setNewOnHand] = useState(String(variant.onHand));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.setStockDirect({
      variantId: variant.id, newOnHand: Number(newOnHand || 0), reason: reason.trim(),
      actorRole: "Owner", actorName,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Stock set nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const n = Number(newOnHand);
    if (newOnHand.trim() === "" || !Number.isInteger(n) || n < 0) { setError("Naya On Hand sahi number likhein (0 ya zyada)."); return; }
    if (reason.trim().length < 3) { setError("Reason lazmi hai — Owner Override audit log mein wajah ke saath record hota hai."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={`Set Stock (Owner) — ${variant.sku}`} onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">
        {variant.productName} — {variant.label}. Current: On hand {variant.onHand} · Reserved {variant.reserved} · Available {variant.available} · Damaged {variant.damaged}
      </p>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Naya On Hand (seedha set) *">
            <input {...FIELDS.setStockDirect.newOnHand} aria-label="Naya On Hand" className={inputCls} type="number" value={newOnHand} onChange={(e) => setNewOnHand(e.target.value)} />
          </Field>
          <Field label="Reason (audit log mein record hoga) *">
            <input {...FIELDS.setStockDirect.reason} aria-label="Stock set karne ki wajah" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Godam count — asal stock yehi hai" />
          </Field>
        </div>
        <p className="rounded-lg border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-xs leading-relaxed text-[var(--text)]">
          <b>Owner Override:</b> quantity seedha set ho jayegi — farq stock ledger mein <b>owner_direct_set</b> entry aur audit log mein reason ke saath record hoga, taake hisaab ka record na toote.
          Agar naya On Hand Reserved se kam hua to Reserved bhi utna hi kar diya jayega (yeh bhi record hoga).
        </p>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>{mut.isPending ? "Set ho raha hai…" : "Stock Set Karein (Owner)"}</button>
      </form>
    </Modal>
  );
}

function OwnerOverrideBox({ override, setOverride, reason, setReason, fieldLabel }: {
  override: boolean; setOverride: (b: boolean) => void; reason: string; setReason: (s: string) => void; fieldLabel: string;
}) {
  return (
    <div className="rounded-lg border border-[var(--gold)] bg-[var(--gold-soft)] p-3">
      <label className="flex cursor-pointer items-start gap-2 text-sm font-semibold text-[var(--text)]">
        <input type="checkbox" aria-label="Owner Override on karein" className="mt-0.5 h-4 w-4 shrink-0" checked={override} onChange={(e) => setOverride(e.target.checked)} />
        <span>Owner Override — stock ya history ke bawajood delete karein <span className="font-normal text-[var(--dim)]">(sirf Owner ke liye)</span></span>
      </label>
      {override && (
        <div className="mt-2.5 space-y-2">
          <p className="text-xs leading-relaxed text-[var(--text)]">
            Override ON hai: tamam pabandiyan khatam — mojooda stock bhi khatam ho jayega aur purani sales/orders mein is ki lines sirf naam/SKU ke tor par reh jayengi. Yeh action wapas nahi ho sakta, aur audit log mein aap ke reason ke saath record hoga.
          </p>
          <Field label={fieldLabel}>
            <input aria-label="Delete ki wajah (reason)" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Ghalat product ban gaya tha, duplicate hai" maxLength={300} />
          </Field>
        </div>
      )}
    </div>
  );
}

function DeleteVariantModal({ variant, onClose, onDone, isOwner = false, role = "Owner", actorName = "Owner" }: { variant: Variant; onClose: () => void; onDone: () => void; isOwner?: boolean; role?: string; actorName?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [override, setOverride] = useState(false);
  const [reason, setReason] = useState("");
  const useOverride = isOwner && override;
  const mut = useMutation({
    mutationFn: async () => await api.deleteVariant({
      id: variant.id, force: useOverride, reason: useOverride ? reason.trim() : "",
      actorRole: asRole(role), actorName,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Delete nahi ho saka."),
  });
  const doDelete = () => {
    if (useOverride && reason.trim().length < 3) { setError("Owner Override ke liye reason lazmi hai — audit log mein wajah record hogi."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={`Delete Variant — ${variant.sku}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-[var(--text)]">
          Variant <b>{variant.sku}</b> ({variant.label}) — {variant.productName} — hamesha ke liye delete ho jayega.
          Yeh tabhi ho sakta hai jab is mein koi stock (on hand / reserved / damaged) na ho aur yeh kisi purani
          sale, purchase, order ya return mein istemal na hua ho. Na ho sakay to wajah yahin bata di jayegi —
          aisi surat mein product ko Edit se <b>Inactive</b> kar dein, record mehfooz rahega.
        </p>
        {isOwner && <OwnerOverrideBox override={override} setOverride={setOverride} reason={reason} setReason={setReason} fieldLabel="Reason (audit log mein record hoga) *" />}
        <FormError message={error} />
        <div className="flex gap-2">
          <button type="button" className={`${btnGhost} flex-1`} onClick={onClose}>Cancel</button>
          <button type="button" className={`${btnDanger} flex-1`} disabled={mut.isPending} onClick={doDelete}>
            <Trash2 size={15} strokeWidth={2} aria-hidden="true" /> {mut.isPending ? "Delete ho raha hai…" : useOverride ? "Owner Override se Delete Karein" : "Delete Karein"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function DeleteProductModal({ product, onClose, onDone, isOwner = false, role = "Owner", actorName = "Owner" }: { product: Product; onClose: () => void; onDone: () => void; isOwner?: boolean; role?: string; actorName?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [override, setOverride] = useState(false);
  const [reason, setReason] = useState("");
  const useOverride = isOwner && override;
  const mut = useMutation({
    mutationFn: async () => await api.deleteProduct({
      id: product.id, force: useOverride, reason: useOverride ? reason.trim() : "",
      actorRole: asRole(role), actorName,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Delete nahi ho saka."),
  });
  const doDelete = () => {
    if (useOverride && reason.trim().length < 3) { setError("Owner Override ke liye reason lazmi hai — audit log mein wajah record hogi."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={`Delete Product — ${product.name}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-[var(--text)]">
          <b>{product.name}</b> apne tamam {product.variants.length} variant(s) ke saath hamesha ke liye delete ho jayega.
          Yeh tabhi ho sakta hai jab kisi variant mein stock na ho aur koi variant kisi purani sale, purchase,
          order ya return mein istemal na hua ho. Rukawat aayi to SKU ke saath wajah bata di jayegi —
          aisi surat mein product ko Edit se <b>Inactive</b> kar dein.
        </p>
        {isOwner && <OwnerOverrideBox override={override} setOverride={setOverride} reason={reason} setReason={setReason} fieldLabel="Reason (audit log mein record hoga) *" />}
        <FormError message={error} />
        <div className="flex gap-2">
          <button type="button" className={`${btnGhost} flex-1`} onClick={onClose}>Cancel</button>
          <button type="button" className={`${btnDanger} flex-1`} disabled={mut.isPending} onClick={doDelete}>
            <Trash2 size={15} strokeWidth={2} aria-hidden="true" /> {mut.isPending ? "Delete ho raha hai…" : useOverride ? "Owner Override se Delete Karein" : "Delete Karein"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function BulkCostsModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const variants = useQuery({ queryKey: ["variants"], queryFn: () => api.listVariants({}) });
  const [search, setSearch] = useState("");
  const [onlyZero, setOnlyZero] = useState(true);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const all = variants.data?.variants ?? [];
  const q = search.trim().toLowerCase();
  const list = all.filter((v) => {
    if (onlyZero && v.cost !== 0 && edits[v.id] === undefined) return false;
    if (q && !`${v.sku} ${v.productName} ${v.label}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const changed = all.filter((v) => {
    const e = edits[v.id];
    return e !== undefined && e.trim() !== "" && Number(e) !== v.cost && Number.isFinite(Number(e)) && Number(e) >= 0;
  });

  const mut = useMutation({
    mutationFn: async () => await api.bulkUpdateCosts({ items: changed.map((v) => ({ id: v.id, cost: Math.round(Number(edits[v.id])) })) }),
    onSuccess: (data) => {
      setResult(`${data.updated} variants ki cost save ho gayi — ab profit aur stock value in ka theek aayega.`);
      setTimeout(onDone, 1600);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Costs save nahi ho sakin."),
  });

  return (
    <Modal title="Bulk Costs — Ek Saath Cost Darj Karein" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-[var(--dim)]">
          Cost ke baghair profit report aur stock value theek nahi aata. Yahan har variant ki cost ek hi screen
          par likh kar ek saath save karein — sirf cost badlegi, price aur stock waisay ke waisay rahenge.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="SKU ya product search karein" className={`${inputCls} min-w-44 flex-1`} placeholder="Search SKU / product…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="flex items-center gap-2 text-sm text-[var(--text)]">
            <input type="checkbox" checked={onlyZero} onChange={(e) => setOnlyZero(e.target.checked)} className="h-5 w-5" />
            Sirf cost Rs 0 wale
          </label>
        </div>
        {variants.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
        {variants.data && list.length === 0 && (
          <p className="rounded-lg bg-[var(--good-soft)] px-3 py-2 text-sm font-medium text-[var(--good)]">Is filter mein koi variant nahi — sab ki cost darj hai. 🎉</p>
        )}
        {list.length > 0 && (
          <div className="max-h-80 overflow-y-auto rounded-lg border border-[var(--border)]">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                  <th className={thCls}>SKU</th><th className={thCls}>Price</th><th className={thCls}>Cost (Rs)</th>
                </tr>
              </thead>
              <tbody>
                {list.map((v) => (
                  <tr key={v.id} className="border-b border-[var(--border)] last:border-0">
                    <td className={tdCls}><b>{v.sku}</b><span className="block text-xs text-[var(--dim)]">{v.productName} — {v.label} · on hand {v.onHand}</span></td>
                    <td className={tdCls}>{rs(v.salePrice > 0 ? v.salePrice : v.price)}</td>
                    <td className={tdCls}>
                      <input
                        {...FIELDS.bulkUpdateCosts.items.cost}
                        aria-label={`${v.sku} ki cost`}
                        className={`${inputCls} w-28`}
                        type="number"
                        value={edits[v.id] ?? String(v.cost)}
                        onChange={(e) => setEdits((m) => ({ ...m, [v.id]: e.target.value }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <FormError message={error} />
        {result && <p className="rounded-lg bg-[var(--good-soft)] px-3 py-2 text-sm font-medium text-[var(--good)]">{result}</p>}
        <button
          type="button"
          className={`${btnGold} w-full`}
          disabled={mut.isPending || changed.length === 0}
          onClick={() => { setError(null); mut.mutate(); }}
        >
          {mut.isPending ? "Save ho raha hai…" : changed.length > 0 ? `${changed.length} Costs Save Karein` : "Koi change nahi — cost likhein"}
        </button>
      </div>
    </Modal>
  );
}

function LabelsModal({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const storeName = settings.data?.storeName ?? "GiftWALA";
  const all = useMemo(
    () => products.flatMap((p) => p.variants.map((v) => ({ p, v }))),
    [products],
  );
  const [selected, setSelected] = useState<Set<number>>(() => new Set(all.map((x) => x.v.id)));
  const [copies, setCopies] = useState("1");
  const [search, setSearch] = useState("");
  const copiesN = Math.min(30, Math.max(1, Math.round(Number(copies || 1)) || 1));
  const q = search.trim().toLowerCase();
  const visible = all.filter((x) => !q || `${x.v.sku} ${x.p.name} ${x.v.label}`.toLowerCase().includes(q));
  const chosen = all.filter((x) => selected.has(x.v.id));

  const toggle = (id: number) =>
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  return (
    <Modal title="Barcode Labels — Print Karein" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-[var(--dim)]">
          Jin variants ke labels chahiyein un par tick rehne dein, copies select karein aur Print dabayein —
          print mein sirf labels aayenge. Barcode variant ke barcode number se banta hai; barcode na ho to SKU se.
          Scanner se yahi barcode parh kar Sale mein product cart mein aa jata hai.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-44 flex-1">
            <Field label="Search">
              <input aria-label="Label search" className={inputCls} placeholder="SKU / product…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </Field>
          </div>
          <div className="w-24">
            <Field label="Copies">
              <input aria-label="Har label ki copies" className={inputCls} type="number" min={1} max={30} value={copies} onChange={(e) => setCopies(e.target.value)} />
            </Field>
          </div>
          <button type="button" className={btnGhost} onClick={() => setSelected(new Set(visible.map((x) => x.v.id)))}>Dikhnay wale sab select</button>
          <button type="button" className={btnGhost} onClick={() => setSelected(new Set())}>Sab clear</button>
        </div>
        <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-[var(--border)] p-2">
          {visible.map(({ p, v }) => (
            <label key={v.id} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm text-[var(--text)] hover:bg-[var(--surface2)]">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={selected.has(v.id)} onChange={() => toggle(v.id)} />
              <span className="min-w-0 truncate"><b>{v.sku}</b> — {p.name} ({v.label}) · {rs(v.salePrice > 0 ? v.salePrice : v.price)}</span>
            </label>
          ))}
          {visible.length === 0 && <p className="px-2 py-1 text-sm text-[var(--dim)]">Is search mein koi variant nahi.</p>}
        </div>
        <p className="text-sm font-semibold text-[var(--text)]">{chosen.length} variants × {copiesN} copies = {chosen.length * copiesN} labels</p>
        {chosen.length > 0 ? (
          <div id="print-sheet" className="rounded-lg bg-white p-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {chosen.flatMap(({ p, v }) =>
                Array.from({ length: copiesN }, (_, i) => (
                  <div key={`${v.id}-${i}`} className="flex flex-col items-center border border-neutral-300 bg-white px-2 py-2 text-center text-black">
                    <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-neutral-500">{storeName}</p>
                    <p className="line-clamp-1 w-full text-xs font-semibold">{p.name}</p>
                    <p className="text-[10px] text-neutral-600">{v.label}</p>
                    <p className="text-base font-extrabold">{rs(v.salePrice > 0 ? v.salePrice : v.price)}</p>
                    <BarcodeSvg value={v.barcode || v.sku} height={36} />
                    <p className="text-[10px] font-medium tracking-wider">{v.barcode || v.sku}</p>
                  </div>
                )),
              )}
            </div>
          </div>
        ) : (
          <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm font-medium text-[var(--warn)]">Koi variant select nahi — pehle upar se tick karein.</p>
        )}
        <button type="button" className={`${btnGold} w-full`} disabled={chosen.length === 0} onClick={() => window.print()}>
          <Printer size={16} strokeWidth={2} aria-hidden="true" /> Labels Print Karein
        </button>
      </div>
    </Modal>
  );
}
