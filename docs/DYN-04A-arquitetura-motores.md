# DYN-04A — Arquitetura unificada dos motores de corrida

**Versão de referência:** v0.0.1139 · commit `76c84da`
**Data:** 01/01/2027 · **Status:** definição e documentação. **Nenhuma migração executada nesta rodada.**

Este documento reaproveita a auditoria **DYN-00A** (`docs/DYN-00A-auditoria-movimentacao.md`)
e as investigações de 26–31/12. Não repete a leitura de código já feita.

---

## 1. Arquitetura atual (medida)

```
MOTOR ESPORTIVO A — simulação por volta
  raceEngine.ts                simulateQualifying / simulateRace
  raceInteractiveEngine.ts     stepInteractiveRaceLap (334 KB, 29 fn)
  -> ReplayLapFrame[]  (lapTimeS individual por carro/volta)
       |
       +--> GP RÁPIDO ........ teamManagement.ts grava
       |                       (career_receipts + homologatedResult)
       |
       +--> CORRIDA AO VIVO .. raceReplay -> RaceLivePage
                               -> raceTrackPosition (RelogioDaCorrida,
                                  acumularTempos, posicaoEm, montarEstados)
                               -> CircuitLiveMap (SVG getPointAtLength)

MOTOR ESPORTIVO B — simulação quadro a quadro (INDEPENDENTE)
  cenaCorrida.ts  (montarCena / avancar)
  fisicaCarro.ts  (passo)
  largada.ts · safetyCar.ts · tracado.ts · pilotoVirtual.ts
  -> CORRIDA 2D ...... PistaFisica -> canvas
  -> CORRIDA 3D ...... Race3DPanel / PistaVivaCanvas (motor próprio,
                       src/lib/race3d/*)
```

**Fato central:** existem **dois motores esportivos independentes** e um terceiro
para o 3D. `PistaFisica` (corrida 2D) **não recebe** `ReplayLapFrame`,
`estadosNaPista` nem os tempos do motor A — recebe apenas `PilotoDaTela[]`
(id, sigla, cor, livery, atributos, `gapS`). A auditoria DYN-00A registrou isso
na seção D.

---

## 2. Matriz de responsabilidades

Legenda da coluna _Autoridade_: **A** = motor por volta (raceEngine /
raceInteractiveEngine); **B** = cenaCorrida/fisicaCarro; **3D** = race3d;
**—** = calculado no renderizador (não é autoridade esportiva).

