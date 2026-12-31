import Link from 'next/link';
import styles from './PremiumTicker.module.css';

export default function PremiumTicker() {
  return (
    <aside className={styles.ticker} aria-label="SBA Premium JAMB class announcement">
      <span className={styles.label}>JAMB 2027</span>
      <div className={styles.viewport}>
        <div className={styles.track}>
          {[0, 1].map((copy) => (
            <span className={styles.message} key={copy} aria-hidden={copy === 1}>
              SBA PREMIUM IS OPEN · Learn with Mentor Florryshine · Live science classes · CBT practice and mock exams · A focused Premium student community · Free learning stays available — upgrade for more support ·
            </span>
          ))}
        </div>
      </div>
      <Link className={styles.cta} href="/premium" aria-label="Explore SBA Premium and join the Premium class">
        EXPLORE PREMIUM <span aria-hidden="true">→</span>
      </Link>
    </aside>
  );
}
