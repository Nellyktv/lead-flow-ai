import type { PanelWeekStats } from 'shared/panel';
import { t } from '../../../shared/i18n/t';
import styles from './WeekChart.module.css';

interface Props {
  days: PanelWeekStats['days'];
}

const PERCENT_SCALE = 100;

export const WeekChart = ({ days }: Props) => {
  const points = days.map(({ date, count }) => {
    const [, month, day] = date.split('-');
    return { date, label: `${day}.${month}`, count };
  });
  const maxCount = Math.max(1, ...points.map(({ count }) => count));
  const description = points
    .map(({ label, count }) => `${label} — ${count}`)
    .join('. ');

  return (
    <figure
      className={styles.chart}
      role="img"
      aria-label={`${t('stats.week')}. ${description}`}
    >
      <div aria-hidden="true">
        <div className={styles.plot}>
          <div className={styles.scale}>
            <span>{maxCount}</span>
            <span>0</span>
          </div>
          <div className={styles.columns}>
            {points.map(({ date, label, count }) => (
              <div className={styles.column} key={date}>
                <div className={styles.track}>
                  <div
                    className={styles.bar}
                    style={{ height: `${(count / maxCount) * PERCENT_SCALE}%` }}
                  >
                    <span className={styles.value}>{count}</span>
                  </div>
                </div>
                <time dateTime={date}>{label}</time>
              </div>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
};
