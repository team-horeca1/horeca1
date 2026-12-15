/**
 * The four details every customer account must have before using the site:
 * verified mobile (proved by OTP at login), the person's name, the business or
 * restaurant name and a delivery pincode. Everything else is "profile" and is
 * only nudged, never forced.
 */

import { prisma } from '@/lib/prisma';
import { Errors } from '@/middleware/errorHandler';
import { VendorService } from '@/modules/vendor/vendor.service';

export type MandatoryField = 'fullName' | 'businessName' | 'pincode';

export interface MandatoryDetailsState {
  complete: boolean;
  missing: MandatoryField[];
  fullName: string;
  businessName: string;
  pincode: string;
}

const PINCODE_RE = /^\d{6}$/;

export function cleanName(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

function digitsOnly(v: string): string {
  return v.replace(/\D/g, '');
}

/** A real name has a letter in it and is not just the mobile number. */
export function isRealName(name: string | null | undefined, phone?: string | null): boolean {
  const n = cleanName(name);
  if (n.length < 2) return false;
  if (!/\p{L}/u.test(n)) return false;
  const d = digitsOnly(n);
  const p = digitsOnly(phone ?? '').slice(-10);
  if (d.length >= 10 && p && d.slice(-10) === p) return false;
  return true;
}

export function isValidPincode(p: string | null | undefined): boolean {
  return PINCODE_RE.test((p ?? '').trim());
}

export function evaluateMandatoryDetails(input: {
  fullName?: string | null;
  businessName?: string | null;
  pincode?: string | null;
  phone?: string | null;
}): MandatoryDetailsState {
  const missing: MandatoryField[] = [];
  if (!isRealName(input.fullName, input.phone)) missing.push('fullName');
  if (!isRealName(input.businessName, input.phone)) missing.push('businessName');
  if (!isValidPincode(input.pincode)) missing.push('pincode');
  return {
    complete: missing.length === 0,
    missing,
    fullName: cleanName(input.fullName),
    businessName: cleanName(input.businessName),
    pincode: (input.pincode ?? '').trim(),
  };
}

async function resolveAccount(userId: string, preferredBusinessAccountId: string | null) {
  const select = {
    businessAccountId: true,
    businessAccount: {
      select: {
        id: true,
        legalName: true,
        displayName: true,
        billingPincode: true,
        primaryOutletId: true,
      },
    },
  } as const;
  const preferred = preferredBusinessAccountId
    ? await prisma.businessAccountMember.findUnique({
        where: { userId_businessAccountId: { userId, businessAccountId: preferredBusinessAccountId } },
        select,
      })
    : null;
  return preferred ?? (await prisma.businessAccountMember.findFirst({
    where: { userId, isPrimary: true },
    select,
  }));
}

export async function loadMandatoryDetails(
  userId: string,
  businessAccountId: string | null,
): Promise<MandatoryDetailsState> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { fullName: true, businessName: true, pincode: true, phone: true },
  });
  if (!user) throw Errors.notFound('User');
  const member = await resolveAccount(userId, businessAccountId);
  const ba = member?.businessAccount;
  const outlet = ba?.primaryOutletId
    ? await prisma.outlet.findUnique({ where: { id: ba.primaryOutletId }, select: { pincode: true } })
    : null;

  const pincode = [user.pincode, outlet?.pincode, ba?.billingPincode].find(isValidPincode) ?? '';
  return evaluateMandatoryDetails({
    fullName: user.fullName,
    businessName: ba?.legalName || user.businessName,
    pincode,
    phone: user.phone,
  });
}

export async function saveMandatoryDetails(
  userId: string,
  businessAccountId: string | null,
  input: { fullName: string; businessName: string; pincode: string },
): Promise<{ served: boolean }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true } });
  if (!user) throw Errors.notFound('User');

  const fullName = cleanName(input.fullName);
  const businessName = cleanName(input.businessName);
  const pincode = input.pincode.trim();
  if (!isRealName(fullName, user.phone)) throw Errors.fieldError('fullName', 'Enter your name', 400);
  if (!isRealName(businessName, user.phone)) {
    throw Errors.fieldError('businessName', 'Enter your business or restaurant name', 400);
  }
  if (!isValidPincode(pincode)) throw Errors.fieldError('pincode', 'Pincode must be 6 digits', 400);

  const member = await resolveAccount(userId, businessAccountId);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { fullName, businessName, pincode } });
    if (member) {
      const display = member.businessAccount.displayName;
      await tx.businessAccount.update({
        where: { id: member.businessAccountId },
        data: {
          legalName: businessName,
          ...(isRealName(display, user.phone) ? {} : { displayName: businessName }),
        },
      });
    }
  });

  const { serviceable } = await new VendorService().checkServiceability(pincode);
  return { served: serviceable };
}
