const ADDRESS = /[^\s,;<>"]+@[^\s,;<>"]+\.[^\s,;<>"]+/

/**
 * Parses a recipient list typed or pasted by the operator. Accepts plain
 * addresses separated by commas, semicolons or spaces, as well as the
 * "Имя <mail@example.ru>" form copied from a mail client. Duplicates are
 * dropped, order is preserved.
 */
export function splitRecipients(value: string): string[] {
  const found: string[] = []
  for (const match of value.matchAll(new RegExp(ADDRESS, 'g'))) {
    const address = match[0]
    if (!found.includes(address)) {
      found.push(address)
    }
  }
  return found
}

/** Normalizes the recipient list for storage: comma separated, deduplicated. */
export function joinRecipients(list: string[]): string {
  return splitRecipients(list.join(', ')).join(', ')
}
