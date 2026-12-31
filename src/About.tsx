import { t } from './i18n';

export function About() {
  return <section id="about" className="panel">
    <h2>{t('about')} DoiDriver</h2>
    <p lang="th">{t('free','th')}</p>
    <p lang="en">{t('free','en')}</p>
    <p>{t('support')}</p>
  </section>;
}
