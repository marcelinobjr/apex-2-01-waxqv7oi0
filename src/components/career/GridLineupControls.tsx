/**
 * Controles de linha do Grid (Etapa 3 — Grid & Escalações):
 * - DriverCombobox: seleção de piloto com busca digitável (Popover + Command do shadcn/ui).
 * - DriverProfileDialog: ficha do piloto aberta ao clicar na foto/avatar.
 * - TeamProfileDialog: ficha da equipe aberta ao clicar no emblema.
 *
 * Os dados vêm exclusivamente dos catálogos estáticos canônicos (src/data/game.ts).
 * Nenhum atributo esportivo é alterado — apenas exibido.
 */

import { useState } from 'react'
import { Check, ChevronsUpDown, User } from 'lucide-react'
import { drivers, type Driver, type Team, findCanonicalDriver } from '@/data/game'
import { assets, getDriverPortrait, DRIVER_PORTRAIT_PLACEHOLDER } from '@/lib/assets'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DriverTechnicalCard } from './DriverTechnicalCard'
import { TeamTechnicalCard } from './TeamTechnicalCard'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'

// ==========================================
// Avatar do piloto (clicável → ficha)
// ==========================================

export function DriverAvatar({
  driverId,
  size = 'sm',
  career,
  contracts,
  careerState,
}: {
  driverId: string | null | undefined
  size?: 'sm' | 'md'
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  careerState?: CareerStateRecord | null
}) {
  const [open, setOpen] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)
  const driver = driverId ?? null

  const dim = size === 'md' ? 'w-9 h-9' : 'w-7 h-7'

  return (
    <>
      <button
        type="button"
        title="Ver ficha do piloto"
        className={cn(
          'group relative shrink-0 overflow-hidden rounded-full border border-border/60 bg-black/40 transition-all hover:ring-2 hover:ring-primary/70 hover:ring-offset-1 hover:ring-offset-black/60 cursor-pointer',
          dim,
        )}
        onClick={() => setOpen(true)}
      >
        {driver ? (
          <img
            src={getDriverPortrait(driver)}
            alt="Foto do piloto"
            className="h-full w-full object-cover"
            onError={(e) => {
              if (!imgFailed) setImgFailed(true)
              e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
            }}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center">
            <User className="h-3.5 w-3.5 text-muted-foreground" />
          </span>
        )}
        <span className="pointer-events-none absolute inset-0 bg-primary/0 transition-colors group-hover:bg-primary/20" />
      </button>

      {driver && (
        <DriverProfileDialog
          driverId={driver}
          career={career}
          contracts={contracts}
          careerState={careerState}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  )
}

// ==========================================
// Ficha do piloto (modal)
// ==========================================

export function DriverProfileDialog({
  driverId,
  driver: driverProp,
  career,
  contracts,
  careerState,
  open,
  onOpenChange,
  onContractSigned,
}: {
  driverId?: string
  driver?: Driver | null
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  careerState?: CareerStateRecord | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onContractSigned?: (updatedState: CareerStateRecord) => void
}) {
  const driver: Driver | undefined =
    driverProp ||
    (driverId ? findCanonicalDriver(driverId) || drivers.find((d) => d.id === driverId) : undefined)

  if (!driver) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
        <DriverTechnicalCard
          driver={driver}
          career={career}
          contracts={contracts}
          careerState={careerState}
          onClose={() => onOpenChange(false)}
          onContractSigned={onContractSigned}
        />
      </DialogContent>
    </Dialog>
  )
}

// ==========================================
// Avatar/emblema da equipe (clicável → ficha)
// ==========================================

export function TeamEmblemAvatar({
  team,
  engineLabel,
  career,
  contracts,
  careerState,
  size = 'sm',
}: {
  team: Team
  engineLabel?: string
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  careerState?: CareerStateRecord | null
  size?: 'sm' | 'md'
}) {
  const [open, setOpen] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)
  const dim = size === 'md' ? 'w-10 h-10' : 'w-6 h-6'

  const emblemUrl = assets.emblem(team.id)

  return (
    <>
      <button
        type="button"
        title="Ver ficha da equipe"
        className={cn(
          'shrink-0 rounded-md overflow-hidden border border-border/50 bg-black/40 flex items-center justify-center transition-all hover:ring-2 hover:ring-primary/70 cursor-pointer',
          dim,
        )}
        onClick={() => setOpen(true)}
      >
        {imgFailed ? (
          <span
            className="h-full w-full flex items-center justify-center text-[9px] font-black text-white"
            style={{ backgroundColor: team.corPrimaria }}
          >
            {team.codigo}
          </span>
        ) : (
          <img
            src={emblemUrl}
            alt={team.nome}
            className="h-full w-full object-contain p-0.5"
            onError={() => setImgFailed(true)}
          />
        )}
      </button>

      <TeamProfileDialog
        team={team}
        engineLabel={engineLabel}
        career={career}
        contracts={contracts}
        careerState={careerState}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}

