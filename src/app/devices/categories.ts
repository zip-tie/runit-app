import workspaceSpec from '../ui-specs/workspace.json'

const LABELS: Readonly<Record<string, string>> = workspaceSpec.deviceCategories

/** The heading of a category of device types (a descriptor's `category`). */
export const categoryLabel = (key: string): string => LABELS[key] ?? `${key.charAt(0).toUpperCase()}${key.slice(1)}`
