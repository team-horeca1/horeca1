import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { adminOnly } from '@/middleware/rbac';
import { Errors, errorResponse } from '@/middleware/errorHandler';
import {
  parseCustomerImport,
  generateCustomerImportTemplate,
  generateCustomerImportTemplateCsv,
} from '@/modules/import-export/excel.service';
import { normalizePhone, phoneLookupVariants } from '@/lib/phone';
import { requirePermission } from '@/lib/permissions/engine';
import { uniqueHcid } from '@/lib/hcid';

interface CustomerPreviewItem {
  row: number;
  action: 'create' | 'update' | 'skip';
  name: string;
  phone: string;
  email?: string;
  businessName: string;
  gstin?: string;
  pan?: string;
  fssai?: string;
  billingAddress?: string;
  billingCity?: string;
  billingState?: string;
  billingPincode?: string;
  deliveryAddress: string;
  deliveryPincode: string;
  territory?: string;
  salesExecutive?: string;
  tags?: string[];
  skipReason?: string;
  existing?: {
    id: string;
    fullName: string;
    phone: string;
    businessName?: string | null;
    gstNumber?: string | null;
    email?: string | null;
    pincode?: string | null;
  };
}

interface CustomerPreviewResponse {
  totalRows: number;
  creates: number;
  updates: number;
  skips: number;
  errors: { row: number; field?: string; message: string }[];
  items: CustomerPreviewItem[];
}

interface CustomerCommitResponse {
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
}

/** GET ?template=true&format=xlsx|csv — blank import sheet with the exact headers. */
export const GET = adminOnly(async (req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'users.create');
    if (req.nextUrl.searchParams.get('template') !== 'true') {
      return NextResponse.json(
        { success: false, error: { message: 'Use ?template=true&format=xlsx|csv' } },
        { status: 400 },
      );
    }
    const format = (req.nextUrl.searchParams.get('format') || 'xlsx').toLowerCase();
    if (format === 'csv') {
      return new NextResponse(generateCustomerImportTemplateCsv(), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="customer_import_template.csv"',
        },
      });
    }
    return new NextResponse(new Uint8Array(generateCustomerImportTemplate()), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="customer_import_template.xlsx"',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
});

