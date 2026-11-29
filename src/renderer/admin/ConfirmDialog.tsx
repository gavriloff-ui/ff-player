import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { buttonClass, dangerSolidButtonClass, ghostButtonClass } from './ui'

export interface ConfirmOptions {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

interface ConfirmState {
  options: ConfirmOptions
  resolve: (value: boolean) => void
}

interface ConfirmDialogProps {
  options: ConfirmOptions
  onConfirm: () => void
  onCancel: () => void
}

/**
 * In-app confirmation dialog. Native window.confirm is unreliable in embedded
 * browsers and kiosk shells (it can silently return false), so destructive
 * actions wait on this modal instead.
 */
export function ConfirmDialog({ options, onConfirm, onCancel }: ConfirmDialogProps): ReactElement {
  useEffect(() => {
    function handleKey(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        onCancel()
      }
    }

    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={options.title ?? 'Подтверждение'}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl"
      >
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-white">{options.title ?? 'Подтверждение'}</h2>
          <p className="text-sm text-slate-400">{options.message}</p>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghostButtonClass} onClick={onCancel}>
            {options.cancelLabel ?? 'Отмена'}
          </button>
          <button
            type="button"
            className={options.danger === false ? buttonClass : dangerSolidButtonClass}
            onClick={onConfirm}
            autoFocus
          >
            {options.confirmLabel ?? 'Подтвердить'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function useConfirm(): {
  confirm: (options: ConfirmOptions) => Promise<boolean>
  dialog: ReactElement | null
} {
  const [state, setState] = useState<ConfirmState | null>(null)
  const active = useRef<ConfirmState | null>(null)

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        const next: ConfirmState = { options, resolve }
        active.current = next
        setState(next)
      }),
    []
  )

  const finish = useCallback((value: boolean) => {
    const current = active.current
    if (!current) {
      return
    }
    active.current = null
    setState(null)
    current.resolve(value)
  }, [])

  const dialog = state ? (
    <ConfirmDialog
      options={state.options}
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    />
  ) : null

  return { confirm, dialog }
}