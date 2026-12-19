import { describe, expect, it, vi } from 'vitest'
import { SCAN_POLL_MS, SCAN_POLLS, scanNetworks, scanWifi, signalText, type ScanIo } from './wifiScan'

describe('wifiScan', () => {
  it('filters invalid scan rows and classifies signal strength', () => {
    expect(scanNetworks('not-an-array')).toEqual([])
    expect(scanNetworks([
      null,
      { ssid: '', rssi: -50, secured: true },
      { ssid: 'Home', rssi: -60, secured: true },
    ])).toEqual([{ ssid: 'Home', rssi: -60, secured: true }])

    expect(signalText(-67)).toBe('strong')
    expect(signalText(-68)).toBe('fair')
    expect(signalText(-80)).toBe('fair')
    expect(signalText(-81)).toBe('weak')
  })

  it('polls STATUS until scanning finishes and returns SCAN_RESULTS', async () => {
    const io: ScanIo = {
      write: vi.fn(async () => {}),
      read: vi.fn()
        .mockResolvedValueOnce({ scanning: true })
        .mockResolvedValueOnce({ scanning: false })
        .mockResolvedValueOnce([{ ssid: 'Lab', rssi: -55, secured: false }]),
      wait: vi.fn(async () => {}),
    }

    const result = await scanWifi(io)
    expect(io.write).toHaveBeenCalledWith('SCAN')
    expect(io.wait).toHaveBeenCalledTimes(2)
    expect(io.wait).toHaveBeenCalledWith(SCAN_POLL_MS)
    expect(result).toEqual([{ ssid: 'Lab', rssi: -55, secured: false }])
  })

  it('throws after SCAN_POLLS if the board never finishes scanning', async () => {
    const io: ScanIo = {
      write: vi.fn(async () => {}),
      read: vi.fn(async () => ({ scanning: true })),
      wait: vi.fn(async () => {}),
    }

    await expect(scanWifi(io)).rejects.toThrow(/did not end/i)
    expect(io.wait).toHaveBeenCalledTimes(SCAN_POLLS)
  })
})
