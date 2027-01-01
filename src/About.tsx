import {Icon} from './Icon';
import {t} from './i18n';

export function About(){
  return <section id="about" className="profile-section" aria-labelledby="open-source-heading">
    <h3 id="open-source-heading">{t('openSource')}</h3>
    <p>{t('free')}</p>
    <a className="profile-row" href="https://github.com/HydrogenB/DoiDriver" target="_blank" rel="noopener noreferrer">
      <Icon name="star"/><span className="profile-row-copy">{t('starGitHub')}</span><Icon name="chevron"/>
    </a>
  </section>;
}
