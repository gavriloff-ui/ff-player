const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/

function addressScore(address: string): number {
  if (address.startsWith('192.168.')) return 0
  if (address.startsWith('10.')) return 1
  if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(address)) return 2
  return 3
}

/**
 * Builds panel URLs for the screen's LAN addresses. Private ranges are listed
 * first so the address most likely to work from a phone comes first.
 */
export function buildPanelUrls(addresses: Iterable<string>, port: number): string[] {
  const unique = [...new Set(addresses)].filter(
    (address) =>
      IPV4.test(address) &&
      !address.startsWith('127.') &&
      !address.startsWith('169.254.') &&
      address !== '0.0.0.0'
  )

  unique.sort((left, right) => addressScore(left) - addressScore(right) || left.localeCompare(right))

  if (unique.length === 0) {
    return [`http://localhost:${port}`]
  }

  return unique.map((address) => `http://${address}:${port}`)
}