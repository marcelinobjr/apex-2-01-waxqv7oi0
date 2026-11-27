// pocketbase/migrations/0028_canonical_team_engine_suppliers.js
// APEX GP Manager 2.0 — CATALOG-REPAIR-02
// Mapeamento canônico oficial das Unidades de Potência (motores) para as equipes.
// Vincula cada construtor homologado ao respectivo fabricante de motores do catálogo canônico:
// 1. Mercedes (team_0001) -> ENG-0005 (Mercedes)
// 2. McLaren (team_0002) -> ENG-0005 (Mercedes)
// 3. Ferrari (team_0003) -> ENG-0002 (Ferrari)
// 4. Red Bull Racing (team_0004) -> ENG-0003 (Ford)
// 5. Aston Martin (team_0005) -> ENG-0004 (Honda)
// 6. Audi (team_0006) -> ENG-0001 (Audi)
// 7. Williams (team_0007) -> ENG-0005 (Mercedes)
// 8. Racing Bulls (team_0008) -> ENG-0003 (Ford)
// 9. Haas (team_0009) -> ENG-0002 (Ferrari)
// 10. Alpine (team_0010) -> ENG-0006 (Renault)
// 11. Cadillac (team_0011) -> ENG-0002 (Ferrari)
// 12. Porsche (team_0012) -> ENG-0008 (Porsche)
// 13. Honda (team_0013) -> ENG-0004 (Honda)
// 14. Lamborghini (team_0014) -> ENG-0010 (Lamborghini)
// 15. Andretti (team_0015) -> ENG-0006 (Renault)
// 16. Toyota (team_0019) -> ENG-0007 (Toyota)
// 17. Benetton (team_0020) -> ENG-0006 (Renault)
// 18. Alfa Romeo (team_0022) -> ENG-0002 (Ferrari)
// 19. AlphaTauri (team_0023) -> ENG-0004 (Honda)
// 20. Jordan (team_0025) -> ENG-0004 (Honda)
// 21. Renault (team_0026) -> ENG-0006 (Renault)
// 22. Sauber (team_0027) -> ENG-0002 (Ferrari)
// As equipes sem fornecedor canônico no catálogo de 11 motores permanecem vazias (exibindo "Não disponível").

migrate(
  (app) => {
    const teamsCol = app.findCollectionByNameOrId('teams')

    // 1. Adicionar campo engine_id na coleção teams se ainda não existir
    if (!teamsCol.fields.getByName('engine_id')) {
      teamsCol.fields.add(
        new TextField({
          name: 'engine_id',
          type: 'text',
          required: false,
        }),
      )
      app.save(teamsCol)
    }

    // 2. Mapeamento canônico equipe -> fornecedor de motor (engine_id)
    const CANONICAL_TEAM_ENGINES = {
      team_0001: 'ENG-0005', // Mercedes -> Mercedes
      team_0002: 'ENG-0005', // McLaren -> Mercedes
      team_0003: 'ENG-0002', // Ferrari -> Ferrari
      team_0004: 'ENG-0003', // Red Bull Racing -> Ford (conforme 0018_playable01)
      team_0005: 'ENG-0004', // Aston Martin -> Honda (conforme 0018_playable01)
      team_0006: 'ENG-0001', // Audi -> Audi
      team_0007: 'ENG-0005', // Williams -> Mercedes
      team_0008: 'ENG-0003', // Racing Bulls -> Ford (conforme 0018_playable01)
      team_0009: 'ENG-0002', // Haas -> Ferrari
      team_0010: 'ENG-0006', // Alpine -> Renault
      team_0011: 'ENG-0002', // Cadillac -> Ferrari (conforme 0018_playable01)
      team_0012: 'ENG-0008', // Porsche -> Porsche
      team_0013: 'ENG-0004', // Honda -> Honda
      team_0014: 'ENG-0010', // Lamborghini -> Lamborghini
      team_0015: 'ENG-0006', // Andretti -> Renault
      team_0019: 'ENG-0007', // Toyota -> Toyota
      team_0020: 'ENG-0006', // Benetton -> Renault
      team_0022: 'ENG-0002', // Alfa Romeo -> Ferrari
      team_0023: 'ENG-0004', // AlphaTauri -> Honda
      team_0025: 'ENG-0004', // Jordan -> Honda
      team_0026: 'ENG-0006', // Renault -> Renault
      team_0027: 'ENG-0002', // Sauber -> Ferrari
    }

    const teamRecords = app.findRecordsByFilter('teams', 'active = true', 'team_id', 100, 0)
    let updatedCount = 0

    for (let i = 0; i < teamRecords.length; i++) {
      const rec = teamRecords[i]
      const teamId = rec.getString('team_id')
      const targetEngine = CANONICAL_TEAM_ENGINES[teamId] || ''

      rec.set('engine_id', targetEngine)
      app.save(rec)
      updatedCount++
    }

    console.log(
      `[0028_canonical_team_engine_suppliers] Atualizadas ${updatedCount} equipes com fornecedor canônico de motor.`,
    )
  },
  (app) => {
    try {
      const teamsCol = app.findCollectionByNameOrId('teams')
      const field = teamsCol.fields.getByName('engine_id')
      if (field) {
        teamsCol.fields.remove(field)
        app.save(teamsCol)
      }
    } catch (_) {}
  },
)
