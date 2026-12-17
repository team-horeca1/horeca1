/**
 * Admin tool: customers that still lack the three mandatory details
 * (real name, business or restaurant name, 6-digit pincode), and a sheet
 * import that fills them in.
 *
 * Uses the same rules as the sign-up pop-up (src/lib/mandatoryDetails.ts), so the list
 * is exactly the set of customers who would be shown that pop-up.
 * A row only fills a field that is currently missing. A real value already on the
 * account is never overwritten by the sheet. A row is written only when all three
 * details are valid after merging, otherwise nothing is written for it.
 */

import { prisma } from '@/lib/prisma';
import { VendorService } from '@/modules/vendor/vendor.service';
import {
  cleanName,
  evaluateMandatoryDetails,
  isRealName,
  isValidPincode,
  loadMandatoryDetails,
  saveMandatoryDetails,
  type MandatoryField,
} from '@/lib/mandatoryDetails';

export interface MissingCustomerRow {
  userId: string;
  mobile: string;
  email: string;
  currentName: string;
  currentBusinessName: string;
  currentPincode: string;
  missing: MandatoryField[];
  signedUp: string;
}

export interface SheetRow {
  userId?: string;
  mobile?: string;
  newName?: string;
  newBusinessName?: string;
  newPincode?: string;
}

export type RowStatus =
  | 'ready'
  | 'updated'
  | 'not_found'
  | 'nothing_missing'
  | 'no_new_values'
  | 'incomplete'
  | 'invalid';

export interface RowResult {
  key: string;
  status: RowStatus;
  reason?: string;
  fullName?: string;
  businessName?: string;
  pincode?: string;
  served?: boolean;
}

export interface ImportReport {
  dryRun: boolean;
  rows: RowResult[];
  totals: { rows: number; ready: number; updated: number; skipped: number; invalid: number; notServed: number };
}

export const MAX_IMPORT_ROWS = 3000;

const ADMIN_ROLE = 'admin' as const;

