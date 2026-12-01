/**
 * The model picker: agent, model and the model's options in one popover, used by the composer (the running chat), the
 * bot editor (that bot's), groups and Settings › General (new bots'). Three columns: a rail of the agents, the
 * favourites at its top (a profile is an agent of its own, marked with its initial; an agent that can't run yet is
 * greyed and says why), the models with a search across every agent (⌘1…⌘9 pick the first nine, ☆ keeps one in the
 * favourites, ⌘⇧↑/↓ move between agents, ⟳ reads the agent's models again; an agent's older models fold under "Show
 * more") and the chosen model's options: its effort levels with the default marked, then its other choices and its
 * switches (Thinking, Fast mode). The options are always the chosen model's: pointing at another model or opening
 * another agent changes nothing until a model is picked. Models and options are each agent's own, from its catalog
 * (useChoices.ts); which rows show, their order, the search, what the trigger says and what a change of an option
 * writes are chat-core's `model/`. Picking a model keeps the panel open on its options when it has any.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AgentCatalog, Provider, ProviderOptionDescriptor, ProviderOptionSelection, ServerProviderModel } from '@appubot/protocol';
import { FAST_MODE_OPTION_IDS, ProviderInstanceId, catalogCapabilities, catalogProviderModels, fastModeSwitch, findProviderModel, modelDisplayName, offeredModels, pickSelections, reasoningSelect } from '@appubot/protocol';
import {
  DEFAULT_MODEL_PICKER_SETTINGS, adjacentModelPickerProvider, agentInstanceEntries, buildModelPickerList, columnControls, describeComposerEffort, describeModelPickerSidebarItem,
  effortText, getAppModelOptionsForInstance, getDisplayModelName, getTraitsSelection, getTriggerDisplayModelName, giftModelName, resolveModelPickerInitialState,
  selectableProviderOptionChoices, splitSpeed, toggleModelPickerSection, modelRowLimits, planLine, limitsForModel, modelLimitText, providerInitials, providerLogin, providerMark, formatTokens,
  type MessageResolver, type ModelLimits, type ModelPickerInput, type ModelPickerRow, type ModelPickerTab, type ModelPickerViewState, type TraitsSelectionInput,
} from '@appubot/chat-core';
import { Check, ChevronDown, ChevronRight, RefreshCw, Search, Star, Zap } from '../../components/ui/icons';
import { FIELD_CLASS, Icon, Popover, ROW_ON, ROW_PRESS, Spinner, cn } from '../../components/ui';
import { shortcut } from '../../lib/platform';
import { useStore } from '../../lib/store';
import { ProviderLogo, RegistryIcon } from './providerLogos';
import { refreshCatalog } from './useChoices';
import { t, useT } from '../../lib/i18n';
import { ModelLimitBadge, ModelLimitsCard, PlanLineRow, TONE_TEXT } from './LimitMeter';
import { refreshLimits, useNow } from './useLimits';

type Option = { id: string; name: string; description?: string };
type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: 'select' }>;
type BooleanDescriptor = Extract<ProviderOptionDescriptor, { type: 'boolean' }>;
export interface ModelPick {
  providerId?: string; modelId?: string; effort?: string; fast?: boolean;
  /** one of the model's other options (a switch such as Thinking, a choice of its own) */
  option?: { id: string; value: string | boolean };
}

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
/** Star or unstar a model; `same`: the keys that keep the same model under another of its ids. */
function toggleFav(key: string, same: readonly string[] = []): void {
  favs = favs.includes(key) || same.length ? favs.filter((k) => k !== key && !same.includes(k)) : [...favs, key];
  try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch { /* private mode: this session only */ }
  favSubs.forEach((f) => f());
}
function useFavorites(): string[] {
  return useSyncExternalStore((f) => { favSubs.add(f); return () => favSubs.delete(f); }, () => favs);
}


/* ---------- the options column ---------- */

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

/** The picker logic's own English in the app's language: the words it puts after an option's name. */
function useMessages(): MessageResolver {
  const tr = useT();
  return (message) => {
    switch (message) {
      case '{option} On': return `{option} ${tr('shared.form.on')}`;
      case '{option} Off': return `{option} ${tr('shared.form.off')}`;
      case '{label} On': return `{label} ${tr('shared.form.on')}`;
      case '{label} Off': return `{label} ${tr('shared.form.off')}`;
      default: return message;
    }
  };
}

/** One choice of an option: the one in use checked, the default marked. */
function ChoiceRow({ label, description, selected, tabStop, isDefault, onPick }: {
  label: string; description?: string | undefined; selected: boolean;
  /** the column's one tab stop: the choice in use, else the first */
  tabStop: boolean;
  isDefault?: boolean | undefined; onPick: () => void;
}) {
  const tr = useT();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-effort-row
      // the focus lands on a level after a model is picked, and a typed letter finds one by its name
      data-effort-level={label}
      tabIndex={tabStop ? 0 : -1}
      title={description}
      onClick={onPick}
      className={cn(COLUMN_ROW, selected && 'font-medium')}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {selected ? (
        <>
          {isDefault ? <span className="sr-only">{tr('agents.model.default')}</span> : null}
          <Icon icon={Check} size={14} className="text-accent" />
        </>
      ) : isDefault ? <span className="shrink-0 text-note text-muted">{tr('agents.model.default')}</span> : null}
    </button>
  );
}

