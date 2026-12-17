import { describe, expect, it } from 'vitest'
import { cleanText, quote, wordEnd, wordStart } from './copy'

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

describe('word snapping', () => {
  const t = 'the detector counts'
  it('moves a start inside a word back to its first letter', () => {
    expect(wordStart(t, t.indexOf('tector'))).toBe(t.indexOf('detector'))
  })
  it('moves an end inside a word on to its last letter', () => {
    expect(wordEnd(t, t.indexOf('ector'))).toBe(t.indexOf(' counts'))
  })
  it('leaves boundaries that already fall between words', () => {
    expect(wordStart(t, 4)).toBe(4)
    expect(wordStart(t, 3)).toBe(3) // on the space
    expect(wordEnd(t, 3)).toBe(3)
    expect(wordEnd(t, t.length)).toBe(t.length)
    expect(wordStart(t, 0)).toBe(0)
  })
  it("keeps apostrophes and decimal points inside words, but not hyphens", () => {
    expect(wordStart("we don't know", 7)).toBe(3) // from the t of don't
    expect(wordEnd("we don't know", 5)).toBe(8)
    expect(wordEnd('a gain of 3.14 here', 11)).toBe(14)
    expect(wordStart('Monte-Carlo', 8)).toBe(6)
  })
  it('treats ligatures and accented letters as letters', () => {
    expect(wordStart('the ﬁeld', 6)).toBe(4)
    expect(wordEnd('café au lait', 2)).toBe(4)
  })
})
