import { networkInterfaces } from 'node:os'
import type { PanelInfo } from '../../shared/types'
import { buildPanelUrls } from '../../shared/panel'
import { getSettings } from './settings'

// Virtual adapters (Docker, WSL, VPN tunnels) rarely accept connections from
// other devices on the LAN, so they are not offered as panel addresses.
const IGNORED_INTERFACE =
  /^(?:docker|br-|veth|virbr|vmnet|vboxnet|utun|tun\d*|tap\d*|vEthernet \(WSL)/i

export function getPanelInfo(): PanelInfo {
  const port = getSettings().panelPort
  const addresses: string[] = []

  for (const [name, entries] of Object.entries(networkInterfaces())) {
    if (IGNORED_INTERFACE.test(name)) continue
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      addresses.push(entry.address)
    }
  }

  return { port, urls: buildPanelUrls(addresses, port) }
}
