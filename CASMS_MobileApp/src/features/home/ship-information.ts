import { z } from 'zod';
import { ApiError } from '../../lib/api/api-client';
export { readPublicShipModel, type PublicShipModel } from '../ship-explorer/public-model-contracts';
const asset = z.string().min(1).max(500).refine(value => /^[a-zA-Z0-9_./-]+\.glb$/.test(value)
  && !value.startsWith('/') && value.split('/').every(part => part && part !== '.' && part !== '..'));
const deck = z.object({ id: z.string().min(1), number: z.number().int(), name: z.string(), asset });
const model = z.object({ shipId: z.guid(), modelId: z.guid(),
  manifest: z.object({ modelId: z.string().min(1), name: z.string().min(1), revision: z.string().min(1), units: z.string(),
    assets: z.record(z.string(), asset), decks: z.array(deck), serviceDecks: z.array(deck).optional() }),
  cabinMappings: z.array(z.object({ modelId: z.string().min(1), cabinId: z.guid() })),
});
export function readPublicModel(value: unknown, shipId: string) {
  const parsed = model.safeParse(value);
  if (!parsed.success || parsed.data.shipId !== shipId) throw new ApiError('Sơ đồ không khớp tàu hoặc metadata chưa hợp lệ.', 502, 'SHIP_MODEL_INVALID');
  return parsed.data;
}

const shipDetailSchema = z.object({
  shipId: z.guid(),
  shipName: z.string().min(1),
  shipTypeId: z.string().nullish(),
  shipTypeName: z.string().nullish(),
  totalCapacity: z.number().finite().nonnegative().nullish(),
  totalDecks: z.number().int().nonnegative().nullish(),
  lengthMeters: z.number().finite().positive().nullish(),
  beamMeters: z.number().finite().positive().nullish(),
  productionYear: z.number().int().positive().nullish(),
  commissionDate: z.string().nullish(),
  manufacturerName: z.string().nullish(),
  origin: z.string().nullish(),
  engineType: z.string().nullish(),
});

export type ShipDetail = z.infer<typeof shipDetailSchema>;

export function readShipDetail(value: unknown, expectedShipId: string): ShipDetail {
  const parsed = shipDetailSchema.safeParse(value);
  if (!parsed.success || parsed.data.shipId.toLowerCase() !== expectedShipId.toLowerCase()) {
    throw new ApiError('Thông tin tàu không khớp với chuyến đi hiện tại.', 502, 'SHIP_DETAIL_INVALID');
  }
  return parsed.data;
}
