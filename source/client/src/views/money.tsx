import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { X, TrendingUp, TriangleAlert } from "lucide-react";
import { api } from "../api";
import {
EmptyState, FIELDS, Field, FormError, Modal, SectionTitle, StatusPill, TableWrap,
btnGhost, btnGold, btnSmall, downloadFile, dtime, inputCls, rs, tdCls, thCls, toCsv,
} from "../ui";

const EXPENSE_CATEGORIES = ["Packaging", "Ads / Marketing", "Rent", "Utilities / Internet", "Salaries", "Delivery / Fuel", "Printing", "Software", "Other"];
const KIND_LABELS: Record<string, string> = {
  customer_receipt: "Customer Receipt",
  supplier_payment: "Supplier Payment",
  cod_settlement: "COD Settlement",
  refund: "Refund",
};

export function MoneyView() {
  const qc = useQueryClient();
  const payments = useQuery({ queryKey: ["payments"], queryFn: () => api.listPayments({ limit: 200 }) });
  const expenses = useQuery({ queryKey: ["expenses"], queryFn: () => api.listExpenses({ limit: 200 }) });
  const [tab, setTab] = useState<"payments" | "expenses">("payments");
  const [showExpense, setShowExpense] = useState(false);
  const [showPayment, setShowPayment] = useState(false);

  const delExpense = useMutation({
    mutationFn: async (id: number) => await api.deleteExpense({ id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["expenses"] }),
    onError: () => {},
  });

  const inTotal = (payments.data?.payments ?? []).filter((p) => p.kind === "customer_receipt" || p.kind === "cod_settlement").reduce((a, p) => a + p.amount, 0);
  const outTotal = (payments.data?.payments ?? []).filter((p) => p.kind === "supplier_payment" || p.kind === "refund").reduce((a, p) => a + p.amount, 0);

  const exportPayments = () => {
    const out: (string | number)[][] = [["Date", "Type", "Party", "Reference", "Amount", "Method", "Notes"]];
    for (const p of payments.data?.payments ?? []) out.push([dtime(p.createdAt), KIND_LABELS[p.kind] ?? p.kind, p.partyName, p.refLabel, p.amount, p.method, p.notes]);
    downloadFile("giftwala-payments.csv", toCsv(out), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex gap-2">
            <button type="button" className={btnGhost} onClick={exportPayments}>Payments CSV</button>
            <button type="button" className={btnGhost} onClick={() => setShowPayment(true)}>+ Record Payment</button>
            <button type="button" className={btnGold} onClick={() => setShowExpense(true)}>+ Add Expense</button>
          </div>
        }
      >
        Expenses &amp; Payments
      </SectionTitle>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-xs font-semibold tracking-wide text-[var(--dim)]">Money In (receipts + COD)</p>
          <p className="font-display mt-1 text-xl font-bold text-[var(--good)]">{rs(inTotal)}</p>
        </div>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-xs font-semibold tracking-wide text-[var(--dim)]">Money Out (suppliers + refunds)</p>
          <p className="font-display mt-1 text-xl font-bold text-[var(--bad)]">{rs(outTotal)}</p>
        </div>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-xs font-semibold tracking-wide text-[var(--dim)]">Operating Expenses</p>
          <p className="font-display mt-1 text-xl font-bold text-[var(--text)]">{rs(expenses.data?.total ?? 0)}</p>
        </div>
      </div>
      <div className="mb-3 flex gap-2">
        <button type="button" className={tab === "payments" ? "rounded-lg bg-[var(--text)] px-4 py-2 text-sm font-semibold text-[var(--bg)]" : btnGhost} onClick={() => setTab("payments")}>Payments Ledger</button>
        <button type="button" className={tab === "expenses" ? "rounded-lg bg-[var(--text)] px-4 py-2 text-sm font-semibold text-[var(--bg)]" : btnGhost} onClick={() => setTab("expenses")}>Operating Expenses</button>
      </div>
      {tab === "payments" && (
        <>
          {payments.data && payments.data.payments.length === 0 && (
            <EmptyState title="Abhi koi payment record nahi" hint="Invoice par payment lene, supplier ko payment karne ya COD settlement par entry yahan khud ban jayegi. Alag se bhi Record Payment se entry kar sakte hain." />
          )}
          {(payments.data?.payments ?? []).length > 0 && (
            <TableWrap>
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                    <th className={thCls}>Date</th><th className={thCls}>Type</th><th className={thCls}>Party</th>
                    <th className={thCls}>Reference</th><th className={thCls}>Amount</th><th className={thCls}>Method</th>
                  </tr>
                </thead>
                <tbody>
                  {(payments.data?.payments ?? []).map((p) => (
                    <tr key={p.id} className="border-b border-[var(--border)] last:border-0">
                      <td className={`${tdCls} whitespace-nowrap`}>{dtime(p.createdAt)}</td>
                      <td className={tdCls}>{KIND_LABELS[p.kind] ?? p.kind}</td>
                      <td className={tdCls}>{p.partyName}</td>
                      <td className={tdCls}>{p.refLabel}</td>
                      <td className={tdCls}>
                        <span className={p.kind === "supplier_payment" || p.kind === "refund" ? "font-semibold text-[var(--bad)]" : "font-semibold text-[var(--good)]"}>
                          {p.kind === "supplier_payment" || p.kind === "refund" ? "−" : "+"}{rs(p.amount)}
                        </span>
                      </td>
                      <td className={tdCls}>{p.method}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </>
      )}
      {tab === "expenses" && (
        <>
          {expenses.data && expenses.data.expenses.length === 0 && (
            <EmptyState title="Abhi koi expense nahi" hint="Packaging, ads, rent, internet — yeh operating expenses hain. Maal ki khareed (inventory) Purchases mein jaati hai, yahan nahi." />
          )}
          {(expenses.data?.expenses ?? []).length > 0 && (
            <TableWrap>
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                    <th className={thCls}>Date</th><th className={thCls}>Category</th><th className={thCls}>Description</th>
                    <th className={thCls}>Amount</th><th className={thCls}>Method</th><th className={thCls}> </th>
                  </tr>
                </thead>
                <tbody>
                  {(expenses.data?.expenses ?? []).map((e) => (
                    <tr key={e.id} className="border-b border-[var(--border)] last:border-0">
                      <td className={`${tdCls} whitespace-nowrap`}>{dtime(e.createdAt)}</td>
                      <td className={tdCls}>{e.category}</td>
                      <td className={tdCls}>{e.description}</td>
                      <td className={tdCls}>{rs(e.amount)}</td>
                      <td className={tdCls}>{e.method}</td>
                      <td className={tdCls}><button type="button" className={btnSmall} onClick={() => delExpense.mutate(e.id)}>Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </>
      )}
      {showExpense && <AddExpenseModal onClose={() => setShowExpense(false)} onDone={() => { setShowExpense(false); qc.invalidateQueries({ queryKey: ["expenses"] }); }} />}
      {showPayment && <RecordPaymentModal onClose={() => setShowPayment(false)} onDone={() => { setShowPayment(false); qc.invalidateQueries({ queryKey: ["payments"] }); qc.invalidateQueries({ queryKey: ["sales"] }); qc.invalidateQueries({ queryKey: ["purchases"] }); qc.invalidateQueries({ queryKey: ["shipments"] }); }} />}
    </div>
  );
}

function AddExpenseModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0] as string);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Cash");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.addExpense({ category, description, amount: Number(amount || 0), method: method as "Cash" | "Bank / Wallet" }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Expense save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!description.trim()) { setError("Description lazmi hai."); return; }
    if (Number(amount || 0) < 1) { setError("Amount likhein."); return; }
    mut.mutate();
  };
  return (
    <Modal title="Add Operating Expense" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <select aria-label="Expense category" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Amount (Rs) *"><input {...FIELDS.addExpense.amount} aria-label="Expense amount" className={inputCls} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Description *"><input {...FIELDS.addExpense.description} aria-label="Expense description" className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Boxes + tape — 500 pcs" /></Field>
          <Field label="Method">
            <select aria-label="Payment method" className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
              {["Cash", "Bank / Wallet"].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Expense</button>
      </form>
    </Modal>
  );
}

function RecordPaymentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const sales = useQuery({ queryKey: ["sales"], queryFn: () => api.listSales({ limit: 150 }) });
  const purchases = useQuery({ queryKey: ["purchases"], queryFn: () => api.listPurchases({ limit: 150 }) });
  const shipments = useQuery({ queryKey: ["shipments"], queryFn: () => api.listShipments({ limit: 150 }) });
  const [kind, setKind] = useState("customer_receipt");
  const [linkId, setLinkId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Cash");
  const [partyName, setPartyName] = useState("");
  const [refLabel, setRefLabel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: async () => await api.recordPayment({
      kind: kind as "customer_receipt" | "supplier_payment" | "cod_settlement" | "refund",
      amount: Number(amount || 0), method: method as "Cash" | "Bank / Wallet" | "COD",
      partyName, refLabel,
      saleId: kind === "customer_receipt" && linkId ? Number(linkId) : null,
      purchaseId: kind === "supplier_payment" && linkId ? Number(linkId) : null,
      shipmentId: kind === "cod_settlement" && linkId ? Number(linkId) : null,
      notes: "Manual payment entry",
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Payment save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (Number(amount || 0) < 1) { setError("Amount likhein."); return; }
    mut.mutate();
  };
  return (
    <Modal title="Record Payment" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Payment type">
          <select aria-label="Payment type" className={inputCls} value={kind} onChange={(e) => { setKind(e.target.value); setLinkId(""); }}>
            <option value="customer_receipt">Customer receipt (invoice ke against)</option>
            <option value="supplier_payment">Supplier payment (bill ke against)</option>
            <option value="cod_settlement">Courier COD settlement</option>
            <option value="refund">Refund (customer ko wapas)</option>
          </select>
        </Field>
        {kind === "customer_receipt" && (
          <Field label="Invoice select karein (due wala)">
            <select aria-label="Invoice" className={inputCls} value={linkId} onChange={(e) => {
              setLinkId(e.target.value);
              const s = (sales.data?.sales ?? []).find((x) => x.id === Number(e.target.value));
              if (s) { setPartyName(s.customerName); setRefLabel(s.invoiceNo); setAmount(String(Math.max(0, s.total - s.paidAmount))); }
            }}>
              <option value="">— invoice —</option>
              {(sales.data?.sales ?? []).filter((s) => s.status === "confirmed" && s.paidAmount < s.total).map((s) => <option key={s.id} value={s.id}>{s.invoiceNo} — {s.customerName} · due {rs(s.total - s.paidAmount)}</option>)}
            </select>
          </Field>
        )}
        {kind === "supplier_payment" && (
          <Field label="Purchase bill select karein">
            <select aria-label="Purchase bill" className={inputCls} value={linkId} onChange={(e) => {
              setLinkId(e.target.value);
              const p = (purchases.data?.purchases ?? []).find((x) => x.id === Number(e.target.value));
              if (p) { setPartyName(p.supplierName); setRefLabel(p.billRef); setAmount(String(Math.max(0, p.total - p.paidAmount))); }
            }}>
              <option value="">— bill —</option>
              {(purchases.data?.purchases ?? []).filter((p) => p.status !== "cancelled" && p.paidAmount < p.total).map((p) => <option key={p.id} value={p.id}>{p.billRef} — {p.supplierName} · payable {rs(p.total - p.paidAmount)}</option>)}
            </select>
          </Field>
        )}
        {kind === "cod_settlement" && (
          <Field label="Shipment select karein">
            <select aria-label="Shipment" className={inputCls} value={linkId} onChange={(e) => {
              setLinkId(e.target.value);
              const s = (shipments.data?.shipments ?? []).find((x) => x.id === Number(e.target.value));
              if (s) { setPartyName(s.courierName); setRefLabel(s.awb); setAmount(String(Math.max(0, s.codExpected - s.codReceived))); }
            }}>
              <option value="">— shipment —</option>
              {(shipments.data?.shipments ?? []).filter((s) => s.codExpected > s.codReceived).map((s) => <option key={s.id} value={s.id}>{s.awb} — {s.courierName} · pending {rs(s.codExpected - s.codReceived)}</option>)}
            </select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Party name"><input {...FIELDS.recordPayment.partyName} aria-label="Party name" className={inputCls} value={partyName} onChange={(e) => setPartyName(e.target.value)} /></Field>
          <Field label="Reference"><input {...FIELDS.recordPayment.refLabel} aria-label="Reference" className={inputCls} value={refLabel} onChange={(e) => setRefLabel(e.target.value)} /></Field>
          <Field label="Amount (Rs) *"><input {...FIELDS.recordPayment.amount} aria-label="Amount" className={inputCls} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Method">
            <select aria-label="Method" className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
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

// ---------------- Reports ----------------

const CHART_COLORS = ["#c9a227", "#205d8a", "#1e7a4f", "#b3402a", "#6e675c", "#a05c07"];

export function ReportsView() {
  const reports = useQuery({ queryKey: ["reports"], queryFn: () => api.getReports({}) });
  const r = reports.data;
  const exportSummary = () => {
    if (!r) return;
    const rows: (string | number)[][] = [
      ["GiftWALA Report", new Date().toLocaleDateString("en-PK")],
      ["Total Sales", r.totalSales], ["Product Cost", r.totalCost], ["Gross Profit", r.grossProfit],
      ["Operating Expenses", r.totalExpenses], ["Net Estimate", r.netEstimate],
      ["Customer Receivables (due)", r.receivables], ["Supplier Payables", r.payables],
      ["COD Expected", r.codExpected], ["COD Received", r.codReceived], ["COD Difference", r.codDifference],
      ["Courier Fees", r.courierFees], ["Returns", r.returnsCount], ["Refunds", r.refundsTotal],
      ["Inventory Value (cost)", r.inventoryValue], ["Inventory Retail Value", r.inventoryRetailValue], ["Total Units", r.totalUnits],
    ];
    downloadFile("giftwala-report-summary.csv", toCsv(rows), "text/csv");
  };
  return (
    <div>
      <SectionTitle action={<button type="button" className={btnGhost} onClick={exportSummary}>Summary CSV Export</button>}>
        Reports
      </SectionTitle>
      {reports.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Total Sales", value: rs(r.totalSales), sub: `${r.salesCount} invoices` },
              { label: "Gross Profit", value: rs(r.grossProfit), sub: `cost ${rs(r.totalCost)}` },
              { label: "Operating Expenses", value: rs(r.totalExpenses), sub: "purchases se alag" },
              { label: "Net Estimate", value: rs(r.netEstimate), sub: "gross profit − expenses" },
              { label: "Customer Dues", value: rs(r.receivables), sub: "receivable" },
              { label: "Supplier Payables", value: rs(r.payables), sub: "dena hai" },
              { label: "Inventory Value", value: rs(r.inventoryValue), sub: `${r.totalUnits} units · retail ${rs(r.inventoryRetailValue)}` },
              { label: "COD Difference", value: rs(r.codDifference), sub: `expected ${rs(r.codExpected)}` },
            ].map((c) => (
              <div key={c.label} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                <p className="text-xs font-semibold tracking-wide text-[var(--dim)]">{c.label}</p>
                <p className="font-display mt-1 text-xl font-bold text-[var(--text)]">{c.value}</p>
                <p className="text-xs text-[var(--dim)]">{c.sub}</p>
              </div>
            ))}
          </div>
          {r.missingCostCount > 0 && (
            <div className="mt-4 flex items-start gap-3 rounded-[var(--radius)] border border-[var(--warn)] bg-[var(--warn-soft)] p-4">
              <TriangleAlert size={20} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--warn)]" />
              <div className="text-sm text-[var(--text)]">
                <p className="font-bold">Cost abhi bhi khaali hai — {r.missingCostCount} variants ({r.missingCostUnits} units) ki cost Rs 0 hai</p>
                <p className="mt-0.5 text-[var(--dim)]">Jab tak cost darj na ho, in variants ka profit aur stock value asal se kam dikhega. Products → <b>Bulk Costs</b> se sab ki cost ek saath darj karein — dobara type nahi karna parega, sirf numbers likhne hain.</p>
              </div>
            </div>
          )}
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Sales by Channel</h3>
              {r.byChannel.length === 0 ? <p className="text-sm text-[var(--dim)]">Abhi sales data nahi.</p> : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.byChannel}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="channel" tick={{ fontSize: 12, fill: "var(--dim)" }} />
                      <YAxis tick={{ fontSize: 12, fill: "var(--dim)" }} />
                      <Tooltip formatter={(value) => rs(Number(value ?? 0))} />
                      <Bar dataKey="total" fill="#c9a227" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Expenses by Category</h3>
              {r.expensesByCategory.length === 0 ? <p className="text-sm text-[var(--dim)]">Abhi expense data nahi.</p> : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={r.expensesByCategory} dataKey="total" nameKey="category" outerRadius={80} label={({ category }) => String(category ?? "")}>
                        {r.expensesByCategory.map((e, i) => <Cell key={e.category} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(value) => rs(Number(value ?? 0))} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Sales by Category</h3>
              {r.byCategory.length === 0 ? <p className="text-sm text-[var(--dim)]">Abhi data nahi.</p> : (
                <ul className="space-y-1.5 text-sm text-[var(--text)]">
                  {r.byCategory.map((c) => <li key={c.category} className="flex justify-between border-b border-[var(--border)] pb-1.5"><span>{c.category} · {c.qty} units</span><b>{rs(c.total)}</b></li>)}
                </ul>
              )}
            </div>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Courier &amp; Returns Summary</h3>
              <ul className="space-y-1.5 text-sm text-[var(--text)]">
                <li className="flex justify-between border-b border-[var(--border)] pb-1.5"><span>COD expected</span><b>{rs(r.codExpected)}</b></li>
                <li className="flex justify-between border-b border-[var(--border)] pb-1.5"><span>COD received</span><b>{rs(r.codReceived)}</b></li>
                <li className="flex justify-between border-b border-[var(--border)] pb-1.5"><span>Courier fees</span><b>{rs(r.courierFees)}</b></li>
                <li className="flex justify-between border-b border-[var(--border)] pb-1.5"><span>Total returns</span><b>{r.returnsCount}</b></li>
                <li className="flex justify-between"><span>Refunds diye</span><b>{rs(r.refundsTotal)}</b></li>
              </ul>
            </div>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">🏆 Best Sellers — Sab Se Zyada Bikne Wale</h3>
              {r.bestSellers.length === 0 ? <p className="text-sm text-[var(--dim)]">Abhi sales data nahi.</p> : (
                <ul className="space-y-1.5 text-sm text-[var(--text)]">
                  {r.bestSellers.map((b, i) => (
                    <li key={b.sku} className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-1.5">
                      <span><b className="text-[var(--accent)]">#{i + 1}</b> <b>{b.sku}</b> — {b.name}<span className="block text-xs text-[var(--dim)]">{b.qty} units bikay</span></span>
                      <span className="text-right"><b>{rs(b.revenue)}</b><span className="block text-xs text-[var(--good)]">profit {rs(b.profit)}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="font-display mb-2 flex items-center gap-2 text-base font-bold text-[var(--text)]"><TrendingUp size={18} strokeWidth={2} aria-hidden="true" className="text-[var(--accent)]" /> Per-Product Profit</h3>
              {r.productProfit.length === 0 ? <p className="text-sm text-[var(--dim)]">Abhi data nahi.</p> : (
                <div className="max-h-80 overflow-y-auto">
                  <ul className="space-y-1.5 text-sm text-[var(--text)]">
                    {r.productProfit.map((p) => (
                      <li key={p.name} className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-1.5">
                        <span>{p.name}<span className="block text-xs text-[var(--dim)]">{p.qty} units · revenue {rs(p.revenue)} · cost {rs(p.cost)}</span></span>
                        <b className={p.profit >= 0 ? "text-[var(--good)]" : "text-[var(--bad)]"}>{rs(p.profit)}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
          <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">🧊 Dead Stock — 30+ Din Se Nahi Bika</h3>
            {r.deadStock.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">Koi dead stock nahi — jo stock para hai woh bik raha hai, ya abhi 30 din nahi huay.</p>
            ) : (
              <>
                <ul className="space-y-1.5 text-sm text-[var(--text)]">
                  {r.deadStock.map((d) => (
                    <li key={d.sku} className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] pb-1.5">
                      <span><b>{d.sku}</b> — {d.name}<span className="block text-xs text-[var(--dim)]">{d.onHand} units para hai</span></span>
                      <span className="text-right"><b>{rs(d.stockValue)}</b> phansa hua<span className="block text-xs font-semibold text-[var(--bad)]">{d.daysSinceSale >= 9999 ? "kabhi nahi bika" : `${d.daysSinceSale} din se sale nahi`}</span></span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-[var(--dim)]">Is stock par paisa phansa hai — discount/coupon laga kar nikaalne ya dobara order na karne ka faisla yahin se karein.</p>
              </>
            )}
          </div>
          <p className="mt-3 text-xs text-[var(--dim)]">Note: Yeh management-level estimates hain. Tax filing aur statutory accounts ke liye accountant ki requirements ke mutabiq alag ledger features chahiye honge.</p>
        </>
      )}
    </div>
  );
}

// ---------------- Settings / Audit / Backup ----------------

const ROLES: { role: string; access: string }[] = [
  { role: "Owner", access: "Sab modules, prices/costs, users, settings, backup, reports" },
  { role: "Manager", access: "Sales, purchase, stock, courier, customers; selected reports" },
  { role: "Sales staff", access: "Sales / order processing; cost, profit aur settings restricted" },
  { role: "Inventory staff", access: "Products, receiving, count, transfer; payments/settings nahi" },
  { role: "Accounts staff", access: "Payments, expenses, balances, finance reports; stock edit restricted" },
];

const COURIER_COMPANIES = ["TCS", "Leopards", "Trax", "M&P Express", "CallCourier", "PostEx", "Pakistan Post", "Other"];

export function SettingsView() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
  const audit = useQuery({ queryKey: ["audit"], queryFn: () => api.listAudit({ limit: 200 }) });
  const [storeName, setStoreName] = useState<string | null>(null);
  const [fee, setFee] = useState<string | null>(null);
  const [courier, setCourier] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [backupInfo, setBackupInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Courier Profiles — jitne chahe couriers, har aik ki apni credentials.
  const profiles = useQuery({ queryKey: ["courierProfiles"], queryFn: () => api.listCourierProfiles({}) });
  type ProfileDraft = { name: string; accountNo: string; apiKey: string; apiSecret: string; apiUrl: string; active: boolean };
  const emptyDraft = (): ProfileDraft => ({ name: "", accountNo: "", apiKey: "", apiSecret: "", apiUrl: "", active: true });
  const [profileForm, setProfileForm] = useState<{ id: number | null; draft: ProfileDraft } | null>(null);
  const [pError, setPError] = useState<string | null>(null);
  const [pSaved, setPSaved] = useState<string | null>(null);
  const [pTest, setPTest] = useState<Record<number, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const refreshProfiles = () => {
    qc.invalidateQueries({ queryKey: ["courierProfiles"] });
    qc.invalidateQueries({ queryKey: ["settings"] });
  };

  const profileMut = useMutation({
    mutationFn: async () => {
      if (!profileForm) throw new Error("Form khula nahi hai.");
      const d = profileForm.draft;
      return await api.saveCourierProfile({
        ...(profileForm.id ? { id: profileForm.id } : {}),
        name: d.name.trim(), accountNo: d.accountNo.trim(), apiKey: d.apiKey.trim(),
        apiSecret: d.apiSecret.trim(), apiUrl: d.apiUrl.trim(), active: d.active,
      });
    },
    onSuccess: (_data, _vars) => {
      setPSaved(profileForm?.id ? "Courier profile update ho gaya." : "Naya courier profile add ho gaya.");
      setProfileForm(null);
      refreshProfiles();
    },
    onError: (e) => setPError(e instanceof Error ? e.message : "Courier profile save nahi ho saka."),
  });

  const deleteProfileMut = useMutation({
    mutationFn: async (id: number) => await api.deleteCourierProfile({ id }),
    onSuccess: () => { setConfirmDeleteId(null); setPSaved("Courier profile delete ho gaya."); refreshProfiles(); },
    onError: (e) => setPError(e instanceof Error ? e.message : "Courier profile delete nahi ho saka."),
  });

  const testProfileMut = useMutation({
    mutationFn: async (id: number) => await api.testCourierProfile({ id }),
    onSuccess: (data, id) => setPTest((m) => ({ ...m, [id]: data.message })),
    onError: (e, id) => setPTest((m) => ({ ...m, [id]: e instanceof Error ? e.message : "Test nahi ho saka." })),
  });

  const defaultMut = useMutation({
    mutationFn: async (name: string) => await api.setDefaultCourier({ name }),
    onSuccess: (_d, name) => { setPSaved(name ? `${name} default courier ban gaya.` : "Default courier clear ho gaya."); refreshProfiles(); },
    onError: (e) => setPError(e instanceof Error ? e.message : "Default courier set nahi ho saka."),
  });

  const saveProfile = () => {
    setPError(null); setPSaved(null);
    if (!profileForm) return;
    if (!profileForm.draft.name.trim()) { setPError("Courier ka naam lazmi hai — preset ho ya apna custom naam, naam likhna hoga."); return; }
    profileMut.mutate();
  };

  // Website connection — GiftWALA custom API (primary) + Shopify (optional)
  const web = settings.data?.website;
  const [wUrl, setWUrl] = useState<string | null>(null);
  const [wDomain, setWDomain] = useState<string | null>(null);
  const [wToken, setWToken] = useState("");
  const [gwToken, setGwToken] = useState("");
  const [wVersion, setWVersion] = useState<string | null>(null);
  const [wSaved, setWSaved] = useState(false);
  const [wError, setWError] = useState<string | null>(null);
  const [wTest, setWTest] = useState<string | null>(null);
  const [gwTest, setGwTest] = useState<string | null>(null);
  const [gwSync, setGwSync] = useState<string | null>(null);
  const [gwOrders, setGwOrders] = useState<string | null>(null);

  const websiteMut = useMutation({
    mutationFn: async (opts: { clearShopify: boolean; clearGiftwala: boolean }) => await api.saveWebsiteConnection({
      storeUrl: wUrl ?? web?.storeUrl ?? "",
      shopifyDomain: wDomain ?? web?.shopifyDomain ?? "",
      accessToken: opts.clearShopify ? "" : wToken,
      apiVersion: wVersion ?? web?.apiVersion ?? "2024-10",
      clearCredentials: opts.clearShopify,
      giftwalaAdminToken: opts.clearGiftwala ? "" : gwToken,
      clearGiftwalaToken: opts.clearGiftwala,
    }),
    onSuccess: () => {
      setWSaved(true); setWToken(""); setGwToken(""); setWTest(null); setGwTest(null); setGwOrders(null);
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => setWError(e instanceof Error ? e.message : "Website connection save nahi ho saki."),
  });

  const wTestMut = useMutation({
    mutationFn: async () => await api.testWebsiteConnection({}),
    onSuccess: (data) => setWTest(data.message),
    onError: (e) => setWTest(e instanceof Error ? e.message : "Test nahi ho saka."),
  });

  const gwTestMut = useMutation({
    mutationFn: async () => await api.testGiftwalaConnection({}),
    onSuccess: (data) => {
      setGwTest(data.message);
      // Test ka result server par save hota hai — settings refresh karein
      // taake orders wali note foran asal status dikhaye.
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => setGwTest(e instanceof Error ? e.message : "Test nahi ho saka."),
  });

  const gwOrdersMut = useMutation({
    mutationFn: async () => await api.syncGiftwalaOrders({}),
    onSuccess: (data) => {
      setGwOrders(data.message);
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => setGwOrders(e instanceof Error ? e.message : "Orders sync nahi ho saka."),
  });

  const gwSyncMut = useMutation({
    mutationFn: async () => await api.syncGiftwalaProducts({}),
    onSuccess: (data) => {
      setGwSync(data.message);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["variants"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => setGwSync(e instanceof Error ? e.message : "Sync nahi ho saka."),
  });

  const saveWebsite = () => {
    setWError(null); setWSaved(false);
    if (!(wUrl ?? web?.storeUrl ?? "").trim() && !(wDomain ?? web?.shopifyDomain ?? "").trim()) {
      setWError("Store URL ya Shopify Store Domain likhna zaroori hai."); return;
    }
    websiteMut.mutate({ clearShopify: false, clearGiftwala: false });
  };

  const saveMut = useMutation({
    mutationFn: async () => await api.saveSettings({
      storeName: storeName ?? settings.data?.storeName ?? "GiftWALA",
      defaultDeliveryFee: Number(fee ?? settings.data?.defaultDeliveryFee ?? 300),
      defaultCourier: courier ?? settings.data?.defaultCourier ?? "",
    }),
    onSuccess: () => { setSaved(true); qc.invalidateQueries({ queryKey: ["settings"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Settings save nahi ho sakin."),
  });

  const backupMut = useMutation({
    mutationFn: async () => await api.exportBackup({}),
    onSuccess: (data) => {
      downloadFile(`giftwala-backup-${data.exportedAt.slice(0, 10)}.json`, data.json, "application/json");
      const total = Object.values(data.counts).reduce((a, b) => a + b, 0);
      setBackupInfo(`Backup download ho gaya — ${total} records (${Object.entries(data.counts).map(([k, v]) => `${k}: ${v}`).join(", ")}). Is file ko laptop se alag USB/external drive par bhi copy kar lein.`);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Backup nahi ban saka."),
  });

  return (
    <div className="space-y-6">
      <div>
        <SectionTitle>Settings</SectionTitle>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Store name"><input {...FIELDS.saveSettings.storeName} aria-label="Store name" className={inputCls} value={storeName ?? settings.data?.storeName ?? ""} onChange={(e) => setStoreName(e.target.value)} /></Field>
            <Field label="Default delivery fee (Rs)"><input {...FIELDS.saveSettings.defaultDeliveryFee} aria-label="Default delivery fee" className={inputCls} type="number" value={fee ?? String(settings.data?.defaultDeliveryFee ?? 300)} onChange={(e) => setFee(e.target.value)} /></Field>
            <Field label="Default courier">
              <select aria-label="Default courier" className={inputCls} value={courier ?? settings.data?.defaultCourier ?? ""} onChange={(e) => setCourier(e.target.value)}>
                <option value="">— koi nahi —</option>
                {(profiles.data?.profiles ?? []).filter((p) => p.active).map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
                {(() => {
                  const cur = courier ?? settings.data?.defaultCourier ?? "";
                  return cur && !(profiles.data?.profiles ?? []).some((p) => p.active && p.name === cur)
                    ? <option value={cur}>{cur} (profile nahi hai)</option>
                    : null;
                })()}
              </select>
            </Field>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <button type="button" className={btnGold} disabled={saveMut.isPending} onClick={() => { setSaved(false); saveMut.mutate(); }}>Save Settings</button>
            {saved && <span className="text-sm font-semibold text-[var(--good)]">Settings save ho gayein.</span>}
          </div>
          <FormError message={error} />
        </div>
      </div>

      <div>
        <SectionTitle
          action={
            <span className="rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs font-bold text-[var(--text)]">
              {profiles.data ? `${profiles.data.profiles.length} courier profile(s)` : "…"}
            </span>
          }
        >
          Courier Profiles — Jitne Chahe Couriers
        </SectionTitle>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-[var(--text)]">
            <li>Har courier ka <b>alag profile</b> banta hai — jitne chahe couriers add karein. Naam preset list se bhi le sakte hain aur <b>khud likh kar koi bhi custom courier</b> bhi add ho sakta hai, list ki koi pabandi nahi.</li>
            <li>Har profile mein us courier ke <b>API credentials</b> save hote hain (courier company ke merchant/corporate portal ya account manager se milte hain). API key na ho to bhi profile ban sakta hai — booking mein courier choose karne ke liye wohi kaafi hai.</li>
            <li>Jo courier zyada use hota hai use <b>Default</b> bana dein — nayi booking mein wohi pehle select hoga. Har profile ka <b>Test Connection</b> alag hai.</li>
          </ol>

          {profiles.isPending && <p className="text-sm text-[var(--dim)]">Profiles load ho rahe hain…</p>}
          {profiles.data && profiles.data.profiles.length === 0 && !profileForm && (
            <p className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-sm text-[var(--dim)]">Abhi koi courier profile nahi — neeche se pehla courier add karein.</p>
          )}
          <div className="space-y-2">
            {(profiles.data?.profiles ?? []).map((p) => (
              <div key={p.id} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-[var(--text)]">
                      {p.name}
                      {p.isDefault && <span className="rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent)]">DEFAULT</span>}
                      {!p.active && <span className="rounded-full bg-[var(--bad-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--bad)]">INACTIVE</span>}
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${p.hasKey ? "bg-[var(--good-soft)] text-[var(--good)]" : "bg-[var(--warn-soft)] text-[var(--warn)]"}`}>{p.hasKey ? "API Key Saved" : "API Key Nahi"}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      {p.accountNo ? `Account ${p.accountNo}` : "Account No. nahi"}{p.apiUrl ? ` · ${p.apiUrl}` : " · API URL nahi"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className={btnSmall} disabled={testProfileMut.isPending} onClick={() => testProfileMut.mutate(p.id)}>Test Connection</button>
                    {!p.isDefault && (
                      <button type="button" className={btnSmall} disabled={defaultMut.isPending} onClick={() => { setPError(null); setPSaved(null); defaultMut.mutate(p.name); }}>Default Banayein</button>
                    )}
                    <button type="button" className={btnSmall} onClick={() => { setPError(null); setProfileForm({ id: p.id, draft: { name: p.name, accountNo: p.accountNo, apiKey: "", apiSecret: "", apiUrl: p.apiUrl, active: p.active } }); }}>Edit</button>
                    {confirmDeleteId === p.id ? (
                      <button type="button" className="inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--bad)] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50" disabled={deleteProfileMut.isPending} onClick={() => deleteProfileMut.mutate(p.id)}>Confirm Delete?</button>
                    ) : (
                      <button type="button" className={btnSmall} aria-label={`${p.name} profile delete karein`} onClick={() => setConfirmDeleteId(p.id)}>Delete</button>
                    )}
                  </div>
                </div>
                {pTest[p.id] && <p className="mt-1.5 text-xs font-medium text-[var(--text)]">{pTest[p.id]}</p>}
              </div>
            ))}
          </div>

          {profileForm ? (
            <div className="mt-3 rounded-lg border border-[var(--gold)] bg-[var(--surface2)] p-3">
              <p className="mb-2 text-sm font-bold text-[var(--text)]">{profileForm.id ? "Courier Profile Edit Karein" : "Naya Courier Add Karein"}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Courier ka naam * (preset ya apna custom naam)">
                  <input {...FIELDS.saveCourierProfile.name} aria-label="Courier ka naam" className={inputCls} list="courier-presets" value={profileForm.draft.name} onChange={(e) => setProfileForm({ ...profileForm, draft: { ...profileForm.draft, name: e.target.value } })} placeholder="e.g. TCS — ya khud likhein: BlueEx, Rider…" />
                  <datalist id="courier-presets">
                    {COURIER_COMPANIES.filter((c) => c !== "Other").map((c) => <option key={c} value={c} />)}
                  </datalist>
                </Field>
                <Field label="Account / Customer No. (agar courier ne diya ho)">
                  <input {...FIELDS.saveCourierProfile.accountNo} aria-label="Courier account number" className={inputCls} value={profileForm.draft.accountNo} onChange={(e) => setProfileForm({ ...profileForm, draft: { ...profileForm.draft, accountNo: e.target.value } })} placeholder="e.g. PK-123456" />
                </Field>
                <Field label="API Key">
                  <input {...FIELDS.saveCourierProfile.apiKey} aria-label="Courier API key" type="password" autoComplete="off" className={inputCls} value={profileForm.draft.apiKey} onChange={(e) => setProfileForm({ ...profileForm, draft: { ...profileForm.draft, apiKey: e.target.value } })} placeholder={profileForm.id ? "Khaali chhorein to purani key hi rahegi" : "Courier ki API key (na ho to khaali chhor dein)"} />
                </Field>
                <Field label="API Secret / Password (agar courier ne diya ho)">
                  <input {...FIELDS.saveCourierProfile.apiSecret} aria-label="Courier API secret" type="password" autoComplete="off" className={inputCls} value={profileForm.draft.apiSecret} onChange={(e) => setProfileForm({ ...profileForm, draft: { ...profileForm.draft, apiSecret: e.target.value } })} placeholder={profileForm.id ? "Khaali chhorein to purana secret hi rahega" : "Optional"} />
                </Field>
                <Field label="API URL (optional — live test ke liye)">
                  <input {...FIELDS.saveCourierProfile.apiUrl} aria-label="Courier API URL" className={inputCls} value={profileForm.draft.apiUrl} onChange={(e) => setProfileForm({ ...profileForm, draft: { ...profileForm.draft, apiUrl: e.target.value } })} placeholder="https://…" />
                </Field>
                <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm font-semibold text-[var(--text)]">
                  <input type="checkbox" aria-label="Profile active hai" className="h-4 w-4" checked={profileForm.draft.active} onChange={(e) => setProfileForm({ ...profileForm, draft: { ...profileForm.draft, active: e.target.checked } })} />
                  Active (booking mein choose ho sakega)
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" className={btnGold} disabled={profileMut.isPending} onClick={saveProfile}>{profileMut.isPending ? "Save ho raha hai…" : profileForm.id ? "Profile Save Karein" : "Courier Add Karein"}</button>
                <button type="button" className={btnGhost} onClick={() => { setProfileForm(null); setPError(null); }}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" className={`${btnGold} mt-3`} onClick={() => { setPError(null); setPSaved(null); setProfileForm({ id: null, draft: emptyDraft() }); }}>+ Add Courier</button>
          )}
          {pSaved && <p className="mt-2 text-sm font-semibold text-[var(--good)]">{pSaved}</p>}
          <FormError message={pError} />
          <p className="mt-3 text-xs text-[var(--dim)]">
            Note: Key save karne se us courier ke credentials tayyar ho jate hain. Jab tak kisi courier ki live API integration activate na ho, Courier module mein booking manual rahegi (AWB khud likhna hoga) — lekin booking ke waqt in profiles mein se koi bhi courier choose ho sakega.
          </p>
        </div>
      </div>

      <div>
        <SectionTitle
          action={web ? (
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${web.storeUrl ? "bg-[var(--good-soft)] text-[var(--good)]" : "bg-[var(--bad-soft)] text-[var(--bad)]"}`}>
              {!web.storeUrl
                ? "● Not Connected"
                : web.giftwala.ordersStatus === "connected"
                  ? "● GiftWALA Connected — Products + Orders Live"
                  : "● GiftWALA Connected — Products Live"}
            </span>
          ) : undefined}
        >
          Website Connection — GiftWALA
        </SectionTitle>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="font-display text-sm font-bold text-[var(--text)]">GiftWALA Website (giftwalapk.store) — Custom API</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Aap ki website <b>Shopify par nahi hai</b> — ye aik custom website hai, is liye connection is ki apni API se hota hai. Products wali API public hai, us ke liye koi token nahi chahiye.
          </p>
          <ol className="mb-4 mt-3 list-decimal space-y-1 pl-5 text-sm text-[var(--text)]">
            <li><b>Store URL</b> save karein (giftwalapk.store) — products API khud ban jati hai: <b>{web?.giftwala.apiBase ?? "https://giftwalapk.store/api/products"}</b></li>
            <li><b>Test GiftWALA Connection</b> dabayein — software asal website se products gin kar batayega ke connection live hai.</li>
            <li><b>Sync Products from Website</b> (ya Products page ka button) — naye products import ho jayenge, purane products ki price website se update ho jayegi, duplicate SKU dobara nahi aayega. Jo stock yahan manage ho raha hai woh overwrite nahi hota.</li>
            {web?.giftwala.ordersStatus === "connected" ? (
              <li><b>Orders Connected</b> — admin token save hai aur test pass hai. <b>Sync Orders from Website</b> button (neeche ya Website Orders page par) se naye orders import karein — jo order pehle import ho chuka hai woh dobara nahi aayega.</li>
            ) : web?.giftwala.ordersStatus === "rejected" ? (
              <li><b>Orders abhi Manual Mode mein hain</b> — admin token save hai lekin website ne usay <b>accept nahi kiya</b> (aakhri test fail hua). Token check karke dobara save karein aur <b>Test GiftWALA Connection</b> dabayein; tab tak orders Website Orders mein haath se add karein.</li>
            ) : web?.giftwala.ordersStatus === "saved" ? (
              <li><b>Admin token save hai — orders ka test baqi hai.</b> Upar wala <b>Test GiftWALA Connection</b> button dabayein; test pass ho jaye to orders bhi connect ho jayenge aur <b>Sync Orders from Website</b> se import honge. Tab tak orders Manual Mode mein hain.</li>
            ) : (
              <li><b>Orders abhi Manual Mode mein hain</b> — website ke orders wali API admin login maangti hai. Jab website ka <b>admin token</b> mil jaye to neeche save kar dein; Test button asal result batayega. Tab tak orders Website Orders mein haath se add karein.</li>
            )}
          </ol>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Store URL">
              <input {...FIELDS.saveWebsiteConnection.storeUrl} aria-label="Store URL" className={inputCls} value={wUrl ?? web?.storeUrl ?? ""} onChange={(e) => setWUrl(e.target.value)} placeholder="giftwalapk.store" />
            </Field>
            <Field label="GiftWALA Admin Token (sirf orders ke liye)">
              <input {...FIELDS.saveWebsiteConnection.giftwalaAdminToken} aria-label="GiftWALA admin token" type="password" autoComplete="off" className={inputCls} value={gwToken} onChange={(e) => setGwToken(e.target.value)} placeholder={web?.giftwala.adminTokenHint ? `Saved: ${web.giftwala.adminTokenHint} — change karne ke liye naya token likhein` : "Products ke liye zaroori nahi — orders ke liye website ka admin token"} />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={btnGold} disabled={websiteMut.isPending} onClick={saveWebsite}>Save Connection</button>
            <button type="button" className={btnGhost} disabled={gwTestMut.isPending} onClick={() => { setGwTest(null); gwTestMut.mutate(); }}>
              {gwTestMut.isPending ? "Test ho raha hai…" : "Test GiftWALA Connection"}
            </button>
            <button type="button" className={btnGhost} disabled={gwSyncMut.isPending} onClick={() => { setGwSync(null); gwSyncMut.mutate(); }}>
              {gwSyncMut.isPending ? "Sync ho raha hai…" : "Sync Products from Website"}
            </button>
            <button type="button" className={btnGhost} disabled={gwOrdersMut.isPending} onClick={() => { setGwOrders(null); gwOrdersMut.mutate(); }}>
              {gwOrdersMut.isPending ? "Orders sync ho rahe hain…" : "Sync Orders from Website"}
            </button>
            {web?.giftwala.adminTokenHint && (
              <button
                type="button"
                className="rounded-lg border border-[var(--bad)] px-3 py-2 text-sm font-semibold text-[var(--bad)]"
                disabled={websiteMut.isPending}
                onClick={() => { setWError(null); setWSaved(false); websiteMut.mutate({ clearShopify: false, clearGiftwala: true }); }}
              >
                Admin Token Remove Karein
              </button>
            )}
            {wSaved && <span className="text-sm font-semibold text-[var(--good)]">Website connection save ho gayi.</span>}
          </div>
          {gwTest && <p className="mt-2 text-sm font-medium text-[var(--text)]">{gwTest}</p>}
          {gwSync && <p className="mt-2 text-sm font-medium text-[var(--text)]">{gwSync}</p>}
          {gwOrders && <p className="mt-2 text-sm font-medium text-[var(--text)]">{gwOrders}</p>}
          <FormError message={wError} />

          <div className="mt-5 border-t border-[var(--border)] pt-4">
            <h3 className="font-display text-sm font-bold text-[var(--text)]">Shopify Connection — sirf Shopify stores ke liye</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Ye section sirf tab kaam ka hai jab store Shopify par ho. <b>giftwalapk.store Shopify par nahi hai</b>, is liye is website ke liye upar wala GiftWALA connection hi use karein — Shopify token yahan lagane se is website ke orders connect nahi honge.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Shopify Store Domain">
                <input {...FIELDS.saveWebsiteConnection.shopifyDomain} aria-label="Shopify store domain" className={inputCls} value={wDomain ?? web?.shopifyDomain ?? ""} onChange={(e) => setWDomain(e.target.value)} placeholder="your-store.myshopify.com" />
              </Field>
              <Field label="Shopify Admin API Access Token">
                <input {...FIELDS.saveWebsiteConnection.accessToken} aria-label="Shopify Admin API access token" type="password" autoComplete="off" className={inputCls} value={wToken} onChange={(e) => setWToken(e.target.value)} placeholder={web?.tokenHint ? `Saved: ${web.tokenHint} — change karne ke liye naya token likhein` : "shpat_… wala token yahan paste karein"} />
              </Field>
              <Field label="Shopify API Version">
                <input {...FIELDS.saveWebsiteConnection.apiVersion} aria-label="Shopify API version" className={inputCls} value={wVersion ?? web?.apiVersion ?? "2024-10"} onChange={(e) => setWVersion(e.target.value)} placeholder="2024-10" />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className={btnGhost} disabled={wTestMut.isPending} onClick={() => { setWTest(null); wTestMut.mutate(); }}>
                {wTestMut.isPending ? "Test ho raha hai…" : "Test Shopify Connection"}
              </button>
              {web?.tokenHint && (
                <button
                  type="button"
                  className="rounded-lg border border-[var(--bad)] px-3 py-2 text-sm font-semibold text-[var(--bad)]"
                  disabled={websiteMut.isPending}
                  onClick={() => { setWError(null); setWSaved(false); websiteMut.mutate({ clearShopify: true, clearGiftwala: false }); }}
                >
                  Shopify Token Remove Karein
                </button>
              )}
            </div>
            {wTest && <p className="mt-2 text-sm font-medium text-[var(--text)]">{wTest}</p>}
            <p className="mt-3 text-xs text-[var(--dim)]">
              Tokens is software ke apne database mein mehfooz rehte hain aur screen par dobara pure nahi dikhte — sirf aakhri 4 characters nazar aate hain.
            </p>
          </div>
        </div>
      </div>

      <CouponsSection />
      <DeliveryChargesSection />
      <StaffSection />

      <div>
        <SectionTitle>Backup</SectionTitle>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-sm text-[var(--text)]">Poora business data (products, stock ledger, sales, purchases, orders, courier, returns, payments, expenses, audit) ek JSON file mein export karein. Roz ka backup laptop se alag jagah rakhein.</p>
          <button type="button" className={`${btnGold} mt-3`} disabled={backupMut.isPending} onClick={() => backupMut.mutate()}>
            {backupMut.isPending ? "Backup ban raha hai…" : "Backup Download Karein (JSON)"}
          </button>
          {backupInfo && <p className="mt-2 text-sm font-medium text-[var(--good)]">{backupInfo}</p>}
        </div>
        <BackupsSection autoEnabled={settings.data?.backup.autoEnabled ?? false} />
      </div>

      <LocalVersionSection />

      <div>
        <SectionTitle>Role Permissions (reference)</SectionTitle>
        <TableWrap>
          <table className="w-full min-w-[520px]">
            <thead><tr className="border-b border-[var(--border)] bg-[var(--surface2)]"><th className={thCls}>Role</th><th className={thCls}>Access</th></tr></thead>
            <tbody>
              {ROLES.map((r) => (
                <tr key={r.role} className="border-b border-[var(--border)] last:border-0">
                  <td className={`${tdCls} font-semibold`}>{r.role}</td><td className={tdCls}>{r.access}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p className="mt-2 text-xs text-[var(--dim)]">Upar Staff section se team members add karein — sidebar ke neeche role switcher se jo member select hoga, usi ke role ke modules nazar aayenge. Yeh is device par local access control hai (PIN local check hai); har action audit log mein record hota rehta hai.</p>
      </div>

      <div>
        <SectionTitle>Audit Log</SectionTitle>
        {audit.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
        {audit.data && audit.data.entries.length === 0 && (
          <EmptyState title="Audit log khaali hai" hint="Pehla product, sale ya stock change yahan apna record chhorega. Financial aur stock records delete nahi hote — void/reversal banta hai." />
        )}
        {(audit.data?.entries ?? []).length > 0 && (
          <TableWrap>
            <table className="w-full min-w-[680px]">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                  <th className={thCls}>Time</th><th className={thCls}>Module</th><th className={thCls}>Action</th><th className={thCls}>Record</th><th className={thCls}>Detail</th>
                </tr>
              </thead>
              <tbody>
                {(audit.data?.entries ?? []).map((e) => (
                  <tr key={e.id} className="border-b border-[var(--border)] last:border-0">
                    <td className={`${tdCls} whitespace-nowrap`}>{dtime(e.createdAt)}</td>
                    <td className={tdCls}><StatusPill status={e.module.toLowerCase()} /></td>
                    <td className={tdCls}>{e.action}</td>
                    <td className={`${tdCls} font-semibold`}>{e.recordRef}</td>
                    <td className={tdCls}>{e.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </div>
    </div>
  );
}

// ---------------- Coupons ----------------

type Coupon = { id: number; code: string; kind: string; value: number; minOrder: number; maxDiscount: number; usageLimit: number; usedCount: number; expiresAt: string; active: boolean };

function CouponsSection() {
  const qc = useQueryClient();
  const coupons = useQuery({ queryKey: ["coupons"], queryFn: () => api.listCoupons({}) });
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const delMut = useMutation({
    mutationFn: async (id: number) => await api.deleteCoupon({ id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["coupons"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Delete nahi ho saka."),
  });
  return (
    <div>
      <SectionTitle action={<button type="button" className={btnGold} onClick={() => { setEditing(null); setShowForm(true); }}>+ New Coupon</button>}>
        Coupons / Discount Codes
      </SectionTitle>
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="mb-3 text-sm text-[var(--dim)]">Jo discount code website par chalta hai, waisa hi code yahan banayein — Sale banate waqt code lagane se discount khud calculate ho jata hai aur usage count bhi track hota hai.</p>
        <FormError message={error} />
        {coupons.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
        {coupons.data && coupons.data.coupons.length === 0 && <p className="text-sm text-[var(--dim)]">Abhi koi coupon nahi. Pehla coupon banayein — jaise WELCOME10 (10% off).</p>}
        {(coupons.data?.coupons ?? []).length > 0 && (
          <TableWrap>
            <table className="w-full min-w-[640px]">
              <thead><tr className="border-b border-[var(--border)] bg-[var(--surface2)]"><th className={thCls}>Code</th><th className={thCls}>Discount</th><th className={thCls}>Min Order</th><th className={thCls}>Used</th><th className={thCls}>Expiry</th><th className={thCls}>Status</th><th className={thCls}> </th></tr></thead>
              <tbody>
                {(coupons.data?.coupons ?? []).map((c) => (
                  <tr key={c.id} className="border-b border-[var(--border)] last:border-0">
                    <td className={`${tdCls} font-bold`}>{c.code}</td>
                    <td className={tdCls}>{c.kind === "percent" ? `${c.value}%` : rs(c.value)}{c.maxDiscount > 0 ? ` (max ${rs(c.maxDiscount)})` : ""}</td>
                    <td className={tdCls}>{c.minOrder > 0 ? rs(c.minOrder) : "—"}</td>
                    <td className={tdCls}>{c.usedCount}{c.usageLimit > 0 ? ` / ${c.usageLimit}` : ""}</td>
                    <td className={tdCls}>{c.expiresAt || "—"}</td>
                    <td className={tdCls}>{c.active ? <span className="font-semibold text-[var(--good)]">Active</span> : <span className="text-[var(--dim)]">Inactive</span>}</td>
                    <td className={tdCls}>
                      <div className="flex gap-1.5">
                        <button type="button" className={btnSmall} onClick={() => { setEditing(c); setShowForm(true); }}>Edit</button>
                        <button type="button" className={btnSmall} disabled={delMut.isPending} onClick={() => delMut.mutate(c.id)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </div>
      {showForm && <CouponModal coupon={editing} onClose={() => setShowForm(false)} onDone={() => { setShowForm(false); qc.invalidateQueries({ queryKey: ["coupons"] }); }} />}
    </div>
  );
}

function CouponModal({ coupon, onClose, onDone }: { coupon: Coupon | null; onClose: () => void; onDone: () => void }) {
  const [code, setCode] = useState(coupon?.code ?? "");
  const [kind, setKind] = useState(coupon?.kind ?? "percent");
  const [value, setValue] = useState(String(coupon?.value ?? 10));
  const [minOrder, setMinOrder] = useState(String(coupon?.minOrder ?? 0));
  const [maxDiscount, setMaxDiscount] = useState(String(coupon?.maxDiscount ?? 0));
  const [usageLimit, setUsageLimit] = useState(String(coupon?.usageLimit ?? 0));
  const [expiresAt, setExpiresAt] = useState(coupon?.expiresAt ?? "");
  const [active, setActive] = useState(coupon?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.saveCoupon({
      id: coupon?.id ?? null, code, kind: kind as "percent" | "flat",
      value: Number(value || 0), minOrder: Number(minOrder || 0), maxDiscount: Number(maxDiscount || 0),
      usageLimit: Number(usageLimit || 0), expiresAt, active,
    }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Coupon save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (code.trim().length < 2) { setError("Coupon code kam az kam 2 characters ka likhein."); return; }
    if (Number(value || 0) < 1) { setError("Discount value lazmi hai."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={coupon ? `Edit Coupon — ${coupon.code}` : "New Coupon"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Coupon code *"><input {...FIELDS.saveCoupon.code} className={inputCls} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="WELCOME10" /></Field>
          <Field label="Type">
            <select aria-label="Coupon type" className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="percent">Percent (%)</option>
              <option value="flat">Flat (Rs)</option>
            </select>
          </Field>
          <Field label={kind === "percent" ? "Discount % *" : "Discount Rs *"}><input {...FIELDS.saveCoupon.value} className={inputCls} type="number" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          <Field label="Min order (Rs) — 0 = koi limit nahi"><input {...FIELDS.saveCoupon.minOrder} className={inputCls} type="number" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} /></Field>
          <Field label="Max discount cap (Rs) — 0 = koi cap nahi"><input {...FIELDS.saveCoupon.maxDiscount} className={inputCls} type="number" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} /></Field>
          <Field label="Usage limit — 0 = unlimited"><input {...FIELDS.saveCoupon.usageLimit} className={inputCls} type="number" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} /></Field>
          <Field label="Expiry date (optional)"><input {...FIELDS.saveCoupon.expiresAt} className={inputCls} type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5" /> Active
        </label>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Coupon</button>
      </form>
    </Modal>
  );
}

// ---------------- City Delivery Charges ----------------

function DeliveryChargesSection() {
  const qc = useQueryClient();
  const charges = useQuery({ queryKey: ["deliveryCharges"], queryFn: () => api.listDeliveryCharges({}) });
  const [city, setCity] = useState("");
  const [fee, setFee] = useState("");
  const [freeAbove, setFreeAbove] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saveMut = useMutation({
    mutationFn: async () => await api.saveDeliveryCharge({ city: city.trim(), fee: Number(fee || 0), freeAbove: Number(freeAbove || 0) }),
    onSuccess: () => { setCity(""); setFee(""); setFreeAbove(""); qc.invalidateQueries({ queryKey: ["deliveryCharges"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Save nahi ho saka."),
  });
  const delMut = useMutation({
    mutationFn: async (id: number) => await api.deleteDeliveryCharge({ id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deliveryCharges"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Delete nahi ho saka."),
  });
  return (
    <div>
      <SectionTitle>City-Wise Delivery Charges</SectionTitle>
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="mb-3 text-sm text-[var(--dim)]">Har city ki apni delivery fee set karein — Website/WhatsApp order mein city likhte hi us city ki fee khud lag jayegi. Jis city ki fee set nahi, wahan Default Delivery Fee lagegi. "Free above" set karein to us amount se zyada ke order par us city mein delivery free ho jayegi.</p>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="City"><input {...FIELDS.saveDeliveryCharge.city} className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Lahore" /></Field>
          <Field label="Delivery fee (Rs)"><input {...FIELDS.saveDeliveryCharge.fee} className={inputCls} type="number" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="300" /></Field>
          <Field label="Free above (Rs) — optional"><input {...FIELDS.saveDeliveryCharge.freeAbove} className={inputCls} type="number" value={freeAbove} onChange={(e) => setFreeAbove(e.target.value)} placeholder="5000" /></Field>
          <div className="flex items-end">
            <button type="button" className={`${btnGold} w-full`} disabled={saveMut.isPending || city.trim().length < 2} onClick={() => { setError(null); saveMut.mutate(); }}>Save City Fee</button>
          </div>
        </div>
        <FormError message={error} />
        {(charges.data?.charges ?? []).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {(charges.data?.charges ?? []).map((c) => (
              <span key={c.id} className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-sm font-semibold text-[var(--text)]">
                {c.city} — {rs(c.fee)}{c.freeAbove > 0 ? ` · ${rs(c.freeAbove)}+ par FREE` : ""}
                <button type="button" aria-label={`${c.city} ki fee delete karein`} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--bad)] hover:bg-[var(--bad-soft)]" disabled={delMut.isPending} onClick={() => delMut.mutate(c.id)}><X size={15} strokeWidth={2.2} aria-hidden="true" /></button>
              </span>
            ))}
          </div>
        )}
        {charges.data && charges.data.charges.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">Abhi kisi city ki alag fee set nahi — sab orders par default fee lagti hai.</p>}
      </div>
    </div>
  );
}

// ---------------- Staff & Roles ----------------

const STAFF_ROLES = ["Owner", "Manager", "Sales", "Inventory", "Accounts"] as const;
type StaffRole = (typeof STAFF_ROLES)[number];
type StaffMember = { id: number; name: string; role: string; hasPin: boolean; active: boolean };

function StaffSection() {
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api.listStaff({}) });
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const delMut = useMutation({
    mutationFn: async (id: number) => await api.deleteStaff({ id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["staff"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Delete nahi ho saka."),
  });
  return (
    <div>
      <SectionTitle action={<button type="button" className={btnGold} onClick={() => { setEditing(null); setShowForm(true); }}>+ Add Staff</button>}>
        Staff &amp; Roles — Login
      </SectionTitle>
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="mb-3 text-sm text-[var(--dim)]">
          Team member add karein aur us ka role dein. Sidebar (mobile par upar) ke <b>role switcher</b> se member apna naam select karta hai — PIN set ho to PIN manga jata hai — aur sirf usi role ke modules nazar aate hain:
          Sales staff ko cost/profit aur settings nahi dikhte, Inventory staff ko payments nahi dikhte. Yeh is device par local access control hai; asal multi-device login alag server setup mangta hai.
        </p>
        <FormError message={error} />
        {staff.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
        {staff.data && staff.data.staff.length === 0 && <p className="text-sm text-[var(--dim)]">Abhi koi staff member nahi — software Owner mode mein sab kuch dikhata hai. Pehla member add karein.</p>}
        {(staff.data?.staff ?? []).length > 0 && (
          <TableWrap>
            <table className="w-full min-w-[560px]">
              <thead><tr className="border-b border-[var(--border)] bg-[var(--surface2)]"><th className={thCls}>Name</th><th className={thCls}>Role</th><th className={thCls}>PIN</th><th className={thCls}>Status</th><th className={thCls}> </th></tr></thead>
              <tbody>
                {(staff.data?.staff ?? []).map((s) => (
                  <tr key={s.id} className="border-b border-[var(--border)] last:border-0">
                    <td className={`${tdCls} font-semibold`}>{s.name}</td>
                    <td className={tdCls}>{s.role}</td>
                    <td className={tdCls}>{s.hasPin ? "Set hai" : "—"}</td>
                    <td className={tdCls}>{s.active ? <span className="font-semibold text-[var(--good)]">Active</span> : <span className="text-[var(--dim)]">Inactive</span>}</td>
                    <td className={tdCls}>
                      <div className="flex gap-1.5">
                        <button type="button" className={btnSmall} onClick={() => { setEditing(s); setShowForm(true); }}>Edit</button>
                        <button type="button" className={btnSmall} disabled={delMut.isPending} onClick={() => delMut.mutate(s.id)}>Remove</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </div>
      {showForm && <StaffModal member={editing} onClose={() => setShowForm(false)} onDone={() => { setShowForm(false); qc.invalidateQueries({ queryKey: ["staff"] }); }} />}
    </div>
  );
}

function StaffModal({ member, onClose, onDone }: { member: StaffMember | null; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(member?.name ?? "");
  const [role, setRole] = useState<StaffRole>((member?.role as StaffRole) ?? "Sales");
  const [pin, setPin] = useState("");
  const [clearPin, setClearPin] = useState(false);
  const [active, setActive] = useState(member?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.saveStaff({ id: member?.id ?? null, name, role, pin, clearPin, active }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Staff save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (name.trim().length < 2) { setError("Staff ka naam lazmi hai."); return; }
    if (pin && !/^\d{4,12}$/.test(pin)) { setError("PIN sirf digits mein 4–12 characters ka rakhein."); return; }
    setError(null);
    mut.mutate();
  };
  return (
    <Modal title={member ? `Edit Staff — ${member.name}` : "Add Staff Member"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name *"><input {...FIELDS.saveStaff.name} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ahmed" /></Field>
          <Field label="Role">
            <select aria-label="Staff role" className={inputCls} value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
              {STAFF_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <Field label={member?.hasPin ? "Naya PIN (khaali = purana PIN rahega)" : "PIN (optional — 4 digit)"}>
            <input {...FIELDS.saveStaff.pin} className={inputCls} inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="••••" />
          </Field>
        </div>
        {member?.hasPin && (
          <label className="flex items-center gap-2 text-sm text-[var(--text)]">
            <input type="checkbox" checked={clearPin} onChange={(e) => setClearPin(e.target.checked)} className="h-5 w-5" /> PIN khatam kar dein (baghair PIN ke switch hoga)
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5" /> Active (inactive member switcher mein nahi aayega)
        </label>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Staff</button>
      </form>
    </Modal>
  );
}

// ---------------- Auto Backup Snapshots ----------------

function BackupsSection({ autoEnabled }: { autoEnabled: boolean }) {
  const qc = useQueryClient();
  const backups = useQuery({ queryKey: ["backups"], queryFn: () => api.listBackups({}) });
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<number | null>(null);

  const snapMut = useMutation({
    mutationFn: async () => await api.snapshotBackup({ label: "Manual snapshot" }),
    onSuccess: (data) => { setMsg(`Snapshot save ho gaya (${data.sizeKb} KB).`); qc.invalidateQueries({ queryKey: ["backups"] }); qc.invalidateQueries({ queryKey: ["settings"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Snapshot nahi ban saka."),
  });
  const toggleMut = useMutation({
    mutationFn: async (enabled: boolean) => await api.setAutoBackup({ enabled }),
    onSuccess: (_d, enabled) => { setMsg(enabled ? "Auto backup ON — har hafta khud snapshot ban jayega." : "Auto backup OFF kar diya gaya."); qc.invalidateQueries({ queryKey: ["settings"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Setting change nahi ho saki."),
  });
  const downloadMut = useMutation({
    mutationFn: async (id: number) => await api.downloadBackup({ id }),
    onSuccess: (data) => downloadFile(`giftwala-backup-snapshot.json`, data.json, "application/json"),
    onError: (e) => setError(e instanceof Error ? e.message : "Download nahi ho saka."),
  });
  const delMut = useMutation({
    mutationFn: async (id: number) => await api.deleteBackup({ id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["backups"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Delete nahi ho saka."),
  });
  const restoreMut = useMutation({
    mutationFn: async (id: number) => await api.restoreBackup({ id, confirm: true }),
    onSuccess: (data) => {
      setConfirmRestore(null);
      setMsg(`Restore ho gaya — ${Object.entries(data.restored).map(([k, v]) => `${k}: ${v}`).join(", ")}. Page refresh kar ke check kar lein.`);
      qc.invalidateQueries();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Restore nahi ho saka."),
  });

  const last = backups.data?.backups[0];
  return (
    <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-base font-bold text-[var(--text)]">Auto Backup — Snapshots</h3>
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${autoEnabled ? "bg-[var(--good-soft)] text-[var(--good)]" : "bg-[var(--warn-soft)] text-[var(--warn)]"}`}>
          {autoEnabled ? "Auto Backup ON (weekly)" : "Auto Backup OFF"}
        </span>
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {last ? <>Aakhri backup: <b className="text-[var(--text)]">{dtime(last.createdAt)}</b> ({last.sizeKb} KB) · kul {backups.data?.backups.length ?? 0} snapshots (newest 12 mehfooz rehte hain).</> : "Abhi koi snapshot nahi — pehla snapshot abhi bana lein."}
        {" "}Restore se sirf catalog, stock, customers/suppliers, coupons, city charges, staff aur settings wapas aate hain — sales/orders ki history overwrite nahi hoti.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={btnGold} disabled={snapMut.isPending} onClick={() => { setError(null); setMsg(null); snapMut.mutate(); }}>
          {snapMut.isPending ? "Ban raha hai…" : "Abhi Snapshot Lein"}
        </button>
        <button type="button" className={btnGhost} disabled={toggleMut.isPending} onClick={() => { setError(null); setMsg(null); toggleMut.mutate(!autoEnabled); }}>
          {autoEnabled ? "Auto Backup OFF Karein" : "Auto Backup ON Karein (Weekly)"}
        </button>
      </div>
      {msg && <p className="mt-2 text-sm font-medium text-[var(--good)]">{msg}</p>}
      <FormError message={error} />
      {(backups.data?.backups ?? []).length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {(backups.data?.backups ?? []).map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]">
              <span><b>{b.label}</b> · {dtime(b.createdAt)} · {b.sizeKb} KB</span>
              <span className="flex gap-1.5">
                <button type="button" className={btnSmall} disabled={downloadMut.isPending} onClick={() => downloadMut.mutate(b.id)}>Download</button>
                {confirmRestore === b.id ? (
                  <>
                    <button type="button" className="rounded-md bg-[var(--bad)] px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50" disabled={restoreMut.isPending} onClick={() => restoreMut.mutate(b.id)}>Confirm Restore</button>
                    <button type="button" className={btnSmall} onClick={() => setConfirmRestore(null)}>Cancel</button>
                  </>
                ) : (
                  <button type="button" className={btnSmall} onClick={() => setConfirmRestore(b.id)}>Restore</button>
                )}
                <button type="button" className={btnSmall} disabled={delMut.isPending} onClick={() => delMut.mutate(b.id)}>Delete</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------- Laptop Local Version ----------------

// Local package ki README — Settings se bhi download hoti hai aur laptop
// ZIP ke andar bhi yehi file (README-LOCAL.md) jaati hai.
function localReadmeText(): string {
  return `# GiftWALA Local Business Software — Laptop par chalane ki guide
(Laptop Local Version — Step-by-Step, Urdu + English)

## Is package mein kya hai / What's inside
- source/ — software ka poora source code: frontend (client), backend/server actions, database schema aur migrations (drizzle)
- local-app/ — laptop par chalne wala version (Node.js server, http://localhost:3000)
- data/ — aap ka mojooda data: products, customers, website orders, courier profiles — SECRETS KE BAGHAIR (neeche dekhein)
- README-LOCAL.md — yehi guide

## STEP 1 — Node.js install karein
1. Laptop ke browser mein nodejs.org kholein.
2. "LTS" version download karke install karein (Next → Next → Finish).
3. Check karne ke liye Command Prompt khol kar likhein: node --version
   (version number aa jaye to Node tayyar hai.)

## STEP 2 — ZIP extract karein
1. giftwala-laptop-local-package.zip par right-click → Extract All.
2. Folder ko kisi aasan jagah rakhein, jaise E:\\giftwala-local

## STEP 3 — Data import karein
1. Extract hue folder mein local-app folder kholein.
2. Us folder ke address bar mein cmd likh kar Enter dabayein — Command Prompt wahi khul jayega.
3. Likhein: npm install   (sirf pehli dafa)
4. Likhein: npm run import
   Ye data/ wale Data Pack ko local database (db.json) mein daal dega aur gin kar batayega: kitne products, customers, orders aur courier profiles aaye.

## STEP 4 — Software start karein
1. Usi Command Prompt mein likhein: npm start   (npm run dev bhi chalega)
2. Browser mein kholein: http://localhost:3000
3. Band karne ke liye Command Prompt mein Ctrl+C dabayein.
Shortcut: package ke root mein START-WINDOWS.bat bhi hai — double-click karne se install + import + start khud ho jayega.

## Data dobara taza karna ho to
1. Online (Muse wale) software mein Settings → "Laptop Local Version" se naya Data Pack download karein.
2. Woh file local-app ke data folder mein giftwala-data-pack.json ke naam se replace karein (ya local-app folder mein hi rakh dein — import dono jagah dhoondta hai).
3. npm run import dobara chalain.

## ⚠ SECRETS / TOKENS — ZAROORI BAAT
Is package aur Data Pack mein koi API key, token ya password NAHI hai — security ki wajah se jaan boojh kar nahi rakha gaya:
- PostEx / courier ki API Key aur API Secret → local copy ki Settings → Courier Profiles mein dobara daalein.
- GiftWALA website ka Admin Token → local copy ki Settings → Website Connection mein dobara daalein.
- Staff PINs bhi export nahi hote → local copy mein dobara set karein.
Courier profiles ke naam, account number aur API URL data mein aa jate hain — sirf keys dobara daalni hongi.

## Note — local version ki hudood (saaf baat)
- local-app aap ka saara data laptop par dikhata hai: products, customers, orders, parcels (shipments) aur courier profiles. Ye bilkul local chalta hai — laptop band ho to software bhi band, aur doosre phone/computer se nahi khulta.
- Online (Muse wala) version hi asal live system hai — website products/orders sync aur PostEx parcel sync wahi chalte hain.
- Poora source code source/ folder mein hai, taake aage koi bhi developer isay aage barha sake.
`;
}

type LocalPackTables = Record<string, Record<string, unknown>[]>;

function LocalVersionSection() {
  const [packJson, setPackJson] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [tables, setTables] = useState<LocalPackTables | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const prepareMut = useMutation({
    mutationFn: async () => await api.exportLocalDataPack({}),
    onSuccess: (data) => {
      setPackJson(data.json);
      setCounts(data.counts);
      try {
        const parsed = JSON.parse(data.json) as { tables?: LocalPackTables };
        setTables(parsed.tables ?? null);
      } catch {
        setTables(null);
      }
      setMsg("Data Pack tayyar hai — neeche se JSON ya CSV files download kar lein. Is pack mein koi API key / token / PIN nahi hai.");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Data Pack nahi ban saka."),
  });

  const str = (v: unknown) => (v == null ? "" : String(v));
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

  const downloadProductsCsv = () => {
    if (!tables) return;
    const byId = new Map<number, Record<string, unknown>>();
    for (const p of tables.products ?? []) byId.set(num(p.id), p);
    const rows: (string | number)[][] = [["Name", "Category", "SKU", "Barcode", "Label", "Cost", "Price", "SalePrice", "Stock", "ReorderLevel", "ImageUrl", "Description"]];
    for (const v of tables.variants ?? []) {
      const p = byId.get(num(v.productId));
      rows.push([str(p?.name), str(p?.category), str(v.sku), str(v.barcode), str(v.label), num(v.cost), num(v.price), num(v.salePrice), num(v.onHand), num(v.reorderLevel), str(p?.imageUrl), str(p?.description)]);
    }
    downloadFile("giftwala-products.csv", toCsv(rows), "text/csv");
  };

  const downloadCustomersCsv = () => {
    if (!tables) return;
    const rows: (string | number)[][] = [["Name", "Phone", "Email", "City", "Address", "Notes"]];
    for (const c of tables.customers ?? []) rows.push([str(c.name), str(c.phone), str(c.email), str(c.city), str(c.address), str(c.notes)]);
    downloadFile("giftwala-customers.csv", toCsv(rows), "text/csv");
  };

  const downloadOrdersCsv = () => {
    if (!tables) return;
    const rows: (string | number)[][] = [["OrderID", "Source", "Customer", "Phone", "City", "Address", "Status", "COD Amount", "Delivery Fee", "Date"]];
    for (const o of tables.webOrders ?? []) rows.push([str(o.externalId) || `#${num(o.id)}`, str(o.source), str(o.customerName), str(o.phone), str(o.city), str(o.address), str(o.status), num(o.codAmount), num(o.deliveryFee), str(o.createdAt).slice(0, 10)]);
    downloadFile("giftwala-orders.csv", toCsv(rows), "text/csv");
  };

  const downloadCouriersCsv = () => {
    if (!tables) return;
    const rows: (string | number)[][] = [["Courier", "Account No", "API URL", "Active", "API Key Saved (value nahi — sirf flag)"]];
    for (const p of tables.courierProfiles ?? []) rows.push([str(p.name), str(p.accountNo), str(p.apiUrl), num(p.active) === 1 ? "Yes" : "No", p.hasApiKey ? "Yes — local mein dobara daalein" : "No"]);
    downloadFile("giftwala-courier-profiles.csv", toCsv(rows), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={<span className="rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs font-bold text-[var(--text)]">Laptop ke liye</span>}
      >
        Laptop Local Version — Download
      </SectionTitle>
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-sm text-[var(--text)]">
          Is software ko laptop par locally chalane ke liye <b>poora package (source code + local app + data + README)</b> aik ZIP file
          <b> giftwala-laptop-local-package.zip</b> mein tayyar hai — woh ZIP is update ke saath deliver ki gayi hai. Is section se aap kabhi bhi
          <b> taza Data Pack</b> aur <b>README</b> download kar sakte hain, taake local copy ka data purana na ho.
        </p>
        <ol className="mb-4 mt-3 list-decimal space-y-1 pl-5 text-sm text-[var(--text)]">
          <li>Laptop par <b>Node.js LTS</b> install karein (nodejs.org se).</li>
          <li>ZIP ko extract karein — folder ko aasan jagah rakhein, jaise <b>E:\giftwala-local</b>.</li>
          <li><b>local-app</b> folder mein Command Prompt khol kar: <b>npm install</b> (sirf pehli dafa), phir <b>npm run import</b> (data aa jayega), phir <b>npm start</b>.</li>
          <li>Browser mein kholein: <b>http://localhost:3000</b> — ya package ki <b>START-WINDOWS.bat</b> double-click kar dein, ye teenon steps khud ho jayenge.</li>
          <li>Poori step-by-step guide <b>README-LOCAL.md</b> mein hai — neeche se bhi download ho jati hai.</li>
        </ol>

        <div className="rounded-lg border border-[var(--warn)] bg-[var(--warn-soft)] p-3 text-sm text-[var(--text)]">
          <p className="font-bold">⚠ Secrets package mein NAHI aate</p>
          <p className="mt-0.5">
            Data Pack aur ZIP mein <b>koi API key, token ya PIN nahi</b> hota — PostEx/courier ki API Key aur GiftWALA website ka Admin Token
            local copy ki <b>Settings</b> mein dobara khud daalne honge. Courier profiles ke naam, account number aur API URL aa jate hain, sirf keys dobara daalni hongi.
          </p>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnGold} disabled={prepareMut.isPending} onClick={() => { setError(null); setMsg(null); prepareMut.mutate(); }}>
            {prepareMut.isPending ? "Data Pack ban raha hai…" : "Data Pack Taiyaar Karein"}
          </button>
          <button type="button" className={btnGhost} onClick={() => downloadFile("README-LOCAL.md", localReadmeText(), "text/markdown")}>
            README Download Karein (.md)
          </button>
        </div>

        {counts && (
          <p className="mt-3 text-sm font-medium text-[var(--text)]">
            Data Pack mein hai: <b>{counts.products ?? 0} products</b> · {counts.variants ?? 0} variants (SKU) · <b>{counts.customers ?? 0} customers</b> ·{" "}
            <b>{counts.webOrders ?? 0} website orders</b> · {counts.shipments ?? 0} parcels · <b>{counts.courierProfiles ?? 0} courier profiles</b> (keys ke baghair) ·{" "}
            {counts.sales ?? 0} sales · {counts.purchases ?? 0} purchases · {counts.expenses ?? 0} expenses
          </p>
        )}
        {packJson && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btnGhost} onClick={() => downloadFile("giftwala-data-pack.json", packJson, "application/json")}>Data Pack (JSON)</button>
            <button type="button" className={btnGhost} onClick={downloadProductsCsv}>Products CSV</button>
            <button type="button" className={btnGhost} onClick={downloadCustomersCsv}>Customers CSV</button>
            <button type="button" className={btnGhost} onClick={downloadOrdersCsv}>Orders CSV</button>
            <button type="button" className={btnGhost} onClick={downloadCouriersCsv}>Courier Profiles CSV</button>
          </div>
        )}
        {msg && <p className="mt-2 text-sm font-medium text-[var(--good)]">{msg}</p>}
        <FormError message={error} />
        <p className="mt-3 text-xs text-[var(--dim)]">
          Note: Local copy laptop par hi chalti hai (laptop band = software band). Online version hi live system hai — website sync aur PostEx sync wahi chalte hain.
          Local app aap ka data laptop par dikhata hai; poora source code ZIP ke <b>source/</b> folder mein hai.
        </p>
      </div>
    </div>
  );
}
