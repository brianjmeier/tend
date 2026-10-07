import { useEffect, useRef, useState } from "react"
import { Confirm } from "../../../kit/src/index"
import type { GoogleCloudAuthenticationPort } from "../platform/google-cloud-authentication"

export function ConnectionSignIn({ authentication }: { readonly authentication: GoogleCloudAuthenticationPort }) {
  const [dismissed, dismiss] = useState(false)
  const [phase, setPhase] = useState<"ready" | "signing-in" | "reconnecting" | "failed">("ready")
  const pending = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const signIn = async () => {
    if (pending.current) return
    pending.current = true
    setPhase("signing-in")
    try {
      await authentication.login()
      if (mounted.current) setPhase("reconnecting")
    } catch {
      if (mounted.current) setPhase("failed")
    } finally {
      pending.current = false
    }
  }
  if (dismissed) return null
  return (
    <Confirm title="Sign in to Google Cloud" danger={false}
      verb={phase === "signing-in" ? "Signing in…" : phase === "reconnecting" ? "Reconnecting…" : "Sign in"}
      onConfirm={() => { if (phase !== "reconnecting") void signIn() }} onCancel={() => dismiss(true)}>
      <p>Your Google Cloud sign-in expired, so Tend cannot reach your devbox. Sign in again to reconnect.</p>
      {phase === "ready" ? <p className="mt-2">Your browser will open for Google sign-in.</p> : null}
      {phase === "signing-in" ? <p role="status" className="mt-2">Finish signing in in your browser. Tend will reconnect automatically.</p> : null}
      {phase === "reconnecting" ? <p role="status" className="mt-2">Signed in. Reconnecting to your devbox…</p> : null}
      {phase === "failed" ? <p role="alert" className="mt-2 text-brick">Google sign-in could not complete. Try Sign in again, or run <code>gcloud auth login</code> in your terminal.</p> : null}
    </Confirm>
  )
}
