import { describe, expect, it } from 'vitest'
import { bundledEnumValue } from '@backend'
import { mqttBadge } from './mqttStatus'
import { wifiTone } from './wifiStatus'

const wifi = (name: string) => bundledEnumValue('sys_wifi_state_e', `SYS_WIFI_STATE_${name}`)
const mqtt = (name: string) => ({ enabled: true, online: false, clientState: bundledEnumValue('sys_mqtt_client_state_e', `SYS_MQTT_STATE_${name}`), clientStateLabel: name })

describe('the badges of the board\'s Wi-Fi and MQTT', () => {
  it('colours the Wi-Fi state, red while a join that failed is tried again', () => {
    expect(wifiTone(undefined)).toBe('neutral')
    expect(wifiTone({ state: wifi('OFF'), lastError: 0 })).toBe('neutral')
    expect(wifiTone({ state: wifi('CONNECTING'), lastError: 0 })).toBe('warning')
    expect(wifiTone({ state: wifi('CONNECTING'), lastError: 201 })).toBe('danger')
    expect(wifiTone({ state: wifi('CONNECTED'), lastError: 201 })).toBe('success')
  })

  it('names the MQTT client state only on its way to the broker', () => {
    expect(mqttBadge(mqtt('CONNECTING')).text).toBe('CONNECTING')
    expect(mqttBadge(mqtt('CONNECTED')).text).toBe('CONNECTED')
    expect(mqttBadge(mqtt('DISCONNECTED')).text).toMatch(/waiting/)
    expect(mqttBadge(mqtt('ERROR')).text).toMatch(/waiting/)
    expect(mqttBadge({ ...mqtt('CONNECTED'), enabled: false }).text).toBe('off')
  })
})
