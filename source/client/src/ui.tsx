import { useEffect, useRef, type ReactNode } from "react";
import { X, Inbox } from "lucide-react";
import JsBarcode from "jsbarcode";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import type { ApiResponse } from "./api";
import { api } from "./api";

export const FIELDS = actionFields<typeof Actions>();

export type Variant = ApiResponse<typeof api, "listVariants">["variants"][number];
export type Product = ApiResponse<typeof api, "listProducts">["products"][number];
export type Customer = ApiResponse<typeof api, "listCustomers">["customers"][number];
export type Supplier = ApiResponse<typeof api, "listSuppliers">["suppliers"][number];
export type Sale = ApiResponse<typeof api, "listSales">["sales"][number];
export type Purchase = ApiResponse<typeof api, "listPurchases">["purchases"][number];
export type WebOrder = ApiResponse<typeof api, "listOrders">["orders"][number];
export type Shipment = ApiResponse<typeof api, "listShipments">["shipments"][number];
export type ReturnRec = ApiResponse<typeof api, "listReturns">["returns"][number];

export const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;

// Google Drive ki "share" link seedhi <img> mein nahi khulti (HTML page
// laati hai). Usi file ki thumbnail wali link display ke liye istemal
// hoti hai; baqi URLs waisi ki waisi rehti hain.
export function displayImageUrl(url: string): string {
  if (!url) return url;
  const file = url.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
  if (file?.[1]) return `https://drive.google.com/thumbnail?id=${file[1]}&sz=w400`;
  const open = url.match(/drive\.google\.com\/open\?id=([^&#]+)/);
  if (open?.[1]) return `https://drive.google.com/thumbnail?id=${open[1]}&sz=w400`;
  return url;
}

// Server wali low-stock rule ka client mirror (dashboard jaisa hi hisaab):
// available reorder level se neeche ho, aur khaali placeholder variant
// (jis ke product ke doosre variants mein stock hai) alarm nahi.
export function isLowStock(available: number, reorderLevel: number, productTotalAvailable: number): boolean {
  if (reorderLevel <= 0) return false;
  if (available >= reorderLevel) return false;
  if (available <= 0 && productTotalAvailable > reorderLevel) return false;
  return true;
}

export function BarcodeSvg({ value, height = 44 }: { value: string; height?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current || !value.trim()) return;
    try {
      JsBarcode(ref.current, value, { format: "CODE128", displayValue: false, height, width: 2, margin: 0 });
    } catch {
      /* barcode value invalid ho to khaali jagah rehti hai, SKU text neeche dikhta hai */
    }
  }, [value, height]);
  return <svg ref={ref} role="img" aria-label={`Barcode: ${value}`} className="h-auto max-w-full" />;
}
export const dt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });
export const dtime = (iso: string) =>
  new Date(iso).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function downloadFile(filename: string, content: string, type = "text/plain") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\n");
}

const STATUS_STYLES: Record<string, string> = {
  paid: "bg-[var(--good-soft)] text-[var(--good)]",
  received: "bg-[var(--good-soft)] text-[var(--good)]",
  delivered: "bg-[var(--good-soft)] text-[var(--good)]",
  confirmed: "bg-[var(--good-soft)] text-[var(--good)]",
  completed: "bg-[var(--good-soft)] text-[var(--good)]",
  partially_paid: "bg-[var(--warn-soft)] text-[var(--warn)]",
  partially_received: "bg-[var(--warn-soft)] text-[var(--warn)]",
  cod_pending: "bg-[var(--warn-soft)] text-[var(--warn)]",
  due: "bg-[var(--warn-soft)] text-[var(--warn)]",
  pending_inspection: "bg-[var(--warn-soft)] text-[var(--warn)]",
  draft: "bg-[var(--surface2)] text-[var(--dim)]",
  ordered: "bg-[var(--info-soft)] text-[var(--info)]",
  new: "bg-[var(--info-soft)] text-[var(--info)]",
  booked: "bg-[var(--info-soft)] text-[var(--info)]",
  packed: "bg-[var(--info-soft)] text-[var(--info)]",
  in_transit: "bg-[var(--info-soft)] text-[var(--info)]",
  picked_up: "bg-[var(--info-soft)] text-[var(--info)]",
  out_for_delivery: "bg-[var(--info-soft)] text-[var(--info)]",
  void: "bg-[var(--bad-soft)] text-[var(--bad)]",
  refunded: "bg-[var(--bad-soft)] text-[var(--bad)]",
  cancelled: "bg-[var(--bad-soft)] text-[var(--bad)]",
  returned: "bg-[var(--bad-soft)] text-[var(--bad)]",
  failed: "bg-[var(--bad-soft)] text-[var(--bad)]",
  rejected: "bg-[var(--bad-soft)] text-[var(--bad)]",
};

export function StatusPill({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] ?? "bg-[var(--surface2)] text-[var(--dim)]";
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize tracking-[0.01em] ${cls}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" aria-hidden="true" />
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-[19px] font-bold leading-tight text-[var(--text)]">{children}</h2>
      {action}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-10 text-center">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface2)] text-[var(--dim)]">
        <Inbox size={20} strokeWidth={1.8} aria-hidden="true" />
      </div>
      <p className="font-display text-base font-semibold text-[var(--text)]">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-[var(--dim)]">{hint}</p>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--dim)]">{label}</span>
      {children}
    </label>
  );
}

export const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none transition-colors placeholder:text-[var(--dim)]/70 focus:border-[var(--gold)] focus:ring-2 focus:ring-[var(--gold)]/20";
export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--text)] px-4 py-2 text-sm font-semibold text-[var(--bg)] disabled:opacity-50";
export const btnGold =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--gold)] px-4 py-2 text-sm font-bold text-[#141210] shadow-sm disabled:opacity-50";
export const btnGhost =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-50";
export const btnSmall =
  "inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)] disabled:opacity-50";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="dialog" aria-label={title}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 shadow-xl sm:rounded-2xl sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-bold text-[var(--text)]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Band karein" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface2)]">
            <X size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="rounded-lg bg-[var(--bad-soft)] px-3 py-2 text-sm font-medium text-[var(--bad)]">{message}</p>;
}

export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
      {children}
    </div>
  );
}

export const thCls = "px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-[0.07em] text-[var(--dim)]";
export const tdCls = "px-3 py-2.5 text-sm text-[var(--text)]";
