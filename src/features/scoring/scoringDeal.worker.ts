import { findScoringDeal } from './scoringDeal'

self.onmessage = async (event: MessageEvent<Parameters<typeof findScoringDeal>[0]>) => {
  try {
    postMessage({ deal: await findScoringDeal(event.data) })
  } catch (error) {
    postMessage({ error: String(error) })
  }
}
