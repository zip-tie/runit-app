import { TriangleAlert } from 'lucide-react'
import { Card } from '@ui/components'

/** What keeps a Write off the board, every mistake at once (`DevicesState.problems`): on the Project page and the board profile's. */
export function WriteProblems({ problems }: { problems: readonly string[] }) {
  return (
    <Card className="write-problems" icon={<TriangleAlert aria-hidden="true" />} title="To fix before Write"
      subhead={`${problems.length} ${problems.length === 1 ? 'mistake keeps' : 'mistakes keep'} this off the board. Nothing is written until ${problems.length === 1 ? 'it is' : 'they are'} fixed.`}>
      <ul className="write-problems-list">{problems.map((p, i) => <li key={`${i}:${p}`}>{p}</li>)}</ul>
    </Card>
  )
}
