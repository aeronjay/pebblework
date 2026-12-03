import { describe, expect, it } from 'vitest'
import type { MarbleDB } from '../../db/db'
import { freshDb } from '../../test/db'
import { addCard, addSubtask, archiveProject, completeProject, deleteCard, deleteSubtask, loadBoard, loadStages, moveCard, toggleSubtask, updateCard } from '../board/repo'
import { nextCandidates } from '../next/model'
import { finishBy } from '../projects/model'
import { createQuest, deleteQuest } from '../quests/repo'
import { handledKeys, liveSlots, nextSlot, slotKey, slotView, stageCandidates } from './model'
import { getPlan, keptKeys, livePromise, planDay, savePlan } from './repo'

const now = new Date(2026, 10, 4, 8)
const KEY = '2026-11-04'
const TOMORROW = '2026-11-05'

async function project(d: MarbleDB, title = 'Website') {
  const id = await createQuest({ category: 'mq', title, isProject: true }, now, d)
  const [todo, doing, done] = (await loadBoard(id, d))!.columns.map((c) => c.id)
  return { id, todo, doing, done }
}

describe('stages in plans', () => {
  it('plans a whole stage or one subtask of it, promising each by its own title', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    const sub = await addSubtask(card, 'Hero copy', now, d)
    await savePlan(KEY, [{ cardId: card, time: '09:00' }, { cardId: card, subtaskId: sub, time: '10:00', ifThen: ' after lunch ' }], now, d)
    const plan = await getPlan(KEY, d)
    expect(plan?.slots).toEqual([
      { cardId: card, time: '09:00' },
      { cardId: card, subtaskId: sub, time: '10:00', ifThen: 'after lunch' },
    ])
    expect(plan?.promise).toEqual([
      { key: `c:${card}`, title: 'Landing page' },
      { key: `s:${card}:${sub}`, title: 'Hero copy' },
    ])
  })

  it('planDay passes stages through for today or tomorrow, leaving the card alone', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    await planDay(TOMORROW, [{ cardId: card, time: '09:00' }], now, d)
    expect((await getPlan(TOMORROW, d))?.slots).toEqual([{ cardId: card, time: '09:00' }])
    expect((await d.cards.get(card))?.columnId).toBe(p.todo)
  })

  it('refuses mixed slots, a subtask without its stage, and deleted stages or subtasks', async () => {
    const d = freshDb()
    const p = await project(d)
    const q = await createQuest({ category: 'dq', title: 'Walk' }, now, d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    const sub = await addSubtask(card, 'Hero copy', now, d)
    await expect(savePlan(KEY, [{ questId: q, cardId: card, time: '09:00' }], now, d)).rejects.toThrow()
    await expect(savePlan(KEY, [{ subtaskId: sub, time: '09:00' }], now, d)).rejects.toThrow()
    await expect(savePlan(KEY, [{ cardId: card, subtaskId: 'nope', time: '09:00' }], now, d)).rejects.toThrow()
    await expect(savePlan(KEY, [{ cardId: 'nope', time: '09:00' }], now, d)).rejects.toThrow()
    await deleteQuest(p.id, now, d)
    await expect(savePlan(KEY, [{ cardId: card, time: '09:00' }], now, d)).rejects.toThrow()
  })

  it('a stage is kept once it reaches its done column that day; a subtask once it is checked', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    const other = await addCard(p.id, p.todo, 'Pricing', now, d)
    const sub = await addSubtask(other, 'Table', now, d)
    await savePlan(KEY, [{ cardId: card, time: '09:00' }, { cardId: other, subtaskId: sub, time: '10:00' }], now, d)
    const promise = (await getPlan(KEY, d))!.promise!
    expect(await keptKeys(KEY, promise, d)).toEqual(new Set())
    const later = new Date(2026, 10, 4, 15)
    await moveCard(card, p.done, 0, later, d)
    await toggleSubtask(other, sub, true, later, d)
    expect(await keptKeys(KEY, promise, d)).toEqual(new Set([`c:${card}`, `s:${other}:${sub}`]))
  })

  it('deleting a planned stage or subtask takes it out of today’s and later plans, not breaking anything', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    const sub = await addSubtask(card, 'Hero copy', now, d)
    const other = await addCard(p.id, p.todo, 'Pricing', now, d)
    const keep = await addSubtask(other, 'Table', now, d)
    const gone = await addSubtask(other, 'Footnote', now, d)
    await savePlan(KEY, [{ cardId: card, time: '09:00' }, { cardId: other, subtaskId: gone, time: '10:00' }], now, d)
    await savePlan(TOMORROW, [{ cardId: card, subtaskId: sub, time: '09:00' }, { cardId: other, subtaskId: keep, time: '10:00' }], now, d)
    await deleteCard(card, now, d)
    await deleteSubtask(other, gone, now, d)
    expect((await getPlan(KEY, d))?.slots).toEqual([])
    expect((await getPlan(KEY, d))?.promise).toBeUndefined()
    expect((await getPlan(TOMORROW, d))?.slots).toEqual([{ cardId: other, subtaskId: keep, time: '10:00' }])
    expect((await getPlan(TOMORROW, d))?.promise).toEqual([{ key: `s:${other}:${keep}`, title: 'Table' }])
  })

  it('a past promise drops a stage whose card or project was deleted by that day', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    const promise = [{ key: `c:${card}`, title: 'Landing page' }]
    expect(await livePromise(KEY, promise, d)).toEqual(promise)
    await deleteQuest(p.id, new Date(2026, 10, 3, 8), d)
    expect(await livePromise(KEY, promise, d)).toEqual([])
  })
})

