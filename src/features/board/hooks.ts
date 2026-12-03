import { useLiveQuery } from 'dexie-react-hooks'
import { loadBoard, loadInProgress, loadProjects, loadStages, type BoardState, type InProgressItem, type ProjectSummary, type StageItem } from './repo'

export type { BoardState, InProgressItem, ProjectSummary, StageItem }

// undefined while loading; null when the quest is missing, deleted, or not a project.
export function useBoard(questId: string): BoardState | null | undefined {
  return useLiveQuery(() => loadBoard(questId), [questId])
}

// Live project quests (complete ones included). undefined while loading.
export function useProjects(): ProjectSummary[] | undefined {
  return useLiveQuery(() => loadProjects())
}

// Cards in a middle column of an open project's board. undefined while loading.
export function useInProgress(): InProgressItem[] | undefined {
  return useLiveQuery(() => loadInProgress())
}


// Every stage (board card) of every live project, for plans. undefined while loading.
export function useStages(): StageItem[] | undefined {
  return useLiveQuery(() => loadStages())
}
