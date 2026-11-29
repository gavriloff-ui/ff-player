import { describe, expect, it } from 'vitest'
import { parseM3uRadio } from './radio'

describe('parseM3uRadio', () => {
  it('extracts name, logo and group-title', () => {
    const content = `#EXTM3U
#EXTINF:-1 tvg-logo="https://cdn.example/europa.png" group-title="Electronic",Europa Plus
http://stream.example/europa.mp3
`
    const result = parseM3uRadio(content)

    expect(result.invalid).toBe(0)
    expect(result.stations).toEqual([
      {
        name: 'Europa Plus',
        url: 'http://stream.example/europa.mp3',
        logo: 'https://cdn.example/europa.png',
        genre: 'Electronic'
      }
    ])
  })

  it('supports #EXTGRP and single-quoted attributes', () => {
    const content = `#EXTINF:-1 tvg-logo='https://cdn.example/rock.png',Rock FM
#EXTGRP:Rock
http://stream.example/rock.mp3
`
    const result = parseM3uRadio(content)

    expect(result.invalid).toBe(0)
    expect(result.stations[0]).toMatchObject({ name: 'Rock FM', genre: 'Rock' })
  })

  it('falls back to the hostname when the title is empty', () => {
    const result = parseM3uRadio('#EXTINF:-1,\nhttps://radio.example/stream\n')

    expect(result.stations[0]).toMatchObject({
      name: 'radio.example',
      logo: null,
      genre: null
    })
  })

  it('counts invalid entries and entries without EXTINF', () => {
    const content = `#EXTINF:-1,No protocol
ftp://stream.example/radio
http://stream.example/orphan.mp3
#EXTINF:-1,Unfinished
`
    const result = parseM3uRadio(content)

    expect(result.stations).toHaveLength(0)
    expect(result.invalid).toBe(3)
  })
})