/**
 * The model picker: agent, model and reasoning effort in one popover, used by the composer (the running chat), the bot
 * editor (that bot's), groups and Settings › General (new bots'). Three columns: a rail of the agents, the favourites at
 * its top (a profile is an agent of its own, marked with its initial; an agent that can't run yet is greyed and says
 * why), the models with a search across every agent (⌘1…⌘9 pick the first nine, ☆ keeps one in the favourites,
 * ⌘⇧↑/↓ move between agents, ⟳ reads the agent's models again) and the chosen model's effort levels, its default
 * marked. The levels are always the chosen model's: pointing at another model or opening another agent changes
 * nothing until a model is picked. Models and levels are each agent's own, from its catalog (useChoices.ts); a running
 * chat's lists win for its agent. Picking a model keeps the panel open on its levels when it has a choice of them.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { EffortSteps, Provider } from '@appubot/protocol';
import { catalogModel, modelDisplayName, shownEffort } from '@appubot/protocol';
import { giftModelName, shownCatalogSteps, shownEffortSteps, modelRowLimits, planLine, limitsForModel, modelLimitText, providerInitials, providerLogin, providerMark, formatTokens, type ModelLimits } from '@appubot/chat-core';
import { Check, ChevronDown, RefreshCw, Search, Star, Zap } from '../../components/ui/icons';
import { FIELD_CLASS, Icon, Popover, ROW_ON, ROW_PRESS, Spinner, cn } from '../../components/ui';
import { shortcut } from '../../lib/platform';
import { useStore } from '../../lib/store';
import { ProviderLogo, RegistryIcon } from './providerLogos';
import { catalogModels, refreshCatalog } from './useChoices';
import { t, useT } from '../../lib/i18n';
import { ModelLimitBadge, ModelLimitsCard, PlanLineRow, TONE_TEXT } from './LimitMeter';
import { refreshLimits, useNow } from './useLimits';

type Option = { id: string; name: string; description?: string };
export interface ModelPick { providerId?: string; modelId?: string; effort?: string; fast?: boolean }

/* ---------- agents ---------- */

type Agent = Pick<Provider, 'id' | 'name'> & Partial<Provider>;

/** An agent's mark: its logo, a registry agent's icon, else its initials. */
export function AgentGlyph({ agent, size = 15, className }: { agent: Agent; size?: number; className?: string }) {
  if (providerMark(agent.id)) return <ProviderLogo id={agent.id} size={size} className={cn('text-fg', className)} />;
  if (agent.iconSvg) return <RegistryIcon svg={agent.iconSvg} size={size} className={cn('text-fg', className)} />;
  return <span className={cn('inline-flex shrink-0 items-center justify-center text-[9px] font-semibold text-fg-2', className)} style={{ width: size, height: size }}>{providerInitials(agent.name)}</span>;
}

/** Whether an agent shows a profile name: it is a profile, or a built-in that has some. */
function hasProfiles(a: Agent, all: readonly Provider[]): boolean {
  return !!a.profile || all.some((p) => p.profile?.of === a.id);
}

/** The profile's name ("sarthakfour", "Main") for an agent with profiles, else ''. */
export function profileLabel(a: Agent, all: readonly Provider[]): string {
  if (!hasProfiles(a, all)) return '';
  return a.profile?.name ?? a.profileName ?? t('agents.model.mainProfile');
}

/** "Claude Code · sarthakfour", "Codex". */
function agentName(a: Agent, all: readonly Provider[]): string {
  const base = a.profile ? all.find((p) => p.id === a.profile!.of)?.name ?? a.name.split(' · ')[0] : a.name;
  const prof = profileLabel(a, all);
  return prof ? `${base} · ${prof}` : a.name;
}

/** Why an agent can't run a chat yet ("Not logged in", "Not installed", "Off"), else ''. */
function unavailableWhy(a: Agent): string {
  if (a.installed === undefined) return '';
  if (a.enabled === false) return t('agents.model.off');
  const v = providerLogin(a as Provider);
  return v.kind === 'not_installed' || v.kind === 'logged_out' ? v.label : '';
}

/** "Codex (Not logged in)" */
function agentTitle(a: Agent, all: readonly Provider[]): string {
  const why = unavailableWhy(a);
  return why ? `${agentName(a, all)} (${why})` : agentName(a, all);
}

/** An agent's mark with its profile's initial at the corner, so two profiles of one agent tell apart. */
function AgentMark({ agent, all, size = 15, inRow, className }: { agent: Agent; all: readonly Provider[]; size?: number; inRow?: boolean; className?: string }) {
  const prof = profileLabel(agent, all);
  return (
    <span className={cn('relative inline-flex shrink-0', inRow && prof && 'me-1.5', className)}>
      <AgentGlyph agent={agent} size={size} />
      {prof ? (
        <span aria-hidden className="absolute -end-1.5 -bottom-1 flex h-3 min-w-3 items-center justify-center rounded-[4px] bg-[var(--ab-popover)] px-[2px] text-[8px] leading-none font-semibold text-fg-2 shadow-[0_0_0_1px_color-mix(in_srgb,var(--ab-fg)_12%,transparent)]">
          {[...prof][0]?.toUpperCase()}
        </span>
      ) : null}
    </span>
  );
}

