// A day's plan, one row per day (today's, or tomorrow's made the evening before). Plans never touch completions or stones: planning is not the work, so it earns nothing.
// Saving a plan is a promise to yourself, like writing tomorrow on a sheet of paper. Times can move (that's what the
// alarm and "Move to" are for), but taking a promised thing out of the plan breaks the promise, and that's recorded.
import { db, newMeta, touch, type MarbleDB } from '../../db/db'
import type { DayPlan, PlanSlot, PromiseItem } from '../../db/types'
import { addDaysToKey, dayKey, isMissed, isProject, isQuestCompletion, isoToDayKey } from '../quests/day'
import { QuestError } from '../quests/errors'
import { doItToday, updateQuest } from '../quests/repo'
import { IF_THEN_MAX, MAX_PLAN_SLOTS, PLAN_NOTE_MAX, isValidTime, slotKey, sortSlots } from './model'
import { cardIdOfKey } from './slot'

export async function getPlan(key: string, database: MarbleDB = db): Promise<DayPlan | undefined> {
  const p = await database.dayPlans.get(key)
  return p && !p.deletedAt ? p : undefined
}

function cleanSlots(slots: PlanSlot[]): PlanSlot[] {
  if (slots.length > MAX_PLAN_SLOTS) throw new QuestError(`Plan up to ${MAX_PLAN_SLOTS} quests. Leave room for the day to happen.`)
  const seen = new Set<string>()
  return sortSlots(
    slots.map((s) => {
      if ([s.questId, s.taskId, s.cardId].filter(Boolean).length !== 1 || (s.subtaskId && !s.cardId)) {
        throw new QuestError('Each slot plans one quest, loose end, stage or subtask.')
      }
      if (seen.has(slotKey(s))) throw new QuestError('Each one goes in the plan once.')
      seen.add(slotKey(s))
      if (!isValidTime(s.time)) throw new QuestError('Give each planned quest a start time.')
      const ifThen = s.ifThen?.trim().replace(/\s+/g, ' ').slice(0, IF_THEN_MAX)
      const ref: Pick<PlanSlot, 'questId' | 'taskId' | 'cardId' | 'subtaskId'> = s.questId
        ? { questId: s.questId }
        : s.taskId
          ? { taskId: s.taskId }
          : s.subtaskId
            ? { cardId: s.cardId, subtaskId: s.subtaskId }
            : { cardId: s.cardId }
      return ifThen ? { ...ref, time: s.time, ifThen } : { ...ref, time: s.time }
    }),
  )
}

// The day's promise after a change: `added` (just promised) join it, or come back if they'd been taken out; anything
// promised that's no longer in `slots` is broken now.
export function nextPromise(cur: PromiseItem[] | undefined, slots: PlanSlot[], added: PromiseItem[], iso: string): PromiseItem[] {
  const list = (cur ?? []).map((p) => ({ ...p }))
  for (const a of added) {
    const had = list.find((p) => p.key === a.key)
    if (!had) list.push({ key: a.key, title: a.title })
    else {
      had.title = a.title
      delete had.brokenAt
    }
  }
  const live = new Set(slots.map(slotKey))
  return list.map((p) => (live.has(p.key) || p.brokenAt ? p : { ...p, brokenAt: iso }))
}

// The day's note as stored: line ends evened out, blank lines around it dropped, capped. Empty = no note.
export function cleanNote(note: string): string {
  return note.replace(/\r\n?/g, '\n').trim().slice(0, PLAN_NOTE_MAX)
}

// `note` undefined = leave the day's note as it is.
async function put(key: string, patch: Pick<DayPlan, 'slots'> & { skipped?: boolean; promise?: PromiseItem[]; note?: string }, now: Date, database: MarbleDB): Promise<void> {
  const iso = now.toISOString()
  await database.transaction('rw', database.dayPlans, async () => {
    const cur = await database.dayPlans.get(key)
    const next: DayPlan = cur ? { ...touch(cur, iso), slots: patch.slots } : { dayKey: key, slots: patch.slots, ...newMeta(iso) }
    delete next.deletedAt
    if (patch.skipped) next.skipped = true
    else delete next.skipped
    const promise = nextPromise(cur?.deletedAt ? undefined : cur?.promise, patch.slots, patch.promise ?? [], iso)
    if (promise.length) next.promise = promise
    else delete next.promise
    if (patch.promise?.length) next.promisedAt ??= iso
    if (patch.note !== undefined) {
      const note = cleanNote(patch.note)
      if (note) next.note = note
      else delete next.note
    }
    if (dayKey(now) === key) next.reviewedAt ??= iso // changing a plan on its day means it's been looked at
    await database.dayPlans.put(next)
  })
}

