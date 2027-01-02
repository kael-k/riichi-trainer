import { inspectPilot, meanRank, type Goal } from './specialist'
import specialists from './pilot/specialists/specialists.json'
import { createMatch } from '../src/core/match'
import { beginTurn, createRound, playRound, seatView, type RoundOptions } from '../src/core/round'
import { HONOR, tileCode, type ParsedTile } from '../src/core/tiles'
import model from './pilot/model.json'

type Action = NonNullable<ReturnType<typeof inspectPilot>>['actions'][number]
type View = ReturnType<typeof seatView>
const get = (id: string) => document.getElementById(id)!
const selector = get('model') as HTMLSelectElement
const seed = get('seed') as HTMLInputElement
const stage = get('stage') as HTMLSelectElement
const order = get('order') as HTMLSelectElement
const winds = ['East', 'South', 'West', 'North']
const sprite = new URL('../src/assets/tiles/sprite.svg', import.meta.url).href
const points = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const signed = new Intl.NumberFormat('en', { maximumFractionDigits: 0, signDisplay: 'exceptZero' })
const amount = (value: number | null) => (value === null ? '—' : points.format(value))
const pct = (v: number) => (v > 0 && v < 0.0005 ? '<0.1%' : (v * 100).toFixed(1) + '%')
const variant = (t: ParsedTile) => (t.red ? 34 + Math.floor(t.id / 9) : t.id)
const code = (t: number) => (t < 34 ? tileCode(t) : tileCode(4 + 9 * (t - 34), true))

function element<K extends keyof HTMLElementTagNameMap>(tag: K, label = '') {
  const node = document.createElement(tag)
  node.textContent = label
  return node
}

function face(tile: number) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 300 400')
  svg.setAttribute('aria-label', code(tile))
  svg.setAttribute('role', 'img')
  for (const symbol of ['front', code(tile)]) {
    const use = document.createElementNS(ns, 'use')
    use.setAttribute('href', sprite + '#tile-' + symbol)
    svg.append(use)
  }
  return svg
}

function tileButton(tile: number) {
  const button = element('button')
  button.type = 'button'
  button.dataset.tile = String(tile)
  button.setAttribute('aria-label', 'Inspect discard ' + code(tile))
  button.append(face(tile), element('span', code(tile)))
  return button
}

// Native efficiency seats generate a position. Only the active SeatView
// crosses the predictor boundary. The seed and unseen wall are never features.
function position(key: string, discards: number) {
  const options: RoundOptions = {
    sanma: false,
    aka: true,
    calls: true,
    wins: true,
    riichi: true,
    calledKan: true,
    noKuikae: true,
    format: 'hanchan',
    match: createMatch(false),
  }
  const state = discards
    ? playRound(key, 4, options, (_, s) => s.discards.length >= discards).state
    : createRound([], 4, options, key)
  if (!state.players[state.seat].drawn) beginTurn(state, options)
  if (state.ended || state.claim) return null
  const view = seatView(state, options, state.seat)
  return view.riichi ? null : view
}

function board(view: View, actions: Action[]) {
  const wind = view.seatWind - HONOR
  get('seat').textContent = 'East 1 · ' + winds[wind] + ' seat'
  get('indicators').replaceChildren(
    'Dora indicator',
    ...view.doraIndicators.map((t) => face(variant(t))),
  )
  const held = get('hand')
  held.replaceChildren()
  for (const [i, tile] of view.concealed.entries()) {
    const t = variant(tile)
    const button = tileButton(t)
    button.disabled = !actions.some((a) => a.tile === t)
    if (view.drawn && i === view.concealed.length - 1) button.className = 'drawn'
    held.append(button)
  }
  for (const meld of view.melds) {
    const group = element('span')
    group.className = 'meld'
    group.setAttribute('aria-label', meld.kind)
    group.append(...meld.tiles.map((t) => face(variant(t))))
    held.append(group)
  }
  const threats = view.players.flatMap((p, i) => (p.riichi ? [winds[i]] : []))
  get('boardInfo').textContent =
    view.wallLeft +
    ' left in wall · ' +
    (threats.length ? threats.join(' & ') + ' in riichi' : 'No riichi')
  const table = get('public')
  table.replaceChildren()
  for (const [i, player] of view.players.entries()) {
    const entry = element('div')
    const discards = (view.discardHistory ?? []).filter((d) => d.seat === i)
    entry.append(
      element(
        'strong',
        winds[i] + (i === view.seat ? ' (you)' : '') + ' · ' + points.format(view.match.points[i]),
      ),
      element('span', 'Discards ' + (discards.map((d) => code(variant(d.tile))).join(' ') || '—')),
    )
    for (const meld of player.melds)
      entry.append(
        element('span', meld.kind + ' ' + meld.tiles.map((t) => code(variant(t))).join(' ')),
      )
    table.append(entry)
  }
}

function numbers(id: string, values: [string, string][]) {
  get(id).replaceChildren(
    ...values.map(([label, value]) => {
      const item = element('div')
      item.append(element('dt', label), element('dd', value))
      return item
    }),
  )
}

