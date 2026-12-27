import { useState } from 'react'
import { CircuitBoard, FileUp, ShieldAlert, Square, Upload } from 'lucide-react'
import type { UpdateProgress } from '@backend'
import { ActionRow, Badge, Button, Card, CardStack, FieldError, FormGrid, FormRow, PageShell, ProgressBar, ScreenNote } from '@ui/components'
import { NEEDS_BOARD } from '../connection/needsBoard'
import { firmwareChoice } from './useFirmware'
import type { FirmwareChoice, FirmwareState } from './useFirmware'

/* The Firmware tab of the Project view: what the board runs, and a new firmware over the link it is connected by. */

const buildName = (build: number): string => build.toString(16).padStart(8, '0')
const size = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(2)} MB`
const day = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const STEPS: Readonly<Record<UpdateProgress['step'], string>> = {
  packing: 'Preparing…',
  sending: 'Sending. The board works on meanwhile.',
  checking: 'The board checks it…',
  restarting: 'The board restarts…',
  confirming: 'Checking that it works…',
}

/** What the board says of its firmware, in a word. */
function RunsBadge({ state }: { state: FirmwareState }) {
  const { info, bundled } = state
  if (!info) return null
  if (!info.confirmed) return <Badge tone="warning" title="A restart now brings the one before back">on trial</Badge>
  if (info.state === 'taken-back') return <Badge tone="danger" title="The last new firmware did not start: the board went back to this one">went back</Badge>
  if (!bundled) return null
  return bundled.build === info.build ? <Badge tone="success">up to date</Badge> : <Badge tone="info">new one ready</Badge>
}

export function FirmwareScreen({ state, connected }: { state: FirmwareState; connected: boolean }) {
  const [own, setOwn] = useState<FirmwareChoice>()
  const [fileError, setFileError] = useState<string>()
  const { info, bundled, progress, result } = state
  const choice = own ?? bundled
  const overLink = (info?.room ?? 0) > 0
  const same = choice !== undefined && choice.build === info?.build

  const chooseFile = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.bin'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      const next = firmwareChoice(file.name, new Uint8Array(await file.arrayBuffer()))
      setFileError(next ? undefined : `${file.name} is no firmware. It is the build's runIT.bin.`)
      if (next) setOwn(next)
    }
    input.click()
  }

  return (
    <PageShell>
      <CardStack>
        <Card title="Firmware" icon={<CircuitBoard aria-hidden="true" />} actions={<RunsBadge state={state} />}
          help="The board has two places for a firmware. The new one goes into the free one while the board works, a restart starts it, and when it does not work the board goes back to the one it had. The project, the profile and the packages stay.">
          <FormGrid>
            <FormRow label="On the board"><span className="ui-kv-value">{info ? buildName(info.build) : '–'}</span></FormRow>
            <FormRow label={own ? 'Your file' : 'In the app'}>
              <span className="ui-kv-value">{choice ? `${buildName(choice.build)} · ${size(choice.bytes.length)}${choice.builtAt ? ` · ${day(choice.builtAt)}` : ''}` : 'none built'}</span>
            </FormRow>
          </FormGrid>
          <ActionRow>
            <Button variant={same ? 'default' : 'primary'} disabled={!connected || !overLink || !choice || progress !== undefined} title={connected ? undefined : NEEDS_BOARD} onClick={() => choice && void state.update(choice)}>
              <Upload aria-hidden="true" />{same ? 'Install again' : 'Update'}
            </Button>
            <Button disabled={progress?.step !== 'sending'} onClick={state.stop}><Square aria-hidden="true" />Stop</Button>
            <Button disabled={progress !== undefined} onClick={chooseFile}><FileUp aria-hidden="true" />Another file…</Button>
          </ActionRow>
          <ProgressBar label={progress ? STEPS[progress.step] : result?.ok ? result.text : ''} fraction={progress ? (progress.step === 'sending' ? progress.sent / progress.total : progress.step === 'packing' ? 0 : undefined) : result?.ok ? 1 : 0} />
          {result && !result.ok && <FieldError>{result.text}</FieldError>}
          {fileError && <FieldError>{fileError}</FieldError>}
          {!connected && <ScreenNote>{NEEDS_BOARD}</ScreenNote>}
          {connected && !overLink && <ScreenNote>This board takes a new firmware over USB only: App settings, First flash.</ScreenNote>}
        </Card>
        <Card title="Not protected yet" icon={<ShieldAlert aria-hidden="true" />}>
          <ScreenNote>Anyone near the board can connect over Bluetooth and change its firmware. Keep this in mind where others are around.</ScreenNote>
        </Card>
      </CardStack>
    </PageShell>
  )
}
