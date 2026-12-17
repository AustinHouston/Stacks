import { describe, expect, it } from 'vitest'
import { cleanText, quote } from './copy'

describe('cleanText', () => {
  it('joins hyphenated line breaks', () => {
    expect(cleanText('the detec-\ntor counts')).toBe('the detector counts')
  })
  it('keeps a hyphen before a capital or a number', () => {
    expect(cleanText('Monte-\nCarlo and Timepix-\n4')).toBe('Monte-Carlo and Timepix-4')
  })
  it('joins wrapped lines into one paragraph and keeps blank-line breaks', () => {
    expect(cleanText('one line\nnext line\n\nnew  para')).toBe('one line next line\n\nnew para')
  })
  it('fixes ligatures', () => {
    expect(cleanText('ﬁrst ﬂow eﬀect eﬃcient baﬄe')).toBe('first flow effect efficient baffle')
  })
})

describe('quote', () => {
  it('cites author, year and page', () => {
    expect(quote('Attention is all\nyou need', { authors: [{ family: 'Vaswani' }], year: 2017 }, 4)).toBe('“Attention is all you need” (Vaswani 2017, p. 4)')
  })
})