/** A two-state option, switched in place. */
function SwitchRow({ label, on, onToggle, tabStop, title, icon }: { label: string; on: boolean; onToggle: (next: boolean) => void; tabStop: boolean; title?: string | undefined; icon?: ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-effort-row
      data-effort-option={label}
      tabIndex={tabStop ? 0 : -1}
      title={title}
      onClick={() => onToggle(!on)}
      className={COLUMN_ROW}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span aria-hidden className={cn('relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors', on ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--ab-fg)_18%,transparent)]')}>
        <span className={cn('absolute top-0.5 size-3 rounded-full bg-white shadow-sm transition-[inset-inline-start]', on ? 'start-[14px]' : 'start-0.5')} />
      </span>
    </button>
  );
}

/**
 * A choice besides the effort (an agent's own option): its name over the one in use, the rest unfolding under it, so
 * any number of them leaves the levels where they are.
 */
function ChoiceGroupRow({ descriptor, value, tabStop, onPick }: { descriptor: SelectDescriptor; value: string; tabStop: boolean; onPick: (id: string) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const choices = selectableProviderOptionChoices(descriptor);
  const current = choices.find((c) => c.id === value)?.label ?? '';
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${descriptor.label}: ${current}`}
        data-effort-row
        data-effort-option={descriptor.label}
        tabIndex={tabStop ? 0 : -1}
        title={descriptor.description}
        onClick={() => setOpen((o) => !o)}
        className={cn(COLUMN_ROW, 'h-auto py-1')}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-note text-muted">{descriptor.label}</span>
          <span className="truncate">{current}</span>
        </span>
        <Icon icon={open ? ChevronDown : ChevronRight} size={13} className="-me-0.5 shrink-0 text-muted" />
      </button>
      {open ? (
        <div role="radiogroup" aria-label={descriptor.label} className="ms-2 flex shrink-0 flex-col gap-0.5 border-s border-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] ps-1">
          {choices.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={c.id === value} data-effort-row tabIndex={-1} title={c.description} onClick={() => { if (c.id !== value) onPick(c.id); }} className={cn(COLUMN_ROW, c.id === value && 'font-medium')}>
              <span className="min-w-0 flex-1 truncate">{c.label}</span>
              {c.id === value ? <Icon icon={Check} size={14} className="text-accent" /> : c.isDefault ? <span className="shrink-0 text-note text-muted">{tr('agents.model.default')}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

/**
 * The chosen model's options. Its effort first, one row per level in the model's own order, the one in use checked
 * and its default marked (a picked level the model doesn't offer shows on its default, which is what the agent runs);
 * a model whose only say over its reasoning is Thinking gets On and Off there. Then its other options, one row each,
 * and at the foot its speed (a choice of tiers, or fast mode's switch) and Ultracode. A model with nothing to choose
 * says so in one line. What a pick writes is worked out by `getTraitsSelection`; `onSelect` and `onToggle` get the
 * picks that apply.
 */
export function OptionsColumn({ traits, onSelect, onToggle, modelName, onLeave }: {
  /** the chosen model's options and what is picked of them; null: no model is chosen (a group's "no pick"), and the column stays empty */
  traits: TraitsSelectionInput | null;
  onSelect: (descriptor: SelectDescriptor, value: string) => void;
  onToggle: (descriptor: BooleanDescriptor, value: boolean) => void;
  /** the model the options are for, beside the heading */
  modelName?: string;
  /** ← from the column (back to the models) */
  onLeave?: () => void;
}) {
  const tr = useT();
  const resolve = useMessages();
  const selection = traits ? getTraitsSelection(traits, resolve) : null;
  const controls = selection ? columnControls(selection.selectDescriptors, selection.booleanDescriptors) : null;
  const speed = selection && !selection.modelIsUnavailable ? splitSpeed(selection.selectDescriptors, selection.booleanDescriptors) : null;
  const effort = controls?.effort ?? null;
  const others = controls?.others ?? [];
  const reasoning = reasoningSelect(selection?.descriptors);
  const heading = !effort ? (others.length ? tr('onboarding.mac.options') : tr('agents.model.effort'))
    : effort.descriptor.id === reasoning?.id ? tr('agents.model.effort')
      : effort.descriptor.id === 'thinking' ? tr('shared.tool.thinking') : effort.descriptor.label;
  const pickSelect = (descriptor: SelectDescriptor, value: string) => { if (selection?.changeSelect(descriptor, value)) onSelect(descriptor, value); };
  const pickToggle = (descriptor: BooleanDescriptor, value: boolean) => { if (selection) onToggle(descriptor, value); };
  // the column's one tab stop goes to the effort when there is one, else to the first row under it
  let stop = !effort;
  const takeStop = () => { const mine = stop; stop = false; return mine; };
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
          <span className="shrink-0 text-muted">{heading}</span>
          {modelName ? <span className="ms-auto min-w-0 truncate text-note text-muted">{modelName}</span> : null}
        </div>
      </div>
      <div onKeyDownCapture={moveBetweenRows} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1.5 pt-2 pb-1.5">
        {!selection ? null : selection.modelIsUnavailable ? selection.descriptors.map((descriptor) => {
          // a model its agent no longer lists: what was picked for it, to read
          const value = selection.currentLabel(descriptor);
          return value ? (
            <div key={descriptor.id} className="shrink-0 px-2.5 py-1">
              <div className="truncate text-note text-muted">{descriptor.label}</div>
              <div className="truncate text-ui text-fg-2">{value}</div>
            </div>
          ) : null;
        }) : (
          <>
            {effort?.kind === 'select' ? (() => {
              const descriptor = effort.descriptor;
              const value = selection.selectValue(descriptor);
              const choices = selectableProviderOptionChoices(descriptor);
              // a level typed into the prompt is one the column doesn't offer: the first row then holds the tab stop
              const shown = choices.some((c) => c.id === value);
              return (
                <div role="radiogroup" aria-label={descriptor.id === reasoning?.id ? tr('agents.model.effortLabel') : descriptor.label} className="flex shrink-0 flex-col gap-0.5">
                  {choices.map((c, i) => (
                    <ChoiceRow key={c.id} label={c.label} description={c.description} selected={c.id === value} tabStop={shown ? c.id === value : i === 0} isDefault={c.isDefault} onPick={() => pickSelect(descriptor, c.id)} />
                  ))}
                </div>
              );
            })() : effort ? (
              <div role="radiogroup" aria-label={heading} className="flex shrink-0 flex-col gap-0.5">
                {([true, false] as const).map((value) => {
                  const on = (effort.descriptor.currentValue === true) === value;
                  return <ChoiceRow key={String(value)} label={value ? tr('shared.form.on') : tr('shared.form.off')} selected={on} tabStop={on} onPick={() => pickToggle(effort.descriptor, value)} />;
                })}
              </div>
            ) : others.length ? null : (
              <div className="flex h-8 shrink-0 items-center px-2.5 text-ui text-muted">{tr('agents.model.effortFixed')}</div>
            )}
            {others.length ? (
              <div className={cn('flex shrink-0 flex-col gap-0.5', effort && 'mt-1 border-t border-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)] pt-1')}>
                {others.map((control) => (control.kind === 'boolean' ? (
                  <SwitchRow
                    key={control.descriptor.id}
                    label={control.descriptor.id === 'thinking' ? tr('shared.tool.thinking') : control.descriptor.label}
                    on={control.descriptor.currentValue === true}
                    onToggle={(next) => pickToggle(control.descriptor, next)}
                    tabStop={takeStop()}
                    title={control.descriptor.description}
                  />
                ) : (
                  <ChoiceGroupRow key={control.descriptor.id} descriptor={control.descriptor} value={selection.selectValue(control.descriptor)} tabStop={takeStop()} onPick={(id) => pickSelect(control.descriptor, id)} />
                )))}
              </div>
            ) : null}
            {speed?.speedSelect || speed?.fastToggle || speed?.ultracodeToggle ? (
              <div className="mt-1 flex shrink-0 flex-col gap-0.5">
                {speed.speedSelect ? (() => {
                  const descriptor = speed.speedSelect;
                  const value = selection.selectValue(descriptor);
                  return (
                    <div role="radiogroup" aria-label={descriptor.label} className="mx-1 mb-0.5 flex shrink-0 rounded-control-sm bg-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] p-0.5">
                      {selectableProviderOptionChoices(descriptor).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          role="radio"
                          aria-checked={c.id === value}
                          data-effort-row
                          data-effort-option={c.label}
                          tabIndex={-1}
                          title={c.description}
                          onClick={() => { if (c.id !== value) pickSelect(descriptor, c.id); }}
                          className={cn(
                            'ab-pill flex h-6 min-w-0 flex-1 items-center justify-center gap-1 rounded-[6px] px-1.5 text-note outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]',
                            c.id === value ? 'bg-[var(--ab-popover)] font-medium text-fg shadow-[0_0_0_1px_color-mix(in_srgb,var(--ab-fg)_10%,transparent)]' : 'text-muted hover:text-fg',
                          )}
                        >
                          <span className="truncate">{c.label}</span>
                        </button>
                      ))}
                    </div>
                  );
                })() : speed.fastToggle ? (
                  <SwitchRow
                    label={tr('agents.model.fast')}
                    on={speed.fastToggle.currentValue === true}
                    onToggle={(next) => pickToggle(speed.fastToggle!, next)}
                    tabStop={takeStop()}
                    title={speed.fastToggle.currentValue === true ? tr('agents.model.fastOn') : tr('agents.model.fastOff')}
                    icon={<Icon icon={Zap} size={13} className={speed.fastToggle.currentValue === true ? 'text-accent [&_path]:fill-current' : 'text-muted'} />}
                  />
                ) : null}
                {speed.ultracodeToggle ? (
                  <SwitchRow
                    label={speed.ultracodeToggle.label}
                    on={speed.ultracodeToggle.currentValue === true}
                    onToggle={(next) => pickToggle(speed.ultracodeToggle!, next)}
                    tabStop={takeStop()}
                    title={speed.ultracodeToggle.description}
                  />
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- the agents' rail ---------- */

const FAVS = 'favorites';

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
/** the key of an agent's "Default" row (no model picked: the one its agent starts on) */
const defaultRowKey = (providerId: string) => `__default__::${providerId}`;

/**
 * A row of the list: ours on top ("Each bot's own", "Default": no model picked), then the list's own (a model, or the
 * fold over an agent's older models or over one of its backends).
 */
type Row =
  | { kind: 'unset'; key: string; name: string }
  | { kind: 'default'; key: string; providerId: string; name: string }
  | ModelPickerRow;

/** how long the pointer rests on a row before its limits card shows */
const HOVER_CARD_MS = 300;

/** A model's options with its level names in the app's language. */
function shownCapabilities(capabilities: ServerProviderModel['capabilities']): ServerProviderModel['capabilities'] {
  const select = reasoningSelect(capabilities?.optionDescriptors);
  if (!capabilities?.optionDescriptors || !select) return capabilities;
  return {
    ...capabilities,
    optionDescriptors: capabilities.optionDescriptors.map((d) => (d.type === 'select' && d.id === select.id ? { ...d, options: d.options.map((o) => ({ ...o, label: effortText({ id: o.id, name: o.label }).name })) } : d)),
  };
}

/**
 * An agent's models as the picker's logic reads them: its catalog's (AppuBot AI's narrowed to what its credit pays
 * for). A chat's own lists stand in while its agent's catalog has nothing, and give the model it runs its levels
 * where the catalog has none for it yet.
 */
function agentServerModels(providerId: string, catalog: AgentCatalog | undefined, own?: { models?: Option[] | undefined; efforts?: Option[] | undefined; modelId: string }): ServerProviderModel[] {
  const listed = offeredModels(providerId, catalog?.models ?? []);
  const ownLevels = (id: string) => (own?.efforts?.length && id === own.modelId ? own.efforts : undefined);
  const models = listed.length
    ? catalogProviderModels(providerId, { models: listed.map((m) => { const levels = m.capabilities === undefined && m.efforts === undefined ? ownLevels(m.id) : undefined; return levels ? { ...m, efforts: levels } : m; }) })
    : (own?.models ?? []).map((m): ServerProviderModel => { const levels = ownLevels(m.id); return { slug: m.id, name: m.name, isCustom: false, capabilities: catalogCapabilities(providerId, { id: m.id, name: m.name, ...(levels ? { efforts: levels } : {}) }) }; });
  return models.map((m) => ({ ...m, capabilities: shownCapabilities(m.capabilities) }));
}

/**
 * The options of a model this picker keeps: its effort always, fast mode and the rest where the picker has somewhere
 * to keep them. An agent's own mode is the permission picker's.
 */
function keptOptions(descriptors: ReadonlyArray<ProviderOptionDescriptor>, keep: { fast: boolean; fastToo: boolean; others: boolean }): ProviderOptionDescriptor[] {
  const reasoning = reasoningSelect(descriptors);
  const out = descriptors.filter((d) => {
    if (d.id === reasoning?.id) return true;
    if (d.type === 'boolean' && FAST_MODE_OPTION_IDS.includes(d.id)) return keep.fast;
    return keep.others && d.role !== 'mode';
  });
  // the running agent offers fast mode for this model though its catalog names none
  if (keep.fast && keep.fastToo && !fastModeSwitch(out)) out.push({ id: 'fastMode', label: 'Fast mode', type: 'boolean' });
  return out;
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
  context, providerId, modelId, effort, onChange, models: ownModels, efforts: ownEfforts, fast, fastAvailable = false, modelOptions, contextSize,
  allowAgentSwitch = true, variant = context === 'thread' ? 'chrome' : 'field', side = context === 'thread' ? 'top' : 'bottom',
  align = context === 'thread' ? 'end' : 'start', label = t('agents.model.label'), className, unset,
}: {
  /**
   * A choice of "no pick here" above every agent's models (a group's "Each bot's own"): `on` while nothing is picked,
   * when the trigger reads `label`; choosing it calls `onReset`.
   */
  unset?: { label: string; on: boolean; onReset: () => void };
  /** the running thread (composer), a bot's defaults (editor) or new bots' (Settings): only the latter two offer "Default" (no model picked) */
  context: 'thread' | 'bot' | 'defaults';
  providerId: string;
  /** '' is the agent's own default */
  modelId: string;
  /** '' is the model's own default (a bot's, new bots'); picking the default level goes back to it */
  effort: string;
  onChange: (next: ModelPick) => void;
  /** the thread's own lists for its agent (the composer): they stand in where its agent's catalog has nothing yet */
  models?: Option[];
  efforts?: Option[];
  /** fast mode is on; absent: this picker keeps no fast mode (a group), and shows no switch for it */
  fast?: boolean;
  /**
   * Fast mode applies though the model's options name none: the chat's running model offers it (the composer), or a
   * computer from before 2026-12-02 lists the model without its options and the agent has a fast mode (editor, Settings).
   */
  fastAvailable?: boolean;
  /** the model's other options as picked (Thinking off, …); absent: this picker keeps none (a group, new bots'), and shows none */
  modelOptions?: readonly ProviderOptionSelection[];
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
  const resolve = useMessages();
  const providers = useStore((s) => s.providers);
  const catalogs = useStore((s) => s.catalogs);
  const allLimits = useStore((s) => s.limits);
  const agents = useAgents(providerId, allowAgentSwitch);
  const agent = agents.find((a) => a.id === providerId) ?? { id: providerId, name: providerId };
  const withDefault = context !== 'thread';
  const active = ProviderInstanceId.make(providerId);

  /* the chosen model, as its agent's catalog has it */
  const ownKey = `${(ownModels ?? []).map((m) => m.id).join('\n')}\n\n${(ownEfforts ?? []).map((e) => e.id).join('\n')}`;
  const activeCatalog = catalogs[providerId];
  const activeModels = useMemo(
    () => agentServerModels(providerId, activeCatalog, { models: ownModels, efforts: ownEfforts, modelId }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the chat's own lists by their ids (they are new arrays on every render)
    [providerId, activeCatalog, modelId, ownKey],
  );
  /** '' on a chat: the model its agent starts on */
  const chosen = unset?.on ? undefined : findProviderModel(activeModels, modelId) ?? (modelId ? undefined : activeModels[0]);
  /** the model whose row is checked: none while "Default" or "no pick" is */
  const listModel = unset?.on || (withDefault && !modelId) ? '' : chosen?.slug ?? modelId;

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Omit<ModelPickerViewState, 'searchQuery'>>({ selectedInstanceId: active, expandedLegacyInstances: new Set(), expandedSubProviderKeys: new Set() });
  const [query, setQuery] = useState('');
  const [activeRow, setActiveRow] = useState(0);
  const anchor = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const listBox = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const scrollToActive = useRef(false);
  /** a model was just picked: its levels take the focus once the column shows them */
  const focusLevels = useRef(false);
  const listId = useId();
  const favorites = useFavorites();
  const tab = view.selectedInstanceId;

  /* every agent with its models, and the rows the open tab or the search shows (chat-core `model/ModelPickerContent`) */
  const pickerInput = (): ModelPickerInput => {
    const modelsOf = new Map(agents.map((a) => [a.id, a.id === providerId ? activeModels : agentServerModels(a.id, catalogs[a.id])]));
    const instanceEntries = agentInstanceEntries(agents.map((a) => ({ builtin: false, enabled: true, installed: true, authStatus: 'unknown' as const, ...a })), (id) => modelsOf.get(id) ?? []);
    return {
      activeInstanceId: active,
      model: listModel,
      lockedProvider: null,
      instanceEntries,
      modelOptionsByInstance: new Map(instanceEntries.map((e) => [e.instanceId, getAppModelOptionsForInstance(DEFAULT_MODEL_PICKER_SETTINGS, e, e.instanceId === active ? listModel : null)])),
      // a favourite kept under another of the model's ids (the one its session lists) is the same model
      favorites: favorites.flatMap((k) => {
        const i = k.indexOf('::');
        const models = modelsOf.get(k.slice(0, i));
        return models ? [{ provider: ProviderInstanceId.make(k.slice(0, i)), model: findProviderModel(models, k.slice(i + 2))?.slug ?? k.slice(i + 2) }] : [];
      }),
      // an agent that can't run yet is greyed in the rail and says why; setting it up is Settings' job
      canOpenProviderSetup: false,
    };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `pickerInput` reads exactly these
  const input = useMemo(() => (open ? pickerInput() : null), [open, agents, catalogs, providerId, activeModels, listModel, favorites]);
  const list = useMemo(() => (input ? buildModelPickerList({ ...input, ...view, searchQuery: query }) : null), [input, view, query]);
  const searching = !!list?.isSearching;
  const entryOf = (id: string) => input?.instanceEntries.find((e) => e.instanceId === id);
  const rows = useMemo<Row[]>(() => {
    if (!list) return [];
    if (list.isSearching || tab === 'favorites') return list.rows;
    // ours on top: "no pick here" (a group), then "Default" (no model picked: the one the agent starts on)
    const own: Row[] = [];
    if (unset) own.push({ kind: 'unset', key: UNSET_KEY, name: unset.label });
    if (withDefault) own.push({ kind: 'default', key: defaultRowKey(tab), providerId: tab, name: tr('agents.model.default') });
    return [...own, ...list.rows];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, tab, withDefault, unset?.label]);

  const tabCatalog = tab === 'favorites' ? undefined : catalogs[tab];
  const tabAgent = agents.find((a) => a.id === tab);
  const loading = !searching && tab !== 'favorites' && !list?.rows.length && (!tabCatalog || (tabCatalog.refreshing && !tabCatalog.models.length));

  const isCurrent = (r: Row) => (
    r.kind === 'unset' ? !!unset?.on
      : r.kind === 'default' ? !unset?.on && r.providerId === providerId && !modelId
        : r.kind === 'model' && r.isSelected
  );
  /** a row's name as the list shows it */
  const rowName = (r: Row): string => (r.kind === 'model' ? getDisplayModelName(r.model) : r.kind === 'legacy' ? '' : r.name);

  /* plan limits: what's left of each agent's subscription, per model (features/providers/useLimits.ts) */
  const now = useNow(30_000);
  // usage only for an agent that can run: a logged-out one shows none
  const limitsOf = (pid: string) => {
    const a = agents.find((x) => x.id === pid);
    return a && unavailableWhy(a) ? undefined : allLimits.find((l) => l.providerId === pid);
  };
  const rowLimits = (r: Row): ModelLimits | undefined => (
    r.kind === 'model' ? limitsForModel(limitsOf(r.model.instanceId), { id: r.model.slug, name: r.model.name, description: catalogs[r.model.instanceId]?.models.find((m) => m.id === r.model.slug)?.description }, now) : undefined
  );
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
  /** focus the chosen level, else the first, else the column's first row; false when the column has none */
  const focusEffort = (): boolean => {
    const col = body.current?.querySelector('[data-model-picker-effort]');
    const row = col?.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]') ?? col?.querySelector<HTMLElement>('[data-effort-level]') ?? col?.querySelector<HTMLElement>('[data-effort-row]');
    row?.focus({ preventScroll: true });
    return !!row;
  };
  const focusRail = () => body.current?.querySelector<HTMLElement>('[data-model-picker-rail] [aria-pressed="true"]')?.focus();

  // it opens on the favourites when one can be picked, else on the current agent's models, the fold that holds the
  // current model open and the current model active
  const toggle = () => {
    focusLevels.current = false;
    if (open) return setOpen(false);
    const first = resolveModelPickerInitialState(pickerInput());
    setView(unset?.on ? { ...first, selectedInstanceId: active } : first);
    setQuery('');
    // every agent's catalog, now (read again where it's over five minutes old), and the plans' limits likewise
    void refreshCatalog('stale');
    void refreshLimits('stale');
    setOpen(true);
  };
  const showTab = (id: ModelPickerTab) => { setView((v) => ({ ...v, selectedInstanceId: id })); setQuery(''); };
  const selectTab = (id: ModelPickerTab) => {
    showTab(id);
    // a tap on a touch screen would raise its keyboard
    if (!window.matchMedia('(pointer: coarse)').matches) focusSearch();
  };
  useEffect(() => {
    if (!open) return;
    const i = rows.findIndex(isCurrent);
    setActiveRow(i >= 0 && !searching ? i : 0);
    scrollToActive.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, query, rows.length]);
  useEffect(() => {
    if (!scrollToActive.current) return;
    scrollToActive.current = false;
    listBox.current?.querySelector<HTMLElement>(`[data-row="${activeRow}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeRow, open, tab, rows.length]);
  const moveActive = (by: number) => {
    if (!rows.length) return;
    scrollToActive.current = true;
    setActiveRow((a) => (a + by + rows.length) % rows.length);
  };

  /* the chosen model's options and what is picked of them */
  const driver = entryOf(providerId)?.driverKind ?? agentInstanceEntries([{ builtin: false, enabled: true, installed: true, authStatus: 'unknown' as const, ...agent }], () => [])[0]!.driverKind;
  /** the options of one of the chosen agent's models as this picker keeps them, with a pick laid over them */
  const traitsOf = (model: ServerProviderModel, pick: { effort?: string; fast?: boolean | undefined; modelOptions?: readonly ProviderOptionSelection[] | undefined }, running: boolean): TraitsSelectionInput => {
    const told = catalogs[providerId]?.models.find((m) => m.id === model.slug)?.capabilities !== undefined;
    const descriptors = keptOptions(model.capabilities?.optionDescriptors ?? [], { fast: fast !== undefined, fastToo: fastAvailable && (context === 'thread' ? running : !told), others: modelOptions !== undefined });
    return {
      provider: driver,
      instanceId: active,
      models: [{ ...model, capabilities: { ...model.capabilities, optionDescriptors: descriptors } }],
      model: model.slug,
      modelOptions: pickSelections(descriptors, pick),
    };
  };
  const traits = chosen ? traitsOf(chosen, { effort, fast, modelOptions }, true) : null;
  const display = traits ? describeComposerEffort(traits, 'label', resolve) : null;

  /** Pick a row: a fold opens or closes, a model becomes the chosen one. The panel stays open on a model's options when it has any. */
  const choose = (r: Row) => {
    if (r.kind === 'unset') { setOpen(false); if (!unset?.on) unset?.onReset(); return; }
    if (r.kind === 'legacy') { setView((v) => ({ ...v, expandedLegacyInstances: toggleModelPickerSection(v.expandedLegacyInstances, r.instanceId) })); return; }
    if (r.kind === 'subProvider') { setView((v) => ({ ...v, expandedSubProviderKeys: toggleModelPickerSection(v.expandedSubProviderKeys, r.key) })); return; }
    if (r.kind === 'model' && r.disabledReason) return;
    const pid: string = r.kind === 'model' ? r.model.instanceId : r.providerId;
    const mid = r.kind === 'model' ? r.model.slug : '';
    const otherAgent = pid !== providerId;
    // from "no pick" to a pick: the agent and model both, even on the agent shown
    if (unset?.on || otherAgent) onChange({ providerId: pid, modelId: mid });
    else if (r.kind === 'model' ? mid !== listModel : !!modelId) onChange({ modelId: mid });
    // a chat moving to another agent asks first; a model with nothing to choose is done
    const picked = otherAgent ? undefined : findProviderModel(activeModels, mid) ?? (mid ? undefined : activeModels[0]);
    if ((otherAgent && context === 'thread') || (!otherAgent && !(picked && getTraitsSelection(traitsOf(picked, {}, false)).hasAnyControls))) { setOpen(false); return; }
    // the column shows the picked model's options once it is the chosen one: the focus goes to them then
    if (isCurrent(r)) window.requestAnimationFrame(() => { if (!focusEffort()) focusSearch(); });
    else focusLevels.current = true;
  };
  useEffect(() => {
    if (!open || !focusLevels.current) return;
    focusLevels.current = false;
    window.requestAnimationFrame(() => { if (!focusEffort()) focusSearch(); });
  }, [open, providerId, modelId, unset?.on]);

  /* the rail: the favourites, then every agent; one that can't run is greyed (the chat's own stays open) */
  const railEntries = input?.instanceEntries ?? [];
  const railDisabled = (id: string): boolean => {
    const entry = entryOf(id);
    return id !== providerId && (!entry || describeModelPickerSidebarItem({ entry, instanceEntries: railEntries, disabledInstanceIds: list?.lockedDisabledInstanceIds, selectableUnavailableInstanceIds: list?.selectableUnavailableInstanceIds }).isDisabled);
  };
  const stepTab = (by: 1 | -1) => {
    selectTab(adjacentModelPickerProvider({
      entries: railEntries, selectedInstanceId: tab, direction: by, disabledInstanceIds: list?.lockedDisabledInstanceIds,
      selectableUnavailableInstanceIds: new Set([...(list?.selectableUnavailableInstanceIds ?? []), active]),
    }));
  };

  // ⌘1…⌘9 pick a model and ⌘⇧↑/↓ move between agents while the panel is open (ahead of the app's ⌘n bot shortcuts)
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
      const r = latest.current.rows.find((x) => x.kind === 'model' && x.jumpIndex === Number(e.key) - 1);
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
    else if (e.key === 'Enter') { e.preventDefault(); const r = rows[activeRow]; if (r) choose(r); }
    else if (plain && e.key === 'ArrowLeft' && !query) { e.preventDefault(); focusRail(); }
    else if (plain && e.key === 'ArrowRight' && e.currentTarget.selectionStart === query.length) {
      // → at the end of the search goes to the options. They are the chosen model's, so a highlighted model is picked first.
      const r = rows[activeRow];
      if (r && (r.kind === 'model' || r.kind === 'default') && !isCurrent(r)) { e.preventDefault(); choose(r); }
      else if (focusEffort()) e.preventDefault();
    }
  };

  /** Read the agent's models and every model's options again, now. */
  const refreshModels = (id: string) => { void refreshCatalog('force', [id]); };

  /** Star or unstar a model, under whichever of its ids it was kept. */
  const toggleFavorite = (pid: string, slug: string) => {
    const models = pid === providerId ? activeModels : agentServerModels(pid, catalogs[pid]);
    toggleFav(favKey(pid, slug), favorites.filter((k) => { const i = k.indexOf('::'); return k.slice(0, i) === pid && findProviderModel(models, k.slice(i + 2))?.slug === slug; }));
  };

  /* trigger */
  // the model's short name as its agent's catalog has it, else a Claude id read as a name ("claude-haiku-5-5" → "Haiku 5.5"), never the raw id
  const chosenName = chosen ? getTriggerDisplayModelName(chosen, driver) : '';
  const modelName = modelId || !withDefault ? chosenName || giftModelName(agent) || (modelId ? modelDisplayName(modelId) : '') : tr('agents.model.default');
  const suffix = display?.suffix;
  const effortLine = [suffix?.word ?? '', suffix?.fast ? tr('agents.model.fastShort') : '', suffix?.ultracode ? traits?.models[0]?.capabilities?.optionDescriptors?.find((d) => d.id === 'ultracode')?.label ?? 'Ultracode' : ''].filter(Boolean).join(' · ');
  const prof = profileLabel(agent, providers);
  // what's left for this model, only when it matters: "· 18% left" in amber at 20% or under, "· back in 47m" in red
  const curLimits = modelId || context === 'thread' ? limitsForModel(limitsOf(providerId), { id: chosen?.slug || modelId || 'default', name: chosen?.name ?? modelName, description: catalogs[providerId]?.models.find((m) => m.id === chosen?.slug)?.description }, now) : undefined;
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
      {effortLine ? <span className={cn('shrink-0 text-muted', variant === 'chrome' && '@max-[24rem]:hidden')}>{effortLine}</span> : null}
      {contextSize ? <span className={cn('shrink-0 text-muted opacity-80', variant === 'chrome' && '@max-[30rem]:hidden')}>({formatTokens(contextSize)})</span> : null}
      {limitSuffix && curLimits ? <span className={cn('shrink-0', TONE_TEXT[curLimits.tone])}>· {limitSuffix}</span> : null}
      <Icon icon={ChevronDown} size={variant === 'chrome' ? 12 : 14} className={cn('shrink-0 text-muted', variant === 'chrome' ? 'ms-0.5 opacity-70' : 'ms-auto')} />
    </>
  );
  const fullTitle = [agentTitle(agent, providers), chosen && (modelId || !withDefault) ? getDisplayModelName(chosen) : modelName, effortLine, contextSize ? `(${formatTokens(contextSize)})` : '', curLimits ? modelLimitText(curLimits, now).replace(/^(\d+)%$/, (_, n: string) => tr('agents.model.left', { percent: n })) : ''].filter(Boolean).join(' · ');

  const railItems = [
    { id: 'favorites', label: tr('agents.model.favourites'), disabled: false, mark: <Icon icon={Star} size={17} className={cn(tab === 'favorites' ? 'text-accent' : 'text-fg-2', '[&_path]:fill-current')} /> },
    ...agents.map((a) => ({ id: a.id, label: agentTitle(a, providers), disabled: railDisabled(a.id), mark: <AgentMark agent={a} all={providers} size={18} /> })),
  ];
  const showRail = !searching && agents.length > 0;
  const why = tabAgent ? unavailableWhy(tabAgent) : '';
  // what's left of a plan shows only for an agent that can run (a logged-out one has no usage to speak of)
  const hasPlanLine = !searching && tab !== 'favorites' && !!planLine(limitsOf(tab), now);
  // the rail names the agent; rows show its mark only where they mix agents (Favourites, a search)
  const mixed = searching || tab === 'favorites';
  const readError = !searching && tabCatalog?.error && !tabCatalog.models.length ? tabCatalog.error : '';
  // an agent's models can be read again from its own tab, while it can run
  const canRefresh = !searching && tab !== 'favorites' && !!tabAgent && !unavailableWhy(tabAgent);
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
        {/* one fixed height, whatever the agent, the search or the options: the panel never jumps under the pointer */}
        <div ref={body} data-model-picker className="flex h-[346px] max-h-[calc(100vh-16px)] w-[520px] max-w-[calc(100vw-16px)] min-w-0">
          {showRail ? <Rail items={railItems} selected={tab} onSelect={(id) => selectTab(id as ModelPickerTab)} onBrowse={(id) => showTab(id as ModelPickerTab)} onRight={focusSearch} /> : null}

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
                  aria-activedescendant={rows[activeRow] ? `${listId}-${activeRow}` : undefined}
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

            <div ref={listBox} id={listId} role="listbox" aria-label={tr('agents.custom.models')} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1.5 pt-2 pb-1.5">
              {rows.map((r, i) => {
                const rowProps = {
                  id: `${listId}-${i}`,
                  'data-row': i,
                  role: 'option',
                  onClick: () => choose(r),
                } as const;
                const rowClass = cn('group/row squircle flex h-8 shrink-0 cursor-default items-center gap-2 rounded-control pe-1 ps-2 text-copy', ROW_PRESS, i === activeRow && ROW_ON);
                // a fold: an agent's older models ("Show more"), or one of its backends
                if (r.kind === 'legacy' || r.kind === 'subProvider') {
                  const name = r.kind === 'legacy' ? (r.isExpanded ? tr('chat.turn.showLess') : tr('apps.view.more')) : r.name;
                  return (
                    <div key={r.key} {...rowProps} aria-selected={false} aria-expanded={r.isExpanded} data-model-picker-fold={r.kind} title={r.kind === 'subProvider' ? r.unavailableReason : undefined} onMouseEnter={() => setActiveRow(i)} className={rowClass}>
                      <Icon icon={r.isExpanded ? ChevronDown : ChevronRight} size={13} className="shrink-0 text-muted" />
                      <span className={cn('min-w-0 flex-1 truncate text-fg-2', r.kind === 'subProvider' && r.unavailableReason && 'opacity-60')}>{name}</span>
                      {r.kind === 'subProvider' ? <span className="shrink-0 pe-1.5 text-note text-muted">{r.modelCount}</span> : null}
                    </div>
                  );
                }
                const cur = isCurrent(r);
                const name = rowName(r);
                const model = r.kind === 'model' ? r.model : undefined;
                const rowAgent = model ? agents.find((a) => a.id === model.instanceId) : undefined;
                const lim = rowLimits(r);
                // the plan line says what every model shares: a row's meter only where its own window says more
                const badge = model && !mixed ? modelRowLimits(limitsOf(model.instanceId), lim, now) : lim;
                const fav = r.kind === 'model' && r.isFavorite;
                return (
                  <div
                    key={r.key}
                    {...rowProps}
                    aria-selected={cur}
                    aria-disabled={(r.kind === 'model' && !!r.disabledReason) || undefined}
                    title={r.kind === 'model' ? r.disabledReason ?? undefined : undefined}
                    onMouseEnter={(e) => { setActiveRow(i); armHover(r, e.currentTarget); }}
                    onMouseLeave={() => { cancelHover(); setHoverCard((h) => (h?.key === r.key ? null : h)); }}
                    className={rowClass}
                  >
                    {mixed && rowAgent ? <AgentMark agent={rowAgent} all={providers} size={15} inRow /> : null}
                    <span
                      className={cn('min-w-0 truncate', model ? 'text-fg' : 'flex-1 text-fg-2', cur && 'font-medium', (lim?.tone === 'out' || (r.kind === 'model' && r.unavailable)) && 'opacity-60')}
                      onPointerEnter={(e) => { const el = e.currentTarget; el.title = el.scrollWidth > el.clientWidth ? name : ''; }}
                    >
                      {name}
                      {mixed && rowAgent ? <span className="sr-only">, {agentName(rowAgent, providers)}</span> : null}
                    </span>
                    {model ? (
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        {model.subProvider ? <span className="min-w-0 shrink truncate text-note text-muted">{model.subProvider}</span> : null}
                        {r.kind === 'model' && r.showNewBadge ? <span className="shrink-0 rounded-[4px] bg-[color-mix(in_srgb,var(--ab-accent)_16%,transparent)] px-1 text-[10px] leading-[14px] font-semibold tracking-wide text-accent uppercase">{tr('chat.transcript.new')}</span> : null}
                        {r.kind === 'model' && r.unavailable ? <span className="shrink-0 rounded-[4px] px-1 text-[10px] leading-[14px] text-muted shadow-[0_0_0_1px_color-mix(in_srgb,var(--ab-fg)_14%,transparent)]">{tr('prefs.computer.unavailable')}</span> : null}
                      </span>
                    ) : null}
                    {cur ? <Icon icon={Check} size={14} className="shrink-0 text-accent" /> : null}
                    {badge ? <ModelLimitBadge limits={badge} now={now} /> : null}
                    {r.kind === 'model' ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={fav ? tr('agents.model.unfav', { name }) : tr('agents.model.fav', { name })}
                        aria-pressed={fav}
                        onClick={(e) => { e.stopPropagation(); toggleFavorite(r.model.instanceId, r.model.slug); }}
                        className={cn(
                          'ab-pill flex size-6 shrink-0 items-center justify-center rounded-md outline-none hover:text-fg',
                          // a favourite's star stays (filled), others show on the row's hover; in Favourites every star is hover-only
                          fav ? 'text-attention' : 'text-muted',
                          (!fav || r.favoriteStarOnHover) && (i === activeRow ? 'opacity-100' : 'opacity-0 group-hover/row:opacity-100'),
                        )}
                      >
                        <Icon icon={Star} size={13} className={fav ? '[&_path]:fill-current' : undefined} />
                      </button>
                    ) : null}
                    {r.kind === 'model' && r.jumpIndex !== null ? <kbd className="shrink-0 rounded-[5px] bg-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] px-1 font-sans text-[11px] leading-[16px] text-muted">{shortcut(String(r.jumpIndex + 1))}</kbd> : null}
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
                        : tab === 'favorites' ? tr('agents.model.noFavs')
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

          <OptionsColumn
            traits={traits}
            modelName={unset?.on ? '' : modelName}
            onSelect={(descriptor, value) => {
              if (descriptor.id !== reasoningSelect(traits?.models[0]?.capabilities?.optionDescriptors)?.id) return onChange({ option: { id: descriptor.id, value } });
              // the default level: a bot and new bots go back to none of their own, a running chat is set to it
              onChange({ effort: withDefault && descriptor.options.find((o) => o.isDefault)?.id === value ? '' : value });
            }}
            onToggle={(descriptor, value) => onChange(FAST_MODE_OPTION_IDS.includes(descriptor.id) ? { fast: value } : { option: { id: descriptor.id, value } })}
            onLeave={focusSearch}
          />
        </div>

        {/* the windows that count the hovered model */}
        {hoverCard ? (() => {
          const r = rows.find((x) => x.key === hoverCard.key);
          const lim = r && rowLimits(r);
          const l = r?.kind === 'model' ? limitsOf(r.model.instanceId) : undefined;
          if (!r || r.kind !== 'model' || !lim || !l) return null;
          const a = agents.find((x) => x.id === r.model.instanceId);
          return createPortal(
            <ModelLimitsCard
              title={`${rowName(r)} · ${modelLimitText(lim, now).replace(/^(\d+)%$/, (_, n: string) => tr('agents.model.left', { percent: n }))}`}
              subtitle={[a ? agentName(a, providers) : r.model.instanceId, l.plan].filter(Boolean).join(' · ')}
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
