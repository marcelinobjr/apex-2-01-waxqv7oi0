import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Car, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { teams } from '@/data/game'
import {
  GARAGEM_3D_CAMERA_PRESETS,
  GARAGEM_3D_DEFAULT_CAMERA_ID,
  GARAGEM_3D_DEFAULT_COMPOUND_ID,
  GARAGEM_3D_TYRE_COMPOUNDS,
  lightenHex,
  type Garagem3dTeamStyle,
} from '@/config/garagem3dAssets'
import { criarGaragem, type Garagem3dSceneHandle } from '@/services/garagem3dScene'
import { carregarPistas } from '@/lib/race3d/track'

/**
 * Garagem 3D — ver os carros com a pintura real de cada equipe.
 *
 * Enxuta de propósito: nada de interruptor de bancada (modelo candidato,
 * textura de teste, rodas girando). Fica o que interessa — escolher a equipe,
 * ver a pintura dela, trocar o composto de pneu e escolher a câmera.
 *
 * Só leitura: as cores vêm do catálogo de equipes do jogo; nada é gravado.
 */

/** Estilo de pintura a partir do catálogo de equipes. */
function estiloDaEquipe(teamId: string): Garagem3dTeamStyle | null {
  const equipe = teams.find((t) => t.id === teamId)
  if (!equipe) return null
  const principal = equipe.corPrimaria || '#18233b'
  return {
    teamName: equipe.nome,
    principal,
    secundaria: equipe.corSecundaria || '#2c3139',
    // o catálogo não tem terceira cor: os frisos são a principal clareada
    destaque: lightenHex(principal, 0.55),
  }
}

export default function Garagem3dPage() {
  const navigate = useNavigate()
  const containerRef = useRef<HTMLDivElement>(null)
  const cenaRef = useRef<Garagem3dSceneHandle | null>(null)

  const equipes = useMemo(() => teams.filter((t) => Boolean(t.nome)), [])
  const [equipeId, setEquipeId] = useState(equipes[0]?.id ?? '')
  const [compostoId, setCompostoId] = useState(GARAGEM_3D_DEFAULT_COMPOUND_ID)
  const [cameraId, setCameraId] = useState(GARAGEM_3D_DEFAULT_CAMERA_ID)

  const [carregando, setCarregando] = useState(true)
  const [progresso, setProgresso] = useState(0)
  const [erro, setErro] = useState<string | null>(null)
  const [info, setInfo] = useState<{ url: string; triangles: number } | null>(null)
  const [totalPistas, setTotalPistas] = useState<number | null>(null)

  const estilo = useMemo(() => estiloDaEquipe(equipeId), [equipeId])
  const composto = useMemo(
    () =>
      GARAGEM_3D_TYRE_COMPOUNDS.find((c) => c.id === compostoId) ?? GARAGEM_3D_TYRE_COMPOUNDS[0],
    [compostoId],
  )

  // quantas pistas o jogo tem (mostra que o 3D já conhece todas)
  useEffect(() => {
    carregarPistas()
      .then((lista) => setTotalPistas(lista.length))
      .catch(() => setTotalPistas(null))
  }, [])

  // monta a cena uma vez
  useEffect(() => {
    const container = containerRef.current
    if (!container || !estilo) return

    cenaRef.current?.dispose()
    cenaRef.current = null
    container.innerHTML = ''
    setCarregando(true)
    setErro(null)

    try {
      cenaRef.current = criarGaragem({
        container,
        teamStyle: estilo,
        compound: composto,
        cameraId,
        onProgress: (f) => setProgresso(Math.round(f * 100)),
        onReady: () => setCarregando(false),
        onError: (motivo) => {
          setErro(motivo)
          setCarregando(false)
        },
        onModelInfo: setInfo,
      })
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
      setCarregando(false)
    }

    return () => {
      cenaRef.current?.dispose()
      cenaRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // troca de equipe / composto / câmera sem remontar a cena
  useEffect(() => {
    if (estilo) cenaRef.current?.setTeamStyle(estilo)
  }, [estilo])

  useEffect(() => {
    cenaRef.current?.setCompound(composto)
  }, [composto])

  useEffect(() => {
    cenaRef.current?.setCamera(cameraId)
  }, [cameraId])

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft className="mr-1 size-4" />
          Voltar
        </Button>
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Car className="size-5" />
            Garagem
          </h1>
          <p className="text-xs text-muted-foreground">
            O carro no box, com a pintura da equipe.
            {totalPistas ? ` As ${totalPistas} pistas do jogo estão em 3D.` : ''}
          </p>
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <div className="relative h-[52vh] min-h-[320px] w-full bg-[#14161b]">
            <div ref={containerRef} className="absolute inset-0" />

            {carregando && !erro && (
              <div className="absolute inset-0 grid place-items-center bg-black/70 text-white">
                <div className="flex flex-col items-center gap-3">
                  <LoaderCircle className="size-6 animate-spin" />
                  <p className="text-sm">Carregando o carro… {progresso}%</p>
                </div>
              </div>
            )}

            {erro && (
              <div className="absolute inset-0 grid place-items-center bg-black/85 p-6 text-center text-white">
                <div className="max-w-md space-y-2">
                  <p className="font-semibold">O carro não carregou</p>
                  <p className="text-xs text-white/70">{erro}</p>
                  <p className="text-[11px] text-white/40">
                    O modelo vem do repositório de assets do APEX. Sem rede, a garagem fica vazia.
                  </p>
                  <Button size="sm" onClick={() => window.location.reload()}>
                    Tentar de novo
                  </Button>
                </div>
              </div>
            )}

            {info && !carregando && !erro && (
              <div className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-[10px] text-white/60 backdrop-blur">
                {info.url} · {info.triangles.toLocaleString('pt-BR')} triângulos
              </div>
            )}
          </div>

          {/* Controles: equipe, composto, câmera */}
          <div className="flex flex-wrap items-end gap-4 border-t border-border/60 p-4">
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label className="text-xs">Equipe</Label>
              <Select value={equipeId} onValueChange={setEquipeId}>
                <SelectTrigger>
                  <SelectValue placeholder="Escolha a equipe" />
                </SelectTrigger>
                <SelectContent>
                  {equipes.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      <span className="flex items-center gap-2">
                        <span
                          className="inline-block size-3 rounded-sm"
                          style={{ backgroundColor: e.corPrimaria || '#888' }}
                        />
                        {e.nome}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-[170px] space-y-1.5">
              <Label className="text-xs">Pneu</Label>
              <Select value={compostoId} onValueChange={setCompostoId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GARAGEM_3D_TYRE_COMPOUNDS.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex items-center gap-2">
                        <span
                          className="inline-block size-3 rounded-full border border-black/30"
                          style={{ backgroundColor: c.cor }}
                        />
                        {c.nome}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-[190px] space-y-1.5">
              <Label className="text-xs">Câmera</Label>
              <Select value={cameraId} onValueChange={setCameraId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GARAGEM_3D_CAMERA_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <p className="text-[11px] text-muted-foreground">
        Arraste para girar, use a roda para aproximar. A pintura é a cor da equipe no catálogo do
        jogo — nenhuma informação é gravada.
      </p>
    </div>
  )
}
