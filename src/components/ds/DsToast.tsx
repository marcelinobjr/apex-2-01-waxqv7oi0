/* APEX-REDESIGN-00C (Etapa C) — DsToast (wrapper fino do sonner)
 *
 * Padrão definido na Etapa A: toast no sonner (radix-toast/use-toast em
 * deprecação gradual). Este arquivo NÃO cria um sistema paralelo: apenas
 * expõe helpers tipados com a paleta do DS para adoção progressiva.
 * O <Toaster> do sonner já é montado pela aplicação.
 */
import { toast } from 'sonner'

export type DsToastTone = 'info' | 'success' | 'warning' | 'danger' | 'special'

const descriptionClassByTone: Record<DsToastTone, string> = {
  info: '[&_p]:text-info',
  success: '[&_p]:text-success',
  warning: '[&_p]:text-gold',
  danger: '[&_p]:text-danger-text',
  special: '[&_p]:text-special',
}

export const DsToast = {
  /** Mensagem neutra/informativa. */
  info: (message: string, description?: string) =>
    toast(message, { description, className: descriptionClassByTone.info }),
  /** Sucesso (ex.: "Estratégia salva"). */
  success: (message: string, description?: string) =>
    toast.success(message, { description, className: descriptionClassByTone.success }),
  /** Aviso (ex.: "Pneus críticos"). */
  warning: (message: string, description?: string) =>
    toast.warning(message, { description, className: descriptionClassByTone.warning }),
  /** Erro/operação recusada. */
  danger: (message: string, description?: string) =>
    toast.error(message, { description, className: descriptionClassByTone.danger }),
  /** Destaque especial/beta. */
  special: (message: string, description?: string) =>
    toast(message, { description, className: descriptionClassByTone.special }),
}
