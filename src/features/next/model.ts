// "Next up": Home names one thing to do now, so opening the app never starts with choosing from five lists.
// Pure rules; the order below is the whole policy.
import type { PlanSlot, Subtask, Task } from '../../db/types'
import type { InProgressItem, StageItem } from '../board/repo'
import { formatTime, isHandled, minutesOf, slotKey } from '../plan/model'
import { finishBy, FINISH_SOON_DAYS } from '../projects/model'
import { isProject } from '../quests/day'
import type { QuestItem } from '../quests/hooks'

export const PLAN_LEAD_MIN = 30 // a planned slot becomes "next" this long before its time

export type NextPick =
  | { kind: 'quest'; key: string; title: string; reason: string; item: QuestItem; slot?: PlanSlot }
  | { kind: 'task'; key: string; title: string; reason: string; task: Task; slot?: PlanSlot }
  | { kind: 'card'; key: string; title: string; reason: string; card: InProgressItem; slot?: PlanSlot; subtaskId?: string } // a stage, or one subtask of it

export interface NextInput {
  now: Date
  todayKey: string
  items: QuestItem[] // every live quest, in list order
  slots: PlanSlot[] // today's live plan slots, by time
  tasks: Task[] // loose ends, in the user's order
  inProgress: InProgressItem[] // started board cards, in the user's order
  stages?: StageItem[] // every stage, for planned ones and deadlines
}

// Everything that could be done now, most pressing first:
// 1. what you planned for about now (you already decided; a plan beats a fresh choice)
// 2. today's main quests, then stages whose deadline is today or past, then daily quests, then side quests due today
// 3. board cards already started (finishing beats starting), then stages whose deadline is a few days off
// 4. loose ends due today or late
// 5. what's planned for later today
// 6. undated quests, then the remaining loose ends
export function nextCandidates({ now, todayKey, items, slots, tasks, inProgress, stages = [] }: NextInput): NextPick[] {
  const minute = now.getHours() * 60 + now.getMinutes()
  const byQuest = new Map(items.map((i) => [i.quest.id, i]))
  const openTasks = tasks.filter((t) => !t.completedAt && !t.deletedAt)
  const byTask = new Map(openTasks.map((t) => [t.id, t]))

  const planned = (slot: PlanSlot): NextPick | undefined => {
    const reason = `Planned for ${formatTime(slot.time)}`
    if (slot.questId) {
      const item = byQuest.get(slot.questId)
      return item && !isHandled(item) ? { kind: 'quest', key: slotKey(slot), title: item.quest.title, reason, item, slot } : undefined
    }
    if (slot.taskId) {
      const task = byTask.get(slot.taskId)
      return task ? { kind: 'task', key: slotKey(slot), title: task.title, reason, task, slot } : undefined
    }
    const stage = stages.find((s) => s.card.id === slot.cardId)
    if (!stage || stage.done) return undefined
    const sub = slot.subtaskId ? stage.card.subtasks.find((x) => x.id === slot.subtaskId) : undefined
    if (slot.subtaskId && (!sub || sub.done)) return undefined
    return { kind: 'card', key: slotKey(slot), title: sub?.title ?? stage.card.title, reason, card: stage, slot, subtaskId: sub?.id }
  }
  // Stages with a deadline, by how close it is (late ones first).
  const deadlines = stages
    .filter((s) => s.open)
    .flatMap((s) => {
      const f = finishBy(s.card.deadline, todayKey, false)
      return f ? [{ s, f }] : []
    })
    .sort((a, b) => a.f.days - b.f.days)
  const stagePick = ({ s, f }: (typeof deadlines)[number]): NextPick => ({
    kind: 'card',
    key: `c:${s.card.id}`,
    title: s.card.title,
    reason: `Stage of ${s.quest.title}, ${f.days === 0 ? 'finish today' : f.days < 0 ? f.left : `${f.left} to finish`}`,
    card: s,
  })
  const quest = (item: QuestItem, reason: string): NextPick => ({ kind: 'quest', key: `q:${item.quest.id}`, title: item.quest.title, reason, item })
  const loose = (task: Task, reason: string): NextPick => ({ kind: 'task', key: `t:${task.id}`, title: task.title, reason, task })
  const open = items.filter((i) => !i.done && i.canComplete && !isProject(i.quest))
  const dueToday = (c: string) => open.filter((i) => i.quest.category === c && i.when === 'today')

  const out: NextPick[] = [
    ...slots.filter((s) => minutesOf(s.time) <= minute + PLAN_LEAD_MIN).flatMap((s) => planned(s) ?? []),
    ...dueToday('mq').map((i) => quest(i, 'Main quest, due today')),
    ...deadlines.filter((d) => d.f.days <= 0).map(stagePick),
    ...dueToday('dq').map((i) => quest(i, 'Daily quest')),
    ...dueToday('sq').map((i) => quest(i, 'Side quest, due today')),
    ...inProgress.map((card): NextPick => ({ kind: 'card', key: `c:${card.card.id}`, title: card.card.title, reason: `Already started in ${card.quest.title}`, card })),
    ...deadlines.filter((d) => d.f.days > 0 && d.f.days <= FINISH_SOON_DAYS).map(stagePick),
    ...openTasks.filter((t) => t.dueDate && t.dueDate <= todayKey).map((t) => loose(t, t.dueDate! < todayKey ? 'Loose end, overdue' : 'Loose end, due today')),
    ...slots.filter((s) => minutesOf(s.time) > minute + PLAN_LEAD_MIN).flatMap((s) => planned(s) ?? []),
    ...open.filter((i) => i.when === 'anytime').map((i) => quest(i, 'No date, whenever you’re ready')),
    ...openTasks.filter((t) => !t.dueDate || t.dueDate > todayKey).map((t) => loose(t, 'Loose end')),
  ]
  // Something given a later time waits for it: it's only offered in its planned place, not earlier as a plain quest.
  const later = new Set(slots.filter((s) => minutesOf(s.time) > minute + PLAN_LEAD_MIN).map(slotKey))
  const seen = new Set<string>()
  return out.filter((p) => (!!p.slot || !later.has(p.key)) && !seen.has(p.key) && !!seen.add(p.key))
}