describe('stages as plans see them', () => {
  it('resolves slots to titles and done-ness; a deleted stage drops out', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    const sub = await addSubtask(card, 'Hero copy', now, d)
    await toggleSubtask(card, sub, true, now, d)
    const gone = await addCard(p.id, p.todo, 'Gone', now, d)
    await deleteCard(gone, now, d)
    const stages = await loadStages(d)
    const plan = { dayKey: KEY, slots: [{ cardId: card, time: '09:00' }, { cardId: card, subtaskId: sub, time: '10:00' }, { cardId: gone, time: '11:00' }], createdAt: '', updatedAt: '', deviceId: 'd' }
    const live = liveSlots(plan, [], [], stages)
    expect(live.map(slotKey)).toEqual([`c:${card}`, `s:${card}:${sub}`])
    expect(slotView(live[0], [], [], stages)).toMatchObject({ title: 'Landing page', done: false, questId: p.id })
    expect(slotView(live[1], [], [], stages)).toMatchObject({ title: 'Hero copy', done: true })
    expect(handledKeys([], [], stages)).toEqual(new Set([`s:${card}:${sub}`]))
    expect(nextSlot(live, [], [], stages)).toEqual(live[0])
  })

  it('offers open stages only, ones with a deadline first (soonest first)', async () => {
    const d = freshDb()
    const p = await project(d)
    await addCard(p.id, p.todo, 'A', now, d)
    const b = await addCard(p.id, p.doing, 'B', now, d)
    const c = await addCard(p.id, p.todo, 'C', now, d)
    await addCard(p.id, p.done, 'Done already', now, d)
    await updateCard(c, { deadline: '2026-11-06' }, now, d)
    await updateCard(b, { deadline: '2026-11-05' }, now, d)
    expect(stageCandidates(await loadStages(d)).map((s) => s.card.title)).toEqual(['B', 'C', 'A'])
    // A finished or archived project offers none.
    const q = await project(d, 'Old')
    await addCard(q.id, q.todo, 'Leftover', now, d)
    await completeProject(q.id, now, d)
    await archiveProject(q.id, now, d)
    expect(stageCandidates(await loadStages(d)).some((s) => s.card.title === 'Leftover')).toBe(false)
  })
})

