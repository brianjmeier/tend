import type { ModelPrices } from "../lib/cheap-model";

export const pricedAt = (models: readonly string[], input = 0.14): ModelPrices => async () => models.map((value) => ({ value, cost: { input } }));
