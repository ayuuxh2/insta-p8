"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { LandingPage } from "@/components/layout/landing-page"
import { useInstagramSession } from "@/hooks/use-instagram-session"

export default function Home() {
  const router = useRouter()
  const { userId } = useInstagramSession()
  const [loginFailed, setLoginFailed] = useState(false)

  useEffect(() => {
    const failed = new URLSearchParams(window.location.search).get("instagram") === "retry"
    setLoginFailed(failed)
    if (!failed && userId) router.replace("/dashboard")
  }, [router, userId])

  return <LandingPage loginFailed={loginFailed} />
}