/** The agents to pick from: installed and switched on, plus the current one. */
function useAgents(current: string, all: boolean): Agent[] {
  const providers = useStore((s) => s.providers);
  return useMemo(() => {
    const list: Agent[] = all ? providers.filter((p) => (p.installed && p.enabled) || p.id === current) : providers.filter((p) => p.id === current);
    if (current && !list.some((p) => p.id === current)) list.unshift({ id: current, name: current });
    return list;
  }, [providers, current, all]);
}

/** An agent's own entry for its default model (Claude Code's `default`, "Default (recommended)"). */
const isOwnDefault = (m: Option): boolean => m.id === 'default' || /^default\b/i.test(m.name);

/* ---------- favourites ---------- */

const FAV_KEY = 'appubot.modelFavorites';
const favKey = (providerId: string, modelId: string) => `${providerId}::${modelId}`;
const readFavs = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.includes('::')) : [];
  } catch { return []; }
};
let favs = readFavs();
const favSubs = new Set<() => void>();
function toggleFav(key: string): void {
  favs = favs.includes(key) ? favs.filter((k) => k !== key) : [...favs, key];
  try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch { /* private mode: this session only */ }
  favSubs.forEach((f) => f());
}
function useFavorites(): string[] {
  return useSyncExternalStore((f) => { favSubs.add(f); return () => favSubs.delete(f); }, () => favs);
}

/* ---------- the effort column ---------- */

const COLUMN_ROW = cn(
  'squircle flex h-8 w-full shrink-0 cursor-default items-center gap-2 rounded-control px-2.5 text-start text-copy text-fg outline-none',
  'hover:bg-[color-mix(in_srgb,var(--ab-fg)_5%,transparent)] focus-visible:bg-[color-mix(in_srgb,var(--ab-fg)_10%,transparent)]',
  ROW_PRESS, 'disabled:pointer-events-none disabled:opacity-50',
);

/** Up and Down move between the column's rows, and a typed letter finds a level by its name. */
function moveBetweenRows(e: KeyboardEvent<HTMLElement>) {
  const arrow = e.key === 'ArrowDown' || e.key === 'ArrowUp';
  if (!arrow && (e.key.length !== 1 || !e.key.trim() || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing)) return;
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-effort-row]:not(:disabled)'));
  const i = rows.findIndex((r) => r === document.activeElement);
  const next = arrow
    ? rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]
    : [...rows.slice(i + 1), ...rows.slice(0, i + 1)].find((r) => r.dataset.effortLevel?.toLowerCase().startsWith(e.key.toLowerCase()));
  if (!next) return;
  e.preventDefault();
  e.stopPropagation();
  next.focus();
  next.scrollIntoView({ block: 'nearest' });
}

/**
 * The chosen model's effort: one row per level (least to most, `effortSteps`), its default marked, the one in use
 * checked. A picked level the model doesn't offer shows on its default, which is what the agent runs. A model with no
 * choice of effort says so in one line. Fast mode's switch sits under the levels where it applies.
 */
