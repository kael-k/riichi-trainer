import { analyzeDiscardSnapshot, type DiscardAnalysisSnapshot } from '../../core/discardAnalysis'

self.onmessage = (event: MessageEvent<{ id: number; snapshot: DiscardAnalysisSnapshot }>) => {
  const { id, snapshot } = event.data
  try {
    postMessage({ id, analysis: analyzeDiscardSnapshot(snapshot) })
  } catch (error) {
    postMessage({ id, error: String(error) })
  }
}
