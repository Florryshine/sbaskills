import Link from 'next/link';
import styles from './PremiumTicker.module.css';

export default function PremiumTicker() {
  return (
    <aside className={styles.ticker} aria-label="SBA Premium JAMB class announcement">
      <span className={styles.label}>SBA PREMIUM</span>
      <div className={styles.viewport}>
        <div className={styles.track}>
          {[0, 1].map((copy) => (
            <span className={styles.message} key={copy} aria-hidden={copy === 1}>
              JAMB 2027 PREMIUM CLASS IS OPEN · Learn with Mentor Florryshine · Live classes, CBT practice and a focused student community ·
            </span>
          ))}
        </div>
      </div>
      <Link className={styles.cta} href="/premium">JOIN NOW <span aria-hidden="true">→</span></Link>
    </aside>
  );
}