| Estado                       | Arquivo                                                                       | Função                                      | Autoridade                    | Divergência                                                                        | Solução proposta                                              |
| ---------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Relógio oficial              | `raceInteractiveEngine.ts`                                                    | acumula `totalAccumulatedTimeS`             | **A**                         | 2D usa relógio de tela próprio (`cena.tempo`); AO VIVO tem 2 relógios (DYN-00A H1) | Núcleo publica `tempoOficialS`; renderizadores só leem        |
| Posição longitudinal         | `raceEngine`/`raceInteractiveEngine` (A), `cenaCorrida.estados[].s` (B)       | avanço por volta (A) / por passo 1/60 s (B) | **dupla**                     | mesma corrida, chegadas diferentes                                                 | Núcleo calcula `s`; 2D/3D interpolam entre snapshots          |
| Posição lateral              | `tracado.ts`, `trajetoriaPiloto.ts`, `linhaIdealInterlagos.ts`                | `linhaDoPiloto`, `offsetDaLinha`, faixas    | **B**                         | só a 2D tem linha lateral; motor A não modela                                      | Promover `tracado`/`trajetoriaPiloto` a núcleo (já são puros) |
| Velocidade / aceleração      | `fisicaCarro.passo`                                                           | integra acelerador/freio                    | **B**                         | motor A deriva de `lapTimeS`; não há v em A                                        | Núcleo expõe `v` e `lapTimeS` juntos                          |
| Classificação e gaps         | `raceEngine` (A), `cenaCorrida` (B, `progressoTotal`)                         | ordena por progresso                        | **dupla**                     | gaps calculados por `/55` (constante) em B                                         | Núcleo publica `posicao` e `gapS`                             |
| Trajetórias                  | `trajetoriaPiloto.ts`, `linhaIdealInterlagos.ts`                              | linha ideal + erro de ápice                 | **B**                         | ausente em A                                                                       | idem posição lateral                                          |
| Componentes do carro         | `cockpitTechnicalResolver.ts`, `powerUnitResolver.ts`, `performanceBridge.ts` | aeroDownforce, grip, eficiência             | **compartilhada (ponte)**     | `performanceBridge.ts` já liga 3D->performance; 2D usa via `cockpitTechnicals`     | Núcleo consome o resolver, não o renderizador                 |
| Atributos dos pilotos        | `parametrosDoJogo.ts`, `pilotoVirtual.ts`, `driversData.ts`                   | perfil ideal, `perfilDoPiloto`              | **compartilhada**             | OK — mesma fonte                                                                   | Promover a núcleo                                             |
| Pneus e desgaste             | `parametrosDoJogo.desgasteDoPasso`, `tyrePhysicsConfig.ts`                    | desgaste por passo                          | **B** (+ A no tempo de volta) | A tem `COMPOUND_WEAR_PROFILE`; B tem `desgasteDoPasso`                             | Unificar em `tyrePhysicsModel.ts`                             |
| Combustível                  | `fisicaCarro` (`combustivel`)                                                 | reservatório                                | **B**                         | não existe em A                                                                    | Núcleo (efeito de massa opcional)                             |
| Clima e aderência            | `parametrosDoJogo.CHUVA_DO_JOGO`, `trackSurfaceConfig.ts`                     | `agua`, `aderenciaPista`                    | **compartilhada**             | 2D tem botão manual que muda só B                                                  | Núcleo é dono do clima; manual é entrada de teste             |
| Ultrapassagens               | `overtakeService.ts`, `tracado.limitarPorProa`, `cenaCorrida`                 | decisão de ataque                           | **B**                         | A decide por tempo                                                                 | Núcleo                                                        |
| Colisões                     | `tracado.detectarToque`, `cenaCorrida.resolverContatos`                       | separação + dano                            | **B**                         | A não modela colisão posicional                                                    | Núcleo (contato por passo)                                    |
| Danos e abandonos            | `cenaCorrida.danos`, `raceIncidentModel.ts`, `injuryService.ts`               | asa, suspensão, DNF                         | **mista**                     | dano nasce em B (contato) e em A (`dnfReason`)                                     | Núcleo emite evento; lesão lê evento                          |
| Pit stops                    | `paradaBox.ts`, `pitLane.ts`, `InteractivePitStopModal`                       | fases da parada                             | **B**                         | A tem multiplicador `pitMultiplier`                                                | Núcleo                                                        |
| Estratégias                  | `raceStrategyService.ts`, `strategyEditorService.ts`, `raceCommandService.ts` | plano de paradas                            | **A (plano) / B (execução)**  | plano de A não chega a B                                                           | Núcleo recebe plano como ENTRADA                              |
| Safety Car / VSC / bandeiras | `safetyCar.ts`                                                                | máquina `DEPLOYED -> ... -> GREEN`          | **B**                         | A tem `SAFETY_CAR` só como etiqueta (40 ocorrências, nenhum carro)                 | Núcleo; A consome                                             |
| Volta de apresentação        | `voltaDeFormacao.ts`                                                          | duração, ziguezague, aquecimento            | **B**                         | ausente em A                                                                       | Núcleo                                                        |
| Procedimento de largada      | `largada.ts`                                                                  | `APRESENTACAO->GRADE->LUZES->CORRIDA`       | **B**                         | ausente em A                                                                       | Núcleo                                                        |
| Narração                     | `narracao.ts`                                                                 | eventos de texto                            | **B**                         | A não narra                                                                        | Núcleo consome o registro de eventos                          |

**Duplicidades a eliminar (por ordem de custo):**

