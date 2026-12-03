import { Check, ChevronLeft, ChevronRight, LayoutGrid, Pin, Search, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { QuestCategory } from '../../db/types'
import type { StageItem } from '../board/repo'
import { trapTab, useModal } from '../board/components/a11y'
import { FinishByBadge, FinishByControl } from '../board/components/FinishBy'
import { CATEGORY } from '../quests/meta'
import type { Entry } from './entries'
import { MAX_PLAN_SLOTS, type PlanDay } from './model'

// One stage in the picker, with the subtasks it offers.
export interface StageChoice {
  entry: Entry
  stage: StageItem
  subtasks: Entry[]
}

interface Props {
  open: boolean
  day: PlanDay
  todayKey: string
  quests: Entry[] // plannable quests (projects included), in the sheet's order; `group` says when each is due
  looseEnds: Entry[]
  stages: ReadonlyMap<string, StageChoice[]> // open stages by project quest id
  picked: ReadonlySet<string> // slot keys in the plan
  promised: ReadonlySet<string> // promised already: can't leave from here (the plan asks first)
  onToggle: (entry: Entry) => void
  onClose: () => void
}

type SourceId = 'all' | QuestCategory | 'loose'

// Where the columns are open to: a list, then maybe a project in it, then maybe one of its stages.
interface Path {
  source: SourceId
  project?: string // project quest id
  stage?: string // card id
}

const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
const label = 'px-2 pt-2.5 pb-1 text-[11.5px] font-semibold tracking-[0.02em] text-faint uppercase'

function useWide() {
  const query = '(min-width: 720px)'
  const [wide, setWide] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

// The plan sheet's "choose what to plan" step, laid out like a Finder column view: the lists on the left, then what's
// in the one you open, then a project's stages, then a stage's subtasks. Projects and stages are folders: open them to
// go deeper, or tick their circle to plan the whole thing. On a narrow screen it's one column at a time, with a way back.
export function PlanPicker(props: Props) {
  return createPortal(<AnimatePresence>{props.open && <Picker {...props} />}</AnimatePresence>, document.body)
}

function Picker({ day, todayKey, quests, looseEnds, stages, picked, promised, onToggle, onClose }: Props) {
  const reduce = useReducedMotion()
  const wide = useWide()
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  useModal(searchRef)
  const [path, setPath] = useState<Path>({ source: 'all' })
  const [atLists, setAtLists] = useState(false) // narrow screens: showing the lists column
  const [query, setQuery] = useState('')
  const full = picked.size >= MAX_PLAN_SLOTS

  const of = (c: QuestCategory) => quests.filter((e) => e.category === c)
  const sources: { id: SourceId; label: string; icon: ReactNode; count: number }[] = [
    { id: 'all', label: 'All', icon: <LayoutGrid aria-hidden className="size-full" strokeWidth={1.75} />, count: quests.length + looseEnds.length },
    { id: 'mq', label: 'Main Quests', icon: <CategoryIcon c="mq" />, count: of('mq').length },
    { id: 'sq', label: 'Side Quests', icon: <CategoryIcon c="sq" />, count: of('sq').length },
    // Only when planning today: planning ahead leaves daily quests out (they come round on their own).
    ...(of('dq').length ? [{ id: 'dq' as const, label: 'Daily Quests', icon: <CategoryIcon c="dq" />, count: of('dq').length }] : []),
    { id: 'loose', label: 'Loose ends', icon: <Pin aria-hidden className="size-full" strokeWidth={1.75} />, count: looseEnds.length },
  ]
  const sourceLabel = sources.find((s) => s.id === path.source)?.label ?? ''
  const project = path.project ? quests.find((e) => e.ref.questId === path.project) : undefined
  const stage = project && path.stage ? stages.get(path.project!)?.find((s) => s.stage.card.id === path.stage) : undefined

  // Keep the deepest open column in view, as Finder does.
  const depth = 2 + (project ? 1 : 0) + (stage ? 1 : 0)
  useEffect(() => {
    if (wide) strip.current?.scrollTo({ left: strip.current.scrollWidth, behavior: reduce ? 'auto' : 'smooth' })
  }, [depth, wide, reduce])

  const pick = { picked, promised, full, onToggle }
  const questRow = (e: Entry) =>
    e.project ? (
      <FolderRow
        key={e.key}
        entry={e}
        meta={projectMeta(stages.get(e.ref.questId!) ?? [])}
        open={path.project === e.ref.questId}
        onOpen={() => setPath({ source: path.source, project: e.ref.questId })}
        pickLabel={`Plan a work session on ${e.title}`}
        {...pick}
      />
    ) : (
      <LeafRow key={e.key} entry={e} meta={[e.group, e.sub].filter(Boolean).join(', ')} {...pick} />
    )
  const looseRow = (e: Entry) => <LeafRow key={e.key} entry={e} meta={e.sub} {...pick} />

  function listColumn() {
    const source = path.source
    if (source === 'loose') return <Column title={sourceLabel} empty="No loose ends.">{looseEnds.map(looseRow)}</Column>
    if (source !== 'all') return <Column title={sourceLabel} empty={`No ${sourceLabel.toLowerCase()} to plan.`}>{of(source).map(questRow)}</Column>
    const groups = [
      ...(['mq', 'sq', 'dq'] as const).map((c) => ({ id: c, label: CATEGORY[c].label + 's', rows: of(c).map(questRow) })),
      { id: 'loose', label: 'Loose ends', rows: looseEnds.map(looseRow) },
    ].filter((g) => g.rows.length)
    return (
      <Column title="All" empty="Nothing open to plan. Add a quest, a stage on a project board, or a loose end first.">
        {groups.map((g) => (
          <div key={g.id}>
            <p className={label}>{g.label}</p>
            {g.rows}
          </div>
        ))}
      </Column>
    )
  }

  function projectColumn(e: Entry) {
    const list = stages.get(e.ref.questId!) ?? []
    return (
      <Column title={e.title}>
        <LeafRow entry={{ ...e, title: 'The whole project' }} meta="A work session on its board" {...pick} />
        <p className={label}>Stages</p>
        {list.length ? (
          list.map((s) => (
            <FolderRow
              key={s.entry.key}
              entry={s.entry}
              meta={
                <>
                  <span>
                    {s.stage.column.title}
                    {s.stage.subtasks.total > 0 && <span className="tabular-nums">, {s.stage.subtasks.done}/{s.stage.subtasks.total}</span>}
                  </span>
                  <FinishByBadge deadline={s.stage.card.deadline} todayKey={todayKey} />
                </>
              }
              open={path.stage === s.stage.card.id}
              onOpen={() => setPath({ source: path.source, project: path.project, stage: s.stage.card.id })}
              pickLabel={`Plan the whole stage ${s.entry.title}`}
              {...pick}
            />
          ))
        ) : (
          <p className="px-2 py-2 text-[12.5px] text-muted">No open stages. Add one on its board.</p>
        )}
      </Column>
    )
  }

  function stageColumn(s: StageChoice) {
    return (
      <Column title={s.entry.title}>
        <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
          <FinishByControl card={s.stage.card} todayKey={todayKey} />
          {!s.stage.card.deadline && <span className="text-[12px] text-faint">When should it be finished?</span>}
        </div>
        <LeafRow entry={{ ...s.entry, title: 'The whole stage' }} meta={s.stage.column.title} {...pick} />
        <p className={label}>Subtasks</p>
        {s.subtasks.length ? (
          s.subtasks.map((x) => <LeafRow key={x.key} entry={x} covered={picked.has(s.entry.key)} {...pick} />)
        ) : (
          <p className="px-2 py-2 text-[12.5px] text-muted">No open subtasks. Plan the whole stage, or add subtasks on its board.</p>
        )}
      </Column>
    )
  }

  const sourceColumn = (
    <Column title="Plan from" quiet>
      {sources.map((s) => {
        const on = path.source === s.id
        return (
          <button
            key={s.id}
            type="button"
            aria-current={on ? 'true' : undefined}
            onClick={() => {
              setPath({ source: s.id })
              setAtLists(false)
            }}
            className={`flex w-full items-center gap-2.5 rounded-[10px] px-2 py-2 text-left text-[14px] font-medium transition ${focus} ${
              on ? 'bg-ink text-canvas' : 'text-ink hover:bg-sunken/70'
            }`}
          >
            <span className={`grid size-[18px] shrink-0 place-items-center ${on ? '' : 'text-muted'}`}>{s.icon}</span>
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <span className={`text-[12px] tabular-nums ${on ? 'opacity-70' : 'text-faint'}`}>{s.count}</span>
            <ChevronRight aria-hidden className={`size-4 shrink-0 ${on ? 'opacity-70' : 'text-faint'}`} strokeWidth={1.75} />
          </button>
        )
      })}
    </Column>
  )

  const columns = [sourceColumn, listColumn(), ...(project ? [projectColumn(project)] : []), ...(stage ? [stageColumn(stage)] : [])]
  // Narrow screens: one column, the deepest open one. Back closes it (and from a list, goes back to the lists).
  const narrowIndex = atLists ? 0 : columns.length - 1
  const backLabel = stage ? project?.title : project ? sourceLabel : 'Lists'
  function back() {
    if (stage) setPath({ source: path.source, project: path.project })
    else if (project) setPath({ source: path.source })
    else setAtLists(true)
  }

  // Search: one flat list of everything that matches, at every depth.
  const q = query.trim().toLowerCase()
  const hit = (text: string) => text.toLowerCase().includes(q)
  const results = q
    ? [
        ...quests.filter((e) => hit(e.title)).map((e) => <LeafRow key={e.key} entry={e} meta={e.project ? 'Project, a work session on its board' : [e.label, e.group].filter(Boolean).join(', ')} {...pick} />),
        ...[...stages.values()].flat().flatMap((s) => [
          ...(hit(s.entry.title) ? [<LeafRow key={s.entry.key} entry={s.entry} meta={`Stage of ${s.stage.quest.title}`} {...pick} />] : []),
          ...s.subtasks.filter((x) => hit(x.title)).map((x) => <LeafRow key={x.key} entry={x} meta={`Subtask of “${s.stage.card.title}”`} covered={picked.has(s.entry.key)} {...pick} />),
        ]),
        ...looseEnds.filter((e) => hit(e.title)).map((e) => <LeafRow key={e.key} entry={e} meta="Loose end" {...pick} />),
      ]
    : []

  return (
    <div className="fixed inset-0 z-[57] flex items-end justify-center sm:items-center sm:p-6">
      <motion.div
        aria-hidden
        className="absolute inset-0 bg-[rgb(12_13_16/0.24)]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduce ? 0 : 0.18 }}
        onClick={onClose}
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          // Rendered from inside the plan sheet: keys stop here so Escape closes only this, and Tab stays inside.
          e.stopPropagation()
          if (e.key === 'Escape') onClose()
          trapTab(e, panel.current)
        }}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.99, transition: { duration: 0.14 } }}
        transition={reduce ? { duration: 0 } : { type: 'spring', bounce: 0.14, duration: 0.4 }}
        className="relative flex h-[min(680px,90dvh)] w-full flex-col overflow-hidden rounded-t-[24px] border border-line bg-elevated shadow-pop sm:rounded-card min-[720px]:w-[min(1080px,100%)]"
      >
        <header className="shrink-0 px-5 pt-5 pb-3 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold tracking-[0.04em] text-muted uppercase">{day === 'today' ? 'Plan today' : 'Plan tomorrow'}</p>
              <h2 id={titleId} className="mt-0.5 font-display text-[24px] leading-tight font-normal text-ink">
                Choose what to plan
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to the plan"
              className={`-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-full text-faint transition hover:bg-sunken hover:text-ink ${focus}`}
            >
              <X aria-hidden className="size-4" strokeWidth={1.75} />
            </button>
          </div>
          <label className="mt-3 flex items-center gap-2 rounded-control border border-line bg-surface px-3 transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
            <Search aria-hidden className="size-4 shrink-0 text-faint" strokeWidth={1.75} />
            <span className="sr-only">Search</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search quests, stages, subtasks…"
              className="min-w-0 flex-1 bg-transparent py-2 text-[14px] text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className={`-mr-1 grid size-7 place-items-center rounded-full text-faint hover:text-ink ${focus}`}>
                <X aria-hidden className="size-3.5" strokeWidth={2} />
              </button>
            )}
          </label>
          {full && <p className="mt-2.5 rounded-control bg-sunken px-3 py-2 text-[12.5px] font-medium text-ink">Your plan is full. Three is plenty: untick one to swap it.</p>}
        </header>

        {q ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line p-2.5">
            {results.length ? results : <p className="px-2 py-8 text-center text-[13.5px] text-muted">Nothing matches that.</p>}
          </div>
        ) : wide ? (
          <div ref={strip} className="flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden border-t border-line">
            {columns.map((c, i) => (
              // The deepest column takes the room that's left, so the view never ends in a blank strip.
              <div
                key={i}
                className={`flex min-h-0 flex-col border-r border-line last:border-r-0 ${
                  i === 0 ? 'w-[210px] shrink-0 bg-sunken/40' : i === columns.length - 1 ? 'min-w-[300px] flex-1' : 'w-[280px] shrink-0'
                }`}
              >
                {c}
              </div>
            ))}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col border-t border-line">
            {narrowIndex > 0 && (
              <button type="button" onClick={back} className={`flex shrink-0 items-center gap-1 border-b border-line px-3 py-2 text-left text-[13px] font-medium text-muted transition hover:text-ink ${focus}`}>
                <ChevronLeft aria-hidden className="size-4" strokeWidth={2} />
                <span className="truncate">{backLabel}</span>
              </button>
            )}
            {columns[narrowIndex]}
          </div>
        )}

        <footer className="flex shrink-0 items-center gap-3 border-t border-line bg-surface/60 px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6">
          <span className="mr-auto flex items-center gap-1.5" aria-live="polite">
            {Array.from({ length: MAX_PLAN_SLOTS }, (_, i) => (
              <span key={i} aria-hidden className={`size-2 rounded-full transition-colors ${i < picked.size ? 'bg-ink' : 'border border-line-strong'}`} />
            ))}
            <span className="ml-1 text-[12.5px] text-muted tabular-nums">
              {picked.size} of {MAX_PLAN_SLOTS} in the plan
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className={`rounded-control bg-ink px-4 py-2 text-[13px] font-semibold text-canvas shadow-card transition hover:opacity-90 active:scale-[.98] focus-visible:ring-offset-2 focus-visible:ring-offset-elevated ${focus}`}
          >
            Done
          </button>
        </footer>
      </motion.div>
    </div>
  )
}

