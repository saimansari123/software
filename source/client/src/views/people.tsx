import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import {
EmptyState, FIELDS, Field, FormError, Modal, SectionTitle, TableWrap,
btnGold, downloadFile, inputCls, rs, tdCls, thCls, toCsv,
type Customer, type Supplier,
} from "../ui";

export function CustomersView() {
  const qc = useQueryClient();
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => api.listCustomers({}) });
  const [editing, setEditing] = useState<Customer | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState("");
  const rows = (customers.data?.customers ?? []).filter((c) => !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search));

  const exportCsv = () => {
    const out: (string | number)[][] = [["Name", "Phone", "Email", "City", "Address", "Total Billed", "Paid", "Due", "Orders"]];
    for (const c of customers.data?.customers ?? []) out.push([c.name, c.phone, c.email, c.city, c.address, c.totalBilled, c.totalPaid, c.due, c.ordersCount]);
    downloadFile("giftwala-customers.csv", toCsv(out), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex gap-2">
            <button type="button" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]" onClick={exportCsv}>CSV Export</button>
            <button type="button" className={btnGold} onClick={() => setShowAdd(true)}>+ Add Customer</button>
          </div>
        }
      >
        Customers
      </SectionTitle>
      <input aria-label="Customer search" className={`${inputCls} mb-3`} placeholder="Naam ya phone search karein…" value={search} onChange={(e) => setSearch(e.target.value)} />
      {customers.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {customers.data && rows.length === 0 && (
        <EmptyState title="Abhi koi customer nahi" hint="Customer add karein — us ki order history aur due balance (receivable) yahan khud calculate hoga." />
      )}
      {rows.length > 0 && (
        <TableWrap>
          <table className="w-full min-w-[720px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                <th className={thCls}>Customer</th><th className={thCls}>Contact</th><th className={thCls}>Orders</th>
                <th className={thCls}>Billed</th><th className={thCls}>Paid</th><th className={thCls}>Due</th><th className={thCls}> </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-[var(--border)] last:border-0">
                  <td className={tdCls}><span className="font-semibold">{c.name}</span><span className="block text-xs text-[var(--dim)]">{c.city}</span></td>
                  <td className={tdCls}>{c.phone}<span className="block text-xs text-[var(--dim)]">{c.email}</span></td>
                  <td className={tdCls}>{c.ordersCount}</td>
                  <td className={tdCls}>{rs(c.totalBilled)}</td>
                  <td className={tdCls}>{rs(c.totalPaid)}</td>
                  <td className={tdCls}><span className={c.due > 0 ? "font-bold text-[var(--bad)]" : ""}>{rs(c.due)}</span></td>
                  <td className={tdCls}><button type="button" className="rounded-md border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold" onClick={() => setEditing(c)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {(showAdd || editing) && (
        <CustomerModal customer={editing ?? undefined} onClose={() => { setShowAdd(false); setEditing(null); }} onDone={() => { setShowAdd(false); setEditing(null); qc.invalidateQueries({ queryKey: ["customers"] }); }} />
      )}
    </div>
  );
}

function CustomerModal({ customer, onClose, onDone }: { customer?: Customer; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [email, setEmail] = useState(customer?.email ?? "");
  const [city, setCity] = useState(customer?.city ?? "");
  const [address, setAddress] = useState(customer?.address ?? "");
  const [notes, setNotes] = useState(customer?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.saveCustomer({ id: customer?.id, name, phone, email, city, address, notes }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => { ev.preventDefault(); if (!name.trim()) { setError("Naam lazmi hai."); return; } mut.mutate(); };
  return (
    <Modal title={customer ? `Edit Customer — ${customer.name}` : "Add Customer"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name *"><input {...FIELDS.saveCustomer.name} aria-label="Customer name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Phone"><input {...FIELDS.saveCustomer.phone} aria-label="Phone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Email"><input {...FIELDS.saveCustomer.email} aria-label="Email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="City"><input {...FIELDS.saveCustomer.city} aria-label="City" className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        </div>
        <Field label="Delivery address"><textarea {...FIELDS.saveCustomer.address} aria-label="Address" className={inputCls} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field label="Notes"><input {...FIELDS.saveCustomer.notes} aria-label="Notes" className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Customer</button>
      </form>
    </Modal>
  );
}

export function SuppliersView() {
  const qc = useQueryClient();
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: () => api.listSuppliers({}) });
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const rows = suppliers.data?.suppliers ?? [];

  const exportCsv = () => {
    const out: (string | number)[][] = [["Name", "Phone", "Email", "City", "Categories", "Total Billed", "Paid", "Payable", "Bills"]];
    for (const s of rows) out.push([s.name, s.phone, s.email, s.city, s.categories, s.totalBilled, s.totalPaid, s.payable, s.billsCount]);
    downloadFile("giftwala-suppliers.csv", toCsv(out), "text/csv");
  };

  return (
    <div>
      <SectionTitle
        action={
          <div className="flex gap-2">
            <button type="button" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)]" onClick={exportCsv}>CSV Export</button>
            <button type="button" className={btnGold} onClick={() => setShowAdd(true)}>+ Add Supplier</button>
          </div>
        }
      >
        Suppliers
      </SectionTitle>
      {suppliers.isPending && <p className="text-sm text-[var(--dim)]">Loading…</p>}
      {suppliers.data && rows.length === 0 && (
        <EmptyState title="Abhi koi supplier nahi" hint="Supplier add karein — us ki purchase history aur payable balance yahan khud calculate hoga." />
      )}
      {rows.length > 0 && (
        <TableWrap>
          <table className="w-full min-w-[720px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface2)]">
                <th className={thCls}>Supplier</th><th className={thCls}>Contact</th><th className={thCls}>Categories</th>
                <th className={thCls}>Bills</th><th className={thCls}>Billed</th><th className={thCls}>Paid</th><th className={thCls}>Payable</th><th className={thCls}> </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-[var(--border)] last:border-0">
                  <td className={tdCls}><span className="font-semibold">{s.name}</span><span className="block text-xs text-[var(--dim)]">{s.city}</span></td>
                  <td className={tdCls}>{s.phone}<span className="block text-xs text-[var(--dim)]">{s.email}</span></td>
                  <td className={tdCls}>{s.categories}</td>
                  <td className={tdCls}>{s.billsCount}</td>
                  <td className={tdCls}>{rs(s.totalBilled)}</td>
                  <td className={tdCls}>{rs(s.totalPaid)}</td>
                  <td className={tdCls}><span className={s.payable > 0 ? "font-bold text-[var(--bad)]" : ""}>{rs(s.payable)}</span></td>
                  <td className={tdCls}><button type="button" className="rounded-md border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold" onClick={() => setEditing(s)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {(showAdd || editing) && (
        <SupplierModal supplier={editing ?? undefined} onClose={() => { setShowAdd(false); setEditing(null); }} onDone={() => { setShowAdd(false); setEditing(null); qc.invalidateQueries({ queryKey: ["suppliers"] }); }} />
      )}
    </div>
  );
}

function SupplierModal({ supplier, onClose, onDone }: { supplier?: Supplier; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(supplier?.name ?? "");
  const [phone, setPhone] = useState(supplier?.phone ?? "");
  const [email, setEmail] = useState(supplier?.email ?? "");
  const [city, setCity] = useState(supplier?.city ?? "");
  const [address, setAddress] = useState(supplier?.address ?? "");
  const [categories, setCategories] = useState(supplier?.categories ?? "");
  const [notes, setNotes] = useState(supplier?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => await api.saveSupplier({ id: supplier?.id, name, phone, email, city, address, categories, notes }),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error ? e.message : "Save nahi ho saka."),
  });
  const submit = (ev: FormEvent) => { ev.preventDefault(); if (!name.trim()) { setError("Naam lazmi hai."); return; } mut.mutate(); };
  return (
    <Modal title={supplier ? `Edit Supplier — ${supplier.name}` : "Add Supplier"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name *"><input {...FIELDS.saveSupplier.name} aria-label="Supplier name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Phone"><input {...FIELDS.saveSupplier.phone} aria-label="Phone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Email"><input {...FIELDS.saveSupplier.email} aria-label="Email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="City"><input {...FIELDS.saveSupplier.city} aria-label="City" className={inputCls} value={city} onChange={(e) => setCity(e.target.value)} /></Field>
          <Field label="Supplied categories"><input {...FIELDS.saveSupplier.categories} aria-label="Categories" className={inputCls} value={categories} onChange={(e) => setCategories(e.target.value)} placeholder="Hoodies, Frames" /></Field>
          <Field label="Notes"><input {...FIELDS.saveSupplier.notes} aria-label="Notes" className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <Field label="Address"><textarea {...FIELDS.saveSupplier.address} aria-label="Address" className={inputCls} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <FormError message={error} />
        <button type="submit" className={`${btnGold} w-full`} disabled={mut.isPending}>Save Supplier</button>
      </form>
    </Modal>
  );
}
