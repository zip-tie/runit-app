# Katalog komponentów UI, pól i klocków layoutu (`runit-app`)

Audyt całej aplikacji `runit-app` (stan na 2026-12-16, gałąź `dev`).
Cel: zinwentaryzowanie wszystkich istniejących pól i komponentów, wskazanie duplikacji oraz zaprojektowanie spójnego zestawu „klocków” do automatycznego budowania ekranów z plików JSON bez konieczności przebudowy aplikacji.

---

## 1. Istniejące prymitywy UI (`src/ui/components/`)

Aplikacja trzyma się dyscypliny braku surowych tagów HTML w `src/app/` (jedyny surowy `<textarea>` w całej warstwie `src/app/` znajduje się w `src/app/code/ExpressionEditor.tsx`).

### 1.1. Pola wprowadzania danych (Inputs / Fields)

| Komponent | Plik | Zastosowanie | Użycia w `src/app/` |
| --- | --- | --- | --- |
| `TextField` | `src/ui/components/FormField/FormField.tsx` | Pole tekstowe (string) | 12 plików |
| `NumberField` | `src/ui/components/FormField/NumberField.tsx` | Liczba całkowita lub zmiennoprzecinkowa (`min`, `max`, `step`, `integer`, `onCommit`) | 14 plików |
| `HexField` | `src/ui/components/FormField/HexField.tsx` | Liczba całkowita zapisana szesnastkowo (`0x…`) | 2 pliki |
| `Slider` | `src/ui/components/Slider/Slider.tsx` | Suwak dla zakresu liczbowego (`min`, `max`, `step`, `format`) | 4 pliki |
| `Switch` | `src/ui/components/Switch/Switch.tsx` | Przełącznik binarny (`boolean` / 2-opcjowy `control: switch`) | 16 plików |
| `ToggleChip` | `src/ui/components/Button/Button.tsx` | Chip on/off (m.in. pojedynczy bit w `bitmask`, filtry) | 9 plików |
| `ChoiceField` | `src/ui/components/ChoiceField/ChoiceField.tsx` | Lista wyboru (opakowuje `ListableField`, auto-wyszukiwanie od 8 opcji, grupy, opisy) | 16 plików |
| `ListableField` | `src/ui/components/ListableField/ListableField.tsx` | Bazowy dropdown z filtrowaniem, grupami, podpowiedziami i badge'ami | tylko przez `ChoiceField` |
| `SelectField` | `src/ui/components/FormField/FormField.tsx` | Natywny `<select>` | **1 plik** (`BoardsScreen.tsx`) |
| `SegmentedSwitch` | `src/ui/components/SegmentedSwitch/SegmentedSwitch.tsx` | Wybór poziomy (radio-tabs dla małej liczby opcji) | 12 plików |
| `ColorField` | `src/ui/components/ColorField/ColorField.tsx` | Wybór koloru `#rrggbb` (koło HSV + próbki `COLOR_SWATCHES`) | **5 plików** (`ScreenDetails.tsx`, `RemoteDetails.tsx`, `BlockDetails.tsx`, `FieldsForm.tsx`, `ui/framework/fields.tsx`) |
| `ColorListField` | `src/ui/framework/fields.tsx` | Lista kolorów świateł (koło koloru + biel na wiersz, dodawanie i usuwanie); wartość to bajty R, G, B, W | **1 plik** (`FieldsForm.tsx`) |
| `EditableField` | `src/ui/components/EditableField/EditableField.tsx` | Klikane pole tekstowe z trybem edycji na miejscu | 7 plików |
| `InlineRename` | `src/ui/components/InlineRename/InlineRename.tsx` | Edycja nazwy w drzewie | **1 plik** (`VariablesExplorer.tsx`) |
| `LinkPicker` | `src/ui/components/LinkPicker/LinkPicker.tsx` | Pogrupowany, przeszukiwalny picker referencji/źródeł | 2 pliki (`BlockDetails`, `ScreenDetails`) |
| `PaletteSearch` | `src/ui/components/PaletteSearch/PaletteSearch.tsx` | Pole wyszukiwania w paletach i listach | 5 plików |

### 1.2. Kontenery, layout i nawigacja

