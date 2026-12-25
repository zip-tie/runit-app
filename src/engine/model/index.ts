export { hasErrors } from './program/diagnostics'
export type { Diagnostic } from './program/diagnostics'
export { layoutVariables } from './variables/layout'
export type { VariableLayout } from './variables/layout'
export {
  appendStep,
  cutSteps,
  dimensionsOf,
  draftForVariable,
  draftOf,
  EMPTY_DRAFT,
  formatDraft,
  inspectDraft,
  nextSteps,
  parseDraft,
  positionOptions,
  replaceStep,
  rootOptions,
  parseSteps,
  setRoot,
  shapeText,
  toPath,
} from './paths/pathBuilder'
export type { ChildOption, DraftProblem, DraftStep, DraftView, NextSteps, PathDraft, PositionOption, RootOption } from './paths/pathBuilder'
export { childrenOf, formatPath, formatSteps, resolvePath } from './paths/paths'
export type { ObjectPath, PathStep, Resolution, Target } from './paths/paths'
export { concretePins } from './program/pins'
export { pointerInput, pointerTarget, resolvePointer, sourceReads, sourceTarget } from './program/pointers'
export { standInOf } from './program/standIn'
export type { StandIn } from './program/standIn'
export type { PointerContext, Pointed, SourceReads } from './program/pointers'
export type { ConcretePin, ConcretePins } from './program/pins'
export * from './program/textTemplate'
export { CASES_EDITOR, casesOf, caseText, resizeCases } from './program/cases'
export type { CaseValue } from './program/cases'
export { blockTitle, newBlock } from './program/program'
export type { BlockInstance, FieldValue, Project, Source, Target as OutputTarget } from './program/program'
export {
  addVariable,
  checkVariables,
  findVariable,
  flattenVariables,
  locate,
  moveVariable,
  removeVariable,
  updateVariable,
  VALUE_TYPES,
} from './variables/variables'
export type { FolderVariable, Location, ReferenceVariable, ValueType, ValueVariable, Variable, VariableProblem } from './variables/variables'