function CategoryIcon({ c }: { c: QuestCategory }) {
  const meta = CATEGORY[c]
  return <meta.Icon aria-hidden className="size-full" />
}

function projectMeta(list: StageChoice[]): string {
  return list.length ? `Project, ${list.length} open ${list.length === 1 ? 'stage' : 'stages'}` : 'Project, no open stages'
}

function Column({ title, empty, quiet, children }: { title: string; empty?: string; quiet?: boolean; children: ReactNode }) {
  const has = Array.isArray(children) ? children.flat().some(Boolean) : !!children
  return (
    <section aria-label={title} className="flex min-h-0 flex-1 flex-col">
      <h3 className={`shrink-0 truncate px-4 pt-3 pb-1 text-[12.5px] font-semibold ${quiet ? 'text-muted' : 'text-ink'}`}>{title}</h3>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {has ? children : <p className="px-2 py-2 text-[12.5px] leading-relaxed text-muted">{empty}</p>}
      </div>
    </section>
  )
}

interface PickProps {
  picked: ReadonlySet<string>
  promised: ReadonlySet<string>
  full: boolean
  onToggle: (entry: Entry) => void
}

// Whether a row's circle can be ticked or unticked, and what it says instead when it can't. A promised one stays (the
// plan asks before breaking a promise); `covered` = its stage is in the plan already, which covers it.
function pickState(entry: Entry, { picked, promised, full }: PickProps, covered?: boolean) {
  const on = picked.has(entry.key)
  const locked = on && promised.has(entry.key)
  const disabled = locked || (!on && (full || !!covered))
  const status = locked ? 'Promised' : covered && !on ? 'In the plan with its stage' : undefined
  return { on, disabled, status }
}

