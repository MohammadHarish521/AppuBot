import { useEffect, useMemo, useRef, useState } from 'react';
import { Brain, FolderSearch } from '../../components/ui/icons';
import { Button, EmptyState, Spinner, Tooltip } from '../../components/ui';
import { call } from '../../lib/actions';
import { mod, useAutoSave } from '../../lib/hooks';
import { native } from '../../lib/native';
import { SHOW_IN_FOLDER } from '../../lib/platform';
import { useRemoteComputer } from '../cloud/remoteFiles';
import { getState, selectSelectedBot, selectSelectedThread, useStore } from '../../lib/store';
import { activeComputer } from '../../lib/gateway';
import { remember } from '../../lib/remembered';
import { MEMORY_CAP_LABEL, cleanEntry, memoryStats } from '@appubot/chat-core';
import type { MethodResult } from '@appubot/protocol';
import { MarkdownEditor } from '../../components/ui/MarkdownEditor';

/** a bot's memory as last read on a cloud computer (`remembered`, kept in its sealed saved copy; this Mac's own is read
 * at once from disk, and its remembered answers in localStorage never hold what a bot remembers) */
type KeptMemory = { memory: string; path: string };
type Suggestion = NonNullable<MethodResult<'bots.memory.get'>['suggestions']>[number];
const memoryKey = (botId: string): string => `memory:${botId}`;

/**
 * Editable MEMORY.md for the selected bot: shared by all its threads, each new thread starts with it. No buttons and
 * no explanation over it (the owner's call, 2026-11-17): edits save by themselves a moment after typing stops
 * (`useAutoSave`; ⌘S saves now), and emptying the text clears the memory. It is read again when the tab opens, the
 * connection comes up and the bot's turn ends (it may have remembered something), unless an edit is on its way.
 */