describe('stage deadlines', () => {
  it('saves and clears a deadline, separate from the reminder', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    await updateCard(card, { deadline: '2026-11-07', dueDate: '2026-11-05' }, now, d)
    expect(await d.cards.get(card)).toMatchObject({ deadline: '2026-11-07', dueDate: '2026-11-05' })
    await updateCard(card, { deadline: null }, now, d)
    expect((await d.cards.get(card))?.deadline).toBeUndefined()
    expect((await d.cards.get(card))?.dueDate).toBe('2026-11-05')
    await expect(updateCard(card, { deadline: 'soon' }, now, d)).rejects.toThrow()
  })

  it('always says how much time is left', () => {
    expect(finishBy('2026-11-04', KEY, false)).toMatchObject({ label: 'Finish today', left: 'Today', tone: 'soon', days: 0 })
    expect(finishBy('2026-11-05', KEY, false)).toMatchObject({ label: 'Finish by tomorrow', left: '1 day left', tone: 'soon' })
    expect(finishBy('2026-11-10', KEY, false)).toMatchObject({ left: '6 days left', tone: 'calm' })
    expect(finishBy('2026-11-02', KEY, false)).toMatchObject({ left: '2 days late', tone: 'late', days: -2 })
    expect(finishBy('2026-11-02', KEY, true)).toBeUndefined()
    expect(finishBy(undefined, KEY, false)).toBeUndefined()
  })

  it('Next up brings a stage up as its deadline gets close, late ones right after main quests', async () => {
    const d = freshDb()
    const p = await project(d)
    const late = await addCard(p.id, p.todo, 'Late one', now, d)
    const soon = await addCard(p.id, p.todo, 'Soon one', now, d)
    const far = await addCard(p.id, p.todo, 'Far one', now, d)
    await updateCard(late, { deadline: '2026-11-03' }, now, d)
    await updateCard(soon, { deadline: '2026-11-06' }, now, d)
    await updateCard(far, { deadline: '2026-11-20' }, now, d)
    const stages = await loadStages(d)
    const picks = nextCandidates({ now: new Date(2026, 10, 4, 9), todayKey: KEY, items: [], slots: [], tasks: [], inProgress: [], stages })
    expect(picks.map((x) => [x.title, x.reason])).toEqual([
      ['Late one', 'Stage of Website, 1 day late'],
      ['Soon one', 'Stage of Website, 2 days left to finish'],
    ])
  })

  it('Next up names a planned subtask at its time, and waits for a stage planned later', async () => {
    const d = freshDb()
    const p = await project(d)
    const card = await addCard(p.id, p.todo, 'Landing page', now, d)
    const sub = await addSubtask(card, 'Hero copy', now, d)
    const later = await addCard(p.id, p.todo, 'Pricing', now, d)
    await updateCard(later, { deadline: KEY }, now, d)
    const stages = await loadStages(d)
    const slots = [{ cardId: card, subtaskId: sub, time: '09:00' }, { cardId: later, time: '15:00' }]
    const picks = nextCandidates({ now: new Date(2026, 10, 4, 9), todayKey: KEY, items: [], slots, tasks: [], inProgress: [], stages })
    expect(picks.map((x) => [x.key, x.title, x.reason])).toEqual([
      [`s:${card}:${sub}`, 'Hero copy', expect.stringContaining('Planned for')],
      [`c:${later}`, 'Pricing', expect.stringContaining('Planned for')],
    ])
    expect(picks[0]).toMatchObject({ kind: 'card', subtaskId: sub })
  })
})

describe('what I need to do', () => {
  it('a planned subtask first, then the nearest deadline, then started stages; each with its next step', async () => {
    const { stageFocus } = await import('../next/model')
    const d = freshDb()
    const p = await project(d)
    const started = await addCard(p.id, p.doing, 'Started', now, d)
    const due = await addCard(p.id, p.todo, 'Due soon', now, d)
    await updateCard(due, { deadline: '2026-11-06' }, now, d)
    const planned = await addCard(p.id, p.todo, 'Planned', now, d)
    const a = await addSubtask(planned, 'Step A', now, d)
    const b = await addSubtask(planned, 'Step B', now, d)
    await addCard(p.id, p.todo, 'Untouched', now, d)
    const first = await addSubtask(due, 'First step', now, d)
    const stages = await loadStages(d)
    const list = stageFocus({ todayKey: KEY, slots: [{ cardId: planned, subtaskId: b, time: '09:00' }], stages })
    expect(list.map((f) => [f.stage.card.title, f.next?.id])).toEqual([
      ['Planned', b],
      ['Due soon', first],
      ['Started', undefined],
    ])
    expect(list.map((f) => f.reason).slice(1)).toEqual(['Finish by Friday, 2 days left', 'Already started'])
    expect(a).toBeTruthy()
    expect(started).toBeTruthy()
  })
})
