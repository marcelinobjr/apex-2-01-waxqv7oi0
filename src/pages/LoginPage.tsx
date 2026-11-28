import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react'
import { toast } from 'sonner'
import pb from '@/lib/pocketbase/client'
import { extractFieldErrors, getErrorMessage } from '@/lib/pocketbase/errors'
import { assets } from '@/lib/assets'
import { useAuth } from '@/contexts/AuthContext'
import { APP_VERSION } from '@/config/version'

/**
 * APEX-REDESIGN-01.02 — Tela de Login (/login), pranchas desktop 1440×900 e
 * mobile 390×844 aprovadas pelo proprietário. Composição INDEPENDENTE por
 * viewport (o mobile não é redução do desktop).
 *
 * Funcional PRESERVADO (não reimplementado): a autenticação continua a mesma
 * de AuthPages.tsx — PocketBase via useAuth().login, validação, mensagens de
 * erro (extractFieldErrors/getErrorMessage), toast, redirecionamento pós-login
 * (/painel), "Lembrar de mim" (checkbox real, persiste o e-mail no
 * localStorage com a mesma chave já vigente), link para recuperação de senha
 * (/forgot-password) e criação de conta (/signup). Só trocou a apresentação.
 *
 * Assets: apenas o logotipo oficial do repo canônico (APEX-ASSET-CANON-01).
 * As pranchas anexadas são referência de LAYOUT, nunca fonte de imagens.
 */

const REMEMBER_KEY = 'apex:remembered-email'

/**
 * APEX-I18N-ERRORS — nenhuma mensagem crua (inglês) do PocketBase escapa ao
 * usuário nesta tela: os textos conhecidos são traduzidos para pt-BR e tudo
 * o que não for reconhecido cai num texto genérico em português. Escopo
 * restrito ao fluxo de login do /login (AuthPages e demais páginas seguem
 * intocados). Não expõe se a conta existe ou não: falha de credencial é
 * sempre a mesma mensagem.
 */