function Circle({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid size-[20px] shrink-0 place-items-center rounded-full border-[1.5px] transition ${
        on ? 'border-ink bg-ink text-canvas' : 'border-line-strong text-transparent group-enabled/pick:group-hover/pick:border-ink'
      }`}
    >
      <Check className="size-3" strokeWidth={3} />
    </span>
  )
}

function Text({ entry, meta, status }: { entry: Entry; meta?: ReactNode; status?: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-[13.5px] leading-snug font-medium break-words text-ink">{entry.title}</span>
      {(status || meta) && (
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] leading-snug text-muted">
          {status ? <span className="font-medium text-ink">{status}</span> : meta}
        </span>
      )}
    </span>
  )
}

// Something with nothing inside it: the whole row ticks it in or out.
function LeafRow({ entry, meta, covered, ...pick }: PickProps & { entry: Entry; meta?: ReactNode; covered?: boolean }) {
  const { on, disabled, status } = pickState(entry, pick, covered)
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={() => pick.onToggle(entry)}
      className={`group/pick flex w-full items-start gap-2.5 rounded-[10px] px-2 py-2 text-left transition hover:bg-sunken/70 disabled:cursor-not-allowed disabled:hover:bg-transparent ${focus} ${
        disabled && !on ? 'opacity-55' : ''
      }`}
    >
      <Circle on={on} />
      <span className="grid size-[18px] shrink-0 place-items-center">{entry.icon}</span>
      <Text entry={entry} meta={meta} status={status} />
    </button>
  )
}

// A project or a stage: its circle ticks the whole thing; the rest of the row opens it in the next column.
function FolderRow({
  entry,
  meta,
  open,
  onOpen,
  pickLabel,
  ...pick
}: PickProps & { entry: Entry; meta?: ReactNode; open: boolean; onOpen: () => void; pickLabel: string }) {
  const { on, disabled, status } = pickState(entry, pick)
  return (
    <div className={`flex items-start rounded-[10px] transition ${open ? 'bg-ink/[0.07] dark:bg-white/[0.08]' : 'hover:bg-sunken/70'}`}>
      <button
        type="button"
        aria-pressed={on}
        aria-label={pickLabel}
        disabled={disabled}
        onClick={() => pick.onToggle(entry)}
        className={`group/pick shrink-0 self-stretch rounded-[10px] py-2 pr-1 pl-2 disabled:cursor-not-allowed ${focus} ${disabled && !on ? 'opacity-55' : ''}`}
      >
        <Circle on={on} />
      </button>
      <button type="button" aria-expanded={open} onClick={onOpen} className={`flex min-w-0 flex-1 items-start gap-2.5 rounded-[10px] py-2 pr-1.5 pl-1.5 text-left ${focus}`}>
        <span className="grid size-[18px] shrink-0 place-items-center">{entry.icon}</span>
        <Text entry={entry} meta={meta} status={status} />
        <ChevronRight aria-hidden className={`mt-0.5 size-4 shrink-0 ${open ? 'text-ink' : 'text-faint'}`} strokeWidth={1.75} />
      </button>
    </div>
  )
}