export const POST = adminOnly(async (req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'users.create');
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) throw Errors.notFound('File');

    const vendorId = formData.get('vendorId') as string | null || null;
    const mode = (formData.get('mode') as string) || 'preview'; // 'preview' | 'commit'

    if (vendorId) {
      const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true } });
      if (!vendor) throw Errors.notFound('Vendor');
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { rows, errors: parseErrors } = parseCustomerImport(buffer);

    if (rows.length === 0 && parseErrors.length === 0) {
      return NextResponse.json({
        success: true,
        data: {
          totalRows: 0, creates: 0, updates: 0, skips: 0,
          errors: [{ row: 0, message: 'No valid rows found in file' }],
          items: [],
        } satisfies CustomerPreviewResponse,
      });
    }

    // Resolve existing users by phone. Legacy rows may hold "+91..." or "91..." forms,
    // so match on every stored variant and key the map by the canonical 10-digit number.
    const variantSet = new Set<string>();
    for (const r of rows) {
      const variants = phoneLookupVariants(r.phone);
      if (variants.length === 0) variantSet.add(r.phone);
      for (const v of variants) variantSet.add(v);
    }
    const existingUsers = variantSet.size > 0
      ? await prisma.user.findMany({
          where: { phone: { in: [...variantSet] } },
          select: { id: true, fullName: true, phone: true, businessName: true, gstNumber: true, email: true, pincode: true },
        })
      : [];

    const phoneKey = (p: string | null | undefined): string => normalizePhone(p) ?? String(p ?? '');
    const existingUserMap = new Map<string, typeof existingUsers[0]>();
    for (const u of existingUsers) {
      if (u.phone) existingUserMap.set(phoneKey(u.phone), u);
    }

    // Look up default Owner role template
    const ownerTemplate = await prisma.accountRole.findFirst({
      where: { businessAccountId: null, isTemplate: true, name: 'Owner', scope: 'account' },
      select: { id: true },
    });
    if (!ownerTemplate) {
      throw Errors.badRequest('Owner role template missing. Run data backfill first.');
    }

    if (mode === 'preview') {
      const items: CustomerPreviewItem[] = [];
      let creates = 0;
      let updates = 0;
      const skips = 0;

      const seenPhones = new Map<string, number>();
      const dupErrors: { row: number; field?: string; message: string }[] = [];
      rows.forEach((r, idx) => {
        const rowNum = idx + 2;
        const key = phoneKey(r.phone);
        const firstRow = seenPhones.get(key);
        if (firstRow !== undefined) {
          dupErrors.push({ row: rowNum, field: 'Phone', message: `Same phone as row ${firstRow}. Only one customer per phone.` });
        } else {
          seenPhones.set(key, rowNum);
        }
        const existing = existingUserMap.get(key);

        if (existing) {
          updates++;
          items.push({
            row: rowNum,
            action: 'update',
            name: r.name,
            phone: r.phone,
            email: r.email,
            businessName: r.businessName,
            gstin: r.gstin,
            pan: r.pan,
            fssai: r.fssai,
            billingAddress: r.billingAddress,
            billingCity: r.billingCity,
            billingState: r.billingState,
            billingPincode: r.billingPincode,
            deliveryAddress: r.deliveryAddress,
            deliveryPincode: r.deliveryPincode,
            territory: r.territory,
            salesExecutive: r.salesExecutive,
            tags: r.tags,
            existing: {
              id: existing.id,
              fullName: existing.fullName,
              phone: existing.phone || '',
              businessName: existing.businessName,
              gstNumber: existing.gstNumber,
              email: existing.email,
              pincode: existing.pincode,
            },
          });
        } else {
          creates++;
          items.push({
            row: rowNum,
            action: 'create',
            name: r.name,
            phone: r.phone,
            email: r.email,
            businessName: r.businessName,
            gstin: r.gstin,
            pan: r.pan,
            fssai: r.fssai,
            billingAddress: r.billingAddress,
            billingCity: r.billingCity,
            billingState: r.billingState,
            billingPincode: r.billingPincode,
            deliveryAddress: r.deliveryAddress,
            deliveryPincode: r.deliveryPincode,
            territory: r.territory,
            salesExecutive: r.salesExecutive,
            tags: r.tags,
          });
        }
      });

      return NextResponse.json({
        success: true,
        data: {
          totalRows: rows.length,
          creates,
          updates,
          skips,
          errors: [...parseErrors, ...dupErrors],
          items,
        } satisfies CustomerPreviewResponse,
      });
    }

    // ── COMMIT MODE ──
    let createdCount = 0;
    let updatedCount = 0;
    const commitErrors: { row: number; message: string }[] = [];

    // Perform creation/updating sequentially in a series of transactions or a single big transaction.
    // Sequentially is safer for row-by-row error tracing.
    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const rowNum = idx + 2;

      try {
        await prisma.$transaction(async (tx) => {
          const existing = existingUserMap.get(phoneKey(r.phone));

          let userId: string;
          if (existing) {
            userId = existing.id;
            // Update User fields
            await tx.user.update({
              where: { id: userId },
              data: {
                fullName: r.name,
                email: r.email || undefined,
                businessName: r.businessName,
                gstNumber: r.gstin || undefined,
                pincode: r.deliveryPincode,
              },
            });

            // Find associated BusinessAccount Member
            const membership = await tx.businessAccountMember.findFirst({
              where: { userId, isPrimary: true },
              select: { businessAccountId: true },
            });

            let bizAccountId = membership?.businessAccountId;

            if (bizAccountId) {
              // Update BusinessAccount
              await tx.businessAccount.update({
                where: { id: bizAccountId },
                data: {
                  legalName: r.businessName,
                  displayName: r.tradeName || r.businessName,
                  gstin: r.gstin || undefined,
                  pan: r.pan || undefined,
                  fssaiNumber: r.fssai || undefined,
                  billingAddressLine: r.billingAddress || undefined,
                  billingCity: r.billingCity || undefined,
                  billingState: r.billingState || undefined,
                  billingPincode: r.billingPincode || undefined,
                  businessType: r.businessType || undefined,
                  subType: r.subType || undefined,
                  cuisine: r.cuisine || undefined,
                  businessSize: r.businessSize || undefined,
                  businessStructure: r.businessStructure || undefined,
                  serviceModel: r.serviceModel || undefined,
                  monthlyPurchaseBand: r.monthlyPurchaseBand || undefined,
                  procurementFrequency: r.procurementFrequency || undefined,
                  designation: r.designation || undefined,
                  leadStatus: r.leadStatus || undefined,
                  creditType: r.creditType || undefined,
                  ...(r.tags?.length ? { manualTags: r.tags } : {}),
                  ...(r.aiTags?.length ? { aiTags: r.aiTags } : {}),
                  ...(r.behaviourTags?.length ? { behaviourTags: r.behaviourTags } : {}),
                },
              });

              // Find primary outlet
              const outlet = await tx.outlet.findFirst({
                where: { businessAccountId: bizAccountId },
                orderBy: { createdAt: 'asc' },
              });

              if (outlet) {
                await tx.outlet.update({
                  where: { id: outlet.id },
                  data: {
                    name: r.businessName + ' - Main',
                    addressLine: r.deliveryAddress,
                    pincode: r.deliveryPincode,
                  },
                });
              } else {
                await tx.outlet.create({
                  data: {
                    businessAccountId: bizAccountId,
                    name: r.businessName + ' - Main',
                    addressLine: r.deliveryAddress,
                    pincode: r.deliveryPincode,
                  },
                });
              }
            } else {
              // Create Business Account if missing
              const account = await tx.businessAccount.create({
                data: {
                  legalName: r.businessName,
                  displayName: r.tradeName || r.businessName,
                  gstin: r.gstin || undefined,
                  pan: r.pan || undefined,
                  fssaiNumber: r.fssai || undefined,
                  billingAddressLine: r.billingAddress || undefined,
                  billingCity: r.billingCity || undefined,
                  billingState: r.billingState || undefined,
                  billingPincode: r.billingPincode || undefined,
                  businessType: r.businessType || null,
                  subType: r.subType || null,
                  cuisine: r.cuisine || null,
                  businessSize: r.businessSize || null,
                  businessStructure: r.businessStructure || null,
                  serviceModel: r.serviceModel || null,
                  monthlyPurchaseBand: r.monthlyPurchaseBand || null,
                  procurementFrequency: r.procurementFrequency || null,
                  designation: r.designation || null,
                  leadStatus: r.leadStatus || null,
                  creditType: r.creditType || null,
                  manualTags: r.tags ?? [],
                  aiTags: r.aiTags ?? [],
                  behaviourTags: r.behaviourTags ?? [],
                  isCustomer: true,
                },
              });
              bizAccountId = account.id;

              await tx.businessAccountMember.create({
                data: { userId, businessAccountId: bizAccountId, isPrimary: true, acceptedAt: new Date() },
              });

              const primaryOutlet = await tx.outlet.create({
                data: {
                  businessAccountId: bizAccountId,
                  name: r.businessName + ' - Main',
                  addressLine: r.deliveryAddress,
                  pincode: r.deliveryPincode,
                },
              });

              await tx.businessAccount.update({
                where: { id: bizAccountId },
                data: { primaryOutletId: primaryOutlet.id },
              });

              await tx.userRole.create({
                data: { userId, businessAccountId: bizAccountId, outletId: null, roleId: ownerTemplate.id },
              });
            }

            updatedCount++;
          } else {
            // Create user
            const hcidDisplay = await uniqueHcid();
            const user = await tx.user.create({
              data: {
                fullName: r.name,
                phone: normalizePhone(r.phone) ?? r.phone,
                email: r.email || null,
                businessName: r.businessName,
                gstNumber: r.gstin || null,
                pincode: r.deliveryPincode,
                role: 'customer',
                isActive: true,
                hcidDisplay,
              },
            });
            userId = user.id;

            const account = await tx.businessAccount.create({
              data: {
                legalName: r.businessName,
                displayName: r.tradeName || r.businessName,
                gstin: r.gstin || null,
                pan: r.pan || null,
                fssaiNumber: r.fssai || null,
                billingAddressLine: r.billingAddress || null,
                billingCity: r.billingCity || null,
                billingState: r.billingState || null,
                billingPincode: r.billingPincode || null,
                businessType: r.businessType || null,
                subType: r.subType || null,
                cuisine: r.cuisine || null,
                businessSize: r.businessSize || null,
                businessStructure: r.businessStructure || null,
                serviceModel: r.serviceModel || null,
                monthlyPurchaseBand: r.monthlyPurchaseBand || null,
                procurementFrequency: r.procurementFrequency || null,
                designation: r.designation || null,
                leadStatus: r.leadStatus || null,
                creditType: r.creditType || null,
                manualTags: r.tags ?? [],
                aiTags: r.aiTags ?? [],
                behaviourTags: r.behaviourTags ?? [],
                isCustomer: true,
              },
            });

            await tx.businessAccountMember.create({
              data: { userId, businessAccountId: account.id, isPrimary: true, acceptedAt: new Date() },
            });

            const primaryOutlet = await tx.outlet.create({
              data: {
                businessAccountId: account.id,
                name: r.businessName + ' - Main',
                addressLine: r.deliveryAddress,
                pincode: r.deliveryPincode,
              },
            });

            await tx.businessAccount.update({
              where: { id: account.id },
              data: { primaryOutletId: primaryOutlet.id },
            });

            await tx.userRole.create({
              data: { userId, businessAccountId: account.id, outletId: null, roleId: ownerTemplate.id },
            });

            createdCount++;
          }

          // Handle vendor customer mapping
          if (vendorId) {
            await tx.vendorCustomer.upsert({
              where: {
                vendorId_userId: { vendorId, userId },
              },
              create: {
                vendorId,
                userId,
                status: 'active',
                salesExecutive: r.salesExecutive || null,
                territory: r.territory || null,
                tags: r.tags || [],
              },
              update: {
                status: 'active',
                salesExecutive: r.salesExecutive || null,
                territory: r.territory || null,
                tags: r.tags || [],
              },
            });

            // Ensure CreditWallet row exists (zero limit until assigned)
            const existingWallet = await tx.creditWallet.findFirst({
              where: { userId, vendorId },
            });
            if (!existingWallet) {
              await tx.creditWallet.create({
                data: {
                  userId,
                  vendorId,
                  creditLimit: 0,
                  availableCredit: 0,
                  usedCredit: 0,
                  outstandingAmount: 0,
                  workflowStatus: 'IN_PROGRESS',
                },
              });
            }
          }
        });
      } catch (err: unknown) {
        commitErrors.push({
          row: rowNum,
          message: err instanceof Error ? err.message : 'Unknown database error',
        });
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        created: createdCount,
        updated: updatedCount,
        errors: commitErrors,
      } satisfies CustomerCommitResponse,
    });
  } catch (error) {
    return errorResponse(error);
  }
});
