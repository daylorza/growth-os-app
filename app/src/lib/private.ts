/**
 * Personal data for this browser session. Nothing private is bundled: the server reads it at request time
 * (local mode: the gitignored `private/` folder, see workspace.server.ts; endpoint mode: the Growth OS API)
 * and hands it to the client through props. A fresh clone has none and starts empty.
 */
import type { TikTokSnapshot } from './tiktok'
import type { AppState, FollowerSnapshot } from './types'

export interface PrivateData {
  workspace?: Partial<AppState>
  tiktok?: TikTokSnapshot
  masterPrompt?: string
  /** Dated readings kept as files next to the workspace. */
  snapshots?: FollowerSnapshot[]
  /** The fictional sample was asked for (GROWTH_OS_SAMPLE=1). */
  sample?: boolean
}

let data: PrivateData = {}

export const setPrivateData = (d: PrivateData) => {
  data = d
}

export const privateWorkspace = () => data.workspace
export const privateTikTok = () => data.tiktok
export const privateMasterPrompt = () => data.masterPrompt
export const hasPrivateWorkspace = () => !!data.workspace
export const privateSnapshots = () => data.snapshots ?? []
export const sampleMode = () => !!data.sample
