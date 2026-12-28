# Parts of the device canvas

A part is one JSON file, `part_<name>.json`: a board's is here, a device type's next to its driver in `runit-esp` (`components/devices/**/`, `packages/<name>/`), and `npm run sync` brings it.
It has the drawing of a board or of a device type, where its pins are, and the models it
comes in. It is data, never code. The app finds the file by itself; the reader is [`partLibrary.ts`](../partLibrary.ts), which refuses a
file that is not one and says why. A device type with no file is drawn as a plain board with its pins, so a part is never needed, only nicer.

What a pin does, which pins a setting takes and the limits are the firmware's descriptors' (`generated/`). A part only gives them a place.

## Add a device

1. Copy the template to `part_<name>.json` next to the driver of the device type and set `device` to the id of the device type (`generated/devices/device_*.json`, `id`).
2. Find a photo from above and the size in the datasheet: everything is in **mm**, from the top left corner of the drawing. All parts have
   one scale, so they are as big beside each other as they are on a desk. Two known distances on the photo (a 2.54 mm header is one) give its
   scale, and with it the place of everything else. Draw it anew: a photo or somebody's drawing is never copied into the app.
3. Draw it from the pieces and the materials below, then put its pins where the wires leave, by preference on the left.
4. Add its models, each with the page its figures are from.
5. Run `npm run sync` and `npx vitest run src/app/wiring`: it reads every part and checks its pins against the descriptors. Then look at it in the app
   (Devices, the canvas button), in both themes.

```json
{
  "schemaVersion": 1,
  "kind": "device-part",
  "id": "servo",
  "device": "servo",
  "label": "Servo",
  "size": { "w": 50, "h": 14 },
  "drawing": [
    "<rect class=\"part-azure\" x=\"22\" y=\"1\" width=\"22.8\" height=\"12.2\" rx=\"1\"/>",
    { "is": "screw", "w": 2.4, "at": [[28, 7]] },
    { "is": "print", "h": 2, "text": "9 g", "at": [[38, 7]] }
  ],
  "connectors": [
    { "id": "lead", "shape": "lead", "side": "left", "x": 1.6, "y": 4.46, "dx": 0, "dy": 2.54, "pins": ["power.GND", "power.VCC", "pwm_pin"] }
  ],
  "models": [
    {
      "id": "fs90r",
      "label": "FS90R continuous servo",
      "mV": { "min": 4800, "max": 6000 },
      "load": { "kind": "servo", "points": [{ "mV": 4800, "free_mA": 100, "stall_mA": 550 }, { "mV": 6000, "free_mA": 120, "stall_mA": 650 }] },
      "source": ["https://www.adafruit.com/product/2442"]
    }
  ]
}
```

## Pins

A connector is a row of pins: the first at `x`, `y`, each next one `dx`, `dy` on. `side` is where its wires leave: `left`, `right`, `top`
or `bottom`. Its `label` (optional) names it. Its `shape` is drawn by the app:

| `shape` | Is |
|---|---|
| `header` | bare pins in a black strip, 2.54 mm |
| `pad` | a gold ring with a pin soldered in |
| `tab` | the long pads at the end of a strip |
| `screw`, `terminal` | a blue block with screws every 5 mm, a green one every 3.5 mm |
| `lead` | the plug of a cable |
| `usb_c`, `usb_micro` | these sockets, their plug beside the board |
| `xt60` | this socket, standing: its plug goes in from above |

| In `pins` of a device | Is |
|---|---|
| `power.VCC` | a supply terminal, by its name in the descriptor's `power_pins` (a type without them: any name, `GND` is the ground) |
| `pwm_pin`, `in_pin[0]` | a setting that takes a pin, and one of several |
| `bus.mosi` | a line of the bus a setting names |
| `bridge.out0`, `bridge.out1` | the ends of a motor, at the driver a setting names |
| `pin.3` | a pin of its own, for other devices |
| `through.V+`, `through.GND` | what it hands on to others from its own terminal `power.V+`, and its ground |
| `nc.TC` | a pin no wire goes to: only its name is shown |

A board has `board` (its kind: `pcb`, `devkit`, ...) in place of `device`, and `supplies`: the voltage of each supply it has by itself, mV.
Those a switching converter makes from the input are also in `converted`, with the converter's own output voltage (its schematic says): the
input gives their power and what the converter loses, not their current.

