import { t } from './i18n';

export function About() {
  return <section id="about" className="panel">
    <h2>{t('about')} DoiDriver</h2>
    <p>{t('free')}</p>
    <a className="button secondary" href="https://github.com/HydrogenB/DoiDriver" target="_blank" rel="noreferrer">
      {t('starGitHub')}
    </a>
  </section>;
}
