import { describe, expect, it } from 'vitest'
import { isNoise } from './noise.js'

const noise = [
  { title: 'test', description: 'test test asdf' },
  { title: 'asdf', description: 'asdfasdf' },
  { title: 'a', description: 'b' },
  { title: 'hello', description: '' },
  { title: 'testing', description: 'just testing this' },
]

const real = [
  {
    title: 'Deleted the wrong task while filtering',
    description: 'I filtered to Active and clicked delete but a different task disappeared.',
  },
  { title: 'Counter is wrong', description: 'Shows 3 left but there are only 2 unfinished tasks in my list.' },
  { title: 'App feels sluggish and confusing sometimes', description: 'Not sure how to describe it, sometimes things feel slow and I get lost.' },
]

describe('isNoise', () => {
  it.each(noise)('flags noise: $title', (t) => expect(isNoise(t)).toBe(true))
  it.each(real)('passes real reports: $title', (t) => expect(isNoise(t)).toBe(false))
})
