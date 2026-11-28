/* APEX-REDESIGN-00 — Etapa E: Seções 01–04 da galeria do Design System.
 * Usa APENAS componentes reais de src/components/ds + fixtures de
 * dsGalleryFixtures. Sem lógica de negócio, sem serviços.
 */
import { Flag, Gauge, Handshake, Wrench } from 'lucide-react'
import {
  DsButton,
  DsProgressBar,
  AttributeBar,
  MetricCard,
  StatCard,
  StatusBadge,
  DsCard,
} from '@/components/ds'
import { GalleryDemo, GallerySection, GallerySwatch, GalleryTypeSpec } from './dsGalleryPrimitives'

/* Etapa B — paleta cromática oficial (tokens --ds-* espelhados em tokens.css). */
const palette = [
  { token: 'Background', hex: '#0E171D', usage: 'Fundo global das páginas' },
  { token: 'Surface', hex: '#101E28', usage: 'Cartões e painéis' },
  { token: 'Surface elevated', hex: '#152B36', usage: 'Popovers, modais, tooltips' },
  { token: 'Border', hex: '#2D5367', usage: 'Contornos e divisores' },
  { token: 'Primary', hex: '#00D9F0', usage: 'Ação primária, marca' },
  { token: 'Accent', hex: '#FFC400', usage: 'Destaque, avisos' },
  { token: 'Success', hex: '#20D69B', usage: 'Confirmação, positivo' },
  { token: 'Danger / Brand', hex: '#FF183B', usage: 'Erro, Ferrari brand' },
  { token: 'Text primary', hex: '#EDF2F6', usage: 'Texto principal' },
  { token: 'Text secondary', hex: '#A0B7C3', usage: 'Texto de apoio, rótulos' },
  { token: 'Info', hex: '#81BDF7', usage: 'Estados informativos' },
  { token: 'Special', hex: '#BF92FF', usage: 'Recursos especiais/beta' },
]

export function SectionIdentity() {
  return (
    <GallerySection
      id="secao-01"
      number="01"
      title="Identidade visual"
      description="Paleta cromática oficial (tokens --ds-* da Etapa B), tipografia Rajdhani (display) e Inter (texto), hierarquia de títulos e superfícies."
    >
      <GalleryDemo label="Paleta cromática oficial">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {palette.map((item) => (
            <GallerySwatch key={item.token} token={item.token} hex={item.hex} usage={item.usage} />
          ))}
        </div>
      </GalleryDemo>

      <GalleryDemo label="Tipografia e hierarquia de títulos">
        <div className="grid gap-3 sm:grid-cols-2">
          <GalleryTypeSpec
            label="Display — Rajdhani"
            spec="font-display · bold · uppercase"
            sample="GRANDE PRÊMIO APEX"
            className="font-display text-2xl font-bold uppercase tracking-wide"
          />
          <GalleryTypeSpec
            label="Texto — Inter"
            spec="font-sans · regular"
            sample="A fundação do Design System unifica superfícies, espaçamentos e estados de interação."
            className="text-sm leading-relaxed"
          />
          <GalleryTypeSpec
            label="Título h1"
            spec="3xl → 4xl md"
            sample="Classificação de pilotos"
            className="font-display text-3xl font-bold uppercase leading-tight md:text-4xl"
          />
          <GalleryTypeSpec
            label="Título h2"
            spec="2xl → 3xl md"
            sample="Estratégia de corrida"
            className="font-display text-2xl font-bold uppercase leading-tight md:text-3xl"
          />
          <GalleryTypeSpec
            label="Título h3"
            spec="xl → 2xl md"
            sample="Desgaste de componentes"
            className="font-display text-xl font-bold uppercase leading-tight md:text-2xl"
          />
          <GalleryTypeSpec
            label="Eyebrow / rótulo"
            spec="xs · tracking 0.18em"
            sample="FINANCEIRO · TEMPORADA 2026"
            className="font-display text-xs font-semibold uppercase tracking-[0.18em] text-text-secondary"
          />
        </div>
      </GalleryDemo>

      <GalleryDemo label="Espaçamentos, bordas e superfícies">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="font-display text-xs uppercase text-text-secondary">Surface + border</p>
            <p className="mt-1 text-xs text-text-secondary">
              bg-surface · border-border · rounded-lg · p-4
            </p>
          </div>
          <div className="rounded-lg border border-border-strong bg-surface-raised p-4">
            <p className="font-display text-xs uppercase text-text-secondary">Surface elevated</p>
            <p className="mt-1 text-xs text-text-secondary">
              bg-surface-raised · border-border-strong
            </p>
          </div>
          <div className="rounded-lg border-l-2 border-brand bg-surface p-4">
            <p className="font-display text-xs uppercase text-text-secondary">Borda de marca</p>
            <p className="mt-1 text-xs text-text-secondary">
              border-l-2 border-brand (padrão .page-header)
            </p>
          </div>
        </div>
      </GalleryDemo>
    </GallerySection>
  )
}