function translateAuthMessage(message: string): string {
  const raw = message.trim()
  if (/failed to authenticate/i.test(raw)) return 'E-mail ou senha incorretos.'
  if (/must be a valid email/i.test(raw)) return 'Informe um e-mail válido.'
  const length = raw.match(/value must be between (\d+) and (\d+) characters/i)
  if (length) return `A senha deve ter entre ${length[1]} e ${length[2]} caracteres.`
  if (/(value is required|cannot be blank|cannot be empty|non-empty)/i.test(raw))
    return 'Campo obrigatório.'
  if (/(fetch failed|failed to fetch|networkerror|network error|load failed)/i.test(raw))
    return 'Falha de conexão. Verifique sua internet e tente novamente.'
  if (/something went wrong/i.test(raw))
    return 'Erro interno do servidor. Tente novamente em instantes.'
  if (/an unexpected error occurred/i.test(raw))
    return 'Erro inesperado. Tente novamente em instantes.'
  // Fallback: texto desconhecido (inglês ou não) NUNCA vai ao usuário cru.
  return 'Não foi possível entrar. Verifique os dados informados e tente novamente.'
}

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(() => localStorage.getItem(REMEMBER_KEY) !== null)
  const [form, setForm] = useState({
    email: localStorage.getItem(REMEMBER_KEY) ?? '',
    password: '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }))

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setErrors({})
    try {
      await login(form.email, form.password)
      // "Lembrar de mim": persiste o e-mail (não a senha) para pré-preencher.
      if (remember) localStorage.setItem(REMEMBER_KEY, form.email)
      else localStorage.removeItem(REMEMBER_KEY)
      toast.success('Bem-vindo ao grid')
      // Preserva o redirecionamento pós-login (ProtectedRoute envia ?from=/x)
      const from = search.get('from')
      navigate(from || '/painel')
    } catch (error) {
      const fieldErrors = extractFieldErrors(error)
      const message = getErrorMessage(error)
      // APEX-I18N-ERRORS: tradução pt-BR antes de exibir (inline e toast).
      const fieldMessages = Object.fromEntries(
        Object.entries(fieldErrors).map(([field, msg]) => [field, translateAuthMessage(msg)]),
      )
      const userMessage = translateAuthMessage(message)
      setErrors(Object.keys(fieldMessages).length ? fieldMessages : { form: userMessage })
      toast.error(userMessage)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      {/* ============ PAINEL INSTITUCIONAL (desktop ~53% / mobile topo) ============ */}
      <section className="login-visual" aria-label="APEX GP Manager 2.0">
        <Link to="/" className="login-logo" aria-label="APEX GP Manager 2.0 — início">
          <img
            src={assets.branding.logoTransparent}
            onError={(e) => {
              e.currentTarget.src = assets.branding.logo
            }}
            alt="APEX GP Manager 2.0"
            width={196}
            height={65}
            translate="no"
          />
        </Link>

        <div className="login-visual-body">
          {/* 5 indicadores circulares vermelhos (sem animação: reduced-motion) */}
          <div className="login-lights" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} />
            ))}
          </div>
          <p className="login-eyebrow">SIMULADOR DE GESTÃO / APEX 2.0</p>
          <h1 className="login-manifesto" translate="no">
            Sua equipe.
            <br />
            Suas decisões.
            <br />
            <span>Sua história.</span>
          </h1>
          <hr className="login-divider" />
          <small>APEX GP MANAGER 2.0</small>
        </div>
      </section>

      {/* ============ PAINEL DO FORMULÁRIO (desktop ~47% / mobile corpo) ============ */}
      <main className="login-form-panel">
        <Link to="/" className="login-back">
          <ArrowLeft size={17} aria-hidden="true" /> Voltar ao início
        </Link>

        <div className="login-card-wrap">
          <div className="login-card">
            <p className="login-eyebrow-card">ACESSO AO SIMULADOR</p>
            <h2 className="login-title">Acesse sua conta</h2>
            <p className="login-subtitle">Entre para continuar sua carreira no APEX.</p>

            {errors.form && <p className="login-error">{errors.form}</p>}

            <form onSubmit={submit} noValidate>
              <div className="login-field">
                <label htmlFor="login-email">E-mail</label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  value={form.email}
                  onChange={(e) => set('email', e.target.value)}
                  placeholder="seuemail@exemplo.com"
                  aria-invalid={!!errors.email}
                  required
                />
                {errors.email && <small>{errors.email}</small>}
              </div>

              <div className="login-field">
                <label htmlFor="login-password">Senha</label>
                <div className="login-password">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={form.password}
                    onChange={(e) => set('password', e.target.value)}
                    placeholder="Digite sua senha"
                    aria-invalid={!!errors.password}
                    required
                  />
                  {/* type="button": mostrar/ocultar NUNCA submete o form */}
                  <button
                    type="button"
                    className="login-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Mostrar senha"
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
                {errors.password && <small>{errors.password}</small>}
              </div>

              <div className="login-row">
                <label className="login-remember">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  />{' '}
                  Lembrar de mim
                </label>
                <Link to="/forgot-password" className="login-forgot">
                  Esqueci minha senha
                </Link>
              </div>

              <button className="login-submit" type="submit" disabled={loading}>
                {loading ? 'ENTRANDO…' : 'ENTRAR'}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </form>

            <hr className="login-sep" />
            <p className="login-switch">
              Ainda não tem conta?
              <Link to="/signup">Criar conta</Link>
            </p>
          </div>
        </div>

        <footer className="login-footer">
          <span className="login-footer-brand" translate="no">
            APEX GP MANAGER 2.0
          </span>
          <small translate="no">
            v{APP_VERSION} · Simulador de gestão de Fórmula 1 · Uso não comercial
          </small>
        </footer>
      </main>
    </div>
  )
}
