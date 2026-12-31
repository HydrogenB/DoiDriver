import { t } from './i18n';

export function About() {
  return <section id="about" className="panel">
    <div className="about-brand">
      <img src="/brand-192.png" alt="" width="42" height="42" loading="lazy"/>
      <div><h2>{t('about')} DoiDriver</h2><p>{t('free')}</p></div>
    </div>
    <a className="button secondary" href="https://github.com/HydrogenB/DoiDriver" target="_blank" rel="noreferrer">
      {t('starGitHub')}
    </a>
  </section>;
}