| In `pins` of a board | Is |
|---|---|
| `gpio.17` | a pin of the chip |
| `pwm0.SIG` | a pin of a connector the board's descriptor names (`terminals`) |
| `3V3`, `GND` | one of its `supplies`, its ground; a supply of the voltage the board itself runs at is also where it may be fed |
| `xt60.V+`, `usb` | where power comes in: an inlet the descriptor names, or a USB socket of a board whose descriptor names none |
| `input` | what comes in, handed on to others |
| `nc.EN` | a pin no wire goes to |

A pin is named by the app; where the part has another print, it goes after an `=`: `gpio.17=17`, `warn_pin=WRN`.

A device plugged into a connector that has the ground and one supply gets its supply there, unless the connector has more signals than the device: that is a row of
pins, and the device is wired pin by pin. `needs` (optional) lists the settings the device type leaves optional but this module does not work without
(`"needs": ["cs"]`): auto connect wires them too.

A device turns by quarters; left of the board it turns round by itself when its pins would face away from it.

## Drawing

`drawing` is a list, the first at the bottom. `pcb` (`green`, `black`, `red` or `blue`) puts a board of the part's whole size under it.

An object is a piece all parts share ([`pieces.ts`](../pieces.ts)): `is` names it and `at` has its places, each the middle `x`, `y` and, if it is
turned, by how many degrees. It may have `w` and `h` (mm), `text`, `of` (a material) and for a chip `legs` (a side has) and `quad` (on all four sides).

`resistor`, `capacitor`, `led`, `diode`, `chip`, `regulator`, `electrolytic`, `can`, `inductor`, `button`, `jst`, `usb_c`, `usb_micro`, `esp_module` ·
`plate` (a bare board of its own size), `hole`, `screw`, `print` (text, `h` high) · `pixel` (a light of a strip), `screen`, `cylinder` (a can that lies)

A string is markup: `g`, `path`, `circle`, `rect` and `line`, with the attributes of `src/ui/markup.ts`; nothing that loads or runs. Colours are
never in it: a class is, by the material, and the theme has its colour (`--part-*` in `theme.css`, `part-*` in [`Wiring.css`](../Wiring.css)).

- Surfaces: `part-black`, `part-dark`, `part-white`, `part-silver`, `part-gold`, `part-yellow`, `part-azure`, `part-glass` and the others there; `part-hole`.
- Light on them: `part-shine`, `part-shade`, `part-shadow`. Lines: `part-trace`, `part-seam`, `part-slot`, and `part-core part-red`, a core of a cable.
- `repeat` draws a piece as many times as a setting says: `field`, the piece's `width` and `drawing`, and how many are in a `row` at least: a long
  strip has longer rows.
- `data-turn="x y from to"` turns an element round `x`, `y` between two angles, by what `live` names: a read `command` of the device
  type, and the settings with its values at both ends (`from`, `to`).
- `part-lamp`: the lights of a strip, in their order. On the simulated board they have the colours it shows.

## What feeds the project

A battery, a supply and a USB-C charger are no parts: each is a cable from the edge of the canvas. Their usual figures and the chargers' profiles are in
[`feeds.json`](../feeds.json), each with its `source`, the formulas in [`feeds.ts`](../feeds.ts).

## Models

`mV` is the voltage it takes. `load` is what it draws ([`loads.ts`](../loads.ts) has the formulas):

| `kind` | Has |
|---|---|
| `motor` | `points`: at a voltage, the current running free and held still (`free_mA`, `stall_mA`); `run_mA` where its maker gives the usual one |
| `servo` | the same `points`, and `rest_mA` while it stands |
| `leds` | `per` and `pct`: the settings with how many there are and their highest brightness; `dark_mA` of one that is off, `channel_mA` of each colour |
| `steady` | `mA`, whatever it does |

A model that is another thing to look at names a `look`, one of the part's `looks`: each has its own `size`, `drawing` and `connectors`, with the
same pins at other places.

Every model needs `source`: the pages its figures are from, `https` only; they are for whoever checks the file, the app does not show them. Never
a figure from memory; where sources differ, the higher current, as a warning too early is better than none. A figure no source gives is left out:
the canvas then says that it is not known.
