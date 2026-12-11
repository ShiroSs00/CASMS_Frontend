import { createContext, useContext } from 'react'

export type FieldAccessibilityContext = {
  htmlFor: string
  labelId: string
  hintId?: string
  errorId?: string
  describedBy?: string
  invalid: boolean
  required: boolean
}

export const FieldContext = createContext<FieldAccessibilityContext | null>(null)

export function useFieldContext(): FieldAccessibilityContext | null {
  return useContext(FieldContext)
}
