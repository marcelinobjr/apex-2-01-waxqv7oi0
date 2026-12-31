# DYN-00A — Auditoria de leitura: arquitetura de movimentação dos carros

Data: 31/12/2026 · Rodada somente de leitura — nenhuma alteração de código, serviço ou migração.
Escopo: cadeia movimentação + renderização da corrida ao vivo (/corrida-ao-vivo), corrida 2D (/corrida-2d) e representações auxiliares.

---

## A. Versão e commit efetivamente encontrados

| Fonte                            | Valor                                                                      | Leitura                                                               |
| -------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `src/config/version.ts`          | CANONICAL `0.0.1057`, ENGINE `0.0.1058`, APP `0.0.1058`                    | version.ts NÃO foi bumpado pela DYN-01                                |
| `package.json` (campo version)   | `0.0.1061`                                                                 | consistente com o relato DYN-01 v0.0.1061                             |
| `public/app-build-manifest.json` | `appVersion: v0.0.1060`, cache `apex-app-build-v0.0.1060-87b53868d285f200` | o ÚLTIMO ARTEFATO CONSTRUÍDO é v0.0.1060 — um passo ANTES do 0.0.1061 |

- **Commit `ee98b9d`:** não foi possível confirmar o hash diretamente nesta rodada (nenhuma ferramenta de git disponível ao agente). O que foi confirmado por leitura: **as alterações da DYN-01 ESTÃO PRESENTES no código atual** (detalhe em E). Ou seja, o conteúdo do commit está na árvore; a existência do hash exato e o HEAD/branch local dependem de verificação de git fora desta rodada.
- **Versão servida pelo preview:** o manifest de build indica **v0.0.1060** como último build. Se o commit da DYN-01 é o 0.0.1061, **há chance real de o preview estar servindo o build 0.0.1060, anterior à DYN-01** — o que, por si só, explicaria o usuário ainda ver o comportamento antigo. Depende de verificação em execução/git (classificado em F, H6).
- Convenção do projeto: version.ts fica com lag de um passo (aceito historicamente); aqui o lag é de **três** marcadores (1057/1058 vs 1061), indício de que o bump da DYN-01 foi feito só no package.json.

## B. Mapa simplificado da arquitetura

```
MOTOR ESPORTIVO (simulação por volta, única)
  raceInteractiveEngine.ts — stepInteractiveRaceLap
    ├─ calcula lapTime INDIVIDUAL por carro/volta (linhas ~4750–4849)
    └─ generateCurrentReplayFrame (5543–5615) → ReplayLapFrame (lapTimeS real por carro)
                                        │
        ┌───────────────────────────────┼─────────────────────────────────┐
        ▼ (corrida ao vivo)             ▼ (corrida 2D)                    ▼ (3D / outras)
  raceReplay.ts (buildRaceReplay)   Corrida2DPage.tsx                  Race3DPanel.tsx
  RaceLivePage.tsx                  PistaFisica.tsx                    PistaVivaCanvas.tsx
    ├─ RelogioDaCorrida (DYN-01)      └─ cenaCorrida.ts (montarCena/    motor PRÓPRIO,
    ├─ acumularTempos + montarEstados      avancar) + fisicaCarro.ts    simulação independente
    └─ CircuitLiveMap.tsx                — SIMULAÇÃO INDEPENDENTE      (parcialmente auditado)
        (render SVG, getPointAtLength)   (não consome o motor esportivo)
```

## C. Fluxo de movimentação — da origem ao renderizador (corrida ao vivo)

1. `raceInteractiveEngine.stepInteractiveRaceLap` calcula, **por carro**, `currentLapTimeS` (soma de baseDelta, composto, pneu, clima, asa, freio, pista viva etc., linhas 4782–4837) e acumula em `totalAccumulatedTimeS`.
2. `generateCurrentReplayFrame` (5543–5615) empacota o estado da volta em `ReplayLapFrame` com `lapTimeS: d.currentLapTimeS` (5570) — o tempo individual sobrevive até a tela.
3. `RaceLivePage` mantém `lapFrames` (via `raceReplay`/estado interativo) e deriva:
   - `currentFrame` a partir de **`visualLapProgress`** (1862–1871) — RELÓGIO DE TELA legado;
   - `temposDoMotor = acumularTempos(lapFrames)` (1893);
   - `estadosNaPista = montarEstados(currentFrame, temposDoMotor, tempoMotorS, …)` (1916–1922), com `tempoMotorS` vindos de `RelogioDaCorrida` avançado num RAF próprio (1931–1949).