// ==========================================
// Ficha da equipe (modal)
// ==========================================

export function TeamProfileDialog({
  team,
  engineLabel,
  career,
  contracts,
  careerState,
  open,
  onOpenChange,
  onSelectDriver,
}: {
  team: Team
  engineLabel?: string
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  careerState?: CareerStateRecord | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectDriver?: (driver: Driver) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
        <TeamTechnicalCard
          team={team}
          career={career}
          contracts={contracts}
          careerState={careerState}
          engineLabel={engineLabel}
          onClose={() => onOpenChange(false)}
          onSelectDriver={onSelectDriver}
        />
      </DialogContent>
    </Dialog>
  )
}

// ==========================================
// Combobox de piloto com busca digitável
// ==========================================

export function DriverCombobox({
  driverId,
  drivers: driverList,
  onChange,
  disabledDriverIds = [],
  assignedDriverMap,
  placeholder = 'Selecionar piloto...',
  searchPlaceholder = 'Digite o nome do piloto...',
}: {
  driverId: string
  drivers: Driver[]
  onChange: (driverId: string) => void
  disabledDriverIds?: string[]
  assignedDriverMap?: Record<string, string> // driverId -> teamName
  placeholder?: string
  searchPlaceholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const selected = driverList.find((d) => d.id === driverId) || findCanonicalDriver(driverId)

  // Normalização simples: ignora acentos e caixa para a busca ("alon" acha "Alonso")
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')

  const filtered = (() => {
    const q = normalize(search.trim())
    if (!q) return driverList
    return driverList.filter((d) => normalize(`${d.nome} ${d.sigla} ${d.sobrenome}`).includes(q))
  })()

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-1 rounded border border-border/50 bg-black/60 px-2 py-1 text-xs text-white transition-colors hover:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary/60"
        >
          <span className="truncate">
            {selected ? `${selected.nome} (OVR ${selected.overall})` : placeholder}
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[260px] p-0 bg-popover border-border/70"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <Command shouldFilter={false} className="bg-transparent">
          <div className="flex items-center gap-2 border-b border-border/50 px-3">
            <svg
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" strokeLinecap="round" />
            </svg>
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false)
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent py-2 text-xs text-white placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
          <CommandList className="max-h-[240px] overflow-y-auto">
            <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
              Nenhum piloto encontrado para "{search}".
            </CommandEmpty>
            <CommandGroup className="p-1">
              {filtered.map((d) => {
                const isSelected = d.id === driverId
                const isDisabled = !isSelected && disabledDriverIds.includes(d.id)
                const assignedTeam = assignedDriverMap?.[d.id]

                return (
                  <CommandItem
                    key={d.id}
                    value={d.id}
                    disabled={isDisabled}
                    onSelect={() => {
                      if (isDisabled) return
                      onChange(d.id)
                      setOpen(false)
                      setSearch('')
                    }}
                    className={cn(
                      'gap-2 text-xs px-2 py-1.5 aria-selected:bg-primary/20 aria-selected:text-white',
                      isDisabled && 'opacity-40 cursor-not-allowed text-muted-foreground',
                    )}
                  >
                    <Check
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        isSelected ? 'opacity-100 text-primary' : 'opacity-0',
                      )}
                    />
                    <span className={cn('truncate', isDisabled && 'line-through')}>{d.nome}</span>
                    {isDisabled && (
                      <span className="text-[9px] text-amber-400/90 font-medium shrink-0 ml-1">
                        ({assignedTeam ? `Em uso: ${assignedTeam}` : 'Já escalado'})
                      </span>
                    )}
                    <span className="ml-auto font-mono text-[10px] text-muted-foreground shrink-0">
                      OVR {d.overall}
                    </span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/**
 * Combobox com avatar do piloto embutido: o avatar é clicável (ficha) e o
 * botão abre a busca digitável. Mantém o contrato do select antigo.
 */
export function DriverSelectWithAvatar({
  driverId,
  drivers: driverList,
  onChange,
  disabledDriverIds = [],
  assignedDriverMap,
  placeholder,
  career,
  contracts,
  careerState,
}: {
  driverId: string
  drivers: Driver[]
  onChange: (driverId: string) => void
  disabledDriverIds?: string[]
  assignedDriverMap?: Record<string, string>
  placeholder?: string
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  careerState?: CareerStateRecord | null
}) {
  return (
    <div className="flex items-center gap-2">
      <DriverAvatar
        driverId={driverId}
        career={career}
        contracts={contracts}
        careerState={careerState}
      />
      <div className="min-w-0 flex-1">
        <DriverCombobox
          driverId={driverId}
          drivers={driverList}
          onChange={onChange}
          disabledDriverIds={disabledDriverIds}
          assignedDriverMap={assignedDriverMap}
          placeholder={placeholder}
        />
      </div>
    </div>
  )
}
