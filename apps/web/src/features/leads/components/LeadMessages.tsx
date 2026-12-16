import type { PanelMessage } from 'shared/panel';
import { t } from '../../../shared/i18n/t';
import { formatDateTime } from '../lead-presentation';
import { MESSAGE_SENDER_LABELS } from '../LeadsPage.constants';
import styles from '../LeadsPage.module.css';

interface Props {
  messages: PanelMessage[];
}

export const LeadMessages = ({ messages }: Props) => (
  <section className={styles.detailSection} aria-labelledby="lead-messages">
    <h2 id="lead-messages">{t('leads.messages')}</h2>
    {messages.length ? (
      <ol className={styles.messages}>
        {messages.map(({ id, from, text, createdAt }) => (
          <li className={styles.message} data-from={from} key={id}>
            <div className={styles.messageHeading}>
              <strong>{t(MESSAGE_SENDER_LABELS[from])}</strong>
              <time dateTime={createdAt}>{formatDateTime(createdAt)}</time>
            </div>
            <p className={styles.messageText}>{text}</p>
          </li>
        ))}
      </ol>
    ) : (
      <p className="muted">{t('leads.noMessages')}</p>
    )}
  </section>
);
