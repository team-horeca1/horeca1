// Bulk import of Quick Order Lists: one sheet row per (customer mobile, SKU, quantity). Check first, then create.
// A customer's list holds items from many suppliers. When a SKU is sold by several suppliers the cheapest base price wins.
// Customers with no site account are reported, never created (they are the promotion audience).
import { prisma } from '@/lib/prisma';
import { phoneLookupVariants, normalizePhone } from '@/lib/phone';
import { loadActiveContext } from '@/lib/activeContext';
import { Errors } from '@/middleware/errorHandler';

export interface ImportRow { mobile: string; sku: string; qty: number; customer?: string; listName?: string }

export interface ImportCustomerReport {
  mobile: string;
  customer: string;
  status: 'ready' | 'created' | 'updated' | 'no_account' | 'no_business_account' | 'no_valid_lines';
  lines: number;
  matched: number;
  unmatchedSkus: string[];
  listName: string;
}
export interface ImportReport {
  dryRun: boolean;
  customers: ImportCustomerReport[];
  totals: { customers: number; ready: number; written: number; noAccount: number; unmatchedSkus: number };
}

const MAX_ROWS = 5000;
const DEFAULT_LIST = 'Usual order';

interface Candidate { id: string; vendorId: string; basePrice: number }

async function cheapestBySku(skus: string[]): Promise<Map<string, Candidate>> {
  const out = new Map<string, Candidate>();
  const wanted = [...new Set(skus.map((s) => s.trim()).filter(Boolean))];
  for (let i = 0; i < wanted.length; i += 200) {
    const chunk = wanted.slice(i, i + 200);
    const rows = await prisma.product.findMany({
      where: {
        isActive: true,
        approvalStatus: 'approved',
        vendorId: { not: null },
        OR: [
          ...chunk.map((s) => ({ vendorSku: { equals: s, mode: 'insensitive' as const } })),
          ...chunk.map((s) => ({ sku: { equals: s, mode: 'insensitive' as const } })),
        ],
      },
      select: { id: true, vendorId: true, sku: true, vendorSku: true, basePrice: true },
    });
    for (const r of rows) {
      if (!r.vendorId) continue;
      const price = Number(r.basePrice);
      for (const key of [r.vendorSku, r.sku]) {
        if (!key) continue;
        const k = key.trim().toLowerCase();
        const cur = out.get(k);
        if (!cur || price < cur.basePrice) out.set(k, { id: r.id, vendorId: r.vendorId, basePrice: price });
      }
    }
  }
  return out;
}

export async function importQuickOrderLists(rows: ImportRow[], opts: { commit: boolean }): Promise<ImportReport> {
  if (rows.length === 0) throw Errors.badRequest('The sheet has no rows');
  if (rows.length > MAX_ROWS) throw Errors.badRequest(`Too many rows (${rows.length}). The limit is ${MAX_ROWS} per upload.`);

  const byMobile = new Map<string, { customer: string; listName: string; lines: Map<string, number> }>();
  for (const r of rows) {
    const mobile = normalizePhone(r.mobile);
    const sku = String(r.sku ?? '').trim();
    const qty = Math.floor(Number(r.qty));
    if (!mobile || !sku || !Number.isFinite(qty) || qty <= 0) continue;
    const entry = byMobile.get(mobile) ?? { customer: String(r.customer ?? '').trim(), listName: String(r.listName ?? '').trim() || DEFAULT_LIST, lines: new Map<string, number>() };
    if (!entry.customer && r.customer) entry.customer = String(r.customer).trim();
    entry.lines.set(sku, (entry.lines.get(sku) ?? 0) + qty);
    byMobile.set(mobile, entry);
  }
  if (byMobile.size === 0) throw Errors.badRequest('No usable rows. Each row needs a 10-digit mobile, a SKU and a quantity above zero.');

  const best = await cheapestBySku([...byMobile.values()].flatMap((e) => [...e.lines.keys()]));
  const report: ImportReport = { dryRun: !opts.commit, customers: [], totals: { customers: byMobile.size, ready: 0, written: 0, noAccount: 0, unmatchedSkus: 0 } };

  for (const [mobile, entry] of byMobile) {
    const base: ImportCustomerReport = { mobile, customer: entry.customer, status: 'ready', lines: entry.lines.size, matched: 0, unmatchedSkus: [], listName: entry.listName };
    const user = await prisma.user.findFirst({ where: { phone: { in: phoneLookupVariants(mobile) } }, select: { id: true } });
    if (!user) { report.customers.push({ ...base, status: 'no_account' }); report.totals.noAccount++; continue; }
    const active = await loadActiveContext(user.id, null, null);
    if (!active) { report.customers.push({ ...base, status: 'no_business_account' }); continue; }

    const items: Array<{ productId: string; vendorId: string; defaultQty: number }> = [];
    for (const [sku, qty] of entry.lines) {
      const hit = best.get(sku.toLowerCase());
      if (!hit) { base.unmatchedSkus.push(sku); report.totals.unmatchedSkus++; continue; }
      const existing = items.find((i) => i.productId === hit.id);
      if (existing) existing.defaultQty += qty;
      else items.push({ productId: hit.id, vendorId: hit.vendorId, defaultQty: qty });
    }
    base.matched = items.length;
    if (items.length === 0) { report.customers.push({ ...base, status: 'no_valid_lines' }); continue; }
    report.totals.ready++;
    if (!opts.commit) { report.customers.push(base); continue; }

    const existing = await prisma.quickOrderList.findFirst({ where: { businessAccountId: active.activeBusinessAccountId, name: entry.listName }, select: { id: true } });
    await prisma.$transaction(async (tx) => {
      let listId = existing?.id;
      if (listId) {
        await tx.quickOrderListItem.deleteMany({ where: { listId } });
        await tx.quickOrderList.update({ where: { id: listId }, data: { vendorId: items[0].vendorId } });
      } else {
        const created = await tx.quickOrderList.create({
          data: { userId: user.id, vendorId: items[0].vendorId, businessAccountId: active.activeBusinessAccountId, name: entry.listName },
          select: { id: true },
        });
        listId = created.id;
      }
      await tx.quickOrderListItem.createMany({ data: items.map((it, idx) => ({ listId: listId as string, productId: it.productId, vendorId: it.vendorId, defaultQty: it.defaultQty, sortOrder: idx })) });
    });
    report.totals.written++;
    report.customers.push({ ...base, status: existing ? 'updated' : 'created' });
  }
  return report;
}
