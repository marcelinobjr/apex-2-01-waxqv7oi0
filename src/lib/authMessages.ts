/**
 * APEX-I18N-ERRORS — nenhuma mensagem crua (inglês) do PocketBase escapa ao
 * usuário nos fluxos de autenticação (/login e /signup): os textos conhecidos
 * são traduzidos para pt-BR e tudo o que não for reconhecido cai num texto
 * genérico em português. Extraído de LoginPage (v0.0.29) para ser compartilhado
 * com o cadastro; o comportamento do Login permanece idêntico.
 */
export function translateAuthMessage(message: string): string {
  const raw = message.trim()
  if (/failed to authenticate/i.test(raw)) return 'E-mail ou senha incorretos.'
  if (/validation not implemented/i.test(raw))
    return 'Validação ainda não configurada para este campo.'
  if (/must be a valid email/i.test(raw)) return 'Informe um e-mail válido.'
  const length = raw.match(/value must be between (\d+) and (\d+) characters/i)
  if (length) return `A senha deve ter entre ${length[1]} e ${length[2]} caracteres.`
  if (/(value is required|cannot be blank|cannot be empty|non-empty)/i.test(raw))
    return 'Campo obrigatório.'
  if (/value must be unique/i.test(raw) || /unique constraint/i.test(raw))
    return 'Este e-mail já possui uma conta. Faça login ou recupere sua senha.'
  if (/(fetch failed|failed to fetch|networkerror|network error|load failed)/i.test(raw))
    return 'Falha de conexão. Verifique sua internet e tente novamente.'
  if (/something went wrong/i.test(raw))
    return 'Erro interno do servidor. Tente novamente em instantes.'
  if (/an unexpected error occurred/i.test(raw))
    return 'Erro inesperado. Tente novamente em instantes.'
  // Fallback: texto desconhecido (inglês ou não) NUNCA vai ao usuário cru.
  return 'Não foi possível concluir a operação. Verifique os dados informados e tente novamente.'
}