// "Looks good": the morning review of a plan made the evening before, without changing it.
export async function reviewPlan(key: string, now: Date = new Date(), database: MarbleDB = db): Promise<void> {
  const iso = now.toISOString()
  await database.transaction('rw', database.dayPlans, async () => {
    const cur = await database.dayPlans.get(key)
    if (!cur || cur.deletedAt || cur.reviewedAt) return
    await database.dayPlans.put({ ...touch(cur, iso), reviewedAt: iso })
  })
}

// What a plan sheet saves for a day: the planned slots, and optionally the day's note (undefined: leave it as it is).
export interface PlanInput {
  slots: PlanSlot[]
  note?: string
}

const toInput = (input: PlanSlot[] | PlanInput): PlanInput => (Array.isArray(input) ? { slots: input } : input)

// Replaces the day's plan and promises everything on it. Quests, loose ends, stages and subtasks must be live; an
// empty list is a valid plan ("nothing needs a time today"). Anything promised earlier and left out is broken.
export async function savePlan(key: string, input: PlanSlot[] | PlanInput, now: Date = new Date(), database: MarbleDB = db): Promise<void> {
  const { slots, note } = toInput(input)
  const clean = cleanSlots(slots)
  const [quests, tasks, cards] = await Promise.all([
    database.quests.bulkGet(clean.flatMap((s) => (s.questId ? [s.questId] : []))),
    database.tasks.bulkGet(clean.flatMap((s) => (s.taskId ? [s.taskId] : []))),
    database.cards.bulkGet(clean.flatMap((s) => (s.cardId ? [s.cardId] : []))),
  ])
  const projects = await database.quests.bulkGet(cards.flatMap((c) => (c ? [c.questId] : [])))
  if ([...quests, ...tasks, ...cards, ...projects].some((x) => !x || x.deletedAt)) throw new QuestError('One of those no longer exists.')
  const titles = new Map<string, string>([...quests.map((q) => [`q:${q!.id}`, q!.title] as const), ...tasks.map((t) => [`t:${t!.id}`, t!.title] as const)])
  for (const s of clean) {
    if (!s.cardId) continue
    const card = cards.find((c) => c!.id === s.cardId)!
    const sub = s.subtaskId ? card.subtasks.find((x) => x.id === s.subtaskId) : undefined
    if (s.subtaskId && !sub) throw new QuestError('One of those no longer exists.')
    titles.set(slotKey(s), sub ? sub.title : card.title)
  }
  await put(key, { slots: clean, note, promise: clean.map((s) => ({ key: slotKey(s), title: titles.get(slotKey(s)) ?? '' })) }, now, database)
}

// Which promised things were finished on day `key`: a quest with any completion that day (a project: any work on its
// board), a loose end finished on or before it, a stage moved into its done column that day, a subtask checked that
// day (or a stage/subtask already finished by then, like a loose end).
export async function keptKeys(key: string, promise: PromiseItem[], database: MarbleDB = db): Promise<Set<string>> {
  const questIds = promise.flatMap((p) => (p.key.startsWith('q:') ? [p.key.slice(2)] : []))
  const taskIds = promise.flatMap((p) => (p.key.startsWith('t:') ? [p.key.slice(2)] : []))
  const cardIds = [...new Set(promise.flatMap((p) => cardIdOfKey(p.key) ?? []))]
  const [completions, tasks, cardDone, cards] = await Promise.all([
    questIds.length ? database.questCompletions.where('questId').anyOf(questIds).toArray() : [],
    database.tasks.bulkGet(taskIds),
    cardIds.length ? database.questCompletions.where('cardId').anyOf(cardIds).toArray() : [],
    database.cards.bulkGet(cardIds),
  ])
  const by = (c: { deletedAt?: string; dayKey: string }) => !c.deletedAt && c.dayKey <= key
  return new Set([
    ...completions.filter((c) => !c.deletedAt && c.dayKey === key).map((c) => `q:${c.questId}`),
    ...tasks.flatMap((t) => (t?.completedAt && isoToDayKey(t.completedAt) <= key ? [`t:${t.id}`] : [])),
    ...cardDone.filter((c) => by(c) && c.kind === 'card').map((c) => `c:${c.cardId}`),
    ...cards.flatMap((c) => (c?.doneAt && isoToDayKey(c.doneAt) <= key ? [`c:${c.id}`] : [])),
    ...cardDone.filter((c) => by(c) && c.kind === 'subtask').map((c) => `s:${c.id.slice('subtask:'.length)}`),
  ])
}

