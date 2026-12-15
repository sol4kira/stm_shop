import { Link } from "react-router-dom";
import { ChevronRight, HandCoins, Receipt } from "lucide-react";
import styles from "./dashboard.module.css";

function Credits() {
  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div className={styles.headerMeta}>
          <h1 className={styles.title}>Credits</h1>
          <p className={styles.metaRow}>
            Open a credit ledger when needed. No data is loaded automatically.
          </p>
        </div>
      </header>

      <div className={styles.summaryRow}>
        <Link
          to="/credits/customer"
          className={styles.totalCard}
          style={{ textDecoration: "none" }}
        >
          <span className={styles.cardLabel}>
            <HandCoins size={16} strokeWidth={1.8} aria-hidden="true" />
            Customer credits
          </span>
          <span className={styles.cardValue}>Receivables</span>
          <span className={styles.cardFoot}>
            <span className={styles.cardMeta}>Review customer balances and record payments</span>
            <span className={styles.cardLink}>
              Open
              <ChevronRight size={16} aria-hidden="true" />
            </span>
          </span>
        </Link>

        <Link
          to="/credits/supplier"
          className={styles.totalCard}
          style={{ textDecoration: "none" }}
        >
          <span className={styles.cardLabel}>
            <Receipt size={16} strokeWidth={1.8} aria-hidden="true" />
            Supplier credits
          </span>
          <span className={styles.cardValue}>Payables</span>
          <span className={styles.cardFoot}>
            <span className={styles.cardMeta}>Review supplier balances and record payments</span>
            <span className={styles.cardLink}>
              Open
              <ChevronRight size={16} aria-hidden="true" />
            </span>
          </span>
        </Link>
      </div>
    </div>
  );
}

export default Credits;
