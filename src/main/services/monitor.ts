import { execFile } from 'node:child_process'
import { logger } from './logger'

let lastPower: boolean | null = null

/**
 * Turns the physical monitor off/on through the Windows broadcast message.
 * A monitor put to sleep this way wakes on normal user input as well.
 */
export function setMonitorPower(on: boolean): void {
  if (process.platform !== 'win32') {
    return
  }
  if (lastPower === on) {
    return
  }
  lastPower = on

  const flag = on ? -1 : 2
  const script = [
    'Add-Type -Namespace Win32 -Name Power -MemberDefinition ' +
      "'[DllImport(\"user32.dll\")] public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);';",
    `[Win32.Power]::SendMessage([IntPtr]0xffff, 0x0112, [IntPtr]0xF170, [IntPtr]${flag}) | Out-Null`
  ].join(' ')

  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
    { windowsHide: true },
    (error) => {
      if (error) {
        logger().warn({ error }, 'failed to change monitor power state')
      }
    }
  )
}
