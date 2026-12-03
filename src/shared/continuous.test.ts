import { describe, expect, it } from 'vitest'
import { continuousQueue, pickContinuousCampaign } from './continuous'

function campaign(id: string, items: Array<{ asset: { id: string }; repeats: number }>, enabled = true) {
  return {
    id,
    name: id,
    enabled,
    priority: 0,
    weight: 1,
    items: items.map((item, index) => ({
      assetId: item.asset.id,
      asset: { id: item.asset.id, name: item.asset.id },
      sortOrder: index,
      repeats: item.repeats
    }))
  } as never
}

describe('continuousQueue', () => {
  it('flattens the block in order and respects repeats', () => {
    const list = [campaign('a', [{ asset: { id: 'x' }, repeats: 2 }, { asset: { id: 'y' }, repeats: 1 }])]
    expect(continuousQueue(list)).toEqual([
      { assetId: 'x', campaignId: 'a' },
      { assetId: 'x', campaignId: 'a' },
      { assetId: 'y', campaignId: 'a' }
    ])
  })

  it('ignores disabled campaigns and campaigns without clips', () => {
    const list = [
      campaign('off', [{ asset: { id: 'a' }, repeats: 1 }], false),
      campaign('empty', []),
      campaign('on', [{ asset: { id: 'b' }, repeats: 1 }])
    ]
    expect(continuousQueue(list)).toEqual([{ assetId: 'b', campaignId: 'on' }])
  })
})

describe('pickContinuousCampaign', () => {
  it('uses the chosen campaign when it is usable', () => {
    const list = [
      campaign('a', [{ asset: { id: 'x' }, repeats: 1 }]),
      campaign('b', [{ asset: { id: 'y' }, repeats: 1 }])
    ]
    expect(pickContinuousCampaign(list, 'b')?.id).toBe('b')
  })

  it('falls back to any usable campaign when the chosen one is missing', () => {
    const list = [campaign('a', [{ asset: { id: 'x' }, repeats: 1 }])]
    expect(pickContinuousCampaign(list, 'gone')?.id).toBe('a')
    expect(pickContinuousCampaign([], null)).toBeNull()
  })
})