1. **Dois relógios na corrida ao vivo** (DYN-00A H1/H2/H3) — defeito ativo, não arquitetura.
2. **`lapTimeS` (A) x `v`/`s` (B)** para a mesma grandeza: hoje ninguém reconcilia.
3. **Fallback `leaderFrac/gapFrac`** ainda vivo em `CircuitLiveMap` (DYN-00A H4).
4. **Clima**: `CHUVA_DO_JOGO` (B) x condição de sessão (A) x botão manual da tela.
5. **Desgaste de pneu**: dois perfis (`COMPOUND_WEAR_PROFILE` e `desgasteDoPasso`).
6. **Safety car como etiqueta em A e como máquina em B.**

---

## 3. Arquitetura pretendida

```
   ENTRADAS  ------> [ NUCLEO ESPORTIVO ] ------> CONSUMIDORES
                       (autoridade única)
```

### 3.1 Entradas (imutáveis durante a corrida)

| Entrada                 | Origem                                                            | Situação                         |
| ----------------------- | ----------------------------------------------------------------- | -------------------------------- |
| Carros                  | `cockpitTechnicalResolver`, `powerUnitResolver`, `car_components` | existe                           |
| Pilotos                 | `driversData`, `perfilDoPiloto`                                   | existe                           |
| Circuito                | `APEX2_circuitos_43` + `pistas-meta.json`                         | existe                           |
| Componentes             | `physicalComponentInventory`                                      | existe                           |
| Estratégias             | `raceStrategyService`                                             | existe (não conectado)           |
| Clima                   | `trackSurfaceConfig` + sessão                                     | existe                           |
| Regulamento             | `ruleset.ts`, `rd_regulations`                                    | existe                           |
| **Seed determinística** | `career.master_seed` + circuito + temporada                       | existe (usada só pelo GP rápido) |

### 3.2 Processamento (um dono por grandeza)

| Bloco                     | Serviço proposto          | Reaproveita                                            |
| ------------------------- | ------------------------- | ------------------------------------------------------ |
| Estado físico e esportivo | `nucleo/estado.ts`        | `fisicaCarro.passo`                                    |
| Relógio oficial           | `nucleo/relogio.ts`       | `raceTrackPosition.RelogioDaCorrida`                   |
| Inteligência dos pilotos  | `nucleo/piloto.ts`        | `pilotoVirtual`, `trajetoriaPiloto`, `overtakeService` |
| Engenharia do carro       | `nucleo/carro.ts`         | `performanceBridge`, `tyrePhysicsModel`                |
| Estratégia                | `nucleo/estrategia.ts`    | `raceStrategyService`, `paradaBox`                     |
| Direção de prova          | `nucleo/direcao.ts`       | `safetyCar`, `largada`, `voltaDeFormacao`              |
| Registro de eventos       | `nucleo/eventos.ts`       | `narracao`, `raceIncidentModel`                        |
| Cronometragem             | `nucleo/cronometragem.ts` | `cenaCorrida.cron`                                     |

### 3.3 Consumidores (não criam resultado esportivo)

- GP rápido · Corrida 2D · Corrida 3D · Corrida ao vivo · Telemetria · Narração ·
  Persistência da carreira (`teamManagement`, `homologatedResult`).

**Regra dura:** consumidor **não** altera `s`, `v`, `desgaste`, `posicao` nem
`tempo`. Se precisar de um valor que não existe no snapshot, ele interpola entre
dois snapshots — nunca integra física própria.

### 3.4 Garantia de equivalência

> Com as mesmas entradas e as mesmas decisões do jogador, **a velocidade de
> execução (1x/2x/4x), a câmera, o zoom e os FPS não alteram o resultado
> esportivo.**

Implicações verificáveis:

1. O passo do núcleo é **fixo** (1/60 s de simulação) e o acumulador nunca
   descarta tempo — já é assim em `cenaCorrida` desde DYN-F01.
2. A tela consome `n` passos por quadro conforme a velocidade; o resultado é
   idêntico porque a sequência de passos é a mesma.
3. Decisões do jogador entram como **comandos datados** (`raceCommandService`),
   aplicados na fila do núcleo — não como alteração de estado no renderizador.
   Hoje `mandarAoBox` já funciona assim (marca intenção, `avancar` executa).

---

## 4. Contrato de estado da corrida

