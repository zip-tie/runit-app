import type { ButtonHTMLAttributes, ReactNode } from 'react'

/**
 * An icon of the shell's toolbars, which style their own buttons (`Layout.css`). `help`: its note in the help mode;
 * `selected`: what it opens or turns on is on; `pressed`: the same for a screen reader, on a toggle.
 */
export function ToolbarButton({ label, help, selected = false, pressed, className = '', children, ...rest }:
Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'aria-pressed'> & {
  label: string
  help?: string
  selected?: boolean
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <button // ui-raw: the shell's toolbars style their own buttons
      type="button" className={`${className} ${selected ? 'selected' : ''}`.trim() || undefined} aria-label={label} aria-pressed={pressed} data-help={help} {...rest}>
      {children}
    </button>
  )
}