export async function listCustomersMissingDetails(): Promise<MissingCustomerRow[]> {
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { not: ADMIN_ROLE },
      accountMemberships: { some: { businessAccount: { isCustomer: true } } },
    },
    select: {
      id: true,
      phone: true,
      email: true,
      fullName: true,
      businessName: true,
      pincode: true,
      createdAt: true,
      accountMemberships: {
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        select: {
          businessAccount: {
            select: { isCustomer: true, legalName: true, billingPincode: true, primaryOutletId: true },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const picked = users.map((u) => ({
    u,
    ba: u.accountMemberships.map((m) => m.businessAccount).find((b) => b.isCustomer) ?? null,
  }));
  const outletIds = picked.map((p) => p.ba?.primaryOutletId).filter((v): v is string => !!v);
  const outlets = outletIds.length
    ? await prisma.outlet.findMany({ where: { id: { in: outletIds } }, select: { id: true, pincode: true } })
    : [];
  const outletPin = new Map(outlets.map((o) => [o.id, o.pincode ?? '']));

  const rows: MissingCustomerRow[] = [];
  for (const { u, ba } of picked) {
    if (!ba) continue;
    const outlet = ba.primaryOutletId ? outletPin.get(ba.primaryOutletId) ?? '' : '';
    const pin = [u.pincode, outlet, ba.billingPincode].find(isValidPincode) ?? '';
    const state = evaluateMandatoryDetails({
      fullName: u.fullName,
      businessName: ba.legalName || u.businessName,
      pincode: pin,
      phone: u.phone,
    });
    if (state.complete) continue;
    rows.push({
      userId: u.id,
      mobile: u.phone ?? '',
      email: u.email ?? '',
      currentName: u.fullName ?? '',
      currentBusinessName: ba.legalName || u.businessName || '',
      currentPincode: u.pincode || outlet || ba.billingPincode || '',
      missing: state.missing,
      signedUp: u.createdAt.toISOString().slice(0, 10),
    });
  }
  return rows;
}

/**
 * Pure merge step: what would this account look like after the sheet row?
 * Existing real values win. Only missing fields take the sheet's values.
 */
export function mergeRow(
  current: { fullName: string; businessName: string; pincode: string; phone: string | null },
  row: SheetRow,
): { fullName: string; businessName: string; pincode: string; changed: boolean; invalid?: string } {
  const newName = cleanName(row.newName);
  const newBiz = cleanName(row.newBusinessName);
  const newPin = String(row.newPincode ?? '').replace(/\D/g, '').trim();

  if (newName && !isRealName(newName, current.phone)) {
    return { ...current, changed: false, invalid: 'New name is not a real name' };
  }
  if (newBiz && !isRealName(newBiz, current.phone)) {
    return { ...current, changed: false, invalid: 'New business name is not a real name' };
  }
  if (String(row.newPincode ?? '').trim() && !isValidPincode(newPin)) {
    return { ...current, changed: false, invalid: 'New pincode must be 6 digits' };
  }

  const fullName = current.fullName || newName;
  const businessName = current.businessName || newBiz;
  const pincode = current.pincode || newPin;
  const changed = fullName !== current.fullName || businessName !== current.businessName || pincode !== current.pincode;
  return { fullName, businessName, pincode, changed };
}

async function findUser(row: SheetRow) {
  const id = String(row.userId ?? '').trim();
  if (id) {
    const byId = await prisma.user.findUnique({ where: { id }, select: { id: true, phone: true } }).catch(() => null);
    if (byId) return byId;
  }
  const digits = String(row.mobile ?? '').replace(/\D/g, '').slice(-10);
  if (digits.length === 10) {
    return prisma.user.findFirst({ where: { phone: { endsWith: digits } }, select: { id: true, phone: true } });
  }
  return null;
}

export async function importCustomerDetails(
  rows: SheetRow[],
  opts: { commit: boolean },
): Promise<ImportReport & { changedUserIds: string[] }> {
  const vendorService = new VendorService();
  const served = new Map<string, boolean>();
  const results: RowResult[] = [];
  const changedUserIds: string[] = [];

  for (const row of rows.slice(0, MAX_IMPORT_ROWS)) {
    const key = String(row.userId ?? '').trim() || String(row.mobile ?? '').trim() || '(blank)';
    const user = await findUser(row);
    if (!user) { results.push({ key, status: 'not_found', reason: 'No customer with this ID or mobile' }); continue; }

    const state = await loadMandatoryDetails(user.id, null);
    if (state.complete) { results.push({ key, status: 'nothing_missing', reason: 'Already has all three details' }); continue; }

    const merged = mergeRow({ fullName: state.fullName, businessName: state.businessName, pincode: state.pincode, phone: user.phone }, row);
    if (merged.invalid) { results.push({ key, status: 'invalid', reason: merged.invalid }); continue; }
    if (!merged.changed) { results.push({ key, status: 'no_new_values', reason: 'The sheet row has no new value' }); continue; }

    const after = evaluateMandatoryDetails({ ...merged, phone: user.phone });
    if (!after.complete) {
      results.push({ key, status: 'incomplete', reason: `Still missing: ${after.missing.join(', ')}` });
      continue;
    }

    let isServed = served.get(merged.pincode);
    if (isServed === undefined) {
      isServed = (await vendorService.checkServiceability(merged.pincode)).serviceable;
      served.set(merged.pincode, isServed);
    }

    if (opts.commit) {
      await saveMandatoryDetails(user.id, null, { fullName: merged.fullName, businessName: merged.businessName, pincode: merged.pincode });
      changedUserIds.push(user.id);
      results.push({ key, status: 'updated', fullName: merged.fullName, businessName: merged.businessName, pincode: merged.pincode, served: isServed });
    } else {
      results.push({ key, status: 'ready', fullName: merged.fullName, businessName: merged.businessName, pincode: merged.pincode, served: isServed });
    }
  }

  const count = (s: RowStatus) => results.filter((r) => r.status === s).length;
  return {
    dryRun: !opts.commit,
    rows: results,
    changedUserIds,
    totals: {
      rows: results.length,
      ready: count('ready'),
      updated: count('updated'),
      skipped: count('nothing_missing') + count('no_new_values') + count('incomplete') + count('not_found'),
      invalid: count('invalid'),
      notServed: results.filter((r) => (r.status === 'ready' || r.status === 'updated') && r.served === false).length,
    },
  };
}