export function SectionActionsForms() {
  return (
    <GallerySection
      id="secao-03"
      number="03"
      title="Ações e formulários"
      description="DsButton (variantes e alturas 28/36/44px), DsIconButton, SearchInput, FilterBar, DsFormField, foco visível, disabled e loading."
    >
      <GalleryDemo label="DsButton — variantes (altura md = 36px)">
        <div className="flex flex-wrap items-center gap-3">
          <DsButton variant="primary">Primário</DsButton>
          <DsButton variant="secondary">Secundário</DsButton>
          <DsButton variant="tertiary">Terciário</DsButton>
          <DsButton variant="outline">Outline</DsButton>
          <DsButton variant="destructive">Destrutivo</DsButton>
          <DsButton variant="success">Sucesso</DsButton>
          <DsButton variant="link">Link</DsButton>
        </div>
      </GalleryDemo>

      <GalleryDemo label="DsButton — alturas de controle (sm 28px · md 36px · lg 44px) e estados">
        <div className="flex flex-wrap items-end gap-3">
          <DsButton size="sm">Pequeno 28</DsButton>
          <DsButton size="md">Médio 36</DsButton>
          <DsButton size="lg">Grande 44 (toque)</DsButton>
          <DsButton disabled>Desabilitado</DsButton>
          <DsButton loading>Salvando</DsButton>
        </div>
      </GalleryDemo>

      <GalleryDemo label="DsIconButton — ação só com ícone (aria-label obrigatório)">
        <div className="flex items-center gap-2">
          <DsIconButton aria-label="Editar configuração do carro">
            <Wrench aria-hidden="true" className="h-4 w-4" />
          </DsIconButton>
          <DsIconButton aria-label="Ver telemetria" variant="outline">
            <Gauge aria-hidden="true" className="h-4 w-4" />
          </DsIconButton>
          <DsIconButton aria-label="Acordos comerciais" variant="secondary">
            <Handshake aria-hidden="true" className="h-4 w-4" />
          </DsIconButton>
          <DsIconButton aria-label="Bandeiras e eventos" variant="destructive">
            <Flag aria-hidden="true" className="h-4 w-4" />
          </DsIconButton>
        </div>
      </GalleryDemo>

      <GalleryDemo label="SearchInput e FilterBar (chips controlados)">
        <div className="flex flex-col gap-3">
          <SearchDemo />
          <FilterDemo />
        </div>
      </GalleryDemo>

      <GalleryDemo label="DsFormField — label visível, ajuda, erro e foco">
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldDemo />
        </div>
      </GalleryDemo>
    </GallerySection>
  )
}

/* sub-demos com estado local (mantidas aqui para isolar a página principal) */
import { useState } from 'react'
import { SearchInput, FilterBar, DsFormField } from '@/components/ds'

function SearchDemo() {
  const [value, setValue] = useState('')
  return (
    <SearchInput
      aria-label="Buscar piloto (demo)"
      value={value}
      onValueChange={setValue}
      placeholder="Buscar piloto…"
    />
  )
}

const chips = [
  { id: 'all', label: 'Todos', count: 24 },
  { id: 'ferrari', label: 'Ferrari', count: 2 },
  { id: 'rivals', label: 'Rivais', count: 22 },
  { id: 'off', label: 'Fora da temporada', disabled: true },
]

