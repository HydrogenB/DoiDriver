import { t } from './i18n';

export const integer = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
export const percent = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
export const meters = (value: number | null) => value != null && Number.isFinite(value) ? integer.format(value) + ' ' + t('m') : '—';
export const kilometers = (meters: number) => (meters / 1000).toFixed(2);
export function gradeLabel(value: number) {
  if (!Number.isFinite(value)) return t('waitGrade');
  if (value >= 2) return t('up');
  if (value <= -2) return t('down');
  return t('flat');
}