4. `CircuitLiveMap` recebe `estadosNaPista` (3882) e, em `carPoints` (205–347), para cada carro:
   - se existe `estadoMotor` → `fracaoNoTracado(estadoMotor.fracaoDaVolta, finishFrac)` (312–315, caminho DYN-01);
   - senão → caminho LEGADO `(finishFrac + leaderFrac − gapFrac)` (315).
5. A coordenada FINAL é definida em `CircuitLiveMap.carPoints` por `trackEl.getPointAtLength(dist)` (316–318) — geometria SVG, única na tela ao vivo.

## D. CircuitLiveMap vs PistaFisica — mesmo estado esportivo?

**NÃO. São simulações independentes.**

- `PistaFisica` (props em 74–90) recebe apenas `pilotos: PilotoDaTela[]` (id, sigla, cor, livery, atributos, `gapS` opcional) — **não recebe** `ReplayLapFrame`, `estadosNaPista` nem tempos do motor. Internamente roda `cenaCorrida.montarCena/avancar` com `fisicaCarro` e relógio de tela próprio (`velocidadeTela`, `tocando`).
- Consequência: qualquer correção DYN-01 **não chega** à corrida 2D; ela tem motor próprio (posicionamento por `cenaCorrida`, grid por `largada.ts`).
- `CircuitLiveMap` é o único renderizador alimentado pelo estado do motor esportivo (via `estadosNaPista`).

## E. Situação das alterações da DYN-01

