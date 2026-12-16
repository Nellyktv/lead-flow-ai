import { useOutletContext } from 'react-router';
import type { PanelContext } from '../../routes/PanelLayout';
import { RequestState } from '../../shared/components/RequestState';
import { t } from '../../shared/i18n/t';
import { WeekChart } from './components/WeekChart';
import { useWeekStats } from './hooks/useWeekStats';
import styles from './StatsPage.module.css';

const SUMMARY_METRICS = [
  { key: 'total', label: 'stats.total' },
  { key: 'taken', label: 'leads.status.taken' },
  { key: 'rejected', label: 'leads.status.rejected' },
] as const;
const formatShare = new Intl.NumberFormat('ru', { style: 'percent' });

export const StatsPage = () => {
  const { role } = useOutletContext<PanelContext>();
  const stats = useWeekStats(role);
  const takenShare = stats.data?.total
    ? stats.data.taken / stats.data.total
    : 0;

  const handleRetry = () => void stats.refetch();

  return (
    <section className={styles.page}>
      <h1>{t('stats.heading')}</h1>
      {stats.isPending && <RequestState />}
      {stats.isError && (
        <RequestState error="stats.loadError" onRetry={handleRetry} />
      )}
      {stats.isSuccess && (
        <section className={styles.report}>
          <h2>{t('stats.week')}</h2>
          <dl className={styles.summary}>
            {SUMMARY_METRICS.map(({ key, label }) => (
              <div key={key}>
                <dt>{t(label)}</dt>
                <dd>{stats.data[key]}</dd>
                {key === 'taken' && (
                  <dd className={styles.share}>
                    {t('stats.takenShare').replace(
                      '{share}',
                      formatShare.format(takenShare),
                    )}
                  </dd>
                )}
              </div>
            ))}
          </dl>
          <p>
            {t('stats.complete')
              .replace('{complete}', String(stats.data.complete))
              .replace('{total}', String(stats.data.total))}
          </p>
          <WeekChart days={stats.data.days} />
        </section>
      )}
    </section>
  );
};