```ts
// nucleo/contrato.ts  (proposta — NÃO implementado nesta rodada)
export interface SnapshotCorrida {
  versao: 1 // consumidor recusa versão que não conhece
  passo: number // passo do núcleo que emitiu
  tempoOficialS: number // AUTORIDADE ÚNICA do relógio
  fase: 'APRESENTACAO' | 'GRADE' | 'LUZES' | 'CORRIDA' | 'ENCERRADA'
  volta: number
  fracaoVoltaLider: number
  clima: { condicao: CondicaoDeChuva; agua: number; aderenciaPista: number }
  neutralizacao: {
    tipo: 'NENHUMA' | 'SAFETY_CAR' | 'VSC'
    fase: FaseDoSafetyCar
    voltasRestantes: number
    posicaoSC: { x: number; y: number; s: number; angulo: number } | null
  }
  largada: { fase: FaseDaLargada; luzes: number }
  carros: CarroSnapshot[]
}

export interface CarroSnapshot {
  driverId: string
  posicao: number
  gapLiderS: number
  s: number // metros desde a linha, 0..comprimento (mundo, não pixel)
  off: number // metros, + = direita
  vMS: number
  angulo: number // radianos
  volta: number
  tempoVoltaS: number
  melhorVoltaS: number
  pneu: { composto: Composto; desgastePct: number; temperaturaC: number; mu: number }
  combustivel: number
  dano: { asa: number; suspensao: number }
  estado: 'CORRENDO' | 'BOX' | 'ABANDONOU' | 'LESIONADO'
  origem: { s: 'NUCLEO'; v: 'NUCLEO'; angulo: 'NUCLEO' | 'DERIVADO' }
}
```

**Regra de nulo:** valor indisponível é `null`, nunca `0`. É a regra que evitou
o "saldo R$ 0" no condomínio e o "gap 0" enganoso aqui.

---

## 5. Contrato de eventos esportivos

Fila **append-only**, ordenada por `passo`, imutável depois de emitida.

```ts
export type EventoEsportivo =
  | { tipo: 'LARGADA'; passo: number; luzes: number }
  | {
      tipo: 'NEUTRALIZACAO'
      passo: number
      fase: FaseDoSafetyCar
      gravidade: GravidadeDoIncidente
      voltas: number
    }
  | { tipo: 'BANDEIRA'; passo: number; cor: 'VERDE' | 'AMARELA' | 'VERMELHA'; setor?: number }
  | { tipo: 'ULTRAPASSAGEM'; passo: number; autor: string; alvo: string; porFora: boolean }
  | { tipo: 'TOQUE'; passo: number; a: string; b: string; severidade: number; dano: number }
  | {
      tipo: 'ABANDONO'
      passo: number
      driverId: string
      motivo: 'ACIDENTE' | 'MECANICO'
      volta: number
    }
  | {
      tipo: 'LESAO'
      passo: number
      driverId: string
      gravidade: 'LEVE' | 'MODERADA' | 'GRAVE'
      etapas: number
    }
  | {
      tipo: 'PIT_ENTRADA' | 'PIT_PARADA' | 'PIT_SAIDA'
      passo: number
      driverId: string
      acao: string
    }
  | { tipo: 'VOLTA_RAPIDA'; passo: number; driverId: string; tempoS: number }

export interface RegistroEventos {
  versao: 1
  eventos: EventoEsportivo[] // append-only
  checksum: string // prova de que o resultado não foi reescrito
}
```

O `checksum` é o que já sustenta a regra de 28/11: **a autoridade é o artefato,
não o recibo.** Um consumidor que produzir classificação diferente da do
`RegistroEventos` está errado por definição.

---

## 6. Decisão técnica justificada sobre o núcleo

### Decisão: o núcleo é a **cena física (motor B)**, promovida — não o motor A.

