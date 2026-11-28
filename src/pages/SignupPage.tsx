import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react'
import { toast } from 'sonner'
import { extractFieldErrors, getErrorMessage } from '@/lib/pocketbase/errors'
import { translateAuthMessage } from '@/lib/authMessages'
import { assets } from '@/lib/assets'
import { useAuth } from '@/contexts/AuthContext'

/**
 * APEX-REDESIGN-01.03 — Tela de Cadastro de Usuário (/signup), pranchas
 * desktop 1440×900 e mobile 390×844 aprovadas pelo proprietário. Composição
 * INDEPENDENTE por viewport (o mobile não é redução do desktop).
 *
 * Funcional PRESERVADO (não reimplementado): o cadastro continua o mesmo de
 * AuthPages.tsx — PocketBase via useAuth().signup (cria o registro em `users`
 * com role PLAYER, registra o acesso e dispara requestVerification — o
 * e-mail de verificação segue o fluxo já vigente), mensagens de erro
 * (extractFieldErrors/getErrorMessage), toast, redirecionamento pós-cadastro
 * (/login). Não há novo mecanismo de autenticação e NADA de senha é
 * armazenado fora do PocketBase (sem localStorage, sem logs).
 *
 * Força da senha (prancha): indicador VISUAL de 4 segmentos (8+ caracteres,
 * maiúscula, número, símbolo) com rótulo textual — orientação de
 * apresentação, NÃO validação: nenhuma senha é bloqueada aqui por força;
 * as regras reais continuam sendo as do backend PocketBase, aplicadas no
 * submit e traduzidas para pt-BR.
 *
 * Assets: apenas o logotipo oficial do repo canônico (APEX-ASSET-CANON-01).
 * As pranchas anexadas são referência de LAYOUT, nunca fonte de imagens.
 * As inscrições "01.03 / DESKTOP / ESTUDO VISUAL" das pranchas NÃO fazem
 * parte do produto e não foram reproduzidas.
 *
 * CSS: src/design-system/signup.css, 100% escopado sob .signup-page,
 * importado via ESM em main.tsx (mesma lição da Landing/Login).
 */

const STRENGTH_LABELS = ['Fraca', 'Regular', 'Forte', 'Muito forte'] as const

export default function SignupPage() {
  const { signup } = useAuth()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '', passwordConfirm: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }))

  // Indicador de força (0–4): 8+ caracteres, maiúscula, número, símbolo.
  const strength = useMemo(
    () =>
      [
        form.password.length >= 8,
        /[A-Z]/.test(form.password),
        /\d/.test(form.password),
        /[^A-Za-z0-9]/.test(form.password),
      ].filter(Boolean).length,
    [form.password],
  )

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setErrors({})
    try {
      await signup(form.name, form.email, form.password, form.passwordConfirm)
      toast.success('Conta criada. Verifique seu e-mail.')
      navigate('/login')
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
    <div className="signup-page">
      {/* ============ PAINEL INSTITUCIONAL (desktop ~53% / mobile topo) ============ */}
      <section className="signup-visual" aria-label="APEX GP Manager 2.0">
        <Link to="/" className="signup-logo" aria-label="APEX GP Manager 2.0 — início">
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

        <div className="signup-visual-body">
          {/* 5 indicadores circulares vermelhos (estáticos: reduced-motion) */}
          <div className="signup-lights" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} />
            ))}
          </div>
          <p className="signup-eyebrow">SIMULADOR DE GESTÃO / APEX 2.0</p>
          <h1 className="signup-manifesto" translate="no">
            Sua equipe.
            <br />
            Suas decisões.
            <br />
            <span>Sua história.</span>
          </h1>
          <hr className="signup-divider" />
          <small>APEX GP MANAGER 2.0</small>
        </div>
      </section>

      {/* ============ PAINEL DO FORMULÁRIO (desktop ~47% / mobile corpo) ============ */}
      <main className="signup-form-panel">
        <Link to="/" className="signup-back">
          <ArrowLeft size={17} aria-hidden="true" /> Voltar ao início
        </Link>

        <div className="signup-card-wrap">
          <div className="signup-card">
            <p className="signup-eyebrow-card">ACESSO AO SIMULADOR</p>
            <h2 className="signup-title">Crie sua conta</h2>
            <p className="signup-subtitle">Comece sua trajetória no APEX.</p>

            {errors.form && <p className="signup-error">{errors.form}</p>}

            <form onSubmit={submit} noValidate>
              <div className="signup-field">
                <label htmlFor="signup-name">Nome</label>
                <input
                  id="signup-name"
                  type="text"
                  name="name"
                  autoComplete="name"
                  value={form.name}
                  onChange={(e) => set('name', e.target.value)}
                  placeholder="Digite seu nome"
                  aria-invalid={!!errors.name}
                  required
                />
                {errors.name && <small>{errors.name}</small>}
              </div>

              <div className="signup-field">
                <label htmlFor="signup-email">E-mail</label>
                <input
                  id="signup-email"
                  type="email"
                  name="email"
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

              <div className="signup-field">
                <label htmlFor="signup-password">Senha</label>
                <div className="signup-password">
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => set('password', e.target.value)}
                    placeholder="Crie uma senha"
                    aria-invalid={!!errors.password}
                    required
                  />
                  {/* type="button": mostrar/ocultar NUNCA submete o form */}
                  <button
                    type="button"
                    className="signup-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Mostrar senha"
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
                {errors.password && <small>{errors.password}</small>}
              </div>

              {/* Indicador de força — orientação visual: não bloqueia envio.
                  A indicação textual garante leitura sem depender só da cor. */}
              <div
                className={`signup-strength${form.password ? ' is-active' : ''}`}
                data-strength={strength}
              >
                <p className="signup-strength-label">Força da senha</p>
                <div className="signup-strength-bars" aria-hidden="true">
                  {[1, 2, 3, 4].map((level) => (
                    <i key={level} className={strength >= level ? `seg seg-${strength}` : 'seg'} />
                  ))}
                </div>
                <p className="signup-strength-hint" aria-live="polite">
                  {form.password
                    ? `${STRENGTH_LABELS[strength - 1]} · 8+ caracteres · Maiúscula · Número · Símbolo`
                    : '8+ caracteres · Maiúscula · Número · Símbolo'}
                </p>
              </div>

              <div className="signup-field">
                <label htmlFor="signup-password-confirm">Confirmar senha</label>
                <input
                  id="signup-password-confirm"
                  type="password"
                  name="passwordConfirm"
                  autoComplete="new-password"
                  value={form.passwordConfirm}
                  onChange={(e) => set('passwordConfirm', e.target.value)}
                  placeholder="Repita sua senha"
                  aria-invalid={!!errors.passwordConfirm}
                  required
                />
                {errors.passwordConfirm && <small>{errors.passwordConfirm}</small>}
              </div>

              <button className="signup-submit" type="submit" disabled={loading}>
                {loading ? 'CRIANDO CONTA…' : 'CRIAR CONTA'}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </form>

            <hr className="signup-sep" />
            <p className="signup-switch">
              Já tem uma conta?
              <Link to="/login">Entrar</Link>
            </p>
          </div>
        </div>

        <footer className="signup-footer">
          <span className="signup-footer-brand" translate="no">
            APEX GP MANAGER 2.0
          </span>
        </footer>
      </main>
    </div>
  )
}
