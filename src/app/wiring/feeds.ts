import figures from './feeds.json'
import type { FeedKind, PowerFeed } from './projectWiring'

/*
 * What feeds the project from outside, pure: a LiPo battery, a power supply, a USB-C charger (feeds.json: their usual figures, each with
 * its `source`). Simple on purpose, as the loads (loads.ts): the voltage it gives, how that falls with the current, and the most it gives.
 */

/** A LiPo cell at rest by its charge, percent: the firmware's own curve (sys_power_manager, `k_lipo_curve`). */
const LIPO_MV = [3270, 3610, 3690, 3710, 3730, 3750, 3770, 3790, 3800, 3820, 3840, 3850, 3870, 3910, 3950, 3980, 4020, 4080, 4110, 4150, 4200] as const
const LIPO_STEP = 5
const LIPO_NOMINAL_MV = 3700

export const lipoCell = (charge_pct: number): number => {
  const at = Math.min(100, Math.max(0, charge_pct)) / LIPO_STEP
  const low = Math.min(LIPO_MV.length - 2, Math.floor(at))
  return LIPO_MV[low]! + (LIPO_MV[low + 1]! - LIPO_MV[low]!) * (at - low)
}

export const CHARGERS = figures.usb.chargers
/** The current a USB-C charger's first offer is always at: what it gives before anything is asked of it. */
export const USB_MV = 5000

/** A battery as it is set, and as its figures say. */
export const batteryOf = (feed: PowerFeed) => {
  const { cells, mAh, c, charge_pct } = { ...figures.battery, ...feed }
  // A bigger pack has more plates side by side: its resistance goes down as its capacity goes up.
  return { cells, mAh, c, charge_pct, mohm: (cells * figures.battery.cell_mohm * figures.battery.mAh) / mAh }
}
export const supplyFigures = (feed: PowerFeed) => { const { mV, mA } = { ...figures.supply, ...feed }; return { mV, mA } }
export const chargerOf = (feed: PowerFeed) => CHARGERS.find((c) => c.id === feed.charger) ?? CHARGERS.find((c) => c.id === 'pd65')!
export interface ChargerOffer { readonly mV: number; readonly mA: number }
/** What a charger can be asked for, up to the voltage the board takes. */
export const offersOf = (feed: PowerFeed, max_mV: number): ChargerOffer[] => chargerOf(feed).offers.map(([mV, mA]) => ({ mV: mV!, mA: mA! })).filter((o) => o.mV <= max_mV)

export interface Gives {
  /** With nothing on it. */
  readonly mV: number
  readonly mohm: number
  readonly limit_mA: number
  /** What is in it, of a battery. */
  readonly mAh?: number
}

/** What it gives; `asked_mV`: what a USB-C charger is asked for, it gives the highest it has up to that. */
export const givesOf = (feed: PowerFeed, asked_mV = USB_MV): Gives => {
  if (feed.kind === 'battery') {
    const { cells, mAh, c, charge_pct, mohm } = batteryOf(feed)
    return { mV: Math.round(cells * lipoCell(charge_pct)), mohm, limit_mA: mAh * c, mAh: (mAh * charge_pct) / 100 }
  }
  if (feed.kind === 'supply') { const { mV, mA } = supplyFigures(feed); return { mV, mohm: 0, limit_mA: mA } }
  const { offers } = chargerOf(feed)
  const [mV, limit_mA] = [...offers].reverse().find(([v]) => v! <= asked_mV) ?? offers[0]!
  return { mV: mV!, mohm: 0, limit_mA: limit_mA! }
}

/** The voltage and the current when `mW` are taken from it; past what it can give, the most it can. */
export const underLoad = ({ mV, mohm }: Gives, mW: number): { readonly mV: number; readonly mA: number } => {
  if (mohm === 0) return { mV, mA: (mW * 1000) / mV }
  // V = open - I x R and P = V x I (mV, mOhm, mW): at half of its open voltage a source gives the most power it can.
  const left = mV * mV - 4 * mohm * mW
  const at = left > 0 ? (mV + Math.sqrt(left)) / 2 : mV / 2
  return { mV: at, mA: ((mV - at) / mohm) * 1000 }
}

/** What a new power supply is set to for a pin that takes `range`: what it is made for, else the first of the usual ones it takes. */
export const supplyFor = (range: { readonly min: number; readonly max: number; readonly nominal?: number }): number =>
  [range.nominal, figures.supply.mV, USB_MV].find((mV) => mV !== undefined && mV >= range.min && mV <= range.max) ?? range.max

/** How a feed is called: what it is, in few words. */
export const feedName = (feed: PowerFeed): string => {
  if (feed.kind === 'battery') return `${figures.battery.label} ${batteryOf(feed).cells}S`
  return feed.kind === 'supply' ? figures.supply.label : figures.usb.label
}

export const FEED_LABELS: Readonly<Record<FeedKind, string>> = { battery: 'Battery', supply: 'Power supply', usb: 'USB-C charger' }

/** The voltage of a pack as its makers print it. */
export const packVolts = (cells: number): number => cells * LIPO_NOMINAL_MV
