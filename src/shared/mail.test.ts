import { describe, expect, it } from 'vitest'
import { joinRecipients, splitRecipients } from './mail'

describe('splitRecipients', () => {
  it('accepts several addresses separated by commas or spaces', () => {
    expect(splitRecipients('owner@example.ru, manager@example.ru')).toEqual([
      'owner@example.ru',
      'manager@example.ru'
    ])
    expect(splitRecipients(' a@example.ru;b@example.ru  c@example.ru ')).toEqual([
      'a@example.ru',
      'b@example.ru',
      'c@example.ru'
    ])
  })

  it('accepts a bare address list pasted from a mail client', () => {
    expect(splitRecipients('"Иван" <ivan@example.ru>, Петр <petr@example.ru>')).toEqual([
      'ivan@example.ru',
      'petr@example.ru'
    ])
  })

  it('drops empty entries and invalid addresses', () => {
    expect(splitRecipients(',, foo, a@example.ru,,')).toEqual(['a@example.ru'])
    expect(splitRecipients('')).toEqual([])
  })
})

describe('joinRecipients', () => {
  it('stores a normalized comma separated list', () => {
    expect(joinRecipients(['b@example.ru', ' a@example.ru ', 'b@example.ru'])).toBe(
      'b@example.ru, a@example.ru'
    )
  })
})