| Critério                               | Motor A (por volta)                       | Motor B (cenaCorrida/fisicaCarro)                       |
| -------------------------------------- | ----------------------------------------- | ------------------------------------------------------- |
| Granularidade                          | 1 amostra por volta por carro             | 1/60 s, 22 carros                                       |
| Modela posição lateral                 | não                                       | sim (`tracado`, `trajetoriaPiloto`, linha ideal medida) |
| Modela colisão                         | não                                       | sim (`resolverContatos`, 1 toque = 1 dano)              |
| Modela safety car em pista             | não (etiqueta)                            | sim (máquina completa, corrigida em DYN-04.00)          |
| Modela volta de apresentação e largada | não                                       | sim (`voltaDeFormacao`, `largada`)                      |
| Determinismo                           | depende de seed por volta                 | passo fixo + acumulador (DYN-F01)                       |
| Tamanho                                | 334 KB, 29 funções                        | 72 KB + 8 módulos puros                                 |
| Custo de virar autoridade              | **alto** (precisa ganhar física espacial) | **baixo** (já é o mais completo)                        |

**Contra-argumento honesto:** o motor A já é o que **grava a carreira** — o
resultado persistido (`homologatedResult`, `career_receipts`) sai dele, e há
histórico de reconstrução de standings em cima disso (28/11, 13/11). Trocar a
autoridade é mexer no que já foi auditado três vezes.

**Decisão, portanto:** o **motor B vira o núcleo esportivo** e o **motor A passa
a alimentar o núcleo com o que ele tem de melhor: o tempo de volta por carro**
(`lapTimeS`), que é o número que a carreira já grava. O núcleo usa esse tempo
como _alvo de ritmo_ e a física espacial como _execução_. O resultado persistido
continua saindo de um artefato único, agora gerado pelo núcleo — e o
`homologatedResult` passa a ser derivado dele, com o mesmo checksum.

Isso evita criar um **terceiro** motor (proibido pelo pedido) e evita jogar fora
a física espacial, que é justamente o que a corrida 2D/3D precisa.

### O que **não** será feito agora

- Não migrar os 22 estados para o núcleo nesta rodada.
- Não tocar em `raceInteractiveEngine` (334 KB, sem fonte recuperável fora do
  sourcemap — ver "riscos").
- Não mudar o caminho de gravação da carreira.

---

## 7. Plano incremental de migração

Cada fase é publicável e reversível sozinha.

| Fase  | Entrega                                                                                                         | Risco                              | Critério de saída                                             |
| ----- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------- |
| **0** | Este documento + semáforo na tela (DYN-UX01)                                                                    | nenhum motor tocado                | build verde, 17/17 regressões                                 |
| **1** | `nucleo/relogio.ts` exportando `RelogioDaCorrida` único; `RaceLivePage` usa **um** relógio (mata DYN-00A H1–H3) | médio — mexe só na corrida ao vivo | ao vivo não diverge motor x visual em 5 min                   |
| **2** | `SnapshotCorrida` emitido por `cenaCorrida.avancar` (campos já existentes, sem mover lógica)                    | baixo — só leitura                 | 2D consome o snapshot, tela idêntica                          |
| **3** | Corrida 3D e corrida ao vivo passam a ler o snapshot                                                            | médio                              | mesma classificação nos três modos com a mesma seed           |
| **4** | `RegistroEventos` + checksum; narração e notícias leem do registro                                              | baixo                              | notícia e narração contam a mesma história                    |
| **5** | `homologatedResult` derivado do registro; recibo vira idempotência                                              | **alto** — mexe na carreira        | reproduzir 2026/2027 e comparar ponto a ponto antes de gravar |
| **6** | Remover fallback `leaderFrac/gapFrac` e o motor de tela                                                         | baixo, depois do 3                 | `CircuitLiveMap` sem ramo legado                              |

**Regra de parada:** nenhuma fase entra sem a anterior homologada. A fase 5 só
com aprovação explícita do dono, porque altera histórico.

---

## 8. Riscos e dependências