| Komponent | Plik | Zastosowanie | Użycia w `src/app/` |
| --- | --- | --- | --- |
| `WorkspaceShell`, `ExplorerPanel`, `MainScreen`, `DetailsPanel`, `ResizeHandle`, `PanelToggle` | `src/ui/layout/WorkspaceLayout.tsx` | Główna 3-kolumnowa rama okna z przesuwanymi panelami | `App.tsx` |
| `PageShell`, `ActionRow`, `DisclosureSection`, `ScreenNote` | `src/ui/components/PageShell/PageShell.tsx` | Układ strony, paski akcji, sekcje zwijane, notatki | 7–18 plików |
| `Card`, `CardStack` | `src/ui/components/Card/Card.tsx` | Karta sekcji z tytułem, pomocą i akcjami + stos kart | 22 / 16 plików |
| `FormGrid`, `FormRow` | `src/ui/components/FormField/FormRow.tsx` | Siatka 2-kolumnowa etykieta + kontrolka + opis | 11 / 21 plików |
| `PanelHeader` | `src/ui/components/PanelHeader/PanelHeader.tsx` | Nagłówek panelu z akcjami | 9 plików |
| `PaletteSectionHeader` | `src/ui/components/PaletteSectionHeader/PaletteSectionHeader.tsx` | Nagłówek zwijanej sekcji w palecie/drzewie | 3 pliki |
| `TreeSlab`, `TreeChildren`, `TreeDisclosure`, `TreeAction` | `src/ui/components/TreeSlab/TreeSlab.tsx` | Wiersz drzewa z ikoną, badge'ami i akcjami | 4–11 plików |
| `Dialog` | `src/ui/components/Dialog/Dialog.tsx` | Okno modalne | 3 pliki |
| `OptionMenu`, `MenuOption` | `src/ui/components/OptionMenu/OptionMenu.tsx` | Menu kontekstowe / rozwijane | 5 plików |

### 1.3. Prezentacja danych, statusy i diagnostyka

| Komponent | Plik | Zastosowanie | Użycia w `src/app/` |
| --- | --- | --- | --- |
| `BindField` | `BindField/BindField.tsx` | A key or an input that does something: a press waits for another, a cross takes it off |
| `Button` | `src/ui/components/Button/Button.tsx` | Przycisk (`default`, `primary`, `danger`, rozmiary) | 29 plików |
| `Badge` | `src/ui/components/Badge/Badge.tsx` | Etykieta statusu / licznika (`info`, `success`, `warning`, `error`, `count`) | 20 plików |
| `DeviceTile` | `src/ui/components/DeviceTile/DeviceTile.tsx` | Kafelek ikony urządzenia / magistrali | 5 plików |
| `TypeBadge`, `TypeLead` | `src/ui/components/TypeBadge/TypeBadge.tsx` | Etykiety typów danych VM (`u8`, `f32`, `bool`, `str`, `ptr`) | 2 / 6 plików |
| `RefPill` | `src/ui/components/ReferenceField/ReferenceField.tsx` | Pigułka referencji (urządzenie, pin, zmienna) | 5 plików |
| `Sparkline` | `src/ui/components/Sparkline/Sparkline.tsx` | Mini-wykres trendu w czasie rzeczywistym | **1 plik** (`PinLive.tsx`) |
| `ProgressBar` | `src/ui/components/ProgressBar/ProgressBar.tsx` | Postęp pracy: opis, pasek, procent | 2 pliki |
| `ErrorEntry`, `ErrorToastProvider` | `src/ui/components/ErrorEntry/`, `ErrorToast/` | Prezentacja łańcucha błędów i toastów | 2 / 3 pliki |
| `FieldError`, `FieldLabel` | `src/ui/components/FieldNote/FieldNote.tsx` | Komunikat błędu i etykieta pola | 5 / 0 (wewn. `FormRow`) |
| `LogLine` | `src/ui/components/LogLine/LogLine.tsx` | Wiersz logu z poziomem i znacznikiem czasu | 2 pliki |
| `HelpOverlay` | `src/ui/components/HelpOverlay/HelpOverlay.tsx` | Nakładka pomocy kontekstowej | 1 plik (`App.tsx`) |

---

## 2. Specjalizowane pola i formularze domenowe (`src/app/`)

