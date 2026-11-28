/* APEX-REDESIGN-00 — Etapa E: primitivos de layout da galeria.
 * Blocos de apresentação exclusivos desta página de QA (fora do DS).
 */
import * as React from 'react'
import { cn } from '@/lib/utils'
import { SectionHeader } from '@/components/ds'

export function GallerySection({
  id,
  number,
  title,
  description,
  children,
}: {
  id: string
  number: string
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 border-t border-border/60 pt-8"
    >
      <SectionHeader
        headingAs="h2"
        title={`${number}. ${title}`}
        description={description}
        meta="APEX-REDESIGN-00"
      />
      <div className="flex flex-col gap-6">{children}</div>
    </section>
  )
}

export function GalleryDemo({
  label,
  children,
  className,
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('rounded-lg border border-border bg-background/40 p-4', className)}>
      <p className="mb-3 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-text-secondary">
        {label}
      </p>
      {children}
    </div>
  )
}

export function GallerySwatch({
  token,
  hex,
  usage,
}: {
  token: string
  hex: string
  usage: string
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3">
      <span
        aria-hidden="true"
        className="h-10 w-10 shrink-0 rounded-md border border-border-strong"
        style={{ backgroundColor: hex }}
      />
      <div className="min-w-0">
        <p className="font-display text-sm font-bold text-text-body">{token}</p>
        <p className="font-mono text-xs text-text-secondary">{hex}</p>
        <p className="truncate text-xs text-text-secondary">{usage}</p>
      </div>
    </div>
  )
}

export function GalleryTypeSpec({
  label,
  className,
  sample,
  spec,
}: {
  label: string
  className?: string
  sample: string
  spec: string
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <p className="mb-2 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-text-secondary">
        {label} · <span className="normal-case">{spec}</span>
      </p>
      <p className={cn('truncate text-text-body', className)}>{sample}</p>
    </div>
  )
}
