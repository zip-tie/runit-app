import { FormGrid, FormRow, NumberField, ScreenNote, Switch } from '@ui/components'
import { REST_PORT, useRestApi } from '../remote/RestApi'

/** App settings: the REST API, on or off, its port and how it is asked (docs/remote-api.md). */
export function RestApiCard() {
  const { available, on, setOn, port, setPort, listening, problem } = useRestApi()
  if (!available) return <ScreenNote>Available in the desktop app: a page in a browser cannot be asked from outside.</ScreenNote>
  const at = `http://127.0.0.1:${listening ?? port}/api/v1`
  return (
    <FormGrid>
      <FormRow label="Answer requests" note="Lets other programs on this computer read and write the variables of the running program, run it and stop it. Off until you turn it on.">
        <Switch label={on ? 'On' : 'Off'} checked={on} onChange={setOn} />
      </FormRow>
      <FormRow label="Port" htmlFor="rest-port" note="The port it listens on, on this computer only.">
        <NumberField id="rest-port" integer min={REST_PORT.min} max={REST_PORT.max} value={port} onCommit={setPort} />
      </FormRow>
      <FormRow className="is-wide" label="State">
        <span className={`ui-kv-value ${problem ? 'is-error' : ''}`}>{problem ?? (listening === undefined ? 'It does not listen.' : `Listens at ${at}`)}</span>
      </FormRow>
      <FormRow className="is-wide" label="Read all variables">
        <code>curl {at}/variables</code>
      </FormRow>
      <FormRow className="is-wide" label="Write one">
        <code>{`curl -X PUT ${at}/variables/speed -d "{\\"value\\": 5}"`}</code>
      </FormRow>
    </FormGrid>
  )
}
