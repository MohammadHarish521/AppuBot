/**
 * Each agent's model catalog: the models the agent itself lists, each with the reasoning-effort levels and default it
 * offers, as the computer last read them (desktop main `modelCatalog.ts`). The pickers on the computer and the phone
 * show these; a model whose levels the agent hasn't told yet falls back to the known ones (`effortLevels.ts`).
 */
import { z } from 'zod';
import { SessionModelSchema, type SessionModel } from './entities';
import { effortSteps, type EffortSteps } from './effortLevels';
import { providerBase } from './util';

export const CatalogModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  /** the levels the agent offers for this model, as it sent them (its own `default` row too); absent: not told yet */
  efforts: z.array(SessionModelSchema).optional(),
  /** the level the model runs at when none is picked, where the agent said */
  defaultEffort: z.string().optional(),
});
export type CatalogModel = z.infer<typeof CatalogModelSchema>;

export const AgentCatalogSchema = z.object({
  providerId: z.string(),
  models: z.array(CatalogModelSchema).default([]),
  /** the model a new session starts on (the agent's own default) */
  defaultModelId: z.string().optional(),
  modes: z.array(SessionModelSchema).default([]),
  /** when the agent last listed its models (0: never) */
  checkedAt: z.number().default(0),
  /** being read from the agent now */
  refreshing: z.boolean().default(false),
  /** why the last read failed (the agent didn't start, or needs a sign-in) */
  error: z.string().optional(),
});
export type AgentCatalog = z.infer<typeof AgentCatalogSchema>;

/** The models an agent is known to offer (Grok 1.0.97's), for when it hasn't listed any; their levels are the known ones. */
const KNOWN_MODELS: Record<string, SessionModel[]> = {
  grok: [{ id: 'grok-4.6', name: 'Grok 4.6' }, { id: 'grok-4.5', name: 'Grok 4.5' }],
};

/** An agent's known models (none for an agent without a list here). */
export function knownModels(providerId: string): SessionModel[] {
  return KNOWN_MODELS[providerBase(providerId)] ?? [];
}

/** How long a catalog is used before an open picker reads it again. */
export const CATALOG_STALE_MS = 5 * 60_000;

/** A catalog's model, by id ('' is the agent's own default model). */
export function catalogModel(catalog: AgentCatalog | undefined, modelId: string | undefined): CatalogModel | undefined {
  const id = modelId || catalog?.defaultModelId;
  return id ? catalog?.models.find((m) => m.id === id) : undefined;
}

/**
 * The slider stops and default of a model as its agent's catalog has it: the levels the agent sent for that model
 * (none is an answer too), else the known ones.
 */
export function catalogEffortSteps(providerId: string, modelId: string | undefined, model: Pick<CatalogModel, 'efforts' | 'defaultEffort'> | undefined): EffortSteps {
  if (!model?.efforts) return effortSteps(providerId, modelId, []);
  if (!model.efforts.length) return { levels: [], defaultId: '', resetId: '' };
  return effortSteps(providerId, modelId, model.efforts, true, model.defaultEffort);
}