// The first candidate the user hasn't waved off ("Not now") this visit.
export function pickNext(candidates: NextPick[], skipped: ReadonlySet<string>): NextPick | undefined {
  return candidates.find((c) => !skipped.has(c.key))
}

// The goal a pick works toward, if its quest (or the card's project) is linked to one.
export function goalIdOf(pick: NextPick): string | undefined {
  if (pick.kind === 'quest') return pick.item.quest.identityId
  if (pick.kind === 'card') return pick.card.quest.identityId
  return undefined
}

// "What I need to do": the one stage to keep in mind today, and the step on it to take next. Most pressing first:
// 1. a stage (or one of its subtasks) in today's plan, by time, not done yet
// 2. open stages with a deadline, soonest (late ones) first
// 3. stages already started (past their board's first column)
export interface StageFocus {
  stage: StageItem
  next?: Subtask // the step to take: the planned subtask, else the first open one
  reason: string
}

export function stageFocus({ todayKey, slots, stages }: { todayKey: string; slots: PlanSlot[]; stages: StageItem[] }): StageFocus[] {
  const byCard = new Map(stages.map((s) => [s.card.id, s]))
  const firstOpen = (s: StageItem) => s.card.subtasks.find((x) => !x.done)
  const out: StageFocus[] = []
  for (const slot of slots) {
    const s = slot.cardId ? byCard.get(slot.cardId) : undefined
    if (!s || s.done) continue
    const sub = slot.subtaskId ? s.card.subtasks.find((x) => x.id === slot.subtaskId && !x.done) : undefined
    if (slot.subtaskId && !sub) continue
    out.push({ stage: s, next: sub ?? firstOpen(s), reason: `In today’s plan at ${formatTime(slot.time)}` })
  }
  const open = stages.filter((s) => s.open)
  for (const s of [...open].filter((s) => s.card.deadline).sort((a, b) => a.card.deadline!.localeCompare(b.card.deadline!))) {
    const f = finishBy(s.card.deadline, todayKey, false)!
    out.push({ stage: s, next: firstOpen(s), reason: f.days === 0 ? 'Finish today' : f.days < 0 ? `Deadline passed, ${f.left}` : `${f.label}, ${f.left}` })
  }
  for (const s of open.filter((s) => s.columns.indexOf(s.column) > 0)) {
    out.push({ stage: s, next: firstOpen(s), reason: 'Already started' })
  }
  const seen = new Set<string>()
  return out.filter((f) => !seen.has(f.stage.card.id) && !!seen.add(f.stage.card.id))
}