function details(view: View, action: Action) {
  const title = element('h2', 'Discard ' + code(action.tile))
  title.id = 'selected'
  const text = element('div')
  text.append(
    title,
    element(
      'p',
      (action.shanten ? action.shanten + ' shanten' : 'Tenpai') + ' · ' + action.ukeire + ' ukeire',
    ),
  )
  get('choice').replaceChildren(face(action.tile), text)
  numbers('overview', [
    ['Policy', pct(action.policy)],
    ['Net points', signed.format(action.net)],
    ['Mean rank', meanRank(action.placement).toFixed(3)],
    [
      selector.value === 'avoid-last'
        ? 'Avoid fourth'
        : selector.value === 'play-for-first'
          ? 'Finish first'
          : 'Utility',
      selector.value === 'balanced' ? action.utility.toFixed(3) : pct(action.utility),
    ],
  ])
  get('placement').replaceChildren(
    ...action.placement.map((probability, i) => {
      const row = element('div')
      const track = element('span')
      const bar = element('span')
      bar.style.width = probability * 100 + '%'
      track.append(bar)
      row.append(['1st', '2nd', '3rd', '4th'][i], track, element('strong', pct(probability)))
      return row
    }),
  )
  numbers('offense', [
    ['Ready in 2', pct(action.speed)],
    ['Hand win', pct(action.win)],
    ['Gain if won', amount(action.winGain)],
  ])
  get('defense').replaceChildren(
    ...[...action.opponents, action].map((risk, i) => {
      const tr = element('tr')
      const seat = (view.seat + i + 1) % 4
      const name = i === 3 ? 'Table' : winds[seat]
      tr.append(
        element('th', name),
        element('td', pct(risk.eligible)),
        element('td', pct(risk.dealIn)),
        element('td', amount(risk.loss)),
      )
      return tr
    }),
  )
}

function compare(view: View, actions: Action[]) {
  let selected = actions.reduce((a, b) => (a.policy >= b.policy ? a : b))
  const rows = get('rows')
  function choose(action: Action, reveal = false) {
    selected = action
    for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-tile]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.tile) === action.tile))
    }
    details(view, action)
    if (reveal && window.matchMedia('(max-width: 930px)').matches) {
      get('detail').focus({ preventScroll: true })
      get('detail').scrollIntoView({ block: 'start' })
    }
  }
  function sort() {
    const key = order.value as
      'meanRank' | 'policy' | 'utility' | 'net' | 'speed' | 'win' | 'dealIn'
    const sign = key === 'dealIn' ? 1 : -1
    const sorted = [...actions].sort(
      (a, b) =>
        (key === 'meanRank'
          ? meanRank(a.placement) - meanRank(b.placement)
          : sign * (a[key] - b[key])) || a.tile - b.tile,
    )
    rows.replaceChildren(
      ...sorted.map((action) => {
        const row = element('tr')
        const tile = element('th')
        tile.append(tileButton(action.tile))
        const ready = element('td', pct(action.speed))
        const net = element('td', signed.format(action.net))
        ready.className = net.className = 'wide'
        row.append(
          tile,
          element('td', pct(action.policy)),
          ready,
          element('td', pct(action.win)),
          element('td', pct(action.dealIn)),
          net,
          element('td', meanRank(action.placement).toFixed(3)),
        )
        row.onclick = () => choose(action, true)
        return row
      }),
    )
    choose(selected)
  }
  for (const button of get('hand').querySelectorAll('button')) {
    const action = actions.find((a) => a.tile === Number(button.dataset.tile))
    if (action) button.onclick = () => choose(action, true)
  }
  get('count').textContent = String(actions.length)
  order.onchange = sort
  sort()
}

function deal() {
  const notice = get('notice')
  get('workspace').hidden = true
  notice.hidden = false
  const key = seed.value.trim()
  if (!key) {
    notice.textContent = 'Enter a seed or use the dice to deal a hand.'
    return
  }
  let view = position(key, Number(stage.value))
  const fallback = !view && stage.value !== '0'
  if (fallback) view = position(key, 0)
  if (!view) {
    notice.textContent = 'No free discard for this deal. Try a different seed.'
    return
  }
  const result = inspectPilot(view, model, specialists, selector.value as Goal)
  if (!result?.actions.length) {
    notice.textContent = 'This position or model file is unsupported. Check the pilot version.'
    return
  }
  notice.textContent = fallback
    ? 'The requested turn ended or was locked. Showing this seed’s opening discard.'
    : ''
  notice.hidden = !fallback
  get('credit').textContent = result.credit
  board(view, result.actions)
  compare(view, result.actions)
  get('workspace').hidden = false
}

selector.onchange = deal
get('controls').onsubmit = (event) => {
  event.preventDefault()
  deal()
}
get('shuffle').onclick = () => {
  seed.value = 'bamboo-' + Math.floor(Math.random() * 1000000)
  deal()
}
deal()
