import { describe, expect, it } from 'vitest'
import { phaseAt } from './prefs'

const at = (h: number, m = 0): Date => new Date(2026, 11, 17, h, m)

describe('phaseAt', () => {
  it('is day through the working day', () => {
    expect(phaseAt(at(7, 30))).toBe('day')
    expect(phaseAt(at(12))).toBe('day')
    expect(phaseAt(at(17, 29))).toBe('day')
  })
  it('is dusk in the evening and early morning', () => {
    expect(phaseAt(at(17, 30))).toBe('dusk')
    expect(phaseAt(at(19, 59))).toBe('dusk')
    expect(phaseAt(at(6))).toBe('dusk')
    expect(phaseAt(at(7, 29))).toBe('dusk')
  })
  it('is night from eight in the evening to six in the morning', () => {
    expect(phaseAt(at(20))).toBe('night')
    expect(phaseAt(at(0))).toBe('night')
    expect(phaseAt(at(5, 59))).toBe('night')
  })
})
