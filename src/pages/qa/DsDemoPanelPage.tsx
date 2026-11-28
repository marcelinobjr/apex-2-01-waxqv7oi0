/**
 * APEX-REDESIGN-00 — Página demonstrativa única do Design System (rota /qa/design-system).
 *
 * Escopo reduzido (decisão do usuário): UMA página integrada — painel de gestão
 * da Ferrari — em vez das 8 seções anteriores. Layout segue as pranchas
 * aprovadas dos grupos 02 e 17 apenas como REFERÊNCIA VISUAL.
 *
 * Dados 100% fictícios (src/pages/qa/dsGalleryFixtures.ts), sem tocar em
 * carreira, serviços, PocketBase ou no motor esportivo. APEX-ASSET-CANON-01:
 * emblema, carro, retratos e logotipo vêm dos resolvedores canônicos.
 *
 * Exclusivamente APRESENTACIONAL: nenhum cálculo de negócio, nenhuma escrita.
 */
import * as React from 'react'
import { Gauge, Trophy, Users, Wrench } from 'lucide-react'
import {
  AttributeBar,
  ConfirmationDialog,
  ContextSidebar,
  type ContextSidebarSection,
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHeader,
  DsDataTable,
  type DsDataColumn,
  DsProgressBar,
  MetricCard,
  NavigationTabs,
  PageHeader,
  SectionHeader,
  StatCard,
  StatusBadge,
} from '@/components/ds'
import {
  APEX_LOGO_URL,
  DEMO_CAR_ATTRIBUTES,
  DEMO_CONSTRUCTOR_STANDINGS,
  DEMO_DRIVERS,
  DEMO_INDICADORES,
  DEMO_INTEGRIDADE,
  FERRARI,
  type DemoStandingRow,
} from './dsGalleryFixtures'

const STATUS_LABEL: Record<
  DemoStandingRow['status'],
  { label: string; status: 'success' | 'info' | 'neutral' }
> = {
  lider: { label: 'Líder', status: 'success' },
  'na-zona': { label: 'Na zona', status: 'info' },
  fora: { label: 'Fora', status: 'neutral' },
}

const SIDEBAR_SECTIONS: ContextSidebarSection[] = [
  {
    id: 'gestao',
    title: 'Gestão',
    items: [
      { id: 'visao-geral', label: 'Visão geral' },
      { id: 'pilotos', label: 'Pilotos', meta: '2' },
      { id: 'carro', label: 'Carro e P&D' },
      { id: 'estrategia', label: 'Estratégia' },
    ],
  },
  {
    id: 'campeonato',
    title: 'Campeonato',
    items: [
      { id: 'classificacao', label: 'Classificação' },
      { id: 'calendario', label: 'Calendário', meta: '24' },
      { id: 'regulamentos', label: 'Regulamentos', disabled: true },
    ],
  },
]

