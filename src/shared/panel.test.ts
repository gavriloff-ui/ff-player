import { describe, expect, it } from 'vitest'
import { buildPanelUrls } from './panel'

describe('buildPanelUrls', () => {
  it('sorts private LAN addresses first and skips loopback and link-local', () => {
    expect(
      buildPanelUrls(
        ['172.20.0.1', '192.168.1.10', '10.0.0.5', '127.0.0.1', '169.254.3.4', '192.168.1.10'],
        7575
      )
    ).toEqual([
      'http://192.168.1.10:7575',
      'http://10.0.0.5:7575',
      'http://172.20.0.1:7575'
    ])
  })

  it('falls back to localhost when there are no LAN addresses', () => {
    expect(buildPanelUrls([], 7575)).toEqual(['http://localhost:7575'])
    expect(buildPanelUrls(['127.0.0.1'], 8080)).toEqual(['http://localhost:8080'])
  })
})