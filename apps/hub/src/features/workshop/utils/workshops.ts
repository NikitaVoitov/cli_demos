import { RUNNER, WORKSHOPS } from 'virtual:workshops'

/** A demo's workshop. There is none to offer until the runner has been packed. */
export const getWorkshop = (demoId: string) => (RUNNER.download ? WORKSHOPS.find((w) => w.id === demoId) : undefined)

export const hasWorkshop = (demoId: string) => getWorkshop(demoId) !== undefined