| #   | Risco                                                                                                                                         | Gravidade   | Mitigação                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------- |
| R1  | `raceInteractiveEngine.ts` tem **334 KB** e não existe fonte íntegra fora do sourcemap; editar às cegas já corrompeu arquivos (DYN-01, 31/12) | alta        | não editar nesta rodada; fases 1–4 não o tocam                         |
| R2  | Build instável: **OOM exit 137** em 2 de 3 tentativas (01/01)                                                                                 | alta        | investigar antes de builds repetidos; mudanças pequenas por commit     |
| R3  | `skip_file_write` trunca em ~22 KB — corrompeu `cenaCorrida.ts` (01/01)                                                                       | alta        | alterações localizadas (`skip_file_patch`); arquivo novo só se < 20 KB |
| R4  | Trocar a autoridade muda o resultado histórico da carreira                                                                                    | **crítica** | fase 5 com aprovação; comparar 2026/2027 antes de gravar               |
| R5  | Dois relógios na corrida ao vivo já divergem hoje                                                                                             | média       | fase 1, isolada                                                        |
| R6  | Determinismo depende de `master_seed`; carreira sem seed reproduzível                                                                         | média       | núcleo exige seed como entrada obrigatória                             |
| R7  | 2026/2027 antigos têm rodadas sem `homologatedResult` (13/11)                                                                                 | média       | síntese de artefato legado continua valendo                            |

**Dependências externas:** nenhuma. **Dependência de decisão:** fases 5 e 6
precisam de "pode" do dono.

---

## 9. Critérios de homologação

| Código  | Critério                               | Como se prova                                                                                          |
| ------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| ARC-T01 | Motores e serviços mapeados            | matriz da seção 2                                                                                      |
| ARC-T02 | Autoridades identificadas              | coluna _Autoridade_ preenchida linha a linha                                                           |
| ARC-T03 | Divergências documentadas              | 6 duplicidades da seção 2                                                                              |
| ARC-T04 | Arquitetura justificada                | seção 6, com tabela de critérios                                                                       |
| ARC-T05 | Contratos definidos                    | seções 4 e 5                                                                                           |
| ARC-T06 | Plano incremental                      | seção 7, 7 fases com critério de saída                                                                 |
| ARC-T07 | Nenhuma alteração indevida dos motores | `raceEngine`, `raceInteractiveEngine`, `cenaCorrida`, `safetyCar`, `fisicaCarro` sem diff nesta rodada |

---

## 10. O que este documento não faz

- Não cria motor paralelo — propõe **promover** o existente.
- Não inicia a migração (seção 7, fase 0 apenas).
- Não altera física, estado ou resultado de nenhum GP.

---

## 11. Premissas acrescentadas na DYN-UX01B (01/01/2027)

### 11.1 O motor A fornece referência de ritmo, não resultado pronto

`raceInteractiveEngine` calcula `lapTimeS` por carro e volta. No núcleo novo
esse número **não entra como chegada**; entra como **alvo de ritmo** que a
física espacial persegue. Se fosse importado sem essa distinção, o núcleo
viraria um reprodutor de resultado — a corrida deixaria de reagir a toque,
safety car e decisão do jogador.

### 11.2 Dupla contabilização é proibida

Cada grandeza tem **um dono**. Penalidade de pneu, bônus de vácuo, degradação
por composto e efeito de aero aparecem em **um** lugar do núcleo. O erro a
everter: `COMPOUND_WEAR_PROFILE` (motor A) e `desgasteDoPasso` (motor B)
descrevendo o mesmo pneu. Dois donos = o dobro do desgaste, silenciosamente.

### 11.3 Custo de 22 carros — medir ANTES de migrar o GP rápido

O GP rápido hoje roda por volta (milissegundos). O núcleo roda 1/60 s por passo:
71 voltas × ~90 s × 60 = **~383 mil passos** por corrida. Antes de migrar é
obrigatório medir: (1) tempo de CPU de uma corrida completa com 22 carros;
(2) memória de pico (o build já estoura por OOM — R2); (3) se cabe no orçamento
do fechamento de etapa. **Número ainda não medido.** Sem ele, migrar o GP rápido
é aposta.

### 11.4 Entradas iniciais × comandos dinâmicos

- **Entradas** (carro, piloto, circuito, clima da sessão, regulamento, seed) lidas
  **uma vez**, imutáveis durante a corrida.
- **Comandos** (box, troca de bico, SC manual, velocidade de tela) entram na fila
  do núcleo **datados**, no passo em que chegaram.

Misturar os dois produz o defeito clássico de replay: mudar a seed no meio e o
resultado de antes mudar junto. Separados, o registro de eventos é reproduzível.
