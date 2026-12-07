import Link from "next/link"
import { ArrowUpRight, Zap } from "lucide-react"
import styles from "./not-found.module.css"

export default function NotFound() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand} aria-label="Insta-P8 home">
          <Zap size={21} fill="currentColor" aria-hidden="true" />
          insta-p8
        </Link>
        <Link href="/" className={styles.homeLink}>Back to home <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </header>

      <main className={styles.content}>
        <p className={styles.code} aria-label="Error 404">404<span aria-hidden="true">.</span></p>
        <h1>This page isn&apos;t real.</h1>
        <p className={styles.description}>But your next big idea is.<br />Let&apos;s get you back to it.</p>
        <Link href="/" className={styles.button}>Back to reality <ArrowUpRight size={16} aria-hidden="true" /></Link>
      </main>

      <footer className={styles.footer}><span>Wrong turn. Same possibilities.</span><span>PAGE NOT FOUND</span></footer>
    </div>
  )
}