// Day `key`'s promise without what was deleted on or before that day: deciding not to do something at all isn't
// breaking a promise to do it. Deleting takes it out of today's and later plans; this also covers plans saved before
// that was so. Something deleted after its day keeps its record.
export async function livePromise(key: string, promise: PromiseItem[], database: MarbleDB = db): Promise<PromiseItem[]> {
  const ids = (prefix: string) => promise.flatMap((p) => (p.key.startsWith(prefix) ? [p.key.slice(2)] : []))
  const cardIds = [...new Set(promise.flatMap((p) => cardIdOfKey(p.key) ?? []))]
  const [quests, tasks, cards] = await Promise.all([database.quests.bulkGet(ids('q:')), database.tasks.bulkGet(ids('t:')), database.cards.bulkGet(cardIds)])
  const projects = await database.quests.bulkGet(cards.flatMap((c) => (c ? [c.questId] : [])))
  const goneBy = (x: { id: string; deletedAt?: string } | undefined, prefix: string) => (x?.deletedAt && isoToDayKey(x.deletedAt) <= key ? [`${prefix}${x.id}`] : [])
  const gone = new Set([...quests.flatMap((q) => goneBy(q, 'q:')), ...tasks.flatMap((t) => goneBy(t, 't:'))])
  // A stage is gone with its card or its project; a subtask also once it's been deleted from the card (subtasks
  // keep no deletion date, so that counts as gone for every day).
  const stageGone = (p: PromiseItem): boolean => {
    const id = cardIdOfKey(p.key)
    if (!id) return false
    const card = cards.find((c) => c?.id === id)
    if (!card || goneBy(card, '').length || goneBy(projects.find((q) => q?.id === card.questId), '').length) return true
    return p.key.startsWith('s:') && !card.subtasks.some((x) => `s:${id}:${x.id}` === p.key)
  }
  return promise.filter((p) => !gone.has(p.key) && !stageGone(p))
}

// "Not today": the prompt stays quiet for the rest of the day.
export async function skipPlan(key: string, now: Date = new Date(), database: MarbleDB = db): Promise<void> {
  await put(key, { slots: [], skipped: true }, now, database)
}

// Moves one planned slot (by slotKey) to a new time. Moving a time is normal, not a failure, so it's one tap and leaves
// no trace (the promise is what you'll do that day, not the minute).
export async function retimeSlot(key: string, slot: string, time: string, now: Date = new Date(), database: MarbleDB = db): Promise<void> {
  if (!isValidTime(time)) throw new QuestError('That isn’t a valid time.')
  const cur = await getPlan(key, database)
  if (!cur || !cur.slots.some((s) => slotKey(s) === slot)) return
  await put(key, { slots: sortSlots(cur.slots.map((s) => (slotKey(s) === slot ? { ...s, time } : s))) }, now, database)
}

// Takes one slot out of the plan. If it was promised, that breaks the promise.
export async function unplanSlot(key: string, slot: string, now: Date = new Date(), database: MarbleDB = db): Promise<void> {
  const cur = await getPlan(key, database)
  if (!cur || !cur.slots.some((s) => slotKey(s) === slot)) return
  await put(key, { slots: cur.slots.filter((s) => slotKey(s) !== slot) }, now, database)
}

// Gets a quest ready to be planned on day `key` (today or tomorrow) and returns the id to plan. A main or side quest
// due on another day has its due date moved to `key`; a missed one is redone ("Do it today", dated `key`) and the copy
// is planned. Anything else (due that day, undated, a daily quest, a project) is plannable as it is.
export async function bringToDay(id: string, key: string, now: Date = new Date(), database: MarbleDB = db): Promise<string> {
  const today = dayKey(now)
  const q = await database.quests.get(id)
  if (!q || q.deletedAt) throw new QuestError('One of those quests no longer exists.')
  if (q.category === 'dq' || isProject(q) || !q.dueDate || q.dueDate === key) return id
  const mine = (await database.questCompletions.where('questId').equals(id).toArray()).filter((c) => !c.deletedAt && isQuestCompletion(c))
  if (isMissed(q, mine, now)) return q.redoneAs ? bringToDay(q.redoneAs, key, now, database) : doItToday(id, now, database, key)
  if (q.dueDate >= today && !mine.length) await updateQuest(id, { dueDate: key }, now, database)
  return id
}

// Saves the plan for day `key` (today, or tomorrow the evening before), first bringing each picked quest to that day
// (see bringToDay). A quest due today that moves to tomorrow leaves today's plan too. Loose ends need nothing: their
// date is only a reminder. The day's note, if given, is saved with it.
export async function planDay(key: string, input: PlanSlot[] | PlanInput, now: Date = new Date(), database: MarbleDB = db): Promise<void> {
  const { slots, note } = toInput(input)
  const today = dayKey(now)
  if (key < today || key > addDaysToKey(today, 1)) throw new QuestError('Plan today or tomorrow.')
  cleanSlots(slots) // refuse a bad plan before moving anything
  const ready: PlanSlot[] = []
  const leftToday: string[] = []
  for (const s of slots) {
    if (!s.questId) {
      ready.push(s)
      continue
    }
    const before = await database.quests.get(s.questId)
    const id = await bringToDay(s.questId, key, now, database)
    if (key !== today && before?.dueDate === today && id === s.questId) leftToday.push(slotKey(s))
    ready.push({ ...s, questId: id })
  }
  await savePlan(key, { slots: ready, note }, now, database)
  for (const slot of leftToday) await unplanSlot(today, slot, now, database)
}
