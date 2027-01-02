// Offline bridge. Only the public position crosses the feature boundary.
const { createReadStream, createWriteStream, writeFileSync } = require('node:fs')
const { once } = require('node:events')
const { join } = require('node:path')
const { createInterface } = require('node:readline')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const { learnedFeatures, FEATURE_NAMES } = jiti('../src/core/learnedFeatures.ts')

async function encode(directory) {
  const source = createInterface({ input: createReadStream(join(directory, 'decisions.jsonl')) })
  const out = createWriteStream(join(directory, 'features.f32'))
  for await (const line of source) {
    const values = []
    for (const { p, masks, index, ready } of JSON.parse(line).rows) {
      const actions = learnedFeatures(p)
      if (actions.length !== masks.length || (actions[index].shanten === 0) !== Boolean(ready))
        throw new Error('Replay and trainer disagree on action set or tenpai')
      for (const [j, { tile, shanten, ukeire, safe, x }] of actions.entries()) {
        const forbid = safe.reduce((mask, blocked, i) => mask | (Number(blocked) << i), 0)
        if (
          tile !== p.legal[j] ||
          forbid & masks[j] ||
          x.length !== FEATURE_NAMES.length ||
          !x.every(Number.isFinite)
        )
          throw new Error('Invalid action, genbutsu conflict or malformed features')
        values.push(shanten, ukeire, forbid, ...x)
      }
    }
    if (!out.write(Buffer.from(Float32Array.from(values).buffer))) await once(out, 'drain')
  }
  out.end()
  await once(out, 'finish')
  writeFileSync(join(directory, 'columns.json'), JSON.stringify(FEATURE_NAMES))
}

encode(process.argv[2]).catch((err) => {
  console.error(err)
  process.exitCode = 1
})
