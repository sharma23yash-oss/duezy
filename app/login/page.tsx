import { LoginForm } from './login-form'

export const metadata = { title: 'Sign in to Duezy' }

export default function LoginPage() {
  return (
    <main className="login">
      <h1>Duezy</h1>
      <p className="muted">Dues made easy. Sign in to continue.</p>
      <p className="notice">This is a demo with made-up data. Do not enter real borrower details.</p>
      <LoginForm />
    </main>
  )
}
