// pocketbase/hooks/rd_flag_probe3.js — sonda de leitura de flag (27/12/2026)
routerAdd('GET', '/backend/v1/rd/flag-probe3', (c) => {
  function ler(nome) {
    let env = null
    let sec = null
    let errEnv = ''
    let errSec = ''
    try {
      const a = $os.getenv(nome)
      env = a === undefined || a === null ? null : String(a)
    } catch (e) {
      errEnv = String(e)
    }
    try {
      const b = $secrets.get(nome)
      sec = b === undefined || b === null ? null : String(b)
    } catch (e) {
      errSec = String(e)
    }
    const envDef = env !== null && env.trim() !== ''
    const secDef = sec !== null && sec.trim() !== ''
    const v = envDef ? env.trim() : secDef ? sec.trim() : ''
    return {
      nome: nome,
      envValor: env === null ? '(null)' : JSON.stringify(env),
      secretValor: sec === null ? '(null)' : JSON.stringify(sec),
      via: envDef ? 'env' : secDef ? 'secret' : 'ausente',
      ligado: v.toLowerCase() === 'true' || v === '1',
      errEnv: errEnv,
      errSec: errSec,
    }
  }
  return c.json(200, {
    ok: true,
    gates: [ler('RD_V2_TECH_ENGINE_ENABLED'), ler('RD_V2_GP_PROCESSING_ENABLED')],
  })
})