| Komponent | Plik | Co robi |
| --- | --- | --- |
| `FieldsForm` + `FieldControl` + `PinRefControl` | `src/app/devices/FieldsForm.tsx` | Silnik formularzy z `Layout` deskryptorów (`device_*.json`, `contract_*.json`): obsługuje `pinRef`, `switch`, `choices`/`enum`, `pin`, `channel`, `device`, `bits` (bitmaska), `boolean`, `string`, `bytes` (hex), tablice liczb, `slider`, `hex`, `number` oraz `enabled_when` |
| `FieldInput` | `src/app/code/BlockDetails.tsx` | Osobny silnik pól dla `block_*.json`: obsługuje `enum`, `boolean`, `device`, `pin`, `event`, `action`, `screen`, `string`, `number` + opcję `any` |
| `BaudField` | `src/app/interfaces/BaudField.tsx` | Wybór prędkości UART z listy presetów + opcja `Other…` otwierająca `NumberField` |
| `PresetField` | `src/app/devices/PresetField.tsx` | Wybór wielopolowego presetu konfiguracji z `device_*.json` |
| `DeadmanFields` | `src/app/routing/DeadmanFields.tsx` | Złożona grupa pól: timeout dead-man (`SegmentedSwitch`) + przełącznik `Safe state` (`Switch`) |
| `AddressField` | `src/app/connection/ConnectionPanel.tsx` | Pole adresu MAC/hosta dla połączenia |
| `InitialField`, `TargetField` | `src/app/code/VariableScreen.tsx` | Pola wartości początkowej (skalar/tablica/tekst) i celu pointera w edytorze zmiennych VM |
| `PathEditor` | `src/app/code/PathEditor.tsx` | Edytor ścieżki akcesora VM (`literal`, `ref`, `name`) |
| `ExpressionEditor` | `src/app/code/ExpressionEditor.tsx` | Edytor formuł matematycznych/bitowych z podpowiedziami (jedyny `<textarea>` w `src/app/`) |
| `TemplateEditor` | `src/app/screens/TemplateEditor.tsx` | Edytor tekstu szablonu z wstawianymi slotami `{0}`, `{1}` i formatowaniem |
| `GattEditor` | `src/app/settings/SettingsScreen.tsx` | Edytor usług i charakterystyk BLE GATT |
| `StepList` | `src/app/devices/StepList.tsx` | Lista sekwencji komend (`At start` / akcje) |

---

## 3. Wszystkie typy pól występujące w deskryptorach JSON

Na podstawie skanu wszystkich wygenerowanych deskryptorów (`generated/`):
- `field.type`: `action`, `bitmask`, `boolean`, `bytes`, `channel`, `choice`, `color`, `device`, `enum`, `event`, `f32`, `i8`, `i32`, `integer`, `number`, `pin`, `screen`, `string`, `u8`, `u16`, `u32`, `u64`
- `field.raw_type`: `bytes`, `float`, `i8`, `i16`, `i32`, `string`, `u8`, `u16`, `u32`, `u64`
- `field.control`: `slider`, `switch`
- `field.display`: `hex`, `pin_mask`
- `block.editor`: `expression`, `bit-expression`, `switch-cases`

---

## 4. Wykryte duplikacje i niespójności (kandydaci do konsolidacji)

| # | Duplikacja / Problem | Gdzie występuje | Rekomendacja |
| --- | --- | --- | --- |
| 1 | **Dwa równoległe silniki pól formularzy** | `FieldsForm.tsx` (`FieldControl`) vs `BlockDetails.tsx` (`FieldInput`) | Połączyć w **jeden wspólny `FieldRegistry` / `SchemaForm`**: każdy typ pola (`enum`, `boolean`, `device`, `pin`, `pin_ref`, `channel`, `event`, `action`, `screen`, `bitmask`, `bytes`, `color`, `array`, `slider`, `hex`, `number`, `string`) rejestrowany raz i dostępny zarówno w urządzeniach, usługach, blokach VM, jak i w ekranach. |
| 2 | **`SelectField` dubluje `ChoiceField`** | `SelectField` użyty tylko w `BoardsScreen.tsx`; reszta aplikacji (16 plików) używa `ChoiceField` | Zastąpić jedyne użycie `SelectField` przez `ChoiceField` i usunąć `SelectField`. |
| 3 | **`EditableField` vs `InlineRename`** | `EditableField` (7 plików) i `InlineRename` (`VariablesExplorer.tsx`) | Ujednolicić do jednego komponentu z trybem `variant="inline" \| "tree"`. |
| 4 | **Parsowanie bajtów hex w 3 miejscach** | `HexField` (integer), inline parser w `FieldsForm.tsx` (`rawType === 'bytes'`), osobny input w `I2cTransfer.tsx` | Wydzielić reużywalny `BytesField` w `src/ui/components/` (walidacja, formatowanie `00 01 FF`, limit długości) i używać wszędzie. |
| 5 | **Preset + własna wartość (`BaudField`)** | `BaudField.tsx` hardkoduje `BAUD_PRESETS` i wzorzec `ChoiceField + Other… + NumberField` | Uogólnić do komponentu `PresetNumberField` sterowanego tablicą `presets` z JSON (np. w `device_esp*_uart.json` lub `contract_uart.json`). |
| 6 | **Prywatne kontrolki uwięzione w `FieldsForm.tsx`** | `PinRefControl`, chipy `bitmask`, tablica liczb `count > 1` | Wyniesienie jako osobne, reużywalne prymitywy: `PinRefField`, `BitmaskField`, `NumberArrayField`. |
| 7 | **Powtarzalne karty formularzy i sekcji** | `SettingsScreen` (`FormCard`, `TableCard`), `DevicesScreen` (`SettingsCard`, `OwnSettingCard`, `PolicyCard`, `StartCard`), `InterfacesScreen` (`UartCard`, `I2cBusCard`, `SpiBusCard`), `ScreenDetails` (`LookCard`, `ShapeCard`), `ConnectionCards` (`ConnectionCard`, `OtherProviders`) | Zastąpić wspólnym `LayoutRenderer` + rejestrem klocków kart (`CardRegistry`). |

