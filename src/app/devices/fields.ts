import type { FieldInput, FieldValues, Layout, WireField } from '@backend'
import { lightColors } from '@ui/framework/colorList'

/*
 * The values of a layout's fields as the forms and the checks before a Write read them: what a field holds, whether the board needs
 * one that nothing gives.
 */

/** An option of a `choice` / `enum` field as the descriptor gives it. */
export type FieldChoice = NonNullable<WireField['choices']>[number]

/** The value a choice gives the form: a string member by its label, a number by its value. */
export const choiceInput = (c: FieldChoice): FieldInput => (typeof c.value === 'string' ? c.label : Number(c.value))

/**
 * A field's value, else its default; an enum's default is the member's name in the descriptor, the value its member's number.
 * An on / off field (`control: switch`, two options) with neither is off, its first option: a switch has no third state.
 */
export const fieldValue = (field: WireField, values: FieldValues): FieldInput | undefined => {
  const value = values[field.id] ?? (field.default as FieldInput | undefined)
    ?? (field.control === 'switch' && field.choices?.length === 2 ? choiceInput(field.choices[0]!) : undefined)
  return typeof value === 'string' ? ((field.choices?.find((c) => c.name === value)?.value as FieldInput | undefined) ?? value) : value
}

/** A field the command or CREATE needs and nothing gives: no value, no default, not optional (or optional but named in
 *  `required`: a controller's pins while it has none), or a list of colours with none in it. The form paints it red, a Write is refused (`deviceProblems`). */
export const isMissing = (field: WireField, values: FieldValues, required?: ReadonlySet<string>): boolean => {
  if (field.optional && !required?.has(field.id)) return false
  const v = fieldValue(field, values)
  if (v === undefined || v === null) return true
  return Array.isArray(v) && (v.some((x) => x === null) || (field.type === 'color' && lightColors(v as number[]).length === 0))
}

/** Whether a field is active given sibling values and its descriptor `enabled_when` guard. */
export const isFieldEnabled = (field: WireField, values: FieldValues, layout: Layout): boolean => {
  if (!field.enabledWhen) return true
  return Object.entries(field.enabledWhen).every(([key, expected]) => {
    const other = layout.fields.find((f) => f.id === key)
    const current = other ? fieldValue(other, values) : values[key]
    const allowed = Array.isArray(expected) ? expected : [expected]
    return allowed.some((want) => current === want || (other?.choices?.find((c) => c.name === want || c.label === want)?.value === current))
  })
}