export function MemoryPanel() {
  const remote = useRemoteComputer();
  const bot = useStore(selectSelectedBot);
  const botId = bot?.id;
  const [saved, setSaved] = useState('');
  const [draft, setDraft] = useState('');
  const [path, setPath] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const loadSeq = useRef(0);
  const shown = useRef<string | undefined>(botId);
  shown.current = botId;
  const { queue, flush, busy } = useAutoSave();
  // the computer on screen's connection: right after switching computers it isn't up yet, so memory loads once it is
  const connected = useStore((s) => s.conn === 'connected');
  // the bot's turn on screen: once it ends, the bot may have added to its memory
  const working = useStore((s) => { const t = selectSelectedThread(s); return !!t && t.botId === botId && t.status === 'running'; });

  /** what the computer holds was read for this bot: until then nothing typed is saved (it would replace what couldn't be read) */
  const [ready, setReady] = useState(false);
  // an edit not saved yet: nothing read from the computer may replace it
  const editing = useRef(false);
  editing.current = busy || draft !== saved;

  /** `quiet`: a look for news while the text is on screen (no spinner, and what was typed meanwhile stands) */
  const load = async (id: string, quiet = false) => {
    const seq = ++loadSeq.current;
    if (!quiet) setLoading(true);
    const from = activeComputer();
    const res = await call('bots.memory.get', { id }, { errorTitle: 'Could not load memory' });
    if (seq !== loadSeq.current) return;
    setLoading(false);
    if (!res || (quiet && editing.current)) return;
    if (from === 'cloud') remember(memoryKey(id), { memory: res.memory ?? '', path: res.path ?? '' }, from);
    setSaved(res.memory ?? '');
    setDraft(res.memory ?? '');
    setPath(res.path ?? '');
    setSuggestions(res.suggestions ?? []);
    setReady(true);
  };

  /** a clean-up's suggestion applied or dismissed: what was typed is saved first, and the memory read again after */
  const answer = async (s: Suggestion, apply: boolean) => {
    if (!botId) return;
    const id = botId;
    flush();
    setSuggestions((all) => all.filter((x) => x.id !== s.id));
    await call('bots.memory.suggestion', { id, suggestionId: s.id, apply }, { errorTitle: apply ? 'Could not change the memory' : 'Could not dismiss it' });
    if (shown.current === id) void load(id);
  };

  useEffect(() => {
    // the copy read last time on this computer shows at once (lib/remembered.ts), read again behind it; nothing typed
    // is saved until that read is back (`ready`)
    const kept = botId ? (getState().remembered[memoryKey(botId)]?.value as KeptMemory | undefined) : undefined;
    setSaved(kept?.memory ?? '');
    setDraft(kept?.memory ?? '');
    setPath(kept?.path ?? '');
    setSuggestions([]);
    setReady(false);
    if (botId && useStore.getState().conn === 'connected') void load(botId, !!kept);
    // another bot on screen: what was typed for this one is saved first
    return flush;
  }, [botId]);

  // the connection coming (back) up, and the bot's turn ending: read it again
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (connected && botId && !editing.current) void load(botId, ready);
  }, [connected, working]);
  const stats = useMemo(() => memoryStats(draft), [draft]);

  const edit = (value: string) => {
    if (!botId || !ready) return;
    setDraft(value);
    const id = botId;
    queue(async () => {
      const from = activeComputer();
      const res = await call('bots.memory.set', { id, memory: value }, { errorTitle: 'Could not save memory' });
      if (res && from === 'cloud') remember(memoryKey(id), { memory: value, path: (getState().remembered[memoryKey(id)]?.value as KeptMemory | undefined)?.path ?? '' }, from);
      if (res && shown.current === id) setSaved(value);
    });
  };

  if (!bot) {
    return (
      <div className="flex h-full flex-col">
        <EmptyState icon={Brain} title="No bot selected" body="Pick a bot to see what it remembers." className="flex-1" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {stats.overCap ? (
        <p className="px-4 pb-2.5 text-note leading-snug text-warning">It is long: a new thread loads {MEMORY_CAP_LABEL} of it, the pinned entries and the ones closest to what it starts with first.</p>
      ) : null}

      {ready && suggestions.length ? (
        <section aria-label="Suggestions to tidy the memory" className="mx-4 mb-2.5 flex max-h-[40%] shrink-0 flex-col gap-1 overflow-y-auto rounded-card bg-surface-2 p-1.5">
          <p className="px-2 pt-1 pb-0.5 text-note text-muted">{bot.name} suggests tidying {suggestions.length === 1 ? 'one thing' : `${suggestions.length} things`}. Nothing changes until you apply it.</p>
          {suggestions.map((s) => (
            <div key={s.id} className="flex items-start gap-2 rounded-[calc(var(--radius-card)-6px)] bg-surface px-2.5 py-2">
              <div className="min-w-0 flex-1 text-note leading-snug">
                {s.lines.map((l, i) => <p key={i} className="text-muted line-through decoration-muted/60">{cleanEntry(l).replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, '')}</p>)}
                {s.kind === 'merge' && s.text ? <p className="mt-0.5 text-fg">{s.text}</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => void answer(s, false)}>Dismiss</Button>
                <Button size="sm" variant="secondary" onClick={() => void answer(s, true)}>{s.kind === 'merge' ? 'Merge' : 'Remove'}</Button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col px-4">
        {loading ? (
          <div className="flex flex-1 items-center justify-center text-muted"><Spinner size={18} /></div>
        ) : !ready ? (
          <EmptyState
            icon={Brain} title="Couldn’t load the memory" className="flex-1"
            body={`${bot.name}’s memory is safe on the computer. Nothing is changed until it can be read.`}
            action={<Button size="sm" variant="secondary" onClick={() => void load(bot.id)}>Try again</Button>}
          />
        ) : (
          <MarkdownEditor
            value={draft}
            onChange={edit}
            onKeyDown={(e) => {
              if (mod(e) && e.key.toLowerCase() === 's') { e.preventDefault(); flush(); }
            }}
            label="MEMORY.md"
            accent={bot.color}
            ariaLabel={`${bot.name} memory`}
            placeholder={`# Memory - ${bot.name}\n\n- Facts ${bot.name} should keep in mind in every thread.`}
            className="min-h-0 flex-1"
          />
        )}
      </div>

      <div className="flex h-11 shrink-0 items-center gap-2 px-4">
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted select-text" title={path}>
          {path || ' '}
        </span>
        {busy ? <span role="status" className="shrink-0 text-[11px] text-muted">Saving…</span>
          : !loading && !stats.empty ? <span className="shrink-0 text-[11px] tabular-nums text-muted">{stats.entries} entr{stats.entries === 1 ? 'y' : 'ies'} · {stats.size}</span> : null}
        {/* a remote computer's memory file isn't in this Mac's Finder */}
        {path && !remote ? (
          <Tooltip label={SHOW_IN_FOLDER}>
            <Button variant="ghost" size="icon-sm" icon={FolderSearch} aria-label={SHOW_IN_FOLDER} onClick={() => void native().showInFolder(path)} />
          </Tooltip>
        ) : null}
      </div>
    </div>
  );
}