function FilterDemo() {
  const [active, setActive] = useState('all')
  return (
    <FilterBar
      chips={chips}
      activeChipId={active}
      onChipSelect={setActive}
      ariaLabel="Filtro de demo"
    />
  )
}

function FieldDemo() {
  const [v, setV] = useState('')
  return (
    <div className="flex flex-col gap-4">
      <DsFormField
        htmlFor="demo-estrategia"
        label="Nome do plano"
        hint="Aparece na lista de estratégias."
        required
      >
        <input
          id="demo-estrategia"
          value={v}
          onChange={(e) => setV(e.target.value)}
          autoComplete="off"
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </DsFormField>
      <DsFormField
        htmlFor="demo-janela"
        label="Janela de pit"
        error="Informe um número entre 1 e 40."
      >
        <input
          id="demo-janela"
          inputMode="numeric"
          defaultValue="45"
          className="h-9 w-full rounded-md border-input bg-background px-3 text-sm aria-invalid:border-destructive"
          aria-invalid
        />
      </DsFormField>
    </div>
  )
}

export function SectionCardsIndicators() {
  return (
    <GallerySection
      id="secao-04"
      number="04"
      title="Cards e indicadores"
      description="DsCard, MetricCard, StatCard, DsProgressBar, AttributeBar e StatusBadge — valores sempre recebidos prontos, números tabulares."
    >
      <GalleryDemo label="MetricCard (valor, variação, tom semântico)">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Pontos da equipe"
            value="519"
            delta={{ value: '+32', direction: 'up', tone: 'positive' }}
            subValue="após GP Ímola"
          />
          <MetricCard
            label="Dano acumulado"
            value="18,4%"
            delta={{ value: '+2,1 p.p.', direction: 'up', tone: 'negative' }}
            valueTone="negative"
          />
          <MetricCard
            label="Fiabilidade do PU"
            value="91%"
            delta={{ value: 'estável', direction: 'flat' }}
            valueTone="positive"
          />
          <MetricCard
            label="Orçamento restante"
            value="R$ 12,4 mi"
            delta={{ value: '-8,0%', direction: 'down', tone: 'neutral' }}
            valueTone="warning"
          />
        </div>
      </GalleryDemo>

      <GalleryDemo label="StatCard (compacto) e DsCard estruturada">
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <StatCard label="Vitórias" value="12" icon={Flag} />
            <StatCard label="Pódios" value="23" icon={Flag} valueTone="positive" />
          </div>
          <DsCard className="p-4 lg:col-span-2">
            <p className="font-display text-sm font-bold uppercase tracking-wide text-text-body">
              DsCard estruturada
            </p>
            <p className="mt-1 text-sm text-text-secondary">
              Cartão base do DS: superfície, borda e padding padronizados; cabeçalho, corpo e rodapé
              como slots do consumidor.
            </p>
          </DsCard>
        </div>
      </GalleryDemo>

      <GalleryDemo label="DsProgressBar e AttributeBar (integridade técnica, fixtures)">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <DsProgressBar
              label="Desenvolvimento do assoalho"
              value={72}
              displayValue="72%"
              tone="brand"
            />
            <DsProgressBar
              label="Risco de falha"
              value={35}
              displayValue="35%"
              tone="warning"
              size="sm"
            />
            <DsProgressBar
              label="Pressão orçamentária"
              value={88}
              displayValue="88%"
              tone="negative"
            />
          </div>
          <div className="flex flex-col gap-3">
            <AttributeBar label="Aero" value={84} tone="brand" />
            <AttributeBar label="Motor" value={69} tone="positive" />
            <AttributeBar label="Freios" value={42} tone="negative" />
            <AttributeBar label="Câmbio" value={90} tone="info" />
          </div>
        </div>
      </GalleryDemo>

      <GalleryDemo label="StatusBadge — estados semânticos">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status="success">Confirmado</StatusBadge>
          <StatusBadge status="danger">Reprovado</StatusBadge>
          <StatusBadge status="warning">Em análise</StatusBadge>
          <StatusBadge status="info">Em andamento</StatusBadge>
          <StatusBadge status="special">Beta</StatusBadge>
          <StatusBadge status="neutral">Encerrado</StatusBadge>
        </div>
      </GalleryDemo>
    </GallerySection>
  )
}
