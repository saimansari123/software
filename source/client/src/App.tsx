import { useState, type ComponentType } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
LayoutDashboard, Package, ReceiptText, ShoppingCart, Boxes, Globe,
Truck, Undo2, Users, Factory, Wallet, BarChart3, Settings,
Menu, X, Check, UserRound, Plus, ArrowRight, AlertTriangle,
Banknote, HandCoins, Warehouse, type LucideProps,
} from "lucide-react";
import { api } from "./api";
import logoDark from "./assets/giftwala-logo-dark.png";
import logoLight from "./assets/giftwala-logo-light.png";
import { EmptyState, FIELDS, Field, FormError, Modal, SectionTitle, StatusPill, btnGold, dtime, inputCls, rs } from "./ui";
import { InventoryView, ProductsView } from "./views/catalog";
import { PurchasesView, SalesView } from "./views/sales";
import { CourierView, OrdersView, ReturnsView } from "./views/orders";
import { CustomersView, SuppliersView } from "./views/people";
import { MoneyView, ReportsView, SettingsView } from "./views/money";

type View =
  | "dashboard" | "products" | "sales" | "purchases" | "inventory" | "orders"
  | "courier" | "returns" | "customers" | "suppliers" | "money" | "reports" | "settings";

type NavIcon = ComponentType<LucideProps>;
const NAV: { id: View; label: string; shortLabel?: string; Icon: NavIcon }[] = [
  { id: "dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { id: "products", label: "Products", Icon: Package },
  { id: "sales", label: "Sales", Icon: ReceiptText },
  { id: "purchases", label: "Purchases", Icon: ShoppingCart },
  { id: "inventory", label: "Inventory", Icon: Boxes },
  { id: "orders", label: "Website Orders", shortLabel: "Orders", Icon: Globe },
  { id: "courier", label: "Courier", Icon: Truck },
  { id: "returns", label: "Returns", Icon: Undo2 },
  { id: "customers", label: "Customers", Icon: Users },
  { id: "suppliers", label: "Suppliers", Icon: Factory },
  { id: "money", label: "Expenses & Payments", shortLabel: "Payments", Icon: Wallet },
  { id: "reports", label: "Reports", Icon: BarChart3 },
  { id: "settings", label: "Settings & Backup", shortLabel: "Settings", Icon: Settings },
];

type StaffSession = { id: number; name: string; role: string } | null;

const ROLE_MODULES: Record<string, View[]> = {
  Owner: ["dashboard", "products", "sales", "purchases", "inventory", "orders", "courier", "returns", "customers", "suppliers", "money", "reports", "settings"],
  Manager: ["dashboard", "products", "sales", "purchases", "inventory", "orders", "courier", "returns", "customers", "suppliers", "money", "reports"],
  Sales: ["dashboard", "sales", "orders", "courier", "returns", "customers"],
  Inventory: ["dashboard", "products", "purchases", "inventory", "orders", "returns"],
  Accounts: ["dashboard", "sales", "purchases", "customers", "suppliers", "money", "reports"],
};

function loadSession(): StaffSession {
  try {
    const raw = window.localStorage.getItem("gw-staff-session");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StaffSession;
    return parsed && typeof parsed.id === "number" ? parsed : null;
  } catch {
    return null;
  }
}

export function App() {
  const [view, setView] = useState<View>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [session, setSession] = useState<StaffSession>(loadSession);
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const role = session?.role ?? "Owner";
  const allowed: View[] = ROLE_MODULES[role] ?? ["dashboard", "products", "sales", "purchases", "inventory", "orders", "courier", "returns", "customers", "suppliers", "money", "reports", "settings"];
  const effectiveView: View = allowed.includes(view) ? view : "dashboard";
  const nav = NAV.filter((n) => allowed.includes(n.id));

  const applySession = (s: StaffSession) => {
    setSession(s);
    try {
      if (s) window.localStorage.setItem("gw-staff-session", JSON.stringify(s));
      else window.localStorage.removeItem("gw-staff-session");
    } catch { /* storage unavailable */ }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div className="mx-auto flex max-w-7xl gap-0 lg:gap-6 lg:px-4">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col py-5 lg:flex">
          <div className="px-2">
            <div>
              <BrandLogo className="h-14 w-auto" />
              <p className="sr-only">{settings.data?.storeName ?? "GiftWALA"}</p>
              <p className="mt-1.5 text-[10px] font-bold tracking-[0.14em] text-[var(--accent)]">LOCAL BUSINESS SOFTWARE</p>
            </div>
            <div className="mt-3 h-px w-full bg-[var(--border)]" />
          </div>
          <StaffSwitcher session={session} onChange={applySession} />
          <nav aria-label="Modules" className="mt-4 flex-1 space-y-0.5 overflow-y-auto pr-1">
            {nav.map((n) => {
              const Icon = n.Icon;
              const active = effectiveView === n.id;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setView(n.id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--text)] font-semibold text-[var(--bg)] shadow-sm"
                      : "text-[var(--text)] hover:bg-[var(--surface2)]"
                  }`}
                >
                  <Icon size={19} strokeWidth={active ? 2.2 : 1.9} aria-hidden="true" className={active ? "text-[var(--gold)]" : "text-[var(--dim)]"} />
                  <span className="truncate">{n.label}</span>
                </button>
              );
            })}
          </nav>
          <p className="px-2 pt-3 text-xs text-[var(--dim)]">Stock sirf ledger se badalta hai — har change ka record mehfooz hai.</p>
        </aside>

        <main className="min-w-0 flex-1 px-3 pb-24 pt-4 sm:px-4 lg:pb-10 lg:pt-5">
          {/* Mobile header — slim bar: title + burger, role in one small row */}
          <div className="mb-4 lg:hidden">
            <div className="relative">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <BrandLogo className="h-9 w-auto shrink-0" />
                  <span className="sr-only">{settings.data?.storeName ?? "GiftWALA"}</span>
                  <span className="hidden text-[10px] font-bold tracking-widest text-[var(--accent)] min-[420px]:inline">BUSINESS SOFTWARE</span>
                </div>
                <button
                  type="button"
                  aria-label={`Menu — module select karein (abhi: ${nav.find((n) => n.id === effectiveView)?.label ?? "Dashboard"})`}
                  aria-expanded={menuOpen}
                  aria-haspopup="true"
                  onClick={() => setMenuOpen((o) => !o)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  {menuOpen ? <X size={20} strokeWidth={2} aria-hidden="true" /> : <Menu size={20} strokeWidth={2} aria-hidden="true" />}
                </button>
              </div>
              <div className="mt-2 h-0.5 w-full bg-[var(--gold)]" />
              {menuOpen && (
                <nav
                  aria-label="Sab modules"
                  className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-[60vh] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl"
                >
                  <p className="px-3 pb-1 pt-1.5 text-[11px] font-bold tracking-widest text-[var(--dim)]">
                    ABHI: {nav.find((n) => n.id === effectiveView)?.label?.toUpperCase() ?? "DASHBOARD"}
                  </p>
                  {nav.map((n) => {
                    const Icon = n.Icon;
                    const active = effectiveView === n.id;
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => { setView(n.id); setMenuOpen(false); }}
                        aria-current={active ? "page" : undefined}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium ${
                          active
                            ? "bg-[var(--text)] font-semibold text-[var(--bg)]"
                            : "text-[var(--text)] hover:bg-[var(--surface2)]"
                        }`}
                      >
                        <Icon size={19} strokeWidth={active ? 2.2 : 1.9} aria-hidden="true" className={active ? "text-[var(--gold)]" : "text-[var(--dim)]"} />
                        <span className="truncate">{n.label}</span>
                        {active && <Check size={16} strokeWidth={2.5} aria-hidden="true" className="ml-auto shrink-0" />}
                      </button>
                    );
                  })}
                </nav>
              )}
            </div>
            <div className="mt-2.5">
              <StaffSwitcher compact session={session} onChange={applySession} />
            </div>
          </div>

          {effectiveView === "dashboard" && <Dashboard go={setView} />}
          {effectiveView === "products" && <ProductsView role={role} actorName={session?.name ?? "Owner"} />}
          {effectiveView === "sales" && <SalesView />}
          {effectiveView === "purchases" && <PurchasesView />}
          {effectiveView === "inventory" && <InventoryView role={role} actorName={session?.name ?? "Owner"} />}
          {effectiveView === "orders" && <OrdersView />}
          {effectiveView === "courier" && <CourierView />}
          {effectiveView === "returns" && <ReturnsView />}
          {effectiveView === "customers" && <CustomersView />}
          {effectiveView === "suppliers" && <SuppliersView />}
          {effectiveView === "money" && <MoneyView />}
          {effectiveView === "reports" && <ReportsView />}
          {effectiveView === "settings" && <SettingsView />}
        </main>
      </div>

      {/* Mobile bottom nav — most-used modules */}
      <nav aria-label="Quick modules" className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--surface)] pb-safe lg:hidden">
        <div className="grid grid-cols-5">
          {(["dashboard", "sales", "orders", "inventory", "money"] as View[]).filter((id) => allowed.includes(id)).map((id) => {
            const n = NAV.find((x) => x.id === id) as (typeof NAV)[number];
            const Icon = n.Icon;
            const active = effectiveView === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => { setView(id); setMenuOpen(false); }}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center gap-1 py-2 text-[11px] font-medium ${active ? "font-semibold text-[var(--text)]" : "text-[var(--dim)]"}`}
              >
                <span className={`flex h-7 w-12 items-center justify-center rounded-full ${active ? "bg-[var(--gold-soft)]" : ""}`}>
                  <Icon size={20} strokeWidth={active ? 2.3 : 1.9} aria-hidden="true" className={active ? "text-[var(--accent)]" : ""} />
                </span>
                {n.shortLabel ?? n.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function Dashboard({ go }: { go: (v: View) => void }) {
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api.getDashboard({}) });
  const d = dash.data;
  const isEmpty = d && d.todaySalesCount === 0 && d.totalSalesAllTime === 0 && d.lowStockCount === 0 && d.recentAudit.length === 0;

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex gap-2">
            <button type="button" className={`${btnGold} inline-flex items-center gap-1.5`} onClick={() => go("sales")}><Plus size={16} strokeWidth={2.5} aria-hidden="true" /> New Sale</button>
            <button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]" onClick={() => go("orders")}><Plus size={16} strokeWidth={2.5} aria-hidden="true" /> New Order</button>
          </div>
        }
      >
        Dashboard — Aaj ka Hisab
      </SectionTitle>
      {dash.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {dash.error && <p className="text-sm text-[var(--bad)]">Dashboard load nahi ho saka. Dobara try karein.</p>}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Aaj ki Sales", value: rs(d.todaySales), sub: `${d.todaySalesCount} invoices aaj`, view: "sales" as View, Icon: ReceiptText, tone: "bg-[var(--gold-soft)] text-[var(--accent)]" },
              { label: "Orders Pack Karne Hain", value: String(d.ordersToPack), sub: `${d.ordersInTransit} raste mein`, view: "orders" as View, Icon: Package, tone: "bg-[var(--info-soft)] text-[var(--info)]" },
              { label: "COD Pending", value: rs(d.codPending), sub: "courier se aana hai", view: "courier" as View, Icon: Truck, tone: "bg-[var(--warn-soft)] text-[var(--warn)]" },
              { label: "Low Stock", value: String(d.lowStockCount), sub: "stock reorder level se neeche", view: "inventory" as View, Icon: AlertTriangle, tone: "bg-[var(--bad-soft)] text-[var(--bad)]" },
              { label: "Customer Dues", value: rs(d.customerDues), sub: "receivable", view: "customers" as View, Icon: HandCoins, tone: "bg-[var(--good-soft)] text-[var(--good)]" },
              { label: "Supplier Payables", value: rs(d.supplierPayables), sub: "dena hai", view: "suppliers" as View, Icon: Banknote, tone: "bg-[var(--warn-soft)] text-[var(--warn)]" },
              { label: "Stock Value (cost)", value: rs(d.stockValue), sub: "godam ki qeemat", view: "inventory" as View, Icon: Warehouse, tone: "bg-[var(--surface2)] text-[var(--text)]" },
              { label: "Returns Pending", value: String(d.pendingReturns), sub: "inspection baqi", view: "returns" as View, Icon: Undo2, tone: "bg-[var(--info-soft)] text-[var(--info)]" },
            ].map((c) => {
              const CardIcon = c.Icon;
              return (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => go(c.view)}
                  className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3.5 text-left transition-shadow hover:shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--dim)]">{c.label}</p>
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${c.tone}`}>
                      <CardIcon size={17} strokeWidth={2} aria-hidden="true" />
                    </span>
                  </div>
                  <p className="font-display mt-1.5 text-[22px] font-extrabold leading-none text-[var(--text)]">{c.value}</p>
                  <p className="mt-1.5 text-xs text-[var(--dim)]">{c.sub}</p>
                </button>
              );
            })}
          </div>

          {isEmpty && (
            <div className="mt-4">
              <EmptyState
                title="Software tayyar hai — pehla step lein"
                hint="Shuru is tarah karein: 1) Products mein apne products aur opening stock add karein, 2) Customers/Suppliers save karein, 3) pehli Sale ya Purchase banayein. Dashboard, stock aur balances khud update hona shuru ho jayenge."
              />
            </div>
          )}

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Low Stock — Reorder Karein</h3>
              {d.lowStock.length === 0 ? (
                <p className="text-sm text-[var(--dim)]">Koi variant reorder level par nahi. Sab theek hai.</p>
              ) : (
                <ul className="space-y-1.5">
                  {d.lowStock.map((l) => (
                    <li key={l.sku} className="flex items-center justify-between border-b border-[var(--border)] pb-1.5 text-sm text-[var(--text)]">
                      <span><b>{l.sku}</b> — {l.name}</span>
                      <span className="font-bold text-[var(--bad)]">available {l.available} / level {l.reorderLevel}</span>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)] underline underline-offset-2" onClick={() => go("purchases")}>
                Purchase bill banayein <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Recent Sales</h3>
              {d.recentSales.length === 0 ? (
                <p className="text-sm text-[var(--dim)]">Abhi koi sale nahi.</p>
              ) : (
                <ul className="space-y-1.5">
                  {d.recentSales.map((s) => (
                    <li key={s.invoiceNo} className="flex items-center justify-between border-b border-[var(--border)] pb-1.5 text-sm text-[var(--text)]">
                      <span><b>{s.invoiceNo}</b> — {s.customerName}<span className="block text-xs text-[var(--dim)]">{dtime(s.createdAt)}</span></span>
                      <span className="text-right"><b>{rs(s.total)}</b> <StatusPill status={s.paymentStatus} /></span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {d.recentAudit.length > 0 && (
            <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Recent Activity</h3>
              <ul className="space-y-1.5 text-sm text-[var(--text)]">
                {d.recentAudit.map((a, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] pb-1.5 last:border-0">
                    <span><b>{a.module}</b> — {a.action} {a.recordRef && <span className="font-semibold">{a.recordRef}</span>} {a.detail && <span className="text-[var(--dim)]">· {a.detail}</span>}</span>
                    <span className="text-xs text-[var(--dim)]">{dtime(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function BrandLogo({ className }: { className?: string }) {
  // Brand wordmark ships in two variants: white "Gift" lettering for dark
  // backgrounds, black lettering for light ones. <picture> picks the right
  // one from the same prefers-color-scheme the theme uses.
  return (
    <picture>
      <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
      <img
        src={logoLight}
        alt="GiftWALA — Customized Gifts & Accessories"
        width={1100}
        height={550}
        className={className}
      />
    </picture>
  );
}

function StaffSwitcher({ session, onChange, compact = false }: { session: StaffSession; onChange: (s: StaffSession) => void; compact?: boolean }) {
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api.listStaff({}) });
  const [pinFor, setPinFor] = useState<{ id: number; name: string; role: string } | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const members = (staff.data?.staff ?? []).filter((s) => s.active);

  const verifyMut = useMutation({
    mutationFn: async () => {
      if (!pinFor) throw new Error("Member select nahi hua.");
      return await api.verifyStaffPin({ id: pinFor.id, pin });
    },
    onSuccess: (data) => {
      if (data.ok && pinFor) {
        onChange({ id: pinFor.id, name: data.name, role: data.role });
        setPinFor(null); setPin(""); setError(null);
      } else {
        setError("PIN ghalat hai — dobara try karein.");
      }
    },
    onError: (e) => setError(e instanceof Error ? e.message : "PIN check nahi ho saka."),
  });

  const pick = (value: string) => {
    if (value === "owner") { onChange(null); return; }
    const m = members.find((x) => x.id === Number(value));
    if (!m) return;
    if (m.hasPin) { setPinFor({ id: m.id, name: m.name, role: m.role }); setPin(""); setError(null); }
    else onChange({ id: m.id, name: m.name, role: m.role });
  };

  const pinModal = pinFor ? (
        <Modal title={`${pinFor.name} — PIN likhein`} onClose={() => setPinFor(null)}>
          <form
            className="space-y-3"
            onSubmit={(e) => { e.preventDefault(); setError(null); verifyMut.mutate(); }}
          >
            <Field label={`${pinFor.name} (${pinFor.role}) ka PIN`}>
              <input
                {...FIELDS.verifyStaffPin.pin}
                aria-label="Staff PIN"
                className={inputCls}
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                placeholder="••••"
              />
            </Field>
            <FormError message={error} />
            <button type="submit" className={`${btnGold} w-full`} disabled={verifyMut.isPending}>
              {verifyMut.isPending ? "Check ho raha hai…" : "Switch Karein"}
            </button>
          </form>
        </Modal>
  ) : null;

  const roleSelect = (
    <select
      aria-label="Apna naam / role select karein"
      className="w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm font-semibold text-[var(--text)]"
      value={session ? String(session.id) : "owner"}
      onChange={(e) => pick(e.target.value)}
    >
      <option value="owner">Owner (full access)</option>
      {members.map((m) => <option key={m.id} value={m.id}>{m.name} — {m.role}</option>)}
    </select>
  );

  if (compact) {
    return (
      <div>
        <label className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] text-[var(--dim)]">
            <UserRound size={16} strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="sr-only">Kon use kar raha hai (role)</span>
          {roleSelect}
        </label>
        {pinModal}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <label className="block">
        <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold tracking-widest text-[var(--dim)]">
          <UserRound size={13} strokeWidth={2.2} aria-hidden="true" /> KON USE KAR RAHA HAI (ROLE)
        </span>
        {roleSelect}
      </label>
      <p className="mt-1 text-[11px] text-[var(--dim)]">
        {session
          ? `${session.name} (${session.role}) ke tor par chal raha hai — sirf is role ke modules nazar aayenge.`
          : members.length === 0
            ? "Staff add karne ke liye Settings → Staff & Roles. Abhi Owner mode hai."
            : "Owner mode — sab modules nazar aa rahe hain."}
      </p>
      {pinModal}
    </div>
  );
}
