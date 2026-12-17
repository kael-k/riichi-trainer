import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { parseTenhou } from '../../core/tiles'
import '../i18n'
import { KitaKanControls, kitaKanVisible } from './KitaKanControls'

const props = {
  sanma: false,
  hand: parseTenhou('111m9s'),
  drawn: parseTenhou('1m')[0],
  melds: [{ kind: 'pon' as const, tiles: parseTenhou('999s') }],
  canAct: true,
  onKita: vi.fn(),
  onKan: vi.fn(),
  onKakan: vi.fn(),
}

describe('KitaKanControls', () => {
  it('offers ankan and kakan with one live tile left, but neither with an empty live wall', () => {
    const { rerender } = render(<KitaKanControls {...props} wallLeft={1} />)
    expect(kitaKanVisible({ ...props, wallLeft: 1 })).toBe(true)
    expect(screen.getAllByRole('button', { name: /Kan/ })).toHaveLength(2)

    rerender(<KitaKanControls {...props} wallLeft={0} />)
    expect(kitaKanVisible({ ...props, wallLeft: 0 })).toBe(false)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('does not apply the kan cutoff to an otherwise available sanma kita', () => {
    const sanma = { ...props, sanma: true, hand: parseTenhou('111m9s4z'), wallLeft: 0 }
    render(<KitaKanControls {...sanma} />)
    expect(kitaKanVisible(sanma)).toBe(true)
    expect(screen.queryAllByRole('button', { name: /Kan/ })).toHaveLength(0)
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
})
