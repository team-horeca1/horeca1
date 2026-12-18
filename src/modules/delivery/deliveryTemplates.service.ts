import { prisma } from '@/lib/prisma';
import { parseTemplates, type DeliveryMessageTemplates } from '@/lib/deliveryMessageTemplates';

export async function getDeliveryTemplates(): Promise<DeliveryMessageTemplates> {
  const row = await prisma.platformSetting.findFirst({
    select: { deliveryMessageTemplates: true },
  });
  return parseTemplates(row?.deliveryMessageTemplates);
}

export async function saveDeliveryTemplates(next: DeliveryMessageTemplates): Promise<DeliveryMessageTemplates> {
  const row = await prisma.platformSetting.findFirst({ select: { id: true } });
  const data = { deliveryMessageTemplates: next as unknown as Record<string, string> };
  if (row) await prisma.platformSetting.update({ where: { id: row.id }, data });
  else await prisma.platformSetting.create({ data });
  return next;
}
