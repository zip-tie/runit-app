# UI components, fields and layout blocks (`runit-app`)

What the app's screens are built from, where each piece is, and what is still duplicated.

## 1. Shared parts

### 1.1 Fields (`src/ui/components/`)

| Component | File | For |
| --- | --- | --- |
| `TextField` | `FormField/FormField.tsx` | A string |
| `NumberField` | `FormField/NumberField.tsx` | An integer or a decimal (`min`, `max`, `step`, `integer`, `onCommit`) |
| `HexField` | `FormField/HexField.tsx` | An integer written in hex (`0x…`) |
| `Slider` | `Slider/Slider.tsx` | A number in a range (`min`, `max`, `step`, `format`) |
| `Switch` | `Switch/Switch.tsx` | On or off (`boolean`, or a two-way `control: switch`) |
| `ToggleChip` | `Button/Button.tsx` | An on/off chip: a filter, one bit of a set |
| `ChoiceField` | `ChoiceField/ChoiceField.tsx` | A choice from a list, with search, groups and descriptions |
| `ListableField` | `ListableField/ListableField.tsx` | The dropdown under `ChoiceField` |
| `SelectField` | `FormField/FormField.tsx` | A native `<select>`; no screen uses it |
| `SegmentedSwitch` | `SegmentedSwitch/SegmentedSwitch.tsx` | A choice of a few, side by side |
| `ColorField` | `ColorField/ColorField.tsx` | A colour `#rrggbb`: a wheel and swatches |
| `EditableField` | `EditableField/EditableField.tsx` | Text that is edited in place after a click |
| `InlineRename` | `InlineRename/InlineRename.tsx` | A name edited in a tree |
| `LinkPicker` | `LinkPicker/LinkPicker.tsx` | A grouped, searchable picker of a reference or a source |
| `PaletteSearch` | `PaletteSearch/PaletteSearch.tsx` | The search of a palette or a list |

### 1.2 Containers and navigation

| Component | File (`src/ui/`) | For |
| --- | --- | --- |
| `WorkspaceShell`, `ExplorerPanel`, `MainScreen`, `DetailsPanel`, `ResizeHandle`, `PanelToggle` | `layout/WorkspaceLayout.tsx` | The window's three columns, with panels that resize |
| `PageShell`, `ActionRow`, `DisclosureSection`, `ScreenNote` | `components/PageShell/PageShell.tsx` | A page, its rows of actions, folding sections, notes |
| `Card`, `CardStack` | `components/Card/Card.tsx` | A section with a title, help and actions; a stack of them |
| `FormGrid`, `FormRow` | `components/FormField/FormRow.tsx` | Label, control and description in two columns |
| `PanelHeader` | `components/PanelHeader/PanelHeader.tsx` | The head of a panel, with its actions |
| `PaletteSectionHeader` | `components/PaletteSectionHeader/PaletteSectionHeader.tsx` | The head of a folding section of a palette or a tree |
| `TreeSlab`, `TreeChildren`, `TreeDisclosure`, `TreeAction` | `components/TreeSlab/TreeSlab.tsx` | A row of a tree with an icon, badges and actions |
| `Dialog` | `components/Dialog/Dialog.tsx` | A modal window |
| `OptionMenu`, `MenuOption` | `components/OptionMenu/OptionMenu.tsx` | A menu |
| `ZoomBar` | `canvas/ZoomBar.tsx` | The zoom of a canvas; pan and zoom are hooks beside it |

### 1.3 Values, states and errors (`src/ui/components/`)

| Component | File | For |
| --- | --- | --- |
| `BindField` | `BindField/BindField.tsx` | A key or an input that does something: a press waits for another, a cross takes it off |
| `Button` | `Button/Button.tsx` | A button (`default`, `primary`, `danger`, sizes) |
| `Badge` | `Badge/Badge.tsx` | A state or a count |
| `DeviceTile` | `DeviceTile/DeviceTile.tsx` | The icon of a device or a bus |
| `TypeBadge`, `TypeLead` | `TypeBadge/TypeBadge.tsx` | A data type of the VM |
| `RefPill` | `ReferenceField/ReferenceField.tsx` | A reference: a device, a pin, a variable |
| `Sparkline` | `Sparkline/Sparkline.tsx` | A small live trend |
| `ProgressBar` | `ProgressBar/ProgressBar.tsx` | Work going on: what, how far |
| `ErrorEntry`, `ErrorToastProvider` | `ErrorEntry/`, `ErrorToast/` | A chain of errors, and toasts |
| `FieldError`, `FieldLabel` | `FieldNote/FieldNote.tsx` | A field's error and label |
| `LogLine` | `LogLine/LogLine.tsx` | A line of the log with its level and time |
| `HelpOverlay` | `HelpOverlay/HelpOverlay.tsx` | Help over the screen |

