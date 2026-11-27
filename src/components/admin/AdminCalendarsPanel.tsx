import React, { useState, useEffect, useMemo } from 'react'
import {
  Calendar as CalendarIcon,
  Plus,
  Trash2,
  GripVertical,
  Flag,
  Zap,
  Save,
  Send,
  Eye,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Layers,
  Search,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import { activeCircuits, getCircuitById } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
import {
  officialCalendarService,
  OfficialCalendarRecord,
  CalendarRoundConfig,
  WeekendFormatType,
  buildCanonicalPresetRounds,
  validateCalendarConfiguration,
  getWeekendSessions,
} from '@/services/calendarService'

export function AdminCalendarsPanel() {
  const [selectedYear, setSelectedYear] = useState<number>(2026)
  const [selectedUniverse, setSelectedUniverse] = useState<string>('f1_oficial')
  const [calendars, setCalendars] = useState<OfficialCalendarRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [currentCalendarId, setCurrentCalendarId] = useState<string | null>(null)
  const [rounds, setRounds] = useState<CalendarRoundConfig[]>([])
  const [notes, setNotes] = useState<string>('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [circuitSelectorOpen, setCircuitSelectorOpen] = useState(false)
  const [circuitSearch, setCircuitSearch] = useState('')

  // Drag-and-drop HTML5 nativo state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)

  // Carregar calendários existentes
  const loadCalendars = async () => {
    setLoading(true)
    try {
      const list = await officialCalendarService.listCalendars({
        year: selectedYear,
        universe_type: selectedUniverse,
      })
      setCalendars(list)

      // Se houver algum calendário publicado ou rascunho, carrega o mais recente
      if (list.length > 0) {
        const active = list[0]
        setCurrentCalendarId(active.id)
        setRounds(active.rounds || [])
        setNotes(active.notes || '')
      } else {
        // Sem autopreenchimento forçado: inicia vazio para o admin escolher explicitamente
        setCurrentCalendarId(null)
        setRounds([])
        setNotes('')
      }
    } catch (err) {
      console.error('Erro ao carregar calendários:', err)
      toast.error('Erro ao buscar calendários do servidor.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadCalendars()
  }, [selectedYear, selectedUniverse])

  // Métricas calculadas
  const sprintsCount = useMemo(() => rounds.filter((r) => r.has_sprint).length, [rounds])
  const roundsCount = rounds.length
  const validation = useMemo(() => validateCalendarConfiguration(rounds), [rounds])

  // Circuitos já escolhidos
  const selectedCircuitIds = useMemo(() => new Set(rounds.map((r) => r.circuit_id)), [rounds])

  // Circuitos ativos disponíveis para adicionar (estritamente 41 circuitos ativos, excluindo CIR-0033 e CIR-0041)
  const availableCircuits = useMemo(() => {
    return activeCircuits.filter((c) => {
      // Adelaide e Brasília permanecem inativos
      if (c.id === 'CIR-0033' || c.id === 'CIR-0041') return false
      // Sem duplicados no mesmo calendário
      if (selectedCircuitIds.has(c.id)) return false

      if (!circuitSearch.trim()) return true
      const q = circuitSearch.toLowerCase()
      return (
        c.nome.toLowerCase().includes(q) ||
        c.pais.toLowerCase().includes(q) ||
        c.codigoPais.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)
      )
    })
  }, [selectedCircuitIds, circuitSearch])

  // Ações de manipulação do calendário
  const handleAddCircuit = (circuitId: string) => {
    if (rounds.length >= 24) {
      toast.error('O calendário já atingiu o limite regulamentar de 24 etapas.')
      return
    }

    const circ = getCircuitById(circuitId)
    if (!circ || !circ.active || circ.id === 'CIR-0033' || circ.id === 'CIR-0041') {
      toast.error('Circuito indisponível ou inativo.')
      return
    }

    const nextRoundNumber = rounds.length + 1
    const newRound: CalendarRoundConfig = {
      round: nextRoundNumber,
      circuit_id: circ.id,
      track_name: circ.nome,
      country_code: circ.codigoPais,
      country_name: circ.pais,
      length_km: circ.extensaoKm,
      laps: circ.voltas,
      format: 'CONVENTIONAL',
      has_sprint: false,
      sessions: getWeekendSessions('CONVENTIONAL'),
    }

    setRounds([...rounds, newRound])
    toast.success(`${circ.nome} adicionado como Etapa #${nextRoundNumber}!`)
  }

  const handleRemoveRound = (index: number) => {
    const updated = rounds.filter((_, i) => i !== index)
    // Reindexar rounds
    const reindexed = updated.map((r, i) => ({
      ...r,
      round: i + 1,
    }))
    setRounds(reindexed)
  }

  const handleToggleSprint = (index: number) => {
    const target = rounds[index]
    const nextSprintState = !target.has_sprint
    const nextFormat: WeekendFormatType = nextSprintState ? 'SPRINT' : 'CONVENTIONAL'

    const updated = [...rounds]
    updated[index] = {
      ...target,
      has_sprint: nextSprintState,
      format: nextFormat,
      sessions: getWeekendSessions(nextFormat),
    }
    setRounds(updated)
  }

  const handleMoveRound = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= rounds.length) return
    const reordered = [...rounds]
    const [moved] = reordered.splice(fromIndex, 1)
    reordered.splice(toIndex, 0, moved)
    // Reindexar rounds
    const reindexed = reordered.map((r, i) => ({
      ...r,
      round: i + 1,
    }))
    setRounds(reindexed)
  }

  // Drag and drop HTML5 handlers
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', `${index}`)
  }

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragOverIndex !== index) {
      setDragOverIndex(index)
    }
  }

  const handleDragLeave = () => {
    setDragOverIndex(null)
  }

  const handleDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault()
    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedIndex(null)
      setDragOverIndex(null)
      return
    }

    handleMoveRound(draggedIndex, dropIndex)
    setDraggedIndex(null)
    setDragOverIndex(null)
  }

  // Carregar preset oficial canônico (explícito a pedido do usuário)
  const handleApplyPreset = () => {
    const presetRounds = buildCanonicalPresetRounds()
    setRounds(presetRounds)
    toast.success('Preset Oficial FIA 2026 carregado (24 etapas com 6 Sprints).')
  }

  const handleClear = () => {
    setRounds([])
    setCurrentCalendarId(null)
    toast.info('Calendário limpo.')
  }

  // Salvar Rascunho
  const handleSaveDraft = async () => {
    if (rounds.length === 0) {
      toast.error('Adicione ao menos um circuito antes de salvar.')
      return
    }

    setSaving(true)
    try {
      const saved = await officialCalendarService.saveDraft({
        id: currentCalendarId || undefined,
        year: selectedYear,
        universe_type: selectedUniverse,
        rounds,
        notes,
      })
      setCurrentCalendarId(saved.id)
      toast.success(`Rascunho ${saved.name} salvo com sucesso!`)
      loadCalendars()
    } catch (err) {
      console.error(err)
      toast.error('Erro ao salvar rascunho.')
    } finally {
      setSaving(false)
    }
  }

  // Publicar Calendário
  const handlePublish = async () => {
    if (!validation.valid) {
      toast.error(validation.errors[0] || 'Calendário não atende aos requisitos oficiais.')
      return
    }

    setSaving(true)
    try {
      // 1. Garante que está salvo antes de publicar
      const saved = await officialCalendarService.saveDraft({
        id: currentCalendarId || undefined,
        year: selectedYear,
        universe_type: selectedUniverse,
        rounds,
        notes,
      })

      // 2. Publica no backend
      const published = await officialCalendarService.publishCalendar(saved.id)
      setCurrentCalendarId(published.id)
      toast.success(
        `Calendário Oficial ${selectedYear} (${selectedUniverse}) publicado com sucesso!`,
      )
      loadCalendars()
    } catch (err: unknown) {
      console.error(err)
      const msg = err instanceof Error ? err.message : 'Erro ao publicar calendário.'
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  const activeRecord = calendars.find((c) => c.id === currentCalendarId)

  return (
    <div className="space-y-6">
      {/* 1. Barra Superior: Filtros de Ano, Universo e Métricas */}
      <div className="rounded-xl border border-border/60 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border/40">
          <div>
            <h2 className="text-xl font-black text-white flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-red-500" />
              ADM → Calendários Oficiais da Temporada
            </h2>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">
              Configuração canônica do calendário oficial, ordenação por arrastar e soltar e
              definição dos fins de semana Sprint.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {activeRecord && (
              <Badge
                variant="outline"
                className={`font-mono text-xs px-2.5 py-1 ${
                  activeRecord.status === 'PUBLISHED'
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400 font-bold'
                    : 'border-amber-500/50 bg-amber-500/10 text-amber-400'
                }`}
              >
                {activeRecord.status === 'PUBLISHED' ? 'OFICIAL PUBLICADO' : 'RASCUNHO'} · v
                {activeRecord.version}
              </Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleApplyPreset}
              className="text-xs font-mono gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Carregar Preset 2026
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleClear}
              className="text-xs font-mono text-neutral-400 hover:text-white gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Limpar
            </Button>
          </div>
        </div>

        {/* Seletores de Contexto */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="text-xs font-mono text-muted-foreground block mb-1">
              Ano / Temporada:
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="w-full bg-black/60 border border-border/60 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-red-500"
            >
              <option value={2026}>2026 (FIA APEX World Championship)</option>
              <option value={2027}>2027</option>
              <option value={2028}>2028</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-mono text-muted-foreground block mb-1">Universo:</label>
            <select
              value={selectedUniverse}
              onChange={(e) => setSelectedUniverse(e.target.value)}
              className="w-full bg-black/60 border border-border/60 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-red-500"
            >
              <option value="f1_oficial">f1_oficial (Grid Homologado 11 Equipes)</option>
              <option value="grid_expandido">grid_expandido (Grid Completo)</option>
              <option value="livre">livre (Universo Aberto)</option>
            </select>
          </div>

          {/* Contador de Etapas e Sprints */}
          <div className="p-2.5 rounded-lg bg-black/40 border border-border/40 flex items-center justify-around">
            <div className="text-center">
              <span className="text-[10px] font-mono text-muted-foreground block uppercase">
                Etapas
              </span>
              <strong
                className={`text-lg font-black font-mono ${
                  roundsCount === 24 ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {roundsCount} / 24
              </strong>
            </div>
            <div className="h-8 w-px bg-border/40" />
            <div className="text-center">
              <span className="text-[10px] font-mono text-muted-foreground block uppercase">
                Sprints
              </span>
              <strong className="text-lg font-black font-mono text-purple-400">
                {sprintsCount}
              </strong>
            </div>
          </div>

          {/* Botões de Ação */}
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewOpen(true)}
              disabled={rounds.length === 0}
              className="flex-1 text-xs font-bold gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" /> Visualizar
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSaveDraft}
              disabled={saving || rounds.length === 0}
              className="flex-1 text-xs font-bold gap-1.5"
            >
              <Save className="w-3.5 h-3.5" /> Salvar Rascunho
            </Button>
            <Button
              size="sm"
              onClick={handlePublish}
              disabled={saving || !validation.valid}
              className="flex-1 text-xs font-bold gap-1.5 bg-red-600 hover:bg-red-700 text-white shadow-lg shadow-red-600/20"
            >
              <Send className="w-3.5 h-3.5" /> Publicar
            </Button>
          </div>
        </div>

        {/* Alerta de Validação */}
        {!validation.valid && rounds.length > 0 && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <div className="space-y-1">
              <strong className="block text-white">
                Pendências para Homologação e Publicação:
              </strong>
              {validation.errors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. Grid Principal: Editor de Sequência (Arrastar e Soltar) + Seletor de Circuitos */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Coluna Esquerda/Central (2 colunas): Lista Ordenada de 24 Etapas */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-red-500" /> Sequência Oficial dos Grandes Prêmios (
              {rounds.length} / 24)
            </h3>
            <span className="text-[11px] font-mono text-muted-foreground">
              Arraste para reordenar a sequência da temporada
            </span>
          </div>

          {rounds.length === 0 ? (
            <div className="p-12 text-center rounded-xl border border-dashed border-border/60 bg-card/20 space-y-3">
              <CalendarIcon className="w-10 h-10 text-muted-foreground mx-auto" />
              <p className="text-sm font-bold text-white">Nenhum circuito selecionado</p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Selecione os circuitos na lista lateral ou utilize o botão "Carregar Preset 2026"
                para montar o calendário oficial. Adelaide (CIR-0033) e Brasília (CIR-0041)
                permanecem inativos e não podem ser adicionados.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={handleApplyPreset}
                className="text-xs font-mono mt-2"
              >
                Carregar Preset FIA 2026
              </Button>
            </div>
          ) : (
            <div className="space-y-2 max-h-[700px] overflow-y-auto pr-1">
              {rounds.map((round, idx) => {
                const isOver = dragOverIndex === idx
                return (
                  <div
                    key={`${round.circuit_id}-${idx}`}
                    draggable
                    onDragStart={(e) => handleDragStart(e, idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, idx)}
                    className={`rounded-xl border p-3.5 backdrop-blur transition-all flex items-center gap-3 select-none ${
                      isOver
                        ? 'border-red-500 bg-red-500/10 scale-[1.01]'
                        : round.has_sprint
                          ? 'border-purple-500/40 bg-purple-950/20'
                          : 'border-border/50 bg-black/40 hover:bg-black/60'
                    }`}
                  >
                    {/* Alça de Arrastar */}
                    <div
                      className="cursor-grab active:cursor-grabbing text-neutral-500 hover:text-white p-1"
                      title="Arraste para reordenar"
                    >
                      <GripVertical className="w-4 h-4" />
                    </div>

                    {/* Número da Etapa */}
                    <div className="w-10 text-center shrink-0">
                      <span className="text-xs font-black font-mono px-2 py-1 rounded bg-neutral-800 text-white">
                        {String(round.round).padStart(2, '0')}
                      </span>
                    </div>

                    {/* SVG em Miniatura */}
                    <div className="w-14 h-10 rounded-lg bg-black/80 border border-border/40 overflow-hidden flex items-center justify-center p-1 shrink-0">
                      <img
                        src={assetsResolver.circuitSvg(round.circuit_id)}
                        alt=""
                        className="max-h-full max-w-full object-contain filter invert opacity-90"
                      />
                    </div>

                    {/* Detalhes do Circuito */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-white truncate">
                          {round.track_name}
                        </h4>
                        <Badge
                          variant="secondary"
                          className="text-[10px] font-mono px-1.5 py-0 bg-neutral-800 text-neutral-300 shrink-0"
                        >
                          <Flag className="w-2.5 h-2.5 mr-1 inline" />
                          {round.country_code} · {round.country_name}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-mono text-muted-foreground mt-0.5">
                        <span>{round.length_km} km</span>
                        <span>·</span>
                        <span>{round.laps} voltas</span>
                        <span>·</span>
                        <span className="text-[10px] text-neutral-400">{round.circuit_id}</span>
                      </div>
                    </div>

                    {/* Seletor Individual de Sprint */}
                    <div className="flex items-center gap-2 shrink-0 px-2 py-1 rounded-lg bg-black/40 border border-border/30">
                      <Zap
                        className={`w-3.5 h-3.5 ${
                          round.has_sprint ? 'text-purple-400 fill-purple-400' : 'text-neutral-500'
                        }`}
                      />
                      <span className="text-[11px] font-mono text-neutral-300 hidden sm:inline">
                        Sprint:
                      </span>
                      <Switch
                        checked={round.has_sprint}
                        onCheckedChange={() => handleToggleSprint(idx)}
                        className="data-[state=checked]:bg-purple-600"
                      />
                    </div>

                    {/* Botões de Mover Rápido (Up/Down) e Remover */}
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-neutral-400 hover:text-white"
                        disabled={idx === 0}
                        onClick={() => handleMoveRound(idx, idx - 1)}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-neutral-400 hover:text-white"
                        disabled={idx === rounds.length - 1}
                        onClick={() => handleMoveRound(idx, idx + 1)}
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-red-400 hover:text-red-300 hover:bg-red-500/10"
                        onClick={() => handleRemoveRound(idx)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Coluna Direita (1 coluna): Banco de Circuitos Ativos Disponíveis */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-400" /> Circuitos Disponíveis (
              {availableCircuits.length})
            </h3>
            <Badge variant="outline" className="text-[10px] font-mono">
              Catálogo Ativo (41)
            </Badge>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar circuito por nome ou país..."
              value={circuitSearch}
              onChange={(e) => setCircuitSearch(e.target.value)}
              className="pl-8 bg-black/40 border-border/50 text-xs font-mono h-8"
            />
          </div>

          <div className="space-y-1.5 max-h-[650px] overflow-y-auto pr-1">
            {availableCircuits.map((circ) => (
              <div
                key={circ.id}
                className="p-2.5 rounded-lg border border-border/30 bg-black/30 hover:bg-black/50 transition-all flex items-center justify-between gap-2 text-xs font-mono"
              >
                <div className="min-w-0">
                  <p className="text-white font-bold truncate">{circ.nome}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {circ.pais} ({circ.codigoPais}) · {circ.voltas} voltas · {circ.extensaoKm} km
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={rounds.length >= 24}
                  onClick={() => handleAddCircuit(circ.id)}
                  className="h-7 px-2.5 text-xs font-bold border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 shrink-0"
                >
                  <Plus className="w-3 h-3 mr-1" /> Adicionar
                </Button>
              </div>
            ))}
            {availableCircuits.length === 0 && (
              <div className="p-6 text-center text-xs text-muted-foreground font-mono">
                {rounds.length >= 24
                  ? 'Limite de 24 circuitos já atingido no calendário.'
                  : 'Nenhum circuito disponível correspondente.'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Modal de Visualização Completa do Calendário */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto bg-neutral-950 border-neutral-800 text-white">
          <DialogHeader>
            <DialogTitle className="text-xl font-black flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-red-500" /> Prévia do Calendário Oficial{' '}
              {selectedYear} ({selectedUniverse})
            </DialogTitle>
            <DialogDescription className="text-xs font-mono text-neutral-400">
              {rounds.length} Grandes Prêmios homologados · {sprintsCount} Fins de Semana Sprint ·
              Regulamento APEX/2026 Doc Mestre v2.2
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {rounds.map((round) => (
              <div
                key={round.round}
                className={`p-3.5 rounded-xl border flex flex-col justify-between space-y-2 ${
                  round.has_sprint
                    ? 'border-purple-500/50 bg-purple-950/20'
                    : 'border-neutral-800 bg-neutral-900/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-neutral-800 text-white">
                    ETAPA {String(round.round).padStart(2, '0')}
                  </span>
                  {round.has_sprint ? (
                    <Badge className="bg-purple-600 text-white font-mono text-[10px] gap-1">
                      <Zap className="w-3 h-3" /> FIM DE SEMANA SPRINT
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] font-mono border-neutral-700">
                      GP CONVENCIONAL
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-12 h-10 rounded-lg bg-black/80 border border-neutral-800 flex items-center justify-center p-1 shrink-0">
                    <img
                      src={assetsResolver.circuitSvg(round.circuit_id)}
                      alt=""
                      className="max-h-full max-w-full object-contain filter invert opacity-90"
                    />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white leading-tight">
                      {round.track_name}
                    </h4>
                    <p className="text-[11px] font-mono text-neutral-400">
                      {round.country_name} ({round.country_code}) · {round.laps} voltas
                    </p>
                  </div>
                </div>

                {/* Sequência de Sessões Programadas */}
                <div className="pt-2 border-t border-neutral-800/80">
                  <span className="text-[10px] font-mono text-neutral-500 block uppercase mb-1">
                    Sequência das Sessões ({round.sessions.length}):
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {round.sessions.map((sess, sIdx) => (
                      <span
                        key={sIdx}
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
                          sess.sessionType === 'SPRINT'
                            ? 'bg-purple-500/30 text-purple-300 border border-purple-500/40'
                            : sess.sessionType === 'RACE'
                              ? 'bg-red-500/30 text-red-300 border border-red-500/40'
                              : sess.sessionType === 'QUALIFYING'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-neutral-800 text-neutral-300'
                        }`}
                      >
                        {sess.code}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <DialogFooter className="pt-4 border-t border-neutral-800">
            <Button variant="outline" onClick={() => setPreviewOpen(false)}>
              Fechar Prévia
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
