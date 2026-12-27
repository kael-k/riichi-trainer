import { analyzeDiscardSnapshot, type DiscardAnalysisSnapshot } from '../../core/discardAnalysis'

self.onmessage = (
  event: MessageEvent<{
    id: number
    snapshot: DiscardAnalysisSnapshot
    includeMatchPush?: boolean
  }>,
) => {
  const { id, snapshot, includeMatchPush } = event.data
  try {
    postMessage({ id, analysis: analyzeDiscardSnapshot(snapshot, includeMatchPush) })
  } catch (error) {
    postMessage({ id, error: String(error) })
  }
}