| Touchpoint relatado                                                         | Presente? | Evidência                                                                                                                                                              |
| --------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/services/raceTrackPosition.ts`                                         | ✅        | módulo inteiro é DYN-01 (cabeçalho 1–45; `RelogioDaCorrida` 76–130; `acumularTempos` 199–216; `posicaoEm` 225–247; `montarEstados` 263–349; `fracaoNoTracado` 360–363) |
| `RaceLivePage` (imports/relógio/estados)                                    | ✅        | 41–50, 1873–1949, 3882                                                                                                                                                 |
| `CircuitLiveMap` (consumo do estado)                                        | ✅        | 9, 25, 72, 232–235, 312–315                                                                                                                                            |
| `RelogioDaCorrida` / `montarEstados` / `acumularTempos` / `fracaoNoTracado` | ✅        | idem                                                                                                                                                                   |

**O código da DYN-01 está na árvore e é alcançado pelo renderizador** (fluxo C, passo 4 — ramo `estadoMotor` existe e é o preferido). "Chega ao renderizador" está comprovado por leitura; **se o build servido o contém** depende do ponto A (manifest em 0.0.1060).

## F. Hipóteses para a sincronização (classificadas)

1. **COMPROVADA por inspeção estática — DOIS RELÓGIOS EM PARALELO E INCOMPATÍVEIS.**
   `RaceLivePage` mantém o intervalo legado (2177–2215) que avança `visualLapProgress` a 1 volta / 20 s de TELA (2183), **e** o RAF da DYN-01 (1931–1949) que avança `tempoMotorS` a `ESCALA_PADRAO = 8` s de motor por s de tela (raceTrackPosition.ts 51, 111). `montarEstados` posiciona cada carro pelo `t` ABSOLUTO sobre a tabela de TODA a corrida (posicaoEm 225–247), enquanto o frame esportivo vem de `visualLapProgress`. Após ~90 s de tela: motor ≈ 720 s, visualLapProgress ≈ 4,5 voltas ≈ ~320 s de prova — os carros correm à frente da classificação e os dois relógios divergem sem reconciliação.
2. **COMPROVADA — RAF SEM GUARDA DE PAUSA/FIM.**
   O efeito 1931–1949 tem dependências `[]` e não consulta `playing`, `isFinished` nem flags de bandeira vermelha: `tempoMotorS` continua avançando com o jogo pausado e após a bandeirada (o carro "andaria" parado na tela seguinte).
3. **COMPROVADA — FATOR DE VELOCIDADE NÃO LIGADO AO RELÓGIO NOVO.**
   `speed` (1x/2x/4x, estado em 1041) só alimenta o intervalo legado (2183, 2201). `definirFator` nunca é chamado (única referência de `relogioMotorRef` é 1882–1883/1932): em 2x/4x o mapa corre a 1x enquanto o resto acelera — divergência cresce.
4. **COMPROVADA — CAMINHO LEGADO AINDA ATIVO.**
   Em `CircuitLiveMap` 312–315, todo carro SEM entrada em `estadosNaPista` cai em `(finishFrac + leaderFrac − gapFrac)` — exatamente o mecanismo leaderFrac/gapFrac que a DYN-01 dizia substituir. **O mecanismo leaderFrac/gapFrac CONTINUA no código como fallback vivo** (linha 315), e `gapFrac` ali é só deslocamento estático (251) — velocidade igual para todos nesse ramo.
5. **COMPROVADA (aritmética) — ESCALA TORNA AS DIFERENÇAS IMPERCEPTÍVEIS.**
   Diferenças típicas de 0,3–1,5 s/volta ≈ 0,4–2% de velocidade. No mapa SVG de ~340–440 px sobre ~4300 m, 1 s de gap ≈ 11–22 m ≈ 1–2 px. Mesmo com a DYN-01 funcionando, o comboio é o esperado VISUALMENTE por vários minutos de prova.
6. **SUSPEITA FUNDAMENTADA — PREVIEW SERVINDO BUILD PRÉ-DYN-01.**
   Manifest em v0.0.1060 vs package.json 0.0.1061 (seção A). Se o usuário testou o build 0.0.1060, viu o caminho legado puro. Depende de verificação do preview/git (não decidível por leitura).
7. **SUSPEITA FUNDAMENTADA — `lapTimeS = 0` NO FRAME 0 E CARROS SEM ACUMULADO.**
   O frame 0 do replay nasce com `lapTimeS: 0` (raceReplay 365) e `acumularTempos` descarta tempos ≤ 0 (raceTrackPosition 205); carro sem `acumulado` recebe fração 0 (283) — congela na largada até a primeira volta existir em `lapFrames`. Se `lapFrames` atrasar em relação ao relógio, parte do grid fica parada enquanto o resto anda (assimetria, não sincronia).
8. **DEPENDENTE DE INSTRUMENTAÇÃO — INTERPOLACÃO/QUANTIZAÇÃO NO RENDER.**
   `carPoints` roda dentro de `useMemo` com `estadosNaPista` nas deps (347): só redesenha quando o React re-renderiza a página (via `setTempoMotorS` a cada passo do relógio). Se o passo do relógio for grande ou o re-render falhar, os pontos ficam congelados entre updates. Precisa de medição em execução.
9. **DESCARTADA — TEMPOS INDIVIDUAIS SUBSTITUÍDOS POR MÉDIA.**
   `lapTimeMedioS` (1900–1907) existe mas não alimenta posições. O motor calcula tempo individual por carro (raceInteractiveEngine 4782–4837) e ele chega intacto a `montarEstados` (317–318 usam `tempoDaVolta` individual).
10. **DESCARTADA — ÍNDICES DO GRID NO LUGAR DOS ESTADOS.**
    `liveOrder` (2293–2338) mapeia `currentFrame.order` com runtime por driverId; a posição desenhada não usa índice de grid.

**Causa raiz visual: NÃO declarada como definitivamente comprovada.** As hipóteses 1–5 são defeitos reais no código, mas qual delas domina a percepção do usuário ("comboio") depende do build servido (6) e de execução (8) — isso exige a DYN-00B.

## G. Proposta de instrumentação (DYN-00B) — o que monitorar, exatamente

Reusar o padrão já existente de diagnóstico (`diagnosticoCorrida.registrarQuadro/snapshot`, já usado por `PistaFisica`). Amostragem ~1/s + export CSV. Pontos:

1. **RaceLivePage (dois relógios):** logar por segundo `{tempoMotorS, visualLapProgress, currentSimulatedLap, speed, playing}` e derivar `provaEstimadaMotor = tempoMotorS`, `provaEstimadaVisual = visualLapProgress × tempoVoltaRefS`. Divergência > 5% confirma H1. Também registrar `tempoMotorS` com `playing=false` (H2) e com `speed=2/4` (H3).
2. **raceTrackPosition.montarEstados:** amostrar `fracaoDaVelocidade`/`velocidadeMS` dos 3 primeiros e 3 últimos colocados; spread esperado ≥ (Δgap/volta). Spread ~0 confirma igualação.
3. **CircuitLiveMap.carPoints:** contar carros no ramo `estadoMotor` vs ramo legado (`leaderFrac/gapFrac`) — qualquer carro no legado invalida a DYN-01 para ele (H4). Logar também `finishFrac` usado.
4. **RelogioDaCorrida.avancar:** `taxa` efetiva, passos por quadro, descartes por teto (122).
5. **Preview/build:** versão efetiva na tela (já existe carimbo de build) — resolve H6 sem código novo.
6. **raceInteractiveEngine.generateCurrentReplayFrame:** conferir `lapTimeS > 0` por carro/volta 1 (H7).

Instrumentar SOMENTE estes arquivos: `RaceLivePage.tsx`, `raceTrackPosition.ts`, `CircuitLiveMap.tsx` (e reuso de `diagnosticoCorrida.ts`). Nada de motor esportivo.

---

_Auditoria estática: comprovado por leitura de código linha a linha. Itens 6 e 8 dependem de execução em navegador / verificação do build servido._