---

## 5. Proponowane nowe komponenty i „klocki” pod framework JSON-driven

### 5.1. Brakujące / ujednolicone pola formularzy (`FieldRegistry`)
1. **`BytesField`** — edytor bufora bajtów (hex / ASCII toggle, walidacja długości, opcjonalny separator).
2. **`BitmaskField`** — wielokrotny wybór nazwanych bitów (`ToggleChip` lub checkboxy) z opcją „All / None”.
3. **`PinRefField`** — dwuczłonowy wybór `(device, pin)` z walidacją trybów, zajętości i rezerwacji z `board*.json`.
4. **`NumberArrayField`** — edytor stałej lub zmiennej tablicy liczb (np. kanały, współczynniki, progi) z etykietami z `index_enum`.
5. **`PresetNumberField`** — liczba z listą szybkich presetów z JSON + opcją „Custom” (zastępuje `BaudField` i przyda się dla częstotliwości I2C/SPI/PWM, timeoutów, napięć).
6. **`DurationField`** — czas w `ms` / `s` / `min` z automatycznym skalowaniem jednostek i presetami (np. dead-man, watch period, timer).
7. **`PatternTextField` / `MacAddressField`** — tekst z maską/walidacją regex (MAC BLE, SSID, temat MQTT, IP/host).
8. **`CodeField` / `FormulaField`** — ujednolicony komponent wieloliniowy (zastępuje jedyny surowy `<textarea>` w `ExpressionEditor.tsx`).
9. **`KeyValueField`** — edytor par klucz-wartość (np. metadane, mapowania, tagi).

### 5.2. Klocki layoutu i prezentacji (`CardRegistry` + `LayoutRenderer`)
Aby ekrany urządzeń, usług i dashboardy mogły powstawać z deklaracji JSON (np. `"layout": { "columns": 2, "blocks": [...] }`):
1. **`JsonLayoutRenderer`** — silnik renderujący siatkę/stos klocków na podstawie deklaracji JSON (`grid`, `stack`, `tabs`, `split`, `disclosure`, warunkowa widoczność `visible_when`).
2. **`SchemaFormCard`** — uniwersalna karta formularza z paskiem stanu (`from board` / `in project` / `not on board`) i akcjami `Apply` / `Revert` / `Save at start`.
3. **`MatrixTableCard`** — generyczna tabela krzyżowa (wiersze × kolumny z `index_enum`, komórki z dowolnym polem z `FieldRegistry` — uogólnienie `TableCard`).
4. **`CommandRunnerCard`** — karta testowania dowolnej komendy read/write z `contract_*.json` / `device_*.json` (argumenty z `FieldsForm` + wynik sformatowany z `returns`).
5. **`LiveMetricCard` / `LiveGaugeTile`** — kafelek odczytu na żywo (wartość + jednostka + opcjonalny `Sparkline` + progi ostrzegawcze), podpinany deklaratywnie pod komendę `read` i watch (np. napięcie, prąd, moc, temperatura).
6. **`StatusStrip` / `KvList`** — pasek lub siatka klucz–wartość tylko do odczytu (INFO urządzenia, status Wi-Fi/MQTT/sesji, wersja firmware).
7. **`RecordListCard`** — generyczna lista CRUD elementów (np. usługi GATT, linki Data Matrix, regały kroków `At start`, akcje) z dodawaniem, usuwaniem i zmianą kolejności.
8. **`IconRegistry`** — płaski słownik `nazwa -> LucideIcon` sterowany polem `"icon"` w JSON zamiast mapowania nazw urządzeń w kodzie TS.
9. **`DescriptorReloadBar` / `SchemaDiagnostics`** — klocek narzędziowy (np. w App Settings / pasku deweloperskim) pozwalający przeładować paczkę JSON w runtime i zobaczyć błędy walidacji schematów bez restartu i bez buildu.
