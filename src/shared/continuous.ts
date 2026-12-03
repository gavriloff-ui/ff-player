import type { CampaignWithRelations } from './types'

export interface ContinuousPlay {
  assetId: string
  campaignId: string
}

function clipCount(campaign: CampaignWithRelations): number {
  return campaign.items.length > 0 ? campaign.items.length : campaign.asset ? 1 : 0
}

function usable(campaigns: CampaignWithRelations[]): CampaignWithRelations[] {
  return campaigns.filter((campaign) => campaign.enabled && clipCount(campaign) > 0)
}

/**
 * The campaign used for continuous playback: the chosen one when it is
 * usable, otherwise any enabled campaign with clips.
 */
export function pickContinuousCampaign(
  campaigns: CampaignWithRelations[],
  campaignId: string | null
): CampaignWithRelations | null {
  const available = usable(campaigns)
  if (!campaignId) {
    return available[0] ?? null
  }
  return available.find((campaign) => campaign.id === campaignId) ?? available[0] ?? null
}

/** Orders the clips of a campaign for back-to-back playback. */
export function continuousQueue(
  campaigns: CampaignWithRelations[],
  campaignId: string | null = null
): Array<{ assetId: string; campaignId: string }> {
  const chosen = pickContinuousCampaign(campaigns, campaignId)
  if (!chosen) {
    return []
  }

  if (chosen.items.length > 0) {
    return chosen.items.flatMap((item) =>
      Array.from({ length: Math.max(1, item.repeats) }, () => ({
        assetId: item.asset.id,
        campaignId: chosen.id
      }))
    )
  }

  return [{ assetId: chosen.asset.id, campaignId: chosen.id }]
}
