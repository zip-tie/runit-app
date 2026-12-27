import { createElement, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { guideBody, readGuide } from './guide'
import type { GuideNode } from './guide'

/* A package's guide, drawn by the app from the tree that guide.ts lets through. */

const PROPS: Readonly<Record<string, string>> = { class: 'className', colspan: 'colSpan', rowspan: 'rowSpan' }

/** The addresses of the package's pictures, given back when the page goes. */
const usePictures = (files: Readonly<Record<string, Uint8Array>> | undefined): ReadonlyMap<string, string> => {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    const kind = (name: string) => (name.endsWith('.svg') ? 'image/svg+xml' : `image/${name.endsWith('.jpg') ? 'jpeg' : name.split('.').pop()}`)
    const made = new Map(Object.entries(files ?? {}).map(([name, bytes]) => [name, URL.createObjectURL(new Blob([bytes as BlobPart], { type: kind(name) }))]))
    setUrls(made)
    return () => { for (const url of made.values()) URL.revokeObjectURL(url) }
  }, [files])
  return urls
}

const draw = (nodes: readonly GuideNode[], pictures: ReadonlyMap<string, string>): ReactNode[] => nodes.map((node, key) => {
  if (typeof node === 'string') return node
  const { tag, attributes, children } = node
  const { src, href, open, ...rest } = attributes
  const props: Record<string, unknown> = { key, ...Object.fromEntries(Object.entries(rest).map(([name, value]) => [PROPS[name] ?? name, value])) }
  if (tag === 'img') {
    const url = src === undefined ? undefined : pictures.get(src)
    return url ? createElement(tag, { ...props, src: url }) : null
  }
  if (href !== undefined) Object.assign(props, { href, target: '_blank', rel: 'noreferrer' })
  if (open !== undefined) props.open = true
  return children.length > 0 ? createElement(tag, props, ...draw(children, pictures)) : createElement(tag, props)
})

export function GuideView({ html, pictures }: { html: string; pictures?: Readonly<Record<string, Uint8Array>> | undefined }) {
  const urls = usePictures(pictures)
  const nodes = useMemo(() => guideBody(readGuide(html)), [html])
  return <div className="library-guide">{draw(nodes, urls)}</div>
}
