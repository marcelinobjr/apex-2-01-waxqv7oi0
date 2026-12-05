// pocketbase/hooks/component_specifications.js
// APEX 2.01 — Engenharia V2, Etapa D2-A: guarda de integridade da coleção
// canônica de especificações técnicas (component_specifications).
//
// Papel deste hook (nenhum efeito no pipeline de P&D — rd_pipeline.js intocado):
// 1. Blindagem da coleção: nenhuma alteração de cliente em
//    technical_result, release_state, version_number, version_label,
//    origin_project_id, unit_fabrication_cost ou specification_id.
//    (A própria coleção já tem create/update/delete nulos; as regras aqui
//    existem como barreira secundária contra mudanças futuras das regras.)
// 2. Bloqueio de exclusão (histórico append-only).
//
// OBSERVAÇÃO DE PLATAFORMA (JSVM): callbacks rodam em pool separado — toda
// constante/lógica fica INLINE no corpo do callback (sem declarações top-level).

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

  // Especificação liberada é imutável no resultado técnico: evolução posterior
  // cria nova especificação (nova versão), nunca sobrescreve.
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
// Guarda de exclusão — histórico append-only
// ============================================================
onRecordDelete((e) => {
  throw new BadRequestError(
    'ESPEC-GUARD-02: especificações técnicas são histórico permanente e não podem ser excluídas.',
  )
}, 'component_specifications')