### 1.4 Built from data (`src/ui/framework/`)

| Part | File | For |
| --- | --- | --- |
| `JsonLayoutRenderer` | `LayoutRenderer.tsx` | A screen from a JSON spec: stacks, grids, cards, forms, notes, slots, with `when` flags |
| `createFieldRegistry`, `defaultFieldRegistry` | `fields.tsx` | The field drawn for each type of a spec |
| `BytesField` | `fields.tsx` | A buffer of bytes |
| `BitmaskField` | `fields.tsx` | Named bits |
| `ColorListField` | `fields.tsx` | The colours of lights, one row each |
| `PresetNumberField` | `fields.tsx` | A number from presets, or one of your own |
| `resolveIcon` | `iconRegistry.ts` | The icon a JSON file names |

`src/app/` has one `<textarea>` (`code/ExpressionEditor.tsx`). Canvases, palettes, tabs and a few other places draw a `<button>` of
their own.

## 2. Forms of one subject (`src/app/`)

| Component | File | For |
| --- | --- | --- |
| `FieldsForm`, `FieldControl`, `PinRefControl` | `devices/FieldsForm.tsx` | The form of a descriptor's fields (`device_*.json`, `contract_*.json`), with `enabled_when` |
| `FieldInput` | `code/BlockDetails.tsx` | The fields of a block (`block_*.json`) |
| `BaudField` | `interfaces/BaudField.tsx` | A UART's speed: `PresetNumberField` with the usual rates |
| `PresetField` | `devices/PresetField.tsx` | A preset of several settings from `device_*.json` |
| `DeadmanFields` | `routing/DeadmanFields.tsx` | The dead-man's time and its safe state |
| `AddressField` | `connection/ConnectionPanel.tsx` | The address of a connection |
| `InitialField`, `TargetField` | `code/VariableScreen.tsx` | A variable's first value, and where a pointer points |
| `PathEditor` | `code/PathEditor.tsx` | The path of an accessor of the VM |
| `ExpressionEditor` | `code/ExpressionEditor.tsx` | A formula, with suggestions |
| `TemplateEditor` | `screens/TemplateEditor.tsx` | A text with slots (`{0}`) and their formats |
| `GattEditor` | `settings/SettingsScreen.tsx` | BLE services and characteristics |
| `StepList` | `devices/StepList.tsx` | Commands in order (`At start`, actions) |

## 3. Field types in the descriptors (`generated/`)

- `type`: `action`, `bitmask`, `ble_channel`, `boolean`, `channel`, `choice`, `color`, `device`, `enum`, `event`, `integer`,
  `mqtt_channel`, `number`, `pin`, `screen`, `screen_element`, `string`
- `raw_type`: `bytes`, `float`, `i8`, `i16`, `i32`, `string`, `u8`, `u16`, `u32`, `u64`
- `control`: `slider`, `switch`
- `display`: `hex`, `pin_mask`
- a block's `editor`: `expression`, `bit-expression`, `switch-cases`, `text-template`

## 4. Duplicated or unused

| What | Where | Could be |
| --- | --- | --- |
| Two engines for form fields | `FieldsForm.tsx` (`FieldControl`), `BlockDetails.tsx` (`FieldInput`) | One field registry for devices, services, blocks and screens |
| `SelectField` | exported, used nowhere | Removed |
| `EditableField` and `InlineRename` | both edit a name in place | One component with a tree variant |
| Two parsers of bytes in hex | `ui/framework/bytesText.ts`, `interfaces/serial.ts` (`parseHex`, used by `I2cTransfer.tsx`) | One |
| Controls private to `FieldsForm.tsx` | `PinRefControl`, the list of numbers (`count > 1`) | `PinRefField`, `NumberArrayField` in the framework |
| Cards private to their screens | `SettingsScreen` (`FormCard`, `TableCard`), `DevicesScreen` (`SettingsCard`, `OwnSettingCard`, `PolicyCard`, `StartCard`), `InterfacesScreen` (`UartCard`, `I2cBusCard`, `SpiBusCard`), `ScreenDetails` (`LookCard`, `ShapeCard`) | Cards of the layout renderer |

## 5. Ideas not built

- Fields: `DurationField` (ms, s, min), a masked text for addresses and topics, a multi-line code field, a key and value list.
- Cards: a form with its state (`from board`, `in project`) and Apply / Revert, a cross table, a card that runs any command of a
  descriptor, a live value with its trend, a list whose items are added, removed and reordered.