export default function DsGalleryPage() {
  const [activeSidebar, setActiveSidebar] = React.useState('visao-geral')
  const [activeTab, setActiveTab] = React.useState('resumo')
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [confirmLoading, setConfirmLoading] = React.useState(false)

  const columns: Array<DsDataColumn<DemoStandingRow>> = [
    { key: 'pos', header: 'Pos', width: 'w-14', align: 'center' },
    {
      key: 'team',
      header: 'Equipe',
      render: (row) => (
        <span className="flex items-center gap-2">
          <img
            src={FERRARI.emblemUrl === row.teamId ? FERRARI.emblemUrl : undefined}
            alt=""
            width={20}
            height={20}
            className="hidden"
            aria-hidden="true"
          />
          <span className="truncate">{row.team}</span>
        </span>
      ),
    },
    { key: 'points', header: 'Pontos', align: 'right' },
    { key: 'wins', header: 'Vitórias', align: 'right' },
    { key: 'podiums', header: 'Pódios', align: 'right' },
    {
      key: 'status',
      header: 'Estado',
      align: 'center',
      render: (row) => (
        <StatusBadge status={STATUS_LABEL[row.status].status}>
          {STATUS_LABEL[row.status].label}
        </StatusBadge>
      ),
    },
  ]

  const handleConfirm = () => {
    setConfirmLoading(true)
    window.setTimeout(() => {
      setConfirmLoading(false)
      setConfirmOpen(false)
    }, 600)
  }

  return (
    <div className="min-h-dvh bg-background p-4 md:p-6 lg:p-8">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6">
        {/* Cabeçalho do produto: logotipo oficial do APEX + emblema da equipe */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-surface px-4 py-3">
          <div className="flex min-w-0 items-center gap-4">
            <img
              src={APEX_LOGO_URL}
              alt="APEX GP Manager 2.0"
              width={140}
              height={47}
              className="h-auto w-[120px] md:w-[140px]"
            />
            <span aria-hidden="true" className="hidden h-8 w-px bg-border md:block" />
            <img
              src={FERRARI.emblemUrl}
              alt={`Emblema oficial da ${FERRARI.name}`}
              width={40}
              height={40}
              className="h-10 w-10 rounded-md object-contain"
            />
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold uppercase tracking-wide text-text-body">
                {FERRARI.name}
              </p>
              <p className="text-xs text-text-secondary">Painel demonstrativo do Design System</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status="success">Temporada ativa</StatusBadge>
            <StatusBadge status="special">Demo</StatusBadge>
          </div>
        </header>

        <PageHeader
          eyebrow="APEX GP Manager 2.0 — Galeria do Design System"
          title="Painel de gestão da equipe"
          description="Página demonstrativa com dados 100% fictícios (fixtures isoladas). Nenhuma carreira real é lida ou modificada."
          actions={
            <>
              <DsButton variant="outline" size="sm" onClick={() => setConfirmOpen(true)}>
                Confirmar estratégia
              </DsButton>
              <DsButton variant="primary" size="sm" loading={false} disabled>
                Salvar rascunho
              </DsButton>
            </>
          }
        />

        <NavigationTabs
          aria-label="Seções do painel demonstrativo"
          items={[
            { value: 'resumo', label: 'Resumo' },
            { value: 'pilotos', label: 'Pilotos' },
            { value: 'carro', label: 'Carro' },
            {
              value: 'corrida',
              label: 'Corrida',
              badge: <span className="text-xs text-gold">•</span>,
            },
          ]}
          value={activeTab}
          onValueChange={setActiveTab}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          {/* ContextSidebar: drawer embutido em telas menores, fixa a partir de lg */}
          <aside className="lg:sticky lg:top-6 lg:self-start">
            <div className="lg:hidden">
              <ContextSidebar
                sections={SIDEBAR_SECTIONS}
                activeId={activeSidebar}
                onSelect={setActiveSidebar}
                mode="drawer"
                drawerLabel="Navegação do painel"
              />
            </div>
            <div className="hidden lg:block">
              <ContextSidebar
                sections={SIDEBAR_SECTIONS}
                activeId={activeSidebar}
                onSelect={setActiveSidebar}
                mode="static"
              />
            </div>
          </aside>

          <div className="flex min-w-0 flex-col gap-6">
            {/* Cards de indicadores */}
            <section aria-label="Indicadores da equipe">
              <SectionHeader title="Indicadores da temporada" />
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label={DEMO_INDICADORES[0].label}
                  value={DEMO_INDICADORES[0].value}
                  subValue={DEMO_INDICADORES[0].subValue}
                  delta={DEMO_INDICADORES[0].delta}
                  valueTone={DEMO_INDICADORES[0].valueTone}
                  icon={Trophy}
                />
                <MetricCard
                  label={DEMO_INDICADORES[1].label}
                  value={DEMO_INDICADORES[1].value}
                  subValue={DEMO_INDICADORES[1].subValue}
                  delta={DEMO_INDICADORES[1].delta}
                  valueTone={DEMO_INDICADORES[1].valueTone}
                  icon={Gauge}
                />
                <MetricCard
                  label={DEMO_INDICADORES[2].label}
                  value={DEMO_INDICADORES[2].value}
                  subValue={DEMO_INDICADORES[2].subValue}
                  delta={DEMO_INDICADORES[2].delta}
                  valueTone={DEMO_INDICADORES[2].valueTone}
                  icon={Wrench}
                />
                <MetricCard
                  label={DEMO_INDICADORES[3].label}
                  value={DEMO_INDICADORES[3].value}
                  subValue={DEMO_INDICADORES[3].subValue}
                  delta={DEMO_INDICADORES[3].delta}
                  valueTone={DEMO_INDICADORES[3].valueTone}
                  icon={Users}
                />
              </div>
            </section>

            {/* Pilotos: retratos oficiais + barras de integridade */}
            <section aria-label="Pilotos da equipe">
              <SectionHeader
                title="Dupla de pilotos"
                description="Retratos oficiais do catálogo APEX"
              />
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                {DEMO_DRIVERS.map((driver) => (
                  <DsCard key={driver.id}>
                    <DsCardBody className="flex items-center gap-4">
                      <img
                        src={driver.portraitUrl}
                        alt={`Retrato oficial de ${driver.name}`}
                        width={72}
                        height={112}
                        className="h-28 w-[72px] shrink-0 rounded-md object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-display text-sm font-bold uppercase tracking-wide text-text-body">
                            {driver.name}
                          </p>
                          <StatusBadge status="info">#{driver.number}</StatusBadge>
                        </div>
                        <p className="mt-0.5 text-xs text-text-secondary">
                          {driver.short} · Piloto titular · Contrato demo
                        </p>
                        <div className="mt-3 space-y-2">
                          <AttributeBar
                            label="Ritmo"
                            value={driver.id === 'pil_0048' ? 92 : 91}
                            tone="brand"
                          />
                          <AttributeBar
                            label="Constância"
                            value={driver.id === 'pil_0048' ? 88 : 84}
                            tone="info"
                          />
                          <AttributeBar
                            label="Experiência"
                            value={driver.id === 'pil_0048' ? 82 : 96}
                            tone="positive"
                          />
                        </div>
                      </div>
                    </DsCardBody>
                  </DsCard>
                ))}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              {/* Classificação de construtores (fixture) */}
              <DsCard>
                <DsCardHeader
                  title="Classificação de construtores"
                  description="Fixture fictícia para demonstração da tabela"
                />
                <DsCardBody className="overflow-x-auto">
                  <DsDataTable
                    columns={columns}
                    rows={DEMO_CONSTRUCTOR_STANDINGS}
                    rowKey={(row) => row.teamId}
                    highlightedRowKey={FERRARI.id}
                    density="compact"
                    caption="Classificação fictícia de construtores da página demonstrativa"
                  />
                </DsCardBody>
              </DsCard>

              {/* Carro oficial + desenvolvimento + integridade */}
              <div className="flex min-w-0 flex-col gap-6">
                <DsCard accentTop>
                  <DsCardHeader title="Carro oficial" description="Asset canônico do repositório" />
                  <DsCardBody>
                    <img
                      src={FERRARI.carUrl}
                      alt={`Carro oficial da ${FERRARI.name}`}
                      width={640}
                      height={360}
                      className="aspect-[16/9] w-full rounded-md object-cover"
                    />
                  </DsCardBody>
                </DsCard>

                <DsCard>
                  <DsCardHeader title="Desenvolvimento do carro" />
                  <DsCardBody className="space-y-3">
                    {DEMO_CAR_ATTRIBUTES.map((attr) => (
                      <DsProgressBar
                        key={attr.label}
                        label={attr.label}
                        value={attr.value}
                        displayValue={`${attr.value}`}
                        tone={attr.tone}
                        size="sm"
                      />
                    ))}
                  </DsCardBody>
                </DsCard>

                <DsCard>
                  <DsCardHeader title="Integridade" />
                  <DsCardBody className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
                    {DEMO_INTEGRIDADE.map((item) => (
                      <StatCard
                        key={item.label}
                        label={item.label}
                        value={`${item.value}`}
                        valueTone="default"
                      />
                    ))}
                  </DsCardBody>
                </DsCard>
              </div>
            </div>

            {/* Botões: todos os estados */}
            <section aria-label="Estados de botão">
              <SectionHeader title="Estados de botão" />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <DsButton variant="primary">Primário</DsButton>
                <DsButton variant="secondary">Secundário</DsButton>
                <DsButton variant="outline">Contorno</DsButton>
                <DsButton variant="tertiary">Terciário</DsButton>
                <DsButton variant="success">Sucesso</DsButton>
                <DsButton variant="destructive">Destrutivo</DsButton>
                <DsButton variant="primary" loading>
                  Salvando
                </DsButton>
                <DsButton variant="primary" disabled>
                  Desabilitado
                </DsButton>
                <DsButton variant="link">Link</DsButton>
              </div>
            </section>
          </div>
        </div>
      </div>

      <ConfirmationDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Confirmar estratégia da corrida"
        description="Fixture demonstrativa: nenhuma estratégia real é alterada."
        confirmLabel="Confirmar"
        cancelLabel="Cancelar"
        tone="primary"
        loading={confirmLoading}
        onConfirm={handleConfirm}
      />
    </div>
  )
}
