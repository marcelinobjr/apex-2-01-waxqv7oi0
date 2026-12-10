// pocketbase/hooks/component_specifications.js
// APEX 2.01 — Engenharia V2, Etapa D2-A: guarda de integridade da coleção
// canônica de especificações técnicas (component_specifications).
//
// Papel deste hook (nenhum efeito no pipeline de P&D — rd_pipeline.js intocado):
// 1. Blindagem de atualização: nenhuma alteração de cliente em
//    technical_result, release_state, version_number, version_label,
//    origin_project_id, unit_fabrication_cost, specification_id,
//    predecessor_specification_id ou target_attributes.
// 2. Bloqueio de exclusão (histórico append-only), com exceção de QA.
//
// -----------------------------------------------------------------------------
// EXCEÇÃO DE QA — REESCRITA EM 10/12/2026 (RD-V2-ANNUAL-MASTER, §1)
//
// A versão anterior aceitava TRÊS provas isoladas, e a terceira era insegura:
// "usuário e carreira do registro não existem mais". O proprietário apontou o
// furo, e ele é real — num banco com dado legítimo perdido, essa condição
// transformaria registro legítimo órfão em registro deletável. Marcador de
// origem isolado também não bastava. Corrigido.
//
// AGORA exige TODAS as condições, e cada uma sozinha não abre nada:
//
//   1. AMBIENTE: `RD_QA_FIXTURE_CLEANUP` exatamente 'true'/'1'. Nasce ausente
//      (fail-closed). Em produção esta variável não existe, logo a exceção
//      inteira fica inerte lá.
//   2. MARCADOR EXPLÍCITO: `origin_history` contém o literal 'QA_FIXTURE'. Só
//      as suítes de QA gravam esse marcador; o motor V2 e o seed de fábrica
//      NUNCA o gravam, porque é um literal reservado ao ambiente de teste.
//   3. SEM DONO VIVO não é mais prova de nada — foi removida.
//
// Consequência: especificação de carreira real, especificação de versão
// anterior, especificação arquivada e registro órfão de origem não comprovada
// permanecem TODOS protegidos. A exceção só atende ao `finally` das suítes e à
// rota de limpeza, que rodam em desenvolvimento com a flag ligada.
//
// OBSERVAÇÃO DE PLATAFORMA (JSVM): callbacks rodam em pool separado — toda
// constante/lógica fica INLINE no corpo do callback (sem declarações top-level).
// =============================================================================

// ============================================================
// Guarda de atualização (mesmo que uma regra de API deixe passar)
// ============================================================
onRecordUpdate((e) => {
  const PROTECTED_FIELDS = [
    'technical_result',
    'release_state',
    'version_number',
    'version_label',
    'origin_project_id',
    'unit_fabrication_cost',
    'specification_id',
    'predecessor_specification_id',
    'target_attributes',
  ]

  let releaseState = ''
  try {
    releaseState = e.record.get('release_state')
  } catch (_) {
    releaseState = ''
  }

  for (const field of PROTECTED_FIELDS) {
    let original = null
    try {
      original = e.record.original().get(field)
    } catch (_) {
      original = null
    }
    let current = null
    try {
      current = e.record.get(field)
    } catch (_) {
      current = null
    }
    const same = JSON.stringify(original ?? null) === JSON.stringify(current ?? null)
    if (!same) {
      throw new BadRequestError(
        'ESPEC-GUARD-01: campo protegido "' +
          field +
          '" não pode ser alterado nesta rodada' +
          (releaseState === 'LIBERADA'
            ? ' — especificação liberada preserva seu resultado técnico (evolução cria nova versão).'
            : '.'),
      )
    }
  }

  e.next()
}, 'component_specifications')

// ============================================================
// Guarda de exclusão — histórico append-only, exceção dupla de QA
// ============================================================
onRecordDelete((e) => {
  // ---- condição 1: ambiente autorizado (fail-closed) ----
  // Lê as duas vias: nesta instância a configuração pode chegar por secret OU
  // por env, e medir mostrou que só uma responde por vez. Exigir 'true'/'1'
  // literal nas duas leituras mantém o fail-closed: qualquer outro valor,
  // ausente ou vazio, fecha a exceção.
  let ambienteOk = false
  function ehLigado(nome) {
    let v = null
    try {
      const a = $os.getenv(nome)
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get(nome)
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  }
  ambienteOk = ehLigado('RD_QA_FIXTURE_CLEANUP')
  // ---- condição 2: marcador explícito de fixture no próprio registro ----
  //
  // ARMADILHA MEDIDA: `origin_history` pode voltar do banco como ARRAY DE
  // BYTES (medido: [91,123,34,...]), e `JSON.stringify` de um array de bytes
  // NÃO produz o texto do JSON — produz "[91,123,...]". Procurar 'QA_FIXTURE'
  // nesse resultado sempre falha. Por isso a prova é feita sobre o TEXTO dos
  // bytes quando o valor for byte-array, e sobre o JSON em qualquer outro caso.
  let marcadoComoFixture = false
  try {
    const bruto = e.record.get('origin_history')
    let texto = ''
    if (typeof bruto === 'string') {
      texto = bruto
    } else if (Object.prototype.toString.call(bruto) === '[object Array]') {
      // heurística: array de inteiros 0..255 = bytes JSON
      let pareceBytes = bruto.length > 0
      for (let i = 0; i < bruto.length; i++) {
        const n = Number(bruto[i])
        if (!(n >= 0 && n <= 255)) {
          pareceBytes = false
          break
        }
      }
      if (pareceBytes) {
        let decodificado = ''
        for (let i = 0; i < bruto.length; i++) {
          decodificado += String.fromCharCode(Number(bruto[i]))
        }
        texto = decodificado
      } else {
        texto = JSON.stringify(bruto)
      }
    } else if (bruto === null || bruto === undefined) {
      texto = ''
    } else {
      texto = JSON.stringify(bruto)
    }
    if (texto.indexOf('QA_FIXTURE') >= 0) marcadoComoFixture = true
  } catch (_) {
    marcadoComoFixture = false
  }

  // AMBAS são obrigatórias. Nenhuma das duas, sozinha, abre a exclusão. E a
  // ausência de dono vivo não é mais considerada prova de nada.
  if (ambienteOk && marcadoComoFixture) {
    e.next()
    return
  }

  // Diagnóstico: registra o que a guarda viu quando recusa, para que a suíte
  // possa provar a CAUSA da recusa em vez de só constatar que houve recusa.
  console.log(
    '[ESPEC-GUARD-02] recusa: ambienteOk=' +
      ambienteOk +
      ' marcadoComoFixture=' +
      marcadoComoFixture +
      ' espec=' +
      String(e.record.getString('specification_id') || ''),
  )

  throw new BadRequestError(
    'ESPEC-GUARD-02: especificações técnicas são histórico permanente e não podem ser excluídas. ' +
      '(Exceção de QA exige RD_QA_FIXTURE_CLEANUP=true E o marcador QA_FIXTURE no histórico de origem.)',
  )
}, 'component_specifications')