export function EffortColumn({ efforts: given, value, defaultEffort, onPick, fast, modelName, onLeave }: {
  /** null: no model is chosen (a group's "no pick"): the column stays empty */
  efforts: Option[] | null; value: string;
  /** the model's own default level */
  defaultEffort: string;
  onPick: (id: string) => void;
  /** fast mode's switch, where it applies */
  fast?: { on: boolean; onToggle: (next: boolean) => void };
  /** the model the levels are for, beside the heading */
  modelName?: string;
  /** ← from the column (back to the models) */
  onLeave?: () => void;
}) {
  const tr = useT();
  const efforts = given ?? [];
  const has = (id: string) => efforts.some((e) => e.id === id);
  const current = has(value) ? value : defaultEffort;
  const choice = efforts.length >= 2;
  const stop = choice ? (has(current) ? current : efforts[0]!.id) : '';
  return (
    <div
      data-model-picker-effort
      className="flex min-h-0 w-44 shrink-0 flex-col border-s border-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] bg-[color-mix(in_srgb,var(--ab-fg)_2.5%,transparent)]"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        e.stopPropagation();
        onLeave?.();
      }}
    >
      <div className="shrink-0 px-3 pt-2">
        <div className="flex h-8 items-center gap-2 border-b border-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] text-ui">
          <span className="text-muted">{tr('agents.model.effort')}</span>
          {modelName ? <span className="ms-auto min-w-0 truncate text-note text-muted">{modelName}</span> : null}
        </div>
      </div>
      <div role={choice ? 'radiogroup' : undefined} aria-label={tr('agents.model.effortLabel')} onKeyDownCapture={moveBetweenRows} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1.5 pt-2 pb-1.5">
        {choice ? efforts.map((e) => {
          const on = e.id === current;
          const isDefault = e.id === defaultEffort;
          return (
            <button
              key={e.id}
              type="button"
              role="radio"
              aria-checked={on}
              data-effort-row
              data-effort-level={e.name}
              tabIndex={e.id === stop ? 0 : -1}
              onClick={() => { if (e.id !== value) onPick(e.id); }}
              className={cn(COLUMN_ROW, on && 'font-medium')}
            >
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              {on ? (
                <>
                  {isDefault ? <span className="sr-only">{tr('agents.model.default')}</span> : null}
                  <Icon icon={Check} size={14} className="text-accent" />
                </>
              ) : isDefault ? <span className="shrink-0 text-note text-muted">{tr('agents.model.default')}</span> : null}
            </button>
          );
        }) : given ? (
          <div className="flex h-8 items-center px-2.5 text-ui text-muted">{tr('agents.model.effortFixed')}</div>
        ) : null}
        {fast ? (
          <button
            type="button"
            role="switch"
            aria-checked={fast.on}
            data-effort-row
            data-effort-level={tr('agents.model.fast')}
            tabIndex={choice ? -1 : 0}
            title={fast.on ? tr('agents.model.fastOn') : tr('agents.model.fastOff')}
            onClick={() => fast.onToggle(!fast.on)}
            className={cn(COLUMN_ROW, 'mt-1')}
          >
            <Icon icon={Zap} size={13} className={fast.on ? 'text-accent [&_path]:fill-current' : 'text-muted'} />
            <span className="min-w-0 flex-1 truncate">{tr('agents.model.fast')}</span>
            <span aria-hidden className={cn('relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors', fast.on ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--ab-fg)_18%,transparent)]')}>
              <span className={cn('absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-[inset-inline-start]', fast.on ? 'start-[14px]' : 'start-0.5')} />
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- the agents' rail ---------- */

const FAVS = '__favourites';

/** An agent's name beside its rail button on hover or focus (always: the rail shows only marks). */
function RailTip({ label, el }: { label: string; el: HTMLElement }) {
  const r = el.getBoundingClientRect();
  const panel = el.closest('[role="dialog"]')?.getBoundingClientRect() ?? r;
  const left = panel.left > 220;
  return createPortal(
    <div
      role="tooltip"
      style={{ top: r.top + r.height / 2, ...(left ? { left: panel.left - 8, transform: 'translate(-100%, -50%)' } : { left: panel.right + 8, transform: 'translateY(-50%)' }) }}
      className="glass-popover pointer-events-none fixed z-[80] max-w-[260px] rounded-control-sm px-2.5 py-1.5 text-note leading-snug font-medium break-words text-fg"
    >
      {label}
    </div>,
    document.body,
  );
}

function Rail({ items, selected, onSelect, onBrowse, onRight }: {
  items: { id: string; label: string; mark: ReactNode; disabled: boolean }[];
  selected: string;
  /** a click: the agent's models, the search focused */
  onSelect: (id: string) => void;
  /** ↑/↓ in the rail: the agent's models, the focus staying in the rail */
  onBrowse: (id: string) => void;
  /** → from the rail (to the search) */
  onRight: () => void;
}) {
  const tr = useT();
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ label: string; el: HTMLElement } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mark, setMark] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-rail="${CSS.escape(selected)}"]`);
    setMark(el ? el.offsetTop + el.offsetHeight / 2 - 10 : null);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected, items.length]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const show = (label: string, el: HTMLElement) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setTip({ label, el }), 250);
  };
  const hide = () => { if (timer.current) clearTimeout(timer.current); setTip(null); };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); hide(); onRight(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const open = items.filter((i) => !i.disabled);
    const at = open.findIndex((i) => i.id === selected);
    const next = open[(at + (e.key === 'ArrowDown' ? 1 : -1) + open.length) % open.length];
    if (!next) return;
    onBrowse(next.id);
    box.current?.querySelector<HTMLElement>(`[data-rail="${CSS.escape(next.id)}"]`)?.focus();
  };
  return (
    <div role="toolbar" aria-orientation="vertical" aria-label={tr('agents.custom.agents')} data-model-picker-rail onKeyDown={onKey} className="w-11 shrink-0 overflow-hidden bg-[color-mix(in_srgb,var(--ab-fg)_3%,transparent)]">
      <div className="h-full overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div ref={box} className="relative flex min-h-full flex-col gap-1 p-1">
          {mark !== null ? <span aria-hidden className="pointer-events-none absolute end-0.5 z-10 h-5 w-[3px] rounded-full bg-accent transition-[top] duration-200 ease-out" style={{ top: mark }} /> : null}
          {items.map((it, i) => (
            <div key={it.id} className="contents">
              <button
                type="button"
                data-rail={it.id}
                aria-pressed={it.id === selected}
                aria-label={it.label}
                aria-disabled={it.disabled || undefined}
                tabIndex={it.id === selected ? 0 : -1}
                onClick={() => { if (!it.disabled) onSelect(it.id); }}
                onMouseEnter={(e) => show(it.label, e.currentTarget)}
                onMouseLeave={hide}
                onFocus={(e) => show(it.label, e.currentTarget)}
                onBlur={hide}
                className={cn(
                  'squircle relative flex aspect-square w-full items-center justify-center rounded-control-sm outline-none transition-colors',
                  it.disabled ? 'cursor-not-allowed opacity-40' : 'hover:bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] focus-visible:bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)]',
                  it.id === selected && 'bg-[color-mix(in_srgb,var(--ab-fg)_10%,transparent)]',
                )}
              >
                {it.mark}
              </button>
              {i === 0 && it.id === FAVS && items.length > 1 ? <span aria-hidden className="mx-1 border-b border-[color-mix(in_srgb,var(--ab-fg)_10%,transparent)]" /> : null}
            </div>
          ))}
        </div>
      </div>
      {tip ? <RailTip label={tip.label} el={tip.el} /> : null}
    </div>
  );
}

/* ---------- the picker ---------- */

/** the `unset` row's key */
const UNSET_KEY = '__unset__';

interface Row { key: string; providerId: string; modelId: string; name: string; description?: string; isDefault?: boolean }

/** how long the pointer rests on a row before its limits card shows */
const HOVER_CARD_MS = 300;

/** How well a model matches a search: 0 its name starts with it … 4 only its agent's name has it; -1 no match. */
function matchRank(q: string, name: string, id: string, agent: string): number {
  const n = name.toLowerCase();
  if (n.startsWith(q)) return 0;
  if (n.split(/[s/·()-]+/).some((w) => w.startsWith(q))) return 1;
  if (n.includes(q)) return 2;
  if (id.toLowerCase().includes(q)) return 3;
  if (agent.toLowerCase().includes(q)) return 4;
  return -1;
}

/** a small text action inside the list (try again, refresh models) */
const NOTE_BUTTON = 'ab-pill rounded-md px-2 py-0.5 text-note text-accent outline-none hover:bg-surface-2 focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]';

/** The chrome trigger (the composer's footer, beside send): 28px with 12px labels that brighten on hover. */
export const CHROME_TRIGGER = cn(
  'ab-pill squircle inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-control-sm px-2.5 text-note whitespace-nowrap text-muted',
  'hover:bg-surface-2 hover:text-fg focus-visible:bg-surface-2 focus-visible:outline-none aria-expanded:bg-surface-2 aria-expanded:text-fg',
);
/**
 * The field trigger (bot editor, Settings): the app's input as a pill, its choice from the left, the chevron at the
 * end. It fills its wrapper; a wrapper of auto width (Settings' rows) makes it hug what it says.
 */
export const FIELD_TRIGGER = cn(FIELD_CLASS, 'field-trigger ab-pill flex h-9 w-full min-w-0 items-center gap-2 overflow-hidden rounded-control ps-3 pe-2.5 text-start whitespace-nowrap');

export function ModelPicker({
  context, providerId, modelId, effort, onChange, models: ownModels, efforts: ownEfforts, fast = false, fastAvailable = false, contextSize,
  allowAgentSwitch = true, variant = context === 'thread' ? 'chrome' : 'field', side = context === 'thread' ? 'top' : 'bottom',
  align = context === 'thread' ? 'end' : 'start', label = t('agents.model.label'), className, unset,
}: {
  /**
   * A choice of "no pick here" above every agent's models (a group's "Each bot's own"): `on` while nothing is picked,
   * when the trigger reads `label`; choosing it calls `onReset`.
   */
  unset?: { label: string; on: boolean; onReset: () => void };
  /** the running thread (composer), a bot's defaults (editor) or new bots' (Settings): only the latter two offer "Agent's default" */
  context: 'thread' | 'bot' | 'defaults';
  providerId: string;
  /** '' is the agent's own default */
  modelId: string;
  /** '' is the model's own default (a bot's, new bots'); picking the default level goes back to it */
  effort: string;
  onChange: (next: ModelPick) => void;
  /** the thread's own lists for its agent (the composer); otherwise its catalog's */
  models?: Option[];
  efforts?: Option[];
  /** fast mode is on (shown, under the effort levels, only when `fastAvailable`) */
  fast?: boolean;
  /** fast mode applies here: the thread's model offers it (composer), or the agent is Claude Code (editor, Settings) */
  fastAvailable?: boolean;
  /** the chat's context window in tokens (the composer's "(1M)"), when its agent said */
  contextSize?: number;
  allowAgentSwitch?: boolean;
  variant?: 'chrome' | 'field';
  side?: 'top' | 'bottom';
  align?: 'start' | 'end';
  label?: string;
  className?: string;
}) {
  const tr = useT();
  const providers = useStore((s) => s.providers);
  const catalogs = useStore((s) => s.catalogs);
  const allLimits = useStore((s) => s.limits);
  const agents = useAgents(providerId, allowAgentSwitch);
  const agent = agents.find((a) => a.id === providerId) ?? { id: providerId, name: providerId };
  const usable = useMemo(() => agents.filter((a) => a.id === providerId || !unavailableWhy(a)), [agents, providerId]);
  const withDefault = context !== 'thread';

  /** an agent's models, its own default entry (Claude Code's "Default (recommended)") named plainly "Default" */
  const modelsOf = (pid: string): Option[] => (pid === providerId && ownModels?.length ? ownModels : catalogModels(pid, catalogs[pid]))
    .map((m) => (isOwnDefault(m) ? { ...m, name: tr('agents.model.default') } : m));
  /** the agent's own default entry, which stands for "no model picked" (there is then no row of ours for it) */
  const ownDefaultOf = (pid: string): string | undefined => modelsOf(pid).find(isOwnDefault)?.id;
  const curModels = modelsOf(providerId);
  /** a model's levels: the chat's own for the model it runs, else its agent's catalog's (the known ones as a fallback) */
  const stepsOf = (pid: string, mid: string): EffortSteps => (
    pid === providerId && mid === modelId && ownEfforts?.length ? shownEffortSteps(pid, mid, ownEfforts, true) : shownCatalogSteps(pid, mid, catalogModel(catalogs[pid], mid))
  );
  const steps = unset?.on ? { levels: [], defaultId: '', resetId: '' } : stepsOf(providerId, modelId);

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(providerId);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const anchor = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const scrollToActive = useRef(false);
  /** a model was just picked: its levels take the focus once the column shows them */
  const focusLevels = useRef(false);
  const listId = useId();
  const favorites = useFavorites();
  const searching = !!query.trim();

  const nameOf = (pid: string, mid: string): string =>
    modelsOf(pid).find((m) => m.id === mid)?.name ?? giftModelName(providers.find((a) => a.id === pid)) ?? modelDisplayName(mid);
  const favRows = (pid?: string): Row[] => favorites.flatMap((k) => {
    const i = k.indexOf('::');
    const p = k.slice(0, i), mid = k.slice(i + 2);
    return usable.some((a) => a.id === p) && (!pid || p === pid) ? [{ key: k, providerId: p, modelId: mid, name: nameOf(p, mid) }] : [];
  });

  const rows = useMemo<Row[]>(() => {
    if (searching) {
      const q = query.trim().toLowerCase();
      const hits = usable.flatMap((a) => modelsOf(a.id).map((m) => ({ row: { key: favKey(a.id, m.id), providerId: a.id, modelId: m.id, name: m.name, ...(m.description ? { description: m.description } : {}) }, rank: matchRank(q, m.name, m.id, agentName(a, providers)) })));
      return hits.filter((h) => h.rank >= 0)
        .sort((x, y) => Number(favorites.includes(y.row.key)) - Number(favorites.includes(x.row.key)) || x.rank - y.rank)
        .map((h) => h.row);
    }
    if (tab === FAVS) return favRows();
    const models = modelsOf(tab);
    const listed: Row[] = models.map((m) => ({ key: favKey(tab, m.id), providerId: tab, modelId: m.id, name: m.name, ...(m.description ? { description: m.description } : {}) }));
    // a model the agent no longer lists stays visible while it is the current one
    if (tab === providerId && modelId && !models.some((m) => m.id === modelId)) listed.unshift({ key: favKey(tab, modelId), providerId: tab, modelId, name: giftModelName(providers.find((a) => a.id === tab)) ?? modelDisplayName(modelId) });
    // the agent's favourites first
    const out = [...listed.filter((r) => favorites.includes(r.key)), ...listed.filter((r) => !favorites.includes(r.key))];
    if (withDefault && !ownDefaultOf(tab)) out.unshift({ key: favKey(tab, ''), providerId: tab, modelId: '', name: tr('agents.model.default'), isDefault: true });
    if (unset) out.unshift({ key: UNSET_KEY, providerId: tab, modelId: '', name: unset.label, isDefault: true });
    return out;
  }, [tab, favorites, usable, providerId, ownModels, catalogs, modelId, withDefault, query, unset?.label]);

  const tabCatalog = tab === FAVS ? undefined : catalogs[tab];
  const tabAgent = agents.find((a) => a.id === tab);
  const loading = !searching && tab !== FAVS && !(tab === providerId && ownModels?.length) && (!tabCatalog || (tabCatalog.refreshing && !tabCatalog.models.length));

  const isCurrent = (r: Row) => (r.key === UNSET_KEY ? !!unset?.on : !unset?.on && r.providerId === providerId && (r.modelId === modelId || (!modelId && r.modelId === ownDefaultOf(providerId))));

  /* plan limits: what's left of each agent's subscription, per model (features/providers/useLimits.ts) */
  const now = useNow(30_000);
  // usage only for an agent that can run: a logged-out one shows none
  const limitsOf = (pid: string) => {
    const a = agents.find((x) => x.id === pid);
    return a && unavailableWhy(a) ? undefined : allLimits.find((l) => l.providerId === pid);
  };
  const rowLimits = (r: Row): ModelLimits | undefined => (r.isDefault && !r.description ? undefined : limitsForModel(limitsOf(r.providerId), { id: r.modelId || 'default', name: r.name, description: r.description }, now));
  const [hoverCard, setHoverCard] = useState<{ key: string; top: number; left: number; right: boolean } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHover = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = null; };
  const armHover = (r: Row, el: HTMLElement) => {
    cancelHover();
    if (!rowLimits(r)) { setHoverCard(null); return; }
    hoverTimer.current = setTimeout(() => {
      const rect = el.getBoundingClientRect();
      const panel = el.closest('[role="dialog"]')?.getBoundingClientRect() ?? rect;
      // the card sits beside the panel, on the side with room
      const right = panel.left < 320;
      setHoverCard({ key: r.key, top: rect.top, left: right ? panel.right + 8 : panel.left - 8, right });
    }, HOVER_CARD_MS);
  };
  useEffect(() => { if (!open) { cancelHover(); setHoverCard(null); } }, [open]);
  useEffect(() => { setHoverCard(null); }, [tab, query]);

  const focusSearch = () => window.requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
  /** focus the chosen level (else the column's first row); false when the column has none */
  const focusEffort = (): boolean => {
    const col = body.current?.querySelector('[data-model-picker-effort]');
    const row = col?.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]') ?? col?.querySelector<HTMLElement>('[data-effort-row]');
    row?.focus({ preventScroll: true });
    return !!row;
  };
  const focusRail = () => body.current?.querySelector<HTMLElement>('[data-model-picker-rail] [aria-pressed="true"]')?.focus();

  // it opens on the favourites when one can be picked, else on the current agent's models, the current model active
  const toggle = () => {
    focusLevels.current = false;
    if (open) return setOpen(false);
    setTab(favRows().length && !unset?.on ? FAVS : providerId);
    setQuery('');
    // every agent's catalog, now (read again where it's over five minutes old), and the plans' limits likewise
    void refreshCatalog('stale');
    void refreshLimits('stale');
    setOpen(true);
  };
  const selectTab = (id: string) => {
    setTab(id);
    setQuery('');
    // a tap on a touch screen would raise its keyboard
    if (!window.matchMedia('(pointer: coarse)').matches) focusSearch();
  };
  useEffect(() => {
    if (!open) return;
    const i = rows.findIndex(isCurrent);
    setActive(i >= 0 && !searching ? i : 0);
    scrollToActive.current = true;
  }, [open, tab, query, rows.length]);
  useEffect(() => {
    if (!scrollToActive.current) return;
    scrollToActive.current = false;
    list.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, tab, rows.length]);
  const moveActive = (by: number) => {
    if (!rows.length) return;
    scrollToActive.current = true;
    setActive((a) => (a + by + rows.length) % rows.length);
  };

  /** Pick a row's model. The panel stays open on its levels when it has a choice of them. */
  const choose = (r: Row) => {
    if (r.key === UNSET_KEY) { setOpen(false); if (!unset?.on) unset?.onReset(); return; }
    const otherAgent = r.providerId !== providerId;
    // from "no pick" to a pick: the agent and model both, even on the agent shown
    if (unset?.on || otherAgent) onChange({ providerId: r.providerId, modelId: r.modelId });
    else if (r.modelId !== modelId) onChange({ modelId: r.modelId });
    // a chat moving to another agent asks first; a model with no choice of effort is done
    if ((otherAgent && context === 'thread') || stepsOf(r.providerId, r.modelId).levels.length < 2) { setOpen(false); return; }
    // the column shows the picked model's levels once it is the chosen one: the focus goes to them then
    if (isCurrent(r)) window.requestAnimationFrame(() => { if (!focusEffort()) focusSearch(); });
    else focusLevels.current = true;
  };
  useEffect(() => {
    if (!open || !focusLevels.current) return;
    focusLevels.current = false;
    window.requestAnimationFrame(() => { if (!focusEffort()) focusSearch(); });
  }, [open, providerId, modelId, unset?.on]);

  const railIds = [FAVS, ...agents.filter((a) => usable.includes(a)).map((a) => a.id)];
  const stepTab = (by: 1 | -1) => {
    const at = railIds.indexOf(tab);
    selectTab(railIds[(at < 0 ? 0 : at + by + railIds.length) % railIds.length]!);
  };

  // ⌘1…⌘9 pick a row and ⌘⇧↑/↓ move between agents while the panel is open (ahead of the app's ⌘n bot shortcuts)
  const latest = useRef({ rows, choose, stepTab });
  latest.current = { rows, choose, stepTab };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.isComposing) return;
      if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault(); e.stopPropagation();
        latest.current.stepTab(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.shiftKey || !/^[1-9]$/.test(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const r = latest.current.rows[Number(e.key) - 1];
      if (r) latest.current.choose(r);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = rows[active]; if (r) choose(r); }
    else if (plain && e.key === 'ArrowLeft' && !query) { e.preventDefault(); focusRail(); }
    else if (plain && e.key === 'ArrowRight' && e.currentTarget.selectionStart === query.length) {
      // → at the end of the search goes to the levels. They are the chosen model's, so a highlighted model is picked first.
      const r = rows[active];
      if (r && r.key !== UNSET_KEY && !isCurrent(r)) { e.preventDefault(); choose(r); }
      else if (focusEffort()) e.preventDefault();
    }
  };

  /** Read the agent's models and every model's levels again, now. */
  const refreshModels = (id: string) => { void refreshCatalog('force', [id]); };

  /* trigger */
  const curModel = curModels.find((m) => m.id === modelId);
  // the agent's own name for it, else a Claude id read as a name ("claude-haiku-5-5" → "Haiku 5.5"), never the raw id
  const modelName = modelId ? curModel?.name ?? giftModelName(agent) ?? modelDisplayName(modelId) : withDefault ? tr('agents.model.default') : curModels[0]?.name ?? '';
  const effortName = steps.levels.length > 1 ? steps.levels.find((e) => e.id === shownEffort(effort, steps))?.name ?? '' : '';
  const effortText = [effortName, fastAvailable && fast ? tr('agents.model.fastShort') : ''].filter(Boolean).join(' · ');
  const prof = profileLabel(agent, providers);
  // what's left for this model, only when it matters: "· 18% left" in amber at 20% or under, "· back in 47m" in red
  const curLimits = modelId || context === 'thread' ? limitsForModel(limitsOf(providerId), { id: modelId || curModels[0]?.id || 'default', name: modelName, description: curModel?.description }, now) : undefined;
  const limitSuffix = curLimits && curLimits.tone !== 'ok' ? (curLimits.tone === 'out' ? modelLimitText(curLimits, now).replace(/^Back/, 'back').replace(/^Used/, 'used') : curLimits.tone === 'extra' ? tr('agents.model.extraUsage') : tr('agents.model.left', { percent: curLimits.left })) : '';
  // When room runs short only the profile's name gives way (it truncates, and a narrow chat hides it, then the context
  // size and the effort); the model's name never shrinks: it is what the trigger is for. A very long custom model id is
  // the one exception, capped so it can't push everything else out.
  const content: ReactNode = unset?.on ? (
    <>
      <span className="shrink-0 text-fg">{unset.label}</span>
      <Icon icon={ChevronDown} size={variant === 'chrome' ? 12 : 14} className={cn('shrink-0 text-muted', variant === 'chrome' ? 'ms-0.5 opacity-70' : 'ms-auto')} />
    </>
  ) : (
    <>
      <AgentGlyph agent={agent} size={variant === 'chrome' ? 14 : 15} className="shrink-0" />
      {prof ? <span className={cn('max-w-[10rem] min-w-0 truncate text-muted', variant === 'chrome' && '@max-[34rem]:hidden')}>{prof}</span> : null}
      {modelName ? <span className={cn('max-w-[16rem] shrink-0 truncate', variant === 'chrome' ? 'text-fg' : modelId ? 'text-fg' : 'text-fg-2')}>{modelName}</span> : null}
      {effortText ? <span className={cn('shrink-0 text-muted', variant === 'chrome' && '@max-[24rem]:hidden')}>{effortText}</span> : null}
      {contextSize ? <span className={cn('shrink-0 text-muted opacity-80', variant === 'chrome' && '@max-[30rem]:hidden')}>({formatTokens(contextSize)})</span> : null}
      {limitSuffix && curLimits ? <span className={cn('shrink-0', TONE_TEXT[curLimits.tone])}>· {limitSuffix}</span> : null}
      <Icon icon={ChevronDown} size={variant === 'chrome' ? 12 : 14} className={cn('shrink-0 text-muted', variant === 'chrome' ? 'ms-0.5 opacity-70' : 'ms-auto')} />
    </>
  );
  const fullTitle = [agentTitle(agent, providers), modelName, effortText, contextSize ? `(${formatTokens(contextSize)})` : '', curLimits ? modelLimitText(curLimits, now).replace(/^(d+)%$/, (_, n: string) => tr('agents.model.left', { percent: n })) : ''].filter(Boolean).join(' · ');

  const railItems = [
    { id: FAVS, label: tr('agents.model.favourites'), disabled: false, mark: <Icon icon={Star} size={17} className={cn(tab === FAVS ? 'text-accent' : 'text-fg-2', '[&_path]:fill-current')} /> },
    ...agents.map((a) => ({ id: a.id, label: agentTitle(a, providers), disabled: !usable.includes(a), mark: <AgentMark agent={a} all={providers} size={18} /> })),
  ];
  const showRail = !searching && agents.length > 0;
  const why = tabAgent ? unavailableWhy(tabAgent) : '';
  // what's left of a plan shows only for an agent that can run (a logged-out one has no usage to speak of)
  const hasPlanLine = !searching && tab !== FAVS && !!planLine(limitsOf(tab), now);
  // the rail names the agent; rows show its mark only where they mix agents (Favourites, a search)
  const mixed = searching || tab === FAVS;
  const readError = !searching && tabCatalog?.error && !tabCatalog.models.length ? tabCatalog.error : '';
  // an agent's models can be read again from its own tab, while it can run
  const canRefresh = !searching && tab !== FAVS && !!tabAgent && !unavailableWhy(tabAgent);
  const refreshing = !!tabCatalog?.refreshing;

  return (
    <>
      <span ref={anchor} className={cn('inline-flex min-w-0', variant === 'field' && 'w-full', className)}>
        <button
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={fullTitle}
          onClick={toggle}
          className={variant === 'chrome' ? CHROME_TRIGGER : FIELD_TRIGGER}
        >
          {content}
        </button>
      </span>
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} side={side} align={align} label={label} className="squircle rounded-card">
        {/* one fixed height, whatever the agent, the search or the levels: the panel never jumps under the pointer */}
        <div ref={body} data-model-picker className="flex h-[346px] max-h-[calc(100vh-16px)] w-[520px] max-w-[calc(100vw-16px)] min-w-0">
          {showRail ? <Rail items={railItems} selected={tab} onSelect={selectTab} onBrowse={(id) => { setTab(id); setQuery(''); }} onRight={focusSearch} /> : null}

          <div className={cn('flex min-w-0 flex-1 flex-col', showRail && 'border-s border-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)]')}>
            <div className="shrink-0 px-3 pt-2">
              <div className="flex h-8 items-center gap-2 border-b border-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)]">
                <Icon icon={Search} size={14} className="shrink-0 text-muted" />
                <input
                  ref={search}
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onSearchKey}
                  placeholder={tr('agents.model.search')}
                  aria-label={tr('agents.custom.searchModels')}
                  role="combobox"
                  aria-expanded
                  aria-controls={listId}
                  aria-activedescendant={rows[active] ? `${listId}-${active}` : undefined}
                  className="h-7 min-w-0 flex-1 bg-transparent text-copy text-fg outline-none placeholder:text-muted"
                />
                {canRefresh ? (
                  <button
                    type="button"
                    data-model-picker-refresh
                    aria-label={tr('agents.model.refresh')}
                    title={tr('agents.model.refresh')}
                    aria-busy={refreshing || undefined}
                    // never disabled: a disabled button would drop the keyboard's focus out of the panel
                    onClick={() => { if (!refreshing) refreshModels(tab); }}
                    className="ab-pill squircle -me-1 flex size-6 shrink-0 items-center justify-center rounded-control-sm text-muted outline-none hover:bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] hover:text-fg focus-visible:bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] focus-visible:text-fg"
                  >
                    {refreshing ? <Spinner size={12} /> : <Icon icon={RefreshCw} size={13} />}
                  </button>
                ) : null}
              </div>
            </div>

            <div ref={list} id={listId} role="listbox" aria-label={tr('agents.custom.models')} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1.5 pt-2 pb-1.5">
              {rows.map((r, i) => {
                const fav = favorites.includes(r.key);
                const cur = isCurrent(r);
                const rowAgent = agents.find((a) => a.id === r.providerId);
                const lim = rowLimits(r);
                // the plan line says what every model shares: a row's meter only where its own window says more
                const badge = tab === FAVS || searching ? lim : modelRowLimits(limitsOf(r.providerId), lim, now);
                return (
                  <div
                    key={r.key}
                    id={`${listId}-${i}`}
                    data-row={i}
                    role="option"
                    aria-selected={cur}
                    onMouseEnter={(e) => { setActive(i); armHover(r, e.currentTarget); }}
                    onMouseLeave={() => { cancelHover(); setHoverCard((h) => (h?.key === r.key ? null : h)); }}
                    onClick={() => choose(r)}
                    className={cn('group/row squircle flex h-8 shrink-0 cursor-default items-center gap-2 rounded-control pe-1 ps-2 text-copy', ROW_PRESS, i === active && ROW_ON)}
                  >
                    {mixed && rowAgent ? <AgentMark agent={rowAgent} all={providers} size={15} inRow /> : null}
                    <span
                      className={cn('min-w-0 flex-1 truncate', r.isDefault ? 'text-fg-2' : 'text-fg', cur && 'font-medium', lim?.tone === 'out' && 'opacity-60')}
                      onPointerEnter={(e) => { const el = e.currentTarget; el.title = el.scrollWidth > el.clientWidth ? r.name : ''; }}
                    >
                      {r.name}
                      {mixed && rowAgent ? <span className="sr-only">, {agentName(rowAgent, providers)}</span> : null}
                    </span>
                    {cur ? <Icon icon={Check} size={14} className="shrink-0 text-accent" /> : null}
                    {badge ? <ModelLimitBadge limits={badge} now={now} /> : null}
                    {r.isDefault ? null : (
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={fav ? tr('agents.model.unfav', { name: r.name }) : tr('agents.model.fav', { name: r.name })}
                        aria-pressed={fav}
                        onClick={(e) => { e.stopPropagation(); toggleFav(r.key); }}
                        className={cn(
                          'ab-pill flex size-6 shrink-0 items-center justify-center rounded-md outline-none hover:text-fg',
                          // a favourite's star stays (filled), others show on the row's hover; in Favourites every star is hover-only
                          fav ? 'text-attention' : 'text-muted',
                          (!fav || (tab === FAVS && !searching)) && (i === active ? 'opacity-100' : 'opacity-0 group-hover/row:opacity-100'),
                        )}
                      >
                        <Icon icon={Star} size={13} className={fav ? '[&_path]:fill-current' : undefined} />
                      </button>
                    )}
                    {i < 9 ? <kbd className="shrink-0 rounded-[5px] bg-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] px-1 font-sans text-[11px] leading-[16px] text-muted">{shortcut(String(i + 1))}</kbd> : null}
                  </div>
                );
              })}
              {!rows.length || loading || readError || (why && tabAgent?.id === providerId) ? (
                <div className={cn('flex flex-col items-center justify-center gap-2 px-3 text-center text-ui text-muted', rows.length ? 'py-3' : 'flex-1')}>
                  {loading ? <span className="flex items-center gap-2"><Spinner size={12} /> {tr('agents.model.loading')}</span>
                    : readError ? (
                      <>
                        <span className="line-clamp-3">{readError}</span>
                        <button type="button" onClick={() => refreshModels(tab)} className={NOTE_BUTTON}>{tr('agents.model.tryAgain')}</button>
                      </>
                    ) : why && tabAgent ? agentTitle(tabAgent, providers)
                      : searching ? tr('agents.model.noMatch')
                        : tab === FAVS ? tr('agents.model.noFavs')
                          : (
                            <>
                              <span>{tr('agents.model.none')}</span>
                              <button type="button" onClick={() => refreshModels(tab)} className={NOTE_BUTTON}>{tr('agents.model.refresh')}</button>
                            </>
                          )}
                </div>
              ) : null}
            </div>
            {/* the plan's shared windows, for agents with limits */}
            {hasPlanLine ? <PlanLineRow limits={limitsOf(tab)} now={now} className="hairline-t" /> : null}
          </div>

          <EffortColumn
            efforts={unset?.on ? null : steps.levels}
            value={effort}
            defaultEffort={steps.defaultId}
            modelName={unset?.on ? '' : modelName}
            // the default level: a running chat goes back to the agent's own default, a bot and new bots to none of their own
            onPick={(e) => onChange({ effort: e === steps.defaultId ? (context === 'thread' ? steps.resetId : '') : e })}
            fast={fastAvailable && !unset?.on ? { on: fast, onToggle: (next) => onChange({ fast: next }) } : undefined}
            onLeave={focusSearch}
          />
        </div>

        {/* the windows that count the hovered model */}
        {hoverCard ? (() => {
          const r = rows.find((x) => x.key === hoverCard.key);
          const lim = r && rowLimits(r);
          const l = r && limitsOf(r.providerId);
          if (!r || !lim || !l) return null;
          const a = agents.find((x) => x.id === r.providerId);
          return createPortal(
            <ModelLimitsCard
              title={`${r.name} · ${modelLimitText(lim, now).replace(/^(\d+)%$/, (_, n: string) => tr('agents.model.left', { percent: n }))}`}
              subtitle={[a ? agentName(a, providers) : r.providerId, l.plan].filter(Boolean).join(' · ')}
              limits={l}
              model={lim}
              now={now}
              className="fixed z-[80]"
              style={{ top: Math.max(8, Math.min(hoverCard.top - 12, window.innerHeight - 320)), ...(hoverCard.right ? { left: hoverCard.left } : { left: hoverCard.left, transform: 'translateX(-100%)' }) }}
            />,
            document.body,
          );
        })() : null}
      </Popover>
    </>
  );
}
