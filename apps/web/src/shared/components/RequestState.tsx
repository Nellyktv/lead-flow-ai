import { t, type TextKey } from '../i18n/t';

interface Props {
  error?: TextKey;
  onRetry?: () => void;
}

export const RequestState = ({ error, onRetry }: Props) => (
  <div className="request-state" role={error ? 'alert' : 'status'}>
    <p className={error ? 'request-error' : 'muted'}>
      {t(error ?? 'common.loading')}
    </p>
    {onRetry && (
      <button
        type="button"
        className="button button-secondary"
        onClick={onRetry}
      >
        {t('common.retry')}
      </button>
    )}
  </div>
);
